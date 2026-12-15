import puppeteer from 'puppeteer-core';
const [url,out,ev]=process.argv.slice(2);
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],defaultViewport:{width:430,height:1000,deviceScaleFactor:2}});
const p=await b.newPage();
await p.goto(url,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,2000));
if(ev==='evidence'){await p.evaluate(()=>{const x=Array.from(document.querySelectorAll('button')).find(e=>(e.innerText||'').includes('الأدلة')||(e.innerText||'').includes('evidence'));if(x)x.click();});await new Promise(r=>setTimeout(r,2500));}
const ok=await p.evaluate(()=>{const d=Array.from(document.querySelectorAll('div')).find(e=>(e.innerText||'').includes('الحمل')&&(e.innerText||'').includes('الكبد'));if(!d)return false;d.scrollIntoView({block:'center'});return true;});
await new Promise(r=>setTimeout(r,1200));
await p.screenshot({path:out});
console.log(ok?'scrolled':'not-found',out);
await b.close();
