import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=(p)=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Arabic brand signals are primary',()=>{
 const shell=read('functions/_seo/shell.js'), index=read('index.html'), routes=read('functions/_seo/routes.js');
 for(const s of [shell,index]){assert.match(s,/دوايا مصر/);assert.match(s,/أسعار الأدوية في مصر/);assert.match(s,/ar-EG/);assert.doesNotMatch(s,/name: 'Egypt'|"name": "Egypt"/)}
 assert.match(routes,/title: 'دوايا \| DAWAYA — أسعار وبدائل الأدوية في مصر'/);
 assert.match(read('functions/_seo/routeArticle.js'),/بدائل الأدوية الأرخص بنفس المادة الفعالة/);
});
