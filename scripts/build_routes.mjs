import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { KNOWN_APP_ROUTES, ROUTE_SEO } from '../functions/_seo/routes.js';
const root = path.resolve(import.meta.dirname, '..');
const include = new Set(['/api/*', '/apk', '/medicines-index', '/medicines-index-*']);
for (const route of [...KNOWN_APP_ROUTES, ...Object.keys(ROUTE_SEO)]) {
  if (route === '/') continue;
  include.add(route.replace(/:[^/]+/g, '*'));
}
await writeFile(path.join(root, 'public/_routes.json'), JSON.stringify({ version: 1, include: [...include].sort(), exclude: [] }, null, 2) + '\n');
console.log(`wrote public/_routes.json (${include.size} includes)`);
