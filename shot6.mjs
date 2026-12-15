import puppeteer from 'puppeteer-core';
const [url,out,ev]=process.argv.slice(2);
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],defaultViewport:{width:430,height:1200,deviceScaleFactor:2}});
const p=await b.newPage();
await p.goto(url,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,2500));
if(ev==='evidence'){await p.evaluate(()=>{const x=Array.from(document.querySelectorAll('button')).find(e=>(e.innerText||'').includes('الأدلة')||(e.innerText||'').includes('evidence'));if(x)x.click();});await new Promise(r=>setTimeout(r,3000));}
const h=await p.evaluateHandle(()=>{
 const c=Array.from(document.querySelectorAll('div')).filter(e=>{const t=e.innerText||'';return t.includes('الحمل')&&t.includes('الكبد')&&t.length<1200;});
 if(!c.length) return null;
 let el=c[c.length-1];
 for(let i=0;i<2;i++){ if(el.parentElement) el=el.parentElement; }
 return el;
});
const el=h.asElement();
if(el){ await el.scrollIntoView(); await new Promise(r=>setTimeout(r,800)); await el.screenshot({path:out}); console.log('element',out); }
else { await p.screenshot({path:out}); console.log('page',out); }
await b.close();
