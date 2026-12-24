import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { packModel } from '../src/scoring/model-pack.ts';

const MODEL = fileURLToPath(new URL('../data/model/model.json', import.meta.url));

/** `import model from 'virtual:hearts-model'`: data/model/model.json in its compact browser encoding. */
function heartsModel(): Plugin {
  const id = 'virtual:hearts-model', resolved = '\0' + id;
  return {
    name: 'hearts-model',
    resolveId: s => (s === id ? resolved : null),
    load(s) {
      if (s !== resolved) return null;
      this.addWatchFile(MODEL);
      const packed = JSON.stringify(packModel(JSON.parse(readFileSync(MODEL, 'utf8'))));
      // A JSON string parsed at run time loads faster than the same data written as a JavaScript object.
      return `export default JSON.parse(${JSON.stringify(packed)});`;
    },
  };
}

/**
 * Build the whole app into one index.html: the script and styles go inline (the workers and the model are already
 * inside the script), and a Content-Security-Policy pinned to those exact inline blocks by hash is added.
 */
function singleFile(): Plugin {
  const sha = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
  return {
    name: 'single-file',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const html = bundle['index.html'];
      if (!html || html.type !== 'asset') this.error('index.html missing from the build');
      let page = String(html.source);
      const scripts: string[] = [], styles: string[] = [];
      for (const [name, out] of Object.entries(bundle)) {
        if (name === 'index.html') continue;
        if (out.type === 'chunk') {
          // "</script" would end the inline block early; "<\/script" means the same thing inside JavaScript strings.
          const code = out.code.replace(/<\/(script)/gi, '<\\/$1');
          if (/<!--/.test(code)) this.error(`${name} contains "<!--", which is unsafe to inline`);
          const tag = new RegExp(`<script type="module" crossorigin src="/${name}"></script>`);
          if (!tag.test(page)) this.error(`no script tag for ${name}`);
          page = page.replace(tag, () => `<script type="module">${code}</script>`);
          scripts.push(code);
        } else if (name.endsWith('.css')) {
          const css = String(out.source);
          const tag = new RegExp(`<link rel="stylesheet" crossorigin href="/${name}">`);
          if (!tag.test(page)) this.error(`no stylesheet link for ${name}`);
          page = page.replace(tag, () => `<style>${css}</style>`);
          styles.push(css);
        } else {
          this.error(`unexpected extra file ${name}: everything should be inlined`);
        }
        delete bundle[name];
      }
      const csp = [
        "default-src 'none'",
        `script-src ${scripts.map(sha).join(' ')}`,
        `style-src ${styles.map(sha).join(' ')}`,
        'worker-src blob:',       // the simulation workers are built from the page's own code
        'img-src data:',          // the inline favicon
        "base-uri 'none'", "form-action 'none'",
      ].join('; ');
      page = page.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
      html.source = page;
    },
  };
}

export default defineConfig({
  plugins: [react(), heartsModel(), singleFile()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  publicDir: false,
  build: {
    outDir: 'dist', emptyOutDir: true, sourcemap: false,
    modulePreload: false, cssCodeSplit: false, assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 10_000,
  },
});
