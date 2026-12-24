import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Stack, StackProps, Duration, RemovalPolicy, CfnOutput } from 'aws-cdk-lib';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import { Construct } from 'constructs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface SiteStackProps extends StackProps {
  /** Monthly AWS budget in USD; emails alertEmail at 50%, 100% and a forecast of 100%. */
  monthlyBudgetUsd: number;
  /** Where budget alerts go. Kept out of the repo: pass -c alertEmail=… or ALERT_EMAIL at deploy time. No email = no budget. */
  alertEmail?: string;
}

/**
 * Browser → CloudFront (HTTPS, security headers, compression, edge cache) → private S3 bucket (Origin Access Control)
 *
 * The whole app is one file, web/dist/index.html: the rating engine, the model and the simulation workers are inside it
 * and run on the visitor's device. There is no server, API, database or login, so nothing here can run up a bill
 * except downloads of that one file (about 1.3 MB compressed), which CloudFront's free tier covers many times over.
 *
 * Security:
 *  - S3: no public access, TLS only, encrypted; only this distribution can read it.
 *  - CloudFront: HTTPS only (HTTP redirects), HSTS, no framing, no sniffing, no referrer, locked-down permissions policy.
 *  - The page carries its own Content-Security-Policy pinned to its inline script and styles by hash (see
 *    web/vite.config.ts); the header policy here adds the parts a page can't set itself.
 */
export class SiteStack extends Stack {
  readonly alertEmail?: string;
  readonly siteBucket: s3.Bucket;
  constructor(scope: Construct, id: string, props: SiteStackProps) {
    super(scope, id, props);
    this.alertEmail = props.alertEmail;

    // ---------- logging ----------
    const logBucket = new s3.Bucket(this, 'Logs', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, encryption: s3.BucketEncryption.S3_MANAGED, enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.OBJECT_WRITER, // CloudFront standard logging writes with ACLs
      lifecycleRules: [{ expiration: Duration.days(90) }],
      removalPolicy: RemovalPolicy.DESTROY, autoDeleteObjects: true,
    });

    // ---------- the site file ----------
    this.siteBucket = new s3.Bucket(this, 'Site', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, encryption: s3.BucketEncryption.S3_MANAGED, enforceSSL: true,
      serverAccessLogsBucket: logBucket, serverAccessLogsPrefix: 's3-site/',
      removalPolicy: RemovalPolicy.DESTROY, autoDeleteObjects: true, // rebuilt from web/dist on every deploy
    });

    // ---------- CloudFront ----------
    const headers = new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeaders', {
      comment: 'Hearts rater security headers',
      securityHeadersBehavior: {
        contentSecurityPolicy: {
          override: false, // never replace the page's own hash-pinned policy; this one only adds what a <meta> policy can't
          contentSecurityPolicy: "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
        },
        strictTransportSecurity: { accessControlMaxAge: Duration.days(730), includeSubdomains: true, preload: true, override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.NO_REFERRER, override: true },
      },
      customHeadersBehavior: {
        customHeaders: [{ header: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()', override: true }],
      },
      removeHeaders: ['Server'],
    });

    const distribution = new cloudfront.Distribution(this, 'Cdn', {
      comment: 'Hearts Hand Rater',
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100, // North America and Europe edges: the cheapest tier
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      enableLogging: true, logBucket, logFilePrefix: 'cloudfront/',
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(this.siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: headers,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        compress: true, // Brotli/gzip at the edge: the 5 MB file goes out as about 1.1–1.3 MB (CloudFront compresses files up to 10 MB)
      },
    });

    new s3deploy.BucketDeployment(this, 'DeploySite', {
      destinationBucket: this.siteBucket,
      sources: [s3deploy.Source.asset(path.join(ROOT, 'web/dist'))],
      prune: true,
      cacheControl: [s3deploy.CacheControl.noCache()], // browsers check for a new version (cheap 304 via ETag) on every visit
      distribution, distributionPaths: ['/*'],         // and the edge cache is cleared on every deploy
      memoryLimit: 512,
    });

    // ---------- budget alert ----------
    if (props.alertEmail && props.monthlyBudgetUsd > 0) {
      const notify = (type: 'ACTUAL' | 'FORECASTED', threshold: number) => ({
        notification: { notificationType: type, comparisonOperator: 'GREATER_THAN', threshold, thresholdType: 'PERCENTAGE' },
        subscribers: [{ subscriptionType: 'EMAIL', address: props.alertEmail! }],
      });
      new budgets.CfnBudget(this, 'MonthlyBudget', {
        budget: {
          budgetName: 'hearts-rater-monthly', budgetType: 'COST', timeUnit: 'MONTHLY',
          budgetLimit: { amount: props.monthlyBudgetUsd, unit: 'USD' },
        },
        notificationsWithSubscribers: [notify('ACTUAL', 50), notify('ACTUAL', 100), notify('FORECASTED', 100)],
      });
    }

    new CfnOutput(this, 'SiteUrl', { value: `https://${distribution.distributionDomainName}/`, description: 'Share this link' });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new CfnOutput(this, 'SiteBucketName', { value: this.siteBucket.bucketName });
  }
}
