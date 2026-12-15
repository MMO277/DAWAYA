import puppeteer from 'puppeteer-core';
const [url, out, clickEvidence] = process.argv.slice(2);
const browser = await puppeteer.launch({executablePath:'/usr/bin/google-chrome', headless:'new', args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'], defaultViewport:{width:390,height:900,deviceScaleFactor:2}});
const page = await browser.newPage();
await page.goto(url,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,1800));
if (clickEvidence === 'evidence') {
  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button')).find(x => (x.innerText||'').includes('الأدلة') || (x.innerText||'').includes('evidence'));
    if (b) b.click();
  });
  await new Promise(r=>setTimeout(r,2500));
}
const handle = await page.evaluateHandle(() => {
  const nodes = Array.from(document.querySelectorAll('div'));
  const g = nodes.find(e => getComputedStyle(e).display==='grid' && (e.innerText||'').includes('الحمل') && (e.innerText||'').includes('الكبد'));
  if (!g) return null;
  let box = g;
  for (let i=0;i<4;i++){ if (box.parentElement) box = box.parentElement; }
  return box;
});
const el = handle.asElement();
if (el) { await el.screenshot({path: out}); console.log('section', out); }
else { await page.screenshot({path: out}); console.log('page-fallback', out); }
await browser.close();
