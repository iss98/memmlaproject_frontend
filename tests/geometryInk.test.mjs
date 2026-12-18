import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const source = readFileSync(new URL('../src/geometryInk.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = { exports: {} };
new Function('module', 'exports', 'require', code)(loaded, loaded.exports, createRequire(import.meta.url));
const { OrderedInkQueue, sweptStrokeHit, inkAtTime, liveStrokes, inkAreaAt } = loaded.exports;
const stamp = value => new Date(1700000000000 + value).toISOString();
const stroke = (id, points, start = 0, end = 1000) => ({ id, type: 'stroke', area: 'worksheet', points, started_at: stamp(start), ended_at: stamp(end) });
const wait = () => new Promise(resolve => setImmediate(resolve));

test('separated worksheet classifies notes, nonwriting instructions, and solution boundaries', () => {
  const layout = { version: 3, width: 1000, height: 1600, solution_top: 600 };
  assert.equal(inkAreaAt(layout, .1), 'problem');
  assert.equal(inkAreaAt(layout, 450 / 1600), null);
  assert.equal(inkAreaAt(layout, 599 / 1600), null);
  assert.equal(inkAreaAt(layout, 600 / 1600), 'solution');
  assert.equal(inkAreaAt(layout, 1), 'solution');
  assert.equal(inkAreaAt(layout, 1.1), null);
  assert.equal(inkAreaAt({ version: 2, width: 1000, height: 1400 }, .1), 'worksheet');
});

test('notes and solution retain their area through replay and erasing', () => {
  const note = { ...stroke('note', [{ x: .1, y: .1, t: 0 }]), area: 'problem' };
  const solution = { ...stroke('solution', [{ x: .1, y: .8, t: 0 }]), area: 'solution' };
  const erase = { id: 'erase', type: 'erase', area: 'problem', stroke_id: 'note', points: [], started_at: stamp(2000), ended_at: stamp(2000) };
  assert.deepEqual(liveStrokes(inkAtTime([note, solution, erase], 1000)).map(item => item.area), ['problem', 'solution']);
  assert.deepEqual(liveStrokes(inkAtTime([note, solution, erase], 2000)).map(item => item.area), ['solution']);
});

test('slow saving accepts continuous input and sends strokes/erase in order', async () => {
  const sent = [], releases = [];
  const queue = new OrderedInkQueue(item => new Promise(resolve => { sent.push(item); releases.push(resolve); }), () => {});
  queue.push('stroke1'); queue.push('stroke2'); queue.push('erase1');
  assert.equal(queue.pending, 3); assert.deepEqual(sent, ['stroke1']);
  releases.shift()(); await wait(); assert.deepEqual(sent, ['stroke1', 'stroke2']);
  releases.shift()(); await wait(); assert.deepEqual(sent, ['stroke1', 'stroke2', 'erase1']);
  releases.shift()(); await wait(); assert.equal(queue.pending, 0);
});

test('failed request retains its ID and blocks later writes until retry', async () => {
  const sent = []; let fail = true, failure;
  const queue = new OrderedInkQueue(async item => { sent.push(item.id); if (fail) throw Error('offline'); }, (_, error) => { failure = error; });
  queue.push({ id: 'original-id' }); queue.push({ id: 'next-id' }); await wait();
  assert.equal(queue.pending, 2); assert.ok(failure); assert.deepEqual(sent, ['original-id']);
  fail = false; queue.retry(); await wait();
  assert.deepEqual(sent, ['original-id', 'original-id', 'next-id']); assert.equal(queue.pending, 0); assert.equal(failure, null);
});

test('eraser sweep hits a crossed stroke even when both pointer samples miss it', () => {
  const ink = stroke('line', [{ x: .5, y: .2, t: 0 }, { x: .5, y: .8, t: 1 }]);
  assert.equal(sweptStrokeHit(ink, { x: .1, y: .5 }, { x: .9, y: .5 }, 1000, 1400), true);
  assert.equal(sweptStrokeHit(ink, { x: .1, y: .1 }, { x: .9, y: .1 }, 1000, 1400), false);
  const dot = stroke('dot', [{ x: .5, y: .5, t: 0 }]);
  assert.equal(sweptStrokeHit(dot, { x: .49, y: .49 }, { x: .51, y: .51 }, 1000, 1400), true);
});

test('replay reveals partial strokes and applies erasure only at its captured time', () => {
  const ink = stroke('first', [{ x: 0, y: .5, t: 0 }, { x: 1, y: .5, t: 1000 }]);
  const erase = { id: 'eraser', type: 'erase', stroke_id: 'first', points: [], started_at: stamp(2000), ended_at: stamp(2000) };
  const partial = inkAtTime([erase, ink], 500);
  assert.equal(partial.length, 1); assert.equal(partial[0].points.at(-1).x, .5);
  assert.equal(liveStrokes(inkAtTime([erase, ink], 1999)).length, 1);
  assert.equal(liveStrokes(inkAtTime([erase, ink], 2000)).length, 0);
});

test('replay uses point timestamps instead of revealing a whole stroke at once', () => {
  const ink = stroke('first', [{ x: .1, y: .1, t: 1700000000000 }, { x: .9, y: .9, t: 1700000001000 }]);
  assert.ok(inkAtTime([ink], 250)[0].points.at(-1).x < .4);
  assert.deepEqual(inkAtTime([ink], 1000)[0].points, ink.points);
});
