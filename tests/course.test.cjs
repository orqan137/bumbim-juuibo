const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
const rules = html.slice(html.indexOf('const D = window.OLPARK'), html.indexOf('function baseline'));
const planner = html.slice(html.indexOf('function firstClass('), html.indexOf('const excludedHours'));
const first = '2026-12-26';
const now = {iso:first, h:8, m:30};
const show = start => ({big:true, title:'Event', venue:'Hall', start});

function setup(change = {}) {
  const data = {
    eventMonths:['2026-12', '2027-01', '2027-02'], controls:[],
    events:{[first]:[show('17:00'), show('18:00')], '2027-01-02':[show('17:00')]},
    hours:{weekend_big:{}, bands:{weekday_none:{'09-11':{},'12-17':{}}, weekend_big:{'18-21':{}, '09-11':{}}}},
    ...change
  };
  return vm.runInNewContext(rules + planner + '\n({courseSeries, firstClass, courseCalendar})',
    {window:{OLPARK:data}});
}

test('changing the feasible hours changes the preferred series without dropping the original', () => {
  const {courseSeries} = setup();
  const all = courseSeries(first, 17, 2, new Set(), now);
  assert.equal(all.selected.count, 2);
  assert.equal(all.best.hour, 19);
  assert.equal(all.best.count, 0);
  assert.equal(all.dates[5], '2027-01-30');
  const limited = courseSeries(first, 17, 2, new Set([19]), now);
  assert.equal(limited.best.hour, 18);
  assert.equal(limited.best.count, 1);
  assert.equal(courseSeries(first,17,2,new Set([19,18]),now).best.hour, 17);
});

test('one-hour arrival uses exact minutes and the start instant ends the alert', () => {
  const {courseSeries} = setup({events:{[first]:[show('18:30')]}});
  const series = courseSeries(first, 18, 15, new Set(), now);
  assert.equal(series.slots.length, 16);
  assert.deepEqual(Array.from(series.slots.filter(s => s.count), s => s.hour), [13,14,15,16,17,18,19]);
  assert.equal(series.best.hour, 20);
});

test('missing months suppress rankings, and road closures remain visible', () => {
  const {courseSeries} = setup({eventMonths:['2026-12'],controls:[{date:'2027-01-02',title:'Road'}]});
  const series = courseSeries(first,17,2,new Set(),now);
  assert.equal(series.best,null);
  assert.equal(series.missing,4);
  assert.ok(series.slots.every(s => s.grades[1] === 'bad' && s.grades[2] === 'na'));
});

test('a series cannot recommend an earlier class that has already started today', () => {
  const {courseSeries, firstClass} = setup({events:{[first]:[show('21:00')]}});
  const today = {...now, h:14, m:1};
  const series = courseSeries(first,15,2,new Set(),today);
  assert.equal(series.best.hour,15);
  assert.equal(firstClass(today,6,14),'2027-01-02');
  assert.equal(firstClass({...today,m:0},6,14),first);
  assert.equal(firstClass(today,0,14),'2026-12-27');
});

test('weekend and weekday ties prefer the closest available hour, then the earlier', () => {
  const {courseSeries} = setup({events:{[first]:[show('17:00')]}});
  const series = courseSeries(first,14,15,new Set(),now);
  assert.equal(series.best.hour,10);
  assert.equal(courseSeries(first,14,15,new Set([10]),now).best.hour,18);
  assert.equal(courseSeries('2026-12-28',12,15,new Set(),now).best.hour,12);
});

test('calendar exports six distinct one-hour KST events, including UTC rollover', () => {
  const {courseSeries,courseCalendar} = setup();
  const series = courseSeries('2026-12-27', 6, 3, new Set(), now);
  const ics = courseCalendar(series.dates, 6, new Date('2026-12-01T00:00:00Z'));
  assert.equal(new Set(ics.match(/^UID:.+/gm)).size,6);
  assert.match(ics,/DTSTART:20261226T210000Z\r\nDTEND:20261226T220000Z/);
  assert.match(ics,/DTSTART:20270130T210000Z/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
});
