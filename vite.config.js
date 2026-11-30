import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Injects the real list of production build files (with hashed names) and a
 * content hash into dist/service-worker.js. No hard-coded asset names.
 */
function precacheManifest() {
  let outDir = 'dist';
  return {
    name: 'streetlight-precache-manifest',
    apply: 'build',
    configResolved(cfg) {
      outDir = cfg.build.outDir;
    },
    closeBundle() {
      const files = [];
      const walk = (dir) => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          if (statSync(p).isDirectory()) walk(p);
          else files.push(relative(outDir, p).split(sep).join('/'));
        }
      };
      walk(outDir);
      const list = files.filter((f) => f !== 'service-worker.js' && !f.endsWith('.map')).sort();
      const hash = createHash('sha256');
      for (const f of list) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 16);
      const swPath = join(outDir, 'service-worker.js');
      const sw = readFileSync(swPath, 'utf8');
      const marker = /self\.__PRECACHE_MANIFEST__\s*=\s*\{[^;]*\};/;
      if (!marker.test(sw)) throw new Error('service-worker.js: precache marker missing');
      const manifest = JSON.stringify({ version, files: ['./', ...list.map((f) => `./${f}`)] });
      writeFileSync(swPath, sw.replace(marker, `self.__PRECACHE_MANIFEST__ = ${manifest};`));
    },
  };
}

export default defineConfig({
  base: './', // relative asset paths → deployable in any sub-directory
  build: {
    target: ['es2022', 'safari15'],
    assetsInlineLimit: 0,
    sourcemap: false,
  },
  plugins: [precacheManifest()],
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'node',
  },
});
