import { Annotations, App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { SiteStack } from '../lib/site-stack.js';
import { applySuppressions } from '../lib/nag.js';

const app = new App();
const ctx = (k: string, d: string) => String(app.node.tryGetContext(k) ?? d);
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' };

const site = new SiteStack(app, 'HeartsSite', {
  env, description: 'Hearts Hand Rater: one static page on CloudFront + private S3',
  monthlyBudgetUsd: Number(ctx('monthlyBudgetUsd', '5')),
  // Kept out of the repo: pass -c alertEmail=you@example.com or set ALERT_EMAIL.
  alertEmail: (app.node.tryGetContext('alertEmail') ?? process.env.ALERT_EMAIL) || undefined,
});
if (!site.alertEmail) {
  Annotations.of(site).addInfo('No alertEmail set, so no budget alert is created. Deploy with -c alertEmail=you@example.com (or ALERT_EMAIL=…).');
}

// AWS Solutions security checks run on every synth; findings we accept are listed with reasons in lib/nag.ts.
Validations.of(app).addPlugins(new AwsSolutionsChecks(app, { verbose: true }));
applySuppressions(site);
