import puppeteer from 'puppeteer-core';
const [url,out]=process.argv.slice(2);
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],defaultViewport:{width:430,height:1400,deviceScaleFactor:2}});
const p=await b.newPage();
await p.goto(url,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,2500));
const found=await p.evaluate(()=>{
  const el=Array.from(document.querySelectorAll('div,section')).find(e=>{const t=e.innerText||'';return t.includes('الحمل')&&t.includes('الكبد')&&t.length<2000;});
  if(!el) return false; el.scrollIntoView({block:'center'}); return true;
});
await new Promise(r=>setTimeout(r,1200));
if(found){
  const box=await p.evaluate(()=>{const el=Array.from(document.querySelectorAll('div,section')).find(e=>{const t=e.innerText||'';return t.includes('الحمل')&&t.includes('الكبد')&&t.length<2000;});const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};});
  await p.screenshot({path:out,clip:{x:Math.max(0,box.x-8),y:Math.max(0,box.y-40),width:Math.min(430,box.w+16),height:Math.min(1300,box.h+80)}});
  console.log('grid',out);
}else{ await p.screenshot({path:out,fullPage:true}); console.log('fullpage',out); }
await b.close();
