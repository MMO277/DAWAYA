const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({args:['--no-sandbox']});
  const p = await b.newPage();
  await p.setViewport({width:390,height:844,deviceScaleFactor:1});
  await p.goto('http://localhost:5181/pregnancy',{waitUntil:'networkidle2'});
  await p.evaluate(()=>sessionStorage.setItem('dawaya_welcome_dismissed_v1','1'));
  await new Promise(r=>setTimeout(r,1500));
  const info = await p.evaluate(()=>{
    const el = document.querySelector('input[type="date"]');
    if(!el) return 'no date input';
    el.scrollIntoView({block:'center'});
    const r = el.getBoundingClientRect();
    const ph = el.parentElement.querySelector('.dw-date-ph');
    return JSON.stringify({hasPh: !!ph, phText: ph && ph.textContent, phDisplay: ph && ph.style.display, cls: el.className, rect:[r.x,r.y,r.width,r.height]});
  });
  console.log(info);
  await new Promise(r=>setTimeout(r,400));
  await p.screenshot({path:'/tmp/shots/date-ar-390.png'});
  await b.close();
})();
