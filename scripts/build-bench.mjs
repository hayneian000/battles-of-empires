#!/usr/bin/env node
// Bench-only dist build via esbuild (lane O). `vite build` OOM-killed
// twice on the shared VM under parallel-lane load (load 70-100, 8GB);
// esbuild bundles the same entry minified in a fraction of the memory.
// The one Vite-ism in src is import.meta.glob in data/index.ts (battle
// registry); the plugin below rewrites it to explicit eager imports,
// which is exactly what Vite's glob expansion produces. Output layout
// matches what the qa scripts serve: dist/index.html + dist/assets/.
// NOT a publish build - publish stays `npm run build` (vite).
import { build } from 'esbuild';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const battles = readdirSync(path.join(ROOT, 'src/data/battles'))
  .filter(f => f.endsWith('.ts')).sort();

const globShim = {
  name: 'import-meta-glob-shim',
  setup(b) {
    b.onLoad({ filter: /src\/data\/index\.ts$/ }, args => {
      let src = readFileSync(args.path, 'utf8');
      const imports = battles.map((f, i) =>
        `import * as battle${i} from './battles/${f}';`).join('\n');
      const modules = 'const modules = {' + battles.map((f, i) =>
        `'./battles/${f}': battle${i}`).join(', ') + '};';
      src = src.replace(
        /const modules = import\.meta\.glob\('\.\/battles\/\*\.ts', \{ eager: true \}\);/,
        imports + '\n' + modules);
      if (src.includes('import.meta.glob'))
        throw new Error('glob shim did not apply to data/index.ts');
      return { contents: src, loader: 'ts' };
    });
  },
};

rmSync(path.join(ROOT, 'dist/assets'), { recursive: true, force: true });
await build({
  entryPoints: [path.join(ROOT, 'src/main.ts')],
  bundle: true, splitting: true, format: 'esm', target: 'es2022',
  minify: true, outdir: path.join(ROOT, 'dist/assets'),
  plugins: [globShim], logLevel: 'warning',
});
mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  .replace('/src/main.ts', './assets/main.js');
writeFileSync(path.join(ROOT, 'dist/index.html'), html);
console.log('bench dist built (esbuild, glob shim,', battles.length, 'battles)');
