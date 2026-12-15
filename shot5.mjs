import puppeteer from 'puppeteer-core';
const [url,out,ev]=process.argv.slice(2);
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],defaultViewport:{width:430,height:1200,deviceScaleFactor:2}});
const p=await b.newPage();
await p.goto(url,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,2000));
if(ev==='evidence'){await p.evaluate(()=>{const x=Array.from(document.querySelectorAll('button')).find(e=>(e.innerText||'').includes('الأدلة')||(e.innerText||'').includes('evidence'));if(x)x.click();});await new Promise(r=>setTimeout(r,2500));}
const box=await p.evaluate(()=>{
 const cands=Array.from(document.querySelectorAll('div,section')).filter(e=>{const t=e.innerText||'';return t.includes('الحمل')&&t.includes('الكبد')&&t.length<900;});
 if(!cands.length) return null;
 const el=cands[cands.length-1];
 let box=el; for(let i=0;i<3;i++){ if(box.parentElement) box=box.parentElement; }
 box.scrollIntoView({block:'start'});
 const r=box.getBoundingClientRect();
 return {x:Math.max(0,r.x),y:Math.max(0,r.y),w:Math.min(r.width,430),h:Math.min(r.height,1400)};
});
await new Promise(r=>setTimeout(r,900));
if(box){await p.screenshot({path:out,clip:{x:box.x,y:box.y,width:box.w,height:box.h}});console.log('clipped',Math.round(box.w),Math.round(box.h),out);}
else {await p.screenshot({path:out});console.log('page',out);}
await b.close();
