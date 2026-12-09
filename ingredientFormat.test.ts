import assert from 'node:assert/strict';
import { formatIngredients, formatActiveIngredient } from './ingredientFormat';

// The exact string that appears under every cold product today.
assert.equal(
  formatIngredients('chlorpheniramine+paracetamol(acetaminophen)+pseudoephedrine'),
  'كلورفينيرامين (chlorpheniramine) + باراسيتامول (paracetamol) + سودوإيفيدرين (pseudoephedrine)'
);

// Doses and pack text do not leak into the name.
assert.equal(formatIngredients('paracetamol(acetaminophen)'), 'باراسيتامول (paracetamol)');
assert.equal(formatActiveIngredient('paracetamol 500 mg'), 'باراسيتامول (paracetamol)');

// Truncated catalogue spellings still resolve.
assert.equal(formatIngredients('paracetamol-pseudoephedr.-chlorphenir.i'), 'باراسيتامول (paracetamol) + سودوإيفيدرين (pseudoephedrine) + كلورفينيرامين (chlorpheniramine)');

// An unknown active keeps its own name rather than a made-up Arabic one.
assert.equal(formatIngredients('orlistat'), 'orlistat');

// Joins are spaced, and a repeated active is not shown twice.
assert.equal(formatIngredients('caffeine + paracetamol + caffeine'), 'كافيين (caffeine) + باراسيتامول (paracetamol)');

console.log('ingredientFormat: all assertions passed');
