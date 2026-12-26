// Zero-dependency static verifier for the shipped single-file build.
//
//   npm run verify
//
// Asserts that dists/index.html is the only build artifact, that every script,
// style, font and image is inlined, and that nothing in the file would trigger
// a network request. Runtime/offline behaviour is covered by `npm run qa`.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT, 'dists');
const DIST = path.join(DIST_DIR, 'index.html');

const failures = [];
const ok = (label, detail = '') => console.log(`PASS  ${label}${detail ? `  — ${detail}` : ''}`);
const fail = (label, detail = '') => {
  console.log(`FAIL  ${label}${detail ? `  — ${detail}` : ''}`);
  failures.push(label);
};
const check = (cond, label, detail = '') => (cond ? ok(label, detail) : fail(label, detail));

// 1. Exactly one file in dists/, named index.html.
let entries = [];
try {
  entries = readdirSync(DIST_DIR);
} catch {
  fail('dists/ exists');
}
check(entries.length === 1 && entries[0] === 'index.html', 'dists/ contains only index.html', entries.join(', ') || 'missing');

let html = '';
try {
  html = readFileSync(DIST, 'utf8');
} catch {
  fail('dists/index.html is readable');
}
if (html) {
  const bytes = statSync(DIST).size;
  check(bytes > 120_000 && bytes < 2_500_000, 'build size is sane', `${(bytes / 1024).toFixed(1)} KB`);

  // 2. Has an inline module script and inline CSS.
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  check(scripts.length >= 1, 'contains an inline script');
  check(scripts.every((m) => !/\bsrc\s*=/i.test(m[1])), 'every script is inline (no src=)');
  check(scripts.some((m) => m[2].length > 50_000), 'main game bundle is embedded in the HTML');
  const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
  check(styles.length >= 1 && styles.some((m) => m[1].length > 8_000), 'CSS is embedded in the HTML');

  // 3. No external resource attributes.
  const attrRefs = [...html.matchAll(/\b(?:src|href|poster|data)\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
  const externalAttrs = attrRefs.filter((u) => !/^(data:|#)/i.test(u));
  check(externalAttrs.length === 0, 'no external src/href/data attributes', externalAttrs.slice(0, 3).join(', '));

  // 4. No external CSS resources: every url(...) must be an inline data: URI.
  const cssUrls = [...html.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((m) => m[1].trim());
  const externalCss = cssUrls.filter((u) => !/^data:/i.test(u));
  check(cssUrls.length > 0, 'CSS url() references are present (inlined fonts)');
  check(externalCss.length === 0, 'all CSS url() references are data: URIs', externalCss.slice(0, 3).join(', '));
  const fontBlobs = (html.match(/data:font\/woff2;base64,/g) ?? []).length;
  check(fontBlobs >= 3, 'display/body fonts are embedded as woff2 data URIs', `${fontBlobs} faces`);

  // 5. No <link rel="stylesheet"> / preload / modulepreload pointing at files.
  const links = [...html.matchAll(/<link\b([^>]*)>/gi)].map((m) => m[1]);
  const externalLinks = links.filter((attrs) => {
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? '';
    return href && !/^(data:|#)/i.test(href);
  });
  check(externalLinks.length === 0, 'no external <link> resources', externalLinks.slice(0, 2).join(' '));

  // 6. No raw URLs at all (except harmless XML namespace strings if a future
  //    inline SVG adds one; none are needed today).
  const urls = [...html.matchAll(/https?:\/\/[^\s"'<>)]+/gi)].map((m) => m[0]);
  const networkUrls = urls.filter((u) => !/^https?:\/\/www\.w3\.org\//i.test(u));
  check(networkUrls.length === 0, 'no remote URLs anywhere in the file', [...new Set(networkUrls)].slice(0, 3).join(', '));

  // 7. No imports left that point outside the inline bundle.
  const importFrom = [...html.matchAll(/\bimport\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g)].map((m) => m[1]);
  const relativeImports = importFrom.filter((s) => /^(\.|\/|https?:)/i.test(s));
  check(relativeImports.length === 0, 'no relative or remote import statements remain', relativeImports.slice(0, 3).join(', '));

  // 8. Smoke signatures: this is the game, not an error page or stub.
  for (const [label, needle] of [
    ['title screen copy', 'BEGIN THE ONSLAUGHT'],
    ['canvas element', 'id="game"'],
    ['debug surface', '__ancientOnslaught'],
    ['audio engine', 'AudioContext'],
  ]) {
    check(html.includes(needle), `contains expected content: ${label}`);
  }

  // 9. Fonts and module script should not rely on a dev server.
  check(!html.includes('/src/main.ts'), 'dev entry path is not referenced');
  check(!/localhost|127\.0\.0\.1/i.test(html), 'no dev-server hosts baked into the build');
}

console.log('\n' + '='.repeat(56));
if (failures.length) {
  console.log(`DIST VERIFY FAILED — ${failures.length} issue(s)`);
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
} else {
  console.log('DIST VERIFY PASSED — dists/index.html is fully self-contained.');
}
