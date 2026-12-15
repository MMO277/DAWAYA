import puppeteer from 'puppeteer-core';
const [id,out]=process.argv.slice(2);
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],defaultViewport:{width:430,height:1400,deviceScaleFactor:2}});
const p=await b.newPage();
await p.goto('http://localhost:8099/medicine/'+id,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,2500));
const h=await p.evaluateHandle(()=>{
  const cands=Array.from(document.querySelectorAll('div')).filter(e=>{const t=e.innerText||'';return t.includes('الحالات الصحية الـ 7')&&t.includes('الكبد')&&t.includes('الحمل');});
  if(!cands.length) return null;
  cands.sort((a,b)=>a.getBoundingClientRect().height-b.getBoundingClientRect().height);
  return cands[0];
});
const el=h.asElement();
if(!el){ console.log('NONE'); await b.close(); process.exit(0); }
await el.scrollIntoView(); await new Promise(r=>setTimeout(r,700));
const bb=await el.boundingBox();
await el.screenshot({path:out});
console.log('OK',out,Math.round(bb.width),Math.round(bb.height));
await b.close();
