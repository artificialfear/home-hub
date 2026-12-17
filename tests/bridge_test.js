// node tests/bridge_test.js : runs TarsBridge.gs against stand-ins for the sheet and the Code.gs helpers it uses.
const fs = require('fs'), vm = require('vm'), path = require('path');
let fail = 0; const check = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const DAY = 86400000, T = Math.round(Date.UTC(2026, 11, 16) / DAY);      // a Wednesday
const toYmd = i => new Date(i * DAY).toISOString().slice(0, 10), noon = s => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2], 12); };
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
class Sheet {
  constructor(rows) { this.rows = rows; }
  getLastRow() { return this.rows.length; }
  getMaxRows() { return this.max || 1000; } insertRowsAfter(n, k) { this.max = n + k; }
  appendRow(r) { this.rows.push([...r]); }
  deleteRow(n) { this.rows.splice(n - 1, 1); }
  setFrozenRows() {} setColumnWidth() {}
  getRange(r, c, h = 1, w = 1) { const s = this; return {
    getValue: () => s.rows[r - 1][c - 1], getValues: () => s.rows.slice(r - 1, r - 1 + h).map(x => Array.from({ length: w }, (_, i) => (x[c - 1 + i] === undefined ? '' : x[c - 1 + i]))),
    setValue(v) { s.rows[r - 1][c - 1] = v; return this; }, setValues(v) { v.forEach((x, i) => { s.rows[r - 1 + i] = [...x]; }); return this; }, setFontWeight() { return this; }, insertCheckboxes() { return this; }, clearContent() { s.rows[r - 1][c - 1] = ''; return this; } }; }
}
const fresh = () => ({
  Pets: new Sheet([['ID', 'Pet', 'Item', 'Type', 'Frequency (days)', 'Last Done', 'Active'], ['P01', 'Wolfie', 'Heartworm preventive', 'Medication', 30, noon('2026-10-24'), true], ['P02', 'Wolfie', 'Flea & tick preventive', 'Medication', 30, noon('2026-10-24'), true], ['P07', 'Wolfie', 'Nail trim', 'Grooming', 21, noon('2026-12-12'), true]]),
  Maintenance: new Sheet([['ID', 'Task', 'Category', 'Frequency (days)', 'Last Done', 'Active'], ['M01', 'Replace HVAC air filter', 'HVAC', 60, noon('2026-06-11'), true], ['M13', 'Replace refrigerator water filter', 'Appliances', 180, noon('2026-06-11'), true], ['M14', 'Clean dishwasher filter', 'Appliances', 30, '', true], ['M08', 'Clean gutters & downspouts', 'Exterior', 180, '', false], ['', '', '', '', '', false]]),
  'Pet Log': new Sheet([['Date', 'Pet', 'Item', 'Done By', 'Notes']]), Log: new Sheet([['Timestamp'], [new Date(Date.now() - 53 * DAY)]]),
});
let tabs = fresh(), cache = {}, active = 'mat@example.com';
const ctx = vm.createContext({
  console, HUB: { PETS: 'Pets', MAINT: 'Maintenance', PETLOG: 'Pet Log', LOG: 'Log' },
  ss_: () => ({ getSheetByName: n => tabs[n] || null, insertSheet: n => (tabs[n] = new Sheet([])) }),
  str_: v => (v === null || v === undefined ? '' : String(v).trim()), isDate_: v => Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()), ymd_: ymd,
  todayIdx_: () => T, idxToYmd_: toYmd, active_: r => r.Active !== false, settings_: () => ({ dueSoonDays: 7 }), userName_: () => 'Mat', withLock_: f => f(),
  readTable_: n => { const s = tabs[n], h = s.rows[0]; return { sh: s, headers: h, rows: s.rows.slice(1).map((r, i) => Object.assign({ _row: i + 2 }, Object.fromEntries(h.map((k, j) => [k, r[j]])))) }; },
  // The real one is in Code.gs (private repo home-hub-code, which also tests the two files together).
  nextDueIdx_: (last, freq, day) => { if (!day || freq < 28) return last + freq; const d = new Date((last + freq - 21) * DAY); return Math.round(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (d.getUTCDate() <= day ? 0 : 1), day) / DAY); },
  recurringItem_: (r, label, t, soon, extra) => { const last = r['Last Done'] instanceof Date ? r['Last Done'] : null, f = r['Frequency (days)'], dom = r['Day of Month'] || 0; let nextDue = '', days = null, status = 'unlogged';
    if (last) { const p = ymd(last).split('-').map(Number), d = ctx.nextDueIdx_(Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / DAY), f, dom); nextDue = toYmd(d); days = d - t; status = days < 0 ? 'overdue' : days <= soon ? 'soon' : 'ok'; }
    return Object.assign({ id: r.ID, label, freq: f, dom, lastDone: last ? ymd(last) : '', nextDue, days, status }, extra); },
  completeItem: (m, id, d, note) => { const s = tabs[m === 'pets' ? 'Pets' : 'Maintenance'], c = s.rows[0].indexOf('Last Done'), r = s.rows.find(x => x[0] === id); r[c] = noon(d); let row = null; if (m === 'pets') { tabs['Pet Log'].appendRow([noon(d), r[1], r[2], 'Mat', note]); row = tabs['Pet Log'].getLastRow(); } return { ok: true, petLogRow: row, by: 'Mat' }; },
  revertItem: (m, id, prev, row) => { const s = tabs[m === 'pets' ? 'Pets' : 'Maintenance'], c = s.rows[0].indexOf('Last Done'); s.rows.find(x => x[0] === id)[c] = prev ? noon(prev) : ''; if (row) tabs['Pet Log'].deleteRow(row); return { ok: true }; },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'mat@example.com' }), getActiveUser: () => ({ getEmail: () => active }) },
  CacheService: { getUserCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; } }) },
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/TarsBridge.gs'), 'utf8'), ctx);
const post = b => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).t);
const reset = () => { tabs = fresh(); cache = {}; };
const last = (tab, id) => { const v = tabs[tab].rows.find(r => r[0] === id)[tabs[tab].rows[0].indexOf('Last Done')]; return v ? ymd(v) : ''; };

active = 'stranger@example.com'; check(post({ action: 'ping' }).error === 'Not allowed.', 'a stranger is refused');
active = ''; check(post({ action: 'house' }).ok === false, 'an unknown account is refused'); active = 'mat@example.com';
check(post({ action: 'ping' }).ok && !post({ action: 'sendWeeklyDigest' }).ok && !post({ action: 'constructor' }).ok, 'only the listed actions run');
check(post({ action: 'items' }).items.join('|').startsWith('Wolfie: Heartworm preventive|') && !/gutters/.test(post({ action: 'items' }).items.join()), 'items, without the ones not tracked');
let h = post({ action: 'house' }).text;
check(/^Overdue \(4\): Replace HVAC air filter \(last logged June 11, due August 10\)/.test(h) && /Not due yet \(1\): Wolfie: Nail trim/.test(h) && /Never logged: Clean dishwasher filter/.test(h) && /Nothing has been logged .* since/.test(h) && /Shopping list \(0\): empty/.test(h), 'what the house needs');
let r = post({ action: 'done', item: 'heartworm pill' });
check(r.ok && r.text === 'Wolfie: Heartworm preventive, logged for today. Next due January 15, 2027.' && last('Pets', 'P01') === '2026-12-16' && tabs['Pet Log'].rows.length === 2, 'his pill: ' + r.text);
r = post({ action: 'done', item: 'Wolfie: Heartworm preventive' }); check(!r.ok && r.confirm && /already logged for today\. Log it again\?/.test(r.text) && tabs['Pet Log'].rows.length === 2, 'a second dose is asked about');
check(post({ action: 'done', item: 'heartworm', again: true }).ok && tabs['Pet Log'].rows.length === 3, 'and logged on a yes');
reset(); post({ action: 'done', item: 'heartworm' }); r = post({ action: 'undo' }); check(r.ok && last('Pets', 'P01') === '2026-10-24' && tabs['Pet Log'].rows.length === 1 && /back to October 24/.test(r.text) && !post({ action: 'undo' }).ok, 'taken back once: ' + r.text);
r = post({ action: 'done', item: 'the dishwasher filter' }); post({ action: 'undo' }); check(r.ok && last('Maintenance', 'M14') === '', 'undo of a first-ever date clears it');
r = post({ action: 'done', item: 'filter' }); check(r.ask && r.choices.length === 3, 'which filter: ' + (r.choices || []).join(' / '));
check(post({ action: 'done', item: 'pills' }).choices.length === 2, 'which pill');
check(post({ action: 'done', item: 'the air filter', when: 'saturday' }).ok && last('Maintenance', 'M01') === '2026-12-12', 'last Saturday');
const when = w => { try { return ctx.tarsWhen_(w); } catch (e) { return e.message; } };
check(when('yesterday') === '2026-12-15' && when('wednesday') === '2026-12-09' && when('last monday') === '2026-12-14' && when('2 weeks ago') === '2026-12-02' && when('a couple of days ago') === '2026-12-14' && when('2026-12-01') === '2026-12-01' && when('') === '2026-12-16' && /hasn't happened/.test(when('2026-12-20')) && /couldn't work out/.test(when('whenever')) && /two years/.test(when('2020-01-01')), 'when');
check(/doesn't track "pool"/.test(post({ action: 'done', item: 'pool' }).error) && /doesn't track/.test(post({ action: 'done', item: '' }).error), 'something not tracked');
r = post({ action: 'done', item: 'nail trim', when: '2026-12-01' }); check(r.confirm && /earlier date anyway/.test(r.text), 'an earlier date is asked about');
// Due on the 1st of the month: TARS has to say the date the app shows.
reset(); tabs.Pets.rows[0].push('Day of Month'); tabs.Pets.rows[1].push(1); r = post({ action: 'done', item: 'heartworm' });
check(r.ok && /Next due January 1, 2027\./.test(r.text), 'due on the 1st: ' + r.text);
r = post({ action: 'done', item: 'nail trim', when: '2026-12-01', again: true }); check(/Next due December 22\./.test(r.text), 'the others count days');
reset(); r = post({ action: 'shop', add: 'dog food; milk; Milk' }); check(r.text === 'Added dog food and milk. 2 things on the list.' && tabs.Shopping.rows.length === 3, 'shopping: ' + r.text);
check(tabs.Shopping.rows[1].join('|').startsWith('dog food|false|') && tabs.Shopping.rows[2][0] === 'milk' && tabs.Shopping.rows[2][3] === 'Mat', 'both rows written in full');
tabs.Shopping.max = 3; check(post({ action: 'shop', add: 'tea; jam' }).ok && tabs.Shopping.max === 5 && tabs.Shopping.rows.length === 5, 'room is made at the bottom of the sheet'); post({ action: 'shop', got: 'tea; jam' }); tabs.Shopping.rows.length = 3;
check(/already on the list/.test(post({ action: 'shop', add: 'milk' }).text) && post({ action: 'house', what: 'shopping' }).text === 'Shopping list (2): dog food, milk.', 'no doubles');
check(post({ action: 'shop', add: '=IMPORTXML("x")' }).ok && tabs.Shopping.rows[3][0][0] !== '=', 'no formulas in the sheet'); post({ action: 'shop', got: 'importxml x' });
check(/Checked off milk\. /.test(post({ action: 'shop', got: 'milk' }).text) && /isn't on the list/.test(post({ action: 'shop', got: 'eggs' }).error) && /Checked off dog food/.test(post({ action: 'shop', got: 'the dog food'.replace('the ', '') }).text), 'checked off');
post({ action: 'shop', add: 'eggs' }); check(/List cleared/.test(post({ action: 'shop', clear: true }).text) && /already empty/.test(post({ action: 'shop', clear: true }).text), 'cleared');
console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); process.exit(fail ? 1 : 0);
