import test from 'node:test';
import assert from 'node:assert/strict';
import { createCircuitBreaker, createBulkhead, resilientFetch, sectionForPath, serviceForUrl, sharedBreaker } from '../functions/_resilienceCore.js';

test('breaker opens after threshold, half-open probe recovers', async () => {
  let now=0; const b=createCircuitBreaker({failureThreshold:3,cooldownMs:1000,now:()=>now});
  for(let i=0;i<3;i++) await assert.rejects(b.run('x',async()=>{throw new Error('down')}));
  await assert.rejects(b.run('x',async()=>'ok'),/CIRCUIT_OPEN/);
  now=1001;
  assert.equal(await b.run('x',async()=>'ok'),'ok');
  assert.equal(b.snapshot('x').open,false);
});
test('bulkhead isolates sections', async () => {
  const bh=createBulkhead({ai:1,orders:1});
  let release; const gate=new Promise(r=>release=r);
  const p=bh.run('ai',()=>gate);
  await assert.rejects(bh.run('ai',async()=>1),/BULKHEAD_FULL/);
  assert.equal(await bh.run('orders',async()=>2),2); // orders unaffected
  release(); await p;
});
test('resilientFetch: 4xx does not trip, 5xx returned, timeout fails', async () => {
  sharedBreaker.reset();
  const f404=async()=>new Response('no',{status:404});
  for(let i=0;i<6;i++) assert.equal((await resilientFetch('https://firestore.googleapis.com/x',{},{fetchFn:f404})).status,404);
  const f500=async()=>new Response('err',{status:500});
  assert.equal((await resilientFetch('https://api.brevo.com/x',{},{fetchFn:f500})).status,500);
  await assert.rejects(resilientFetch('https://api.resend.com/x',{},{fetchFn:(u,i)=>new Promise((_,rej)=>i.signal.addEventListener('abort',()=>rej(i.signal.reason))),timeoutMs:20}));
});
test('idempotent retry only', async () => {
  sharedBreaker.reset(); let n=0;
  const flaky=async()=>{ n++; return new Response(n<2?'err':'ok',{status:n<2?500:200}); };
  assert.equal((await resilientFetch('https://generativelanguage.googleapis.com/x',{},{fetchFn:flaky,idempotent:true})).status,200);
  n=0;
  assert.equal((await resilientFetch('https://api.brevo.com/send',{method:'POST'},{fetchFn:flaky})).status,500);
  assert.equal(n,1); // email send never retried
});
test('section/service mapping', () => {
  assert.equal(sectionForPath('/api/ai/generate'),'ai');
  assert.equal(sectionForPath('/api/orders'),'orders');
  assert.equal(serviceForUrl('https://fcm.googleapis.com/v1'),'fcm');
});
