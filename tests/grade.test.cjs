const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
const rules = html.slice(html.indexOf('const D = window.OLPARK'), html.indexOf('function baseline'));
function grade(starts, hour, minute = 0) {
  const date = '2026-12-25';
  const events = starts.map(start => ({start, title: 'Show', venue: 'Hall', big: true}));
  const data = { events: {[date]: events}, controls: [], hours: {} };
  const context = { window: { OLPARK: data }, date, hour, minute };
  return vm.runInNewContext(rules + '\ngrade(date, hour, minute)', context);
}

test('a later event can still draw traffic after the first has begun', () => {
  const result = grade(['17:00', '18:00'], 17);
  assert.equal(result.g, 'bad');
  assert.match(result.why[0], /18:00/);
  assert.equal(grade(['17:00', '18:00'], 18).g, 'ok');
});

test('the six-hour window includes minutes and excludes the start instant', () => {
  assert.equal(grade(['18:30'], 12, 29).g, 'mid');
  assert.equal(grade(['18:30'], 12, 30).g, 'bad');
  assert.equal(grade(['18:00', '18:30'], 18, 29).g, 'bad');
  assert.equal(grade(['18:30'], 18, 30).g, 'ok');
  assert.equal(grade([null], 17).g, 'bad');
});
