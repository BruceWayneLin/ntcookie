import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const server = readFileSync(new URL('../index.mjs', import.meta.url), 'utf8');
const cleanNotes = new Function('str', server.slice(server.indexOf('const NOTE_KEYS'), server.indexOf('const cleanTerms')) + ';return cleanNotes')(
  (v, n) => String(v ?? '').trim().slice(0, n));
const app = readFileSync(new URL('../../js/app.js', import.meta.url), 'utf8');
const NTC = {};
new Function('NTC', app.slice(app.indexOf('  NTC.orderNotes ='), app.indexOf('  NTC.shopNotes =')))(NTC);
const keys = (rows) => rows.map((r) => r.key).join();
const rows = (s) => s.split(',').map((key) => ({ key }));

test('notes keep the saved order; unsaved notes stay after their usual neighbour', () => {
  assert.equal(keys(NTC.orderNotes(rows('a,b,c'))), 'a,b,c');
  assert.equal(keys(NTC.orderNotes(rows('a,b,c'), ['c', 'gone', 'a', 'b'])), 'c,a,b');
  assert.equal(keys(NTC.orderNotes(rows('a,new,b,x0'), ['b', 'a'])), 'b,x0,a,new');
});

test('titles and order are cleaned; blanks fall back to automatic', () => {
  const n = cleanNotes({ titles: { date: ' 出貨 ', pay: '', hacker: 'x' }, order: ['fraud', 'x0', 'x99', 'nope', 'fraud'], off: ['terms', 'frozen-shipping'] });
  assert.deepEqual(n, { over: {}, off: ['frozen-shipping', 'terms'], extra: [], titles: { date: '出貨' }, order: ['fraud', 'x0'] });
  assert.deepEqual(cleanNotes({}), { over: {}, off: [], extra: [] });
});

test('an admin page opened before this release keeps the saved titles and order', () => {
  const was = { titles: { date: '出貨' }, order: ['fraud', 'date'] };
  const n = cleanNotes({ over: {}, off: [], extra: [] }, was);
  assert.deepEqual(n.titles, was.titles); assert.deepEqual(n.order, was.order);
  assert.equal(cleanNotes({ titles: {}, order: [] }, was).order, undefined);
});

test('an admin page opened before this release keeps the notes it does not know', () => {
  const was = { over: { 'frozen-shipping': '滿五盒免運' }, off: ['frozen-shipping'] };
  const n = cleanNotes({ over: {}, off: [], extra: [] }, was);
  assert.deepEqual(n.over, was.over); assert.deepEqual(n.off, was.off);
  assert.deepEqual(cleanNotes({ over: {}, off: [], titles: {}, order: [] }, was).off, []);
});

test('text the owner wrote in admin is never covered by an old page-editor caption', () => {
  const block = app.slice(app.indexOf('  NTC.shopNotes ='), app.indexOf('  NTC.calendar ='));
  assert.match(block, /text: over\[key\] \? own\(over\[key\]\)/); assert.match(block, /text: own\(x\.text\)/);
});
