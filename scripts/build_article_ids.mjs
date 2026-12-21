import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const source = await readFile(path.join(root, 'articlesData.ts'), 'utf8');
const ids = [...new Set([...source.matchAll(/\bid:\s*'([a-z0-9][a-z0-9-]*)'/g)].map((m) => m[1]))].sort();
if (ids.length < 3) throw new Error('article ids not found');
await writeFile(path.join(root, 'functions/_seo/articleIds.js'), `// Generated from articlesData.ts by scripts/build_article_ids.mjs. Do not edit by hand.\nexport const ARTICLE_IDS = new Set(${JSON.stringify(ids, null, 2)});\n`);
console.log(`wrote functions/_seo/articleIds.js (${ids.length} articles)`);
