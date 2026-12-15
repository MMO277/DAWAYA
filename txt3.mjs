import puppeteer from 'puppeteer-core';
const id=process.argv[2];
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const p=await b.newPage();
await p.goto('http://localhost:8099/medicine/'+id,{waitUntil:'networkidle2',timeout:60000});
await new Promise(r=>setTimeout(r,2500));
const t=await p.evaluate(()=>{const el=Array.from(document.querySelectorAll('div,section')).find(e=>{const x=e.innerText||'';return x.includes('الحمل')&&x.includes('الكبد')&&x.length<2000;});return el?el.innerText:'';});
console.log('=== '+id); console.log(t.replace(/\n+/g,' | ').slice(0,600));
await b.close();
