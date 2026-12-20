import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { KNOWN_APP_ROUTES, ROUTE_SEO } from '../functions/_seo/routes.js';
const root = path.resolve(import.meta.dirname, '..');
const include = new Set(['/api/*', '/apk', '/medicines-index', '/medicines-index-*']);
for (const route of [...KNOWN_APP_ROUTES, ...Object.keys(ROUTE_SEO)]) {
  if (route === '/') continue;
  include.add(route.replace(/:[^/]+/g, '*'));
}
// Cloudflare Pages allows at most 100 include/exclude rules combined.
// Collapse route families behind trailing-wildcard prefixes (chosen to avoid
// static top-level paths such as /assets, /data, /favicon*, /seo, /sw.js).
// Unknown paths under a collapsed prefix still reach the Function, which
// answers them with a real 404 instead of the home shell.
const PREFIXES = [
  '/admin*', '/article*', '/baby*', '/ch*', '/co*', '/de*', '/doctor*',
  '/game*', '/hypo*', '/lab*', '/me*', '/nu*', '/or*', '/pa*', '/pharm*',
  '/pre*', '/tr*', '/vaccine*',
];
for (const prefix of PREFIXES) {
  const stem = prefix.slice(0, -1);
  for (const route of [...include]) {
    if (route.startsWith(stem)) include.delete(route);
  }
  include.add(prefix);
}
if (include.size > 100) {
  throw new Error(`_routes.json would have ${include.size} rules; Cloudflare limit is 100`);
}
await writeFile(path.join(root, 'public/_routes.json'), JSON.stringify({ version: 1, include: [...include].sort(), exclude: [] }, null, 2) + '\n');
console.log(`wrote public/_routes.json (${include.size} includes)`);
