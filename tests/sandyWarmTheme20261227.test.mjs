import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const ds = fs.readFileSync(new URL('../design-system.css', import.meta.url), 'utf8');
const styles = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const store = fs.readFileSync(new URL('../dawayaCommerceStore.ts', import.meta.url), 'utf8');
function lum(hex){const c=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4);return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];}
function ratio(a,b){const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+0.05)/(y+0.05);}
test('sandy warm tokens light and dark, colours only', () => {
  for (const hex of ['#FBF3E9','#FFFDF9','#A63D21','#2C1B11','#1D120C','#2A1B12','#F7EAD9','#C9AE97','#B84A26','#F0A173'])
    assert.ok(ds.toUpperCase().includes(hex), hex);
  for (const old of ['#101E36','#0D1F38','#07111E','#0A7C5A','#6EE7B7'])
    assert.ok(!ds.toUpperCase().includes(old) && !styles.toUpperCase().includes(old), old);
});
test('sandy contrast readable', () => {
  assert.ok(ratio('#2C1B11','#FBF3E9') >= 7);
  assert.ok(ratio('#FFFFFF','#A63D21') >= 4.5);
  assert.ok(ratio('#96401F','#FFFDF9') >= 4.5);
  assert.ok(ratio('#F7EAD9','#1D120C') >= 7);
  assert.ok(ratio('#C9AE97','#2A1B12') >= 4.5);
  assert.ok(ratio('#F0A173','#2A1B12') >= 4.5);
  assert.ok(ratio('#FFFFFF','#B84A26') >= 4.5);
});
test('commerce stays closed', () => assert.match(store, /acceptingOrders:\s*false/));
