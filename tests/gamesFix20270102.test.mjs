import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('BacteriaHunter space key, edu wrap, restart loop', () => {
  const s = read('BacteriaHunter.tsx');
  assert.ok(s.includes("keysRef.current.has(' ')"), 'space shoots');
  assert.ok(s.includes("S.eduMsg.split(' ')"), 'edu words split on space');
  assert.ok((s.match(/requestAnimationFrame\(loop\)/g) || []).length >= 4, 'loop survives gameover/victory');
  assert.ok(s.includes('if (e.hp <= 0) continue;'), 'no double kill count');
  assert.ok(s.includes('visibilitychange'), 'keys cleared on tab switch');
});

test('correct answer is shuffled in games and quiz', () => {
  for (const f of ['Cartoon3DGameShell.tsx', 'MedicalSimulator.tsx']) {
    const s = read(f);
    assert.ok(s.includes('seededShuffle(step.options, step.id)'), f);
    assert.ok(s.includes('seededShuffle(currentNode.choices, currentNode.id)'), f);
    assert.ok(!s.includes("|| decisionLog.length > 0) {\n      setEarnedBadges") && !s.includes('optimal\') || decisionLog.length > 0'), f + ' badge not guaranteed');
  }
  const q = read('Quiz.tsx');
  assert.ok(q.includes('order.indexOf(q.answer)'), 'quiz options shuffled');
});

test('open world honest sync and throttled cloud writes, pharmacy shuffled', () => {
  const s = read('OpenWorldGame.tsx');
  assert.ok(s.includes("setSyncStatus(ok ? 'saved': 'error')"), 'honest sync');
  assert.ok(s.includes('setInterval(persistPosition, 30000)'), 'cloud write throttled');
  const m = read('OpenWorldClinicalModals.tsx');
  assert.ok(m.includes('seededShuffle(HOSPITAL_EQUIPMENT_ITEMS.filter('), 'pharmacy list shuffled');
});
