import puppeteer from 'puppeteer-core';
const [id,out]=process.argv.slice(2);
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],defaultViewport:{width:430,height:1400,deviceScaleFactor:2}});
const p=await b.newPage();
await p.goto('http://localhost:8099/medicine/'+id,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,2500));
const ok=await p.evaluate(()=>{
  const all=Array.from(document.querySelectorAll('strong,div,h3'));
  const h=all.find(e=>(e.innerText||'').includes('الحالات الصحية الـ 7'));
  if(!h) return false;
  h.scrollIntoView({block:'start'});
  window.__card=h; return true;
});
await new Promise(r=>setTimeout(r,900));
if(!ok){ console.log('NOGRID'); await b.close(); process.exit(0); }
const box=await p.evaluate(()=>{const r=window.__card.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};});
await p.screenshot({path:out,clip:{x:0,y:Math.max(0,box.y-30),width:430,height:900}});
console.log('OK',out,Math.round(box.w),Math.round(box.h));
await b.close();
