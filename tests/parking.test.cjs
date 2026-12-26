const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
const script = html.slice(html.indexOf('const D = window.OLPARK'), html.indexOf('// 2. planner'));
const reference = ['2026-12-14T10:00', 1000];
async function check({ parking, value, ok = true }) {
  const elements = {};
  const data = {
    events: {}, parking, controls: [],
    eventMonths: ['2026-12'], hours: {bands: {weekday_none: {'09-11':{ok_pct:90}}}}
  };
  const context = vm.createContext({
    window: { OLPARK: data }, AbortSignal,
    fetch: async () => ({ok, json: async () => [{parking_sum: value}]}),
    Date: class extends Date { static now() { return Date.parse('2026-12-21T10:00:00+09:00'); } },
    document: { getElementById: id => elements[id] ??= {} },
  });
  await vm.runInContext(script + '\nrenderNow()', context);
  return elements;
}

test('stale, future and failed readings cannot escalate the current grade', async () => {
  for (const ts of ['2026-12-18T18:00', '2026-12-21T10:01', '2026-12-21T09:29']) {
    const ui = await check({parking: [reference, [ts, 4000]], value: 9000, ok: false});
    assert.equal(ui.nowVal.textContent, '-');
    assert.match(ui.nowHead.innerHTML, /c-ok/);
  }
});

test('recent cached counts remain visible without being graded as live data', async () => {
  const ui = await check({parking: [reference, ['2026-12-21T09:55', 1500]], value: 'NA'});
  assert.equal(ui.nowVal.textContent, '1,500');
  assert.match(ui.nowHead.innerHTML, /c-ok/);
  assert.equal(ui.nowInc.textContent, '-');
});

test('live data compares only with previous days, including the exact threshold', async () => {
  const parking = [reference, ['2026-12-21T09:58', 1600], ['2026-12-22T10:00', 900]];
  const ui = await check({parking, value: '1300'});
  assert.match(ui.nowHead.innerHTML, /c-bad/);
  assert.match(ui.nowInc.innerHTML, /\+30%/);
});

test('an all-zero history has no valid denominator', async () => {
  const ui = await check({parking: [[reference[0], 0]], value: 20});
  assert.equal(ui.nowInc.textContent, '-');
  assert.match(ui.nowHead.innerHTML, /c-ok/);
});

test('no published calendar does not imply a quiet weekday', () => {
  const data = { events:{}, controls:[], eventMonths: ['2026-12'] };
  const run = () => vm.runInNewContext(script + '\ngrade("2027-01-04", 10).g', {window:{OLPARK:data}});
  assert.equal(run(), 'na');
  data.controls.push({date:'2027-01-04', title:'test'});
  assert.equal(run(), 'bad');
});

test('displayed parking increase and color cannot round up to a higher risk band', async () => {
  const ui = await check({parking: [[reference[0],2500]], value: 3249});
  assert.match(ui.nowInc.innerHTML, /c-mid/);
  assert.match(ui.nowInc.innerHTML, /29.9%/);
  assert.match(ui.nowHead.innerHTML, /c-mid/);
});

test('legacy data only covers months represented in the event table', () => {
  const data = {events: {'2026-12-01':[]}, controls:[]};
  const result = vm.runInNewContext(script + '\ngrade("2027-03-01",10).g', {window:{OLPARK:data}});
  assert.equal(result, 'na');
});
