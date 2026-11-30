/* Checks for js/test-core.js. Run: node build/test_runner.js */
'use strict';
const assert = require('assert');
const T = require('../js/test-core.js');
const S = require('../js/sample-size.js');

const p = T.parseTasks('How long is the return window? | contains: 30 days | policy\n~ Can I send it back?\n\nSummarize this | one paragraph, no new facts');
assert.deepStrictEqual(p.errors, []);
assert.strictEqual(p.tasks.length, 2);
assert.strictEqual(p.tasks[0].wordings.length, 2);
assert.strictEqual(p.tasks[0].group, 'policy');
assert.strictEqual(p.tasks[1].check, null);
assert.strictEqual(T.parseTasks('~ orphan').errors.length, 1);
assert.strictEqual(T.parseTasks('a | contains:').errors.length, 1);
assert.strictEqual(T.parseTasks('a | b | c | d').errors.length, 1);
assert.strictEqual(T.parseTasks('| b').errors.length, 1);

assert.strictEqual(T.buildRuns(p.tasks, 3, 2).length, 3 * 2 * 3);
assert.strictEqual(new Set(T.buildRuns(p.tasks, 3, 2).map(T.key)).size, 18);

assert.strictEqual(T.autoCheck({ type: 'contains', value: '30 Days' }, 'You have 30  days.'), true);
assert.strictEqual(T.autoCheck({ type: 'excludes', value: 'refund' }, 'No Refund'), false);
assert.strictEqual(T.autoCheck({ type: 'equals', value: 'yes' }, ' Yes. '), true);
assert.strictEqual(T.autoCheck({ type: 'equals', value: 'yes' }, 'yes, but'), false);
assert.strictEqual(T.autoCheck({ type: 'excludes', value: 'x' }, '   '), null);
assert.strictEqual(T.autoCheck(null, 'anything'), null);
const has = (value, answer) => T.autoCheck({ type: 'contains', value }, answer);
assert.strictEqual(has('no', 'I do not know now'), false);
assert.strictEqual(has('30 days', 'You get 130 days'), false);
assert.strictEqual(has("can't", 'You can\u2019t.'), true);
assert.strictEqual(has('30 days', 'You get **30** days.'), true);
assert.strictEqual(has('$5 (fee)', 'a $5 (fee) applies'), true);

// Two tasks, 2 repeats. Task 0 has two wordings: original always passes, rewording flips. Task 1 unfinished.
const results = {};
const set = (s, t, w, r, pass) => { results[T.key({ system: s, task: t, wording: w, rep: r })] = { pass }; };
set(0, 0, 0, 0, true); set(0, 0, 0, 1, true); set(0, 0, 1, 0, true); set(0, 0, 1, 1, false);
set(0, 1, 0, 0, true);
let scores = T.taskScores(p.tasks, 2, 0, results);
let sum = T.summarize(scores, S);
assert.strictEqual(sum.n, 1);
assert.strictEqual(sum.total, 2);
assert.strictEqual(sum.rate, 0.75);
assert.strictEqual(sum.every, 0);
assert.strictEqual(sum.mixed, 1);
assert.deepStrictEqual(sum.reworded, { n: 1, original: 1, other: 0.5, differ: 1 });
assert.deepStrictEqual(sum.rateCI, S.wilson(0.75, 1, T.Z));
assert.deepStrictEqual(sum.groups, []);
assert.strictEqual(T.summarize(T.taskScores(p.tasks, 2, 1, results), S).n, 0);

set(0, 1, 0, 1, true);
sum = T.summarize(T.taskScores(p.tasks, 2, 0, results), S);
assert.strictEqual(sum.groups.length, 2);
assert.strictEqual(sum.every, 1);

// Comparison: ten tasks, A passes all, B fails six. Exact McNemar p = 2 * 0.5^6.
const mk = (shares) => shares.map((share) => ({ complete: true, share }));
const c = T.compare(mk(Array(10).fill(1)), mk([0, 0, 0, 0, 0, 0, 1, 1, 1, 1]), S);
assert.deepStrictEqual([c.n, c.onlyA, c.onlyB], [10, 6, 0]);
assert.ok(Math.abs(c.p - 0.03125) < 1e-9);
assert.strictEqual(c.winner, 0);
// No verdict on partial data.
const part = mk(Array(10).fill(1)); part.push({ complete: false, share: 0 });
assert.strictEqual(T.compare(part, mk(Array(11).fill(0)), S).winner, null);
// Majority cut and average point opposite ways: no winner.
const y = mk(Array(6).fill(1 / 3).concat(Array(20).fill(1)));
const d = T.compare(mk(Array(6).fill(2 / 3).concat(Array(20).fill(2 / 3))), y, S);
assert.deepStrictEqual([d.winner, d.disagree], [null, true]);
// Exactly half the runs is not a pass.
assert.strictEqual(T.compare(mk([0.5]), mk([0]), S).onlyA, 0);

console.log('test runner: all checks passed');
