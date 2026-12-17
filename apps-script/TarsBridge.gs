/****************************************************************
 * TARS BRIDGE: lets TARS (Mat's voice assistant) read and update the Home Hub.
 * A separate file with its own deployment. After changing this file or Code.gs, give the TARS deployment a new version too.
 *
 * Deployed on its own link (Deploy > New deployment > Web app, Execute as: Me, Who has access: Only myself).
 * The app's own link stays on its own deployment. doPost only answers the Google account that owns this script.
 *
 * Uses from Code.gs: HUB, ss_, tz_, str_, isDate_, ymd_, todayIdx_, idxToYmd_, ymdToDate_, active_, readTable_,
 *                    settings_, recurringItem_, nextDueIdx_, withLock_, log_, userName_, completeItem, revertItem.
 * Actions: ping, items, house, done, undo, shop.
 ****************************************************************/

const TARS_SHOP = 'Shopping';
const TARS_UNDO_KEY = 'tars:last';
const TARS_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const TARS_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function doPost(e) {
  let out;
  try {
    const me = Session.getEffectiveUser().getEmail(), who = Session.getActiveUser().getEmail();
    if (!who || who !== me) throw new Error('Not allowed.');
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const acts = { ping: tarsPing_, items: tarsItems_, house: tarsHouse_, done: tarsDone_, undo: tarsUndo_, shop: tarsShop_ };
    const run = Object.prototype.hasOwnProperty.call(acts, b.action) ? acts[b.action] : null;
    out = run ? run(b) : { ok: false, error: 'The Home Hub doesn\'t know that action.' };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function tarsPing_() { return { ok: true, text: 'Home Hub here.' }; }

/* ---------- what's tracked ---------- */
function tarsAll_() {
  const t = todayIdx_(), soon = settings_().dueSoonDays, all = [];
  readTable_(HUB.PETS).rows.filter(r => str_(r.ID) && str_(r.Item) && active_(r)).forEach(r =>
    all.push(recurringItem_(r, r.Item, t, soon, { module: 'pets', pet: str_(r.Pet), type: str_(r.Type) })));
  readTable_(HUB.MAINT).rows.filter(r => str_(r.ID) && str_(r.Task) && active_(r)).forEach(r =>
    all.push(recurringItem_(r, r.Task, t, soon, { module: 'maintenance', pet: '', type: str_(r.Category) })));
  return all;
}
function tarsName_(x) { return x.pet ? x.pet + ': ' + x.label : x.label; }
function tarsItems_() { return { ok: true, items: tarsAll_().map(tarsName_) }; }

function tarsDay_(ymd) {
  const p = ymd.split('-').map(Number), diff = Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000) - todayIdx_();
  if (diff === 0) return 'today';
  if (diff === -1) return 'yesterday';
  if (diff === 1) return 'tomorrow';
  return TARS_MONTHS[p[1] - 1] + ' ' + p[2] + (p[0] !== Number(idxToYmd_(todayIdx_()).slice(0, 4)) ? ', ' + p[0] : '');
}

// b.what: 'shopping' = just the list. Otherwise everything tracked, overdue first.
function tarsHouse_(b) {
  const shop = tarsShopRows_().filter(r => !r.got).map(r => r.item);
  const list = 'Shopping list (' + shop.length + '): ' + (shop.join(', ') || 'empty') + '.';
  if (/shop|grocer|list/i.test(str_(b.what))) return { ok: true, text: list };
  const all = tarsAll_(), by = s => all.filter(x => x.status === s).sort((a, c) => a.days - c.days);
  const say = x => tarsName_(x) + ' (last logged ' + (x.lastDone ? tarsDay_(x.lastDone) : 'never') + (x.nextDue ? ', due ' + tarsDay_(x.nextDue) : '') + ')';
  const part = (title, xs) => title + ' (' + xs.length + '): ' + (xs.map(say).join('; ') || 'none') + '.';
  const out = [part('Overdue', by('overdue')), part('Due in the next ' + settings_().dueSoonDays + ' days', by('soon')), part('Not due yet', by('ok'))];
  const never = by('unlogged'); if (never.length) out.push('Never logged: ' + never.map(tarsName_).join('; ') + '.');
  const log = ss_().getSheetByName(HUB.LOG), last = log && log.getLastRow() > 1 ? log.getRange(log.getLastRow(), 1).getValue() : null;
  if (isDate_(last)) {
    const gap = Math.floor((Date.now() - last.getTime()) / 86400000);
    if (gap >= 21) out.push('Nothing has been logged in the Home Hub since ' + tarsDay_(ymd_(last)) + ', so some of these may be done already.');
  }
  out.push(list);
  return { ok: true, text: out.join('\n') };
}

/* ---------- finding the one he means ---------- */
const TARS_SKIP = new Set('the a an his her its my our of to for and wolfie dog s did gave done replaced changed cleaned tested checked ran flushed'.split(' '));
const TARS_SAME = { pill: 'preventive', pills: 'preventive', chew: 'preventive', meds: 'preventive', medicine: 'preventive', medication: 'preventive', fridge: 'refrigerator', ac: 'hvac', furnace: 'hvac', detector: 'detectors', alarm: 'detectors', alarms: 'detectors', nails: 'nail', shot: 'vaccine', checkup: 'exam', fans: 'fan', filters: 'filter', washing: 'washer', outlet: 'outlets' };
function tarsWords_(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !TARS_SKIP.has(w)).map(w => TARS_SAME[w] || w).map(w => (w.length > 4 ? w.replace(/s$/, '') : w));
}
// → { hit } or { choices } or {} (nothing close)
function tarsFind_(said, all) {
  const plain = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const exact = all.filter(x => plain(tarsName_(x)) === plain(said) || plain(x.label) === plain(said));
  if (exact.length === 1) return { hit: exact[0] };
  const want = tarsWords_(said); if (!want.length) return {};
  const scored = all.map(x => { const have = tarsWords_(x.label); return { x: x, n: want.filter(w => have.indexOf(w) !== -1).length / want.length }; }).filter(s => s.n > 0);
  if (!scored.length) return {};
  const best = Math.max.apply(null, scored.map(s => s.n)), top = scored.filter(s => s.n === best);
  if (best < 0.5) return {};
  return top.length === 1 ? { hit: top[0].x } : { choices: top.slice(0, 4).map(s => tarsName_(s.x)) };
}

// '', 'today', 'yesterday', 'saturday' (the last one), '2 weeks ago', '2026-12-10' → yyyy-mm-dd, never in the future
function tarsWhen_(when) {
  const s = str_(when).toLowerCase().replace(/^(last|this|on|on last|this past|past)\s+/, ''), t = todayIdx_();
  let i = null, m;
  if (!s || s === 'today' || s === 'now' || /^(tonight|this morning|morning|afternoon|evening)$/.test(s)) i = t;
  else if (s === 'yesterday' || s === 'night') i = t - 1;
  else if (TARS_DAYS.indexOf(s) !== -1) { const now = new Date(t * 86400000).getUTCDay(), back = (now - TARS_DAYS.indexOf(s) + 7) % 7; i = t - (back || 7); }
  else if ((m = /^(a|an|one|two|three|four|couple|a couple|a couple of|\d{1,3})\s*(day|week|month)s?\s+ago$/.exec(s))) {
    const n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, couple: 2, 'a couple': 2, 'a couple of': 2 }[m[1]] || Number(m[1]);
    i = t - n * { day: 1, week: 7, month: 30 }[m[2]];
  } else if (s === 'week') i = t - 7;
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) i = Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000);
  if (i === null || isNaN(i)) throw new Error('I couldn\'t work out when that was.');
  if (i > t) throw new Error('That date hasn\'t happened yet.');
  if (i < t - 730) throw new Error('That date is more than two years back.');
  return idxToYmd_(i);
}

/* ---------- marking things done ---------- */
// b: { item, when, note, again }. Something logged recently is asked about first, so a dose isn't logged twice.
function tarsDone_(b) {
  const f = tarsFind_(b.item, tarsAll_());
  if (f.choices) return { ok: false, ask: true, choices: f.choices };
  if (!f.hit) return { ok: false, error: 'The Home Hub doesn\'t track "' + str_(b.item).slice(0, 60) + '".' };
  const x = f.hit, ymd = tarsWhen_(b.when), idx = s => { const p = s.split('-').map(Number); return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000); };
  if (x.lastDone && !b.again) {
    const gap = idx(ymd) - idx(x.lastDone);
    if (gap < 0) return { ok: false, confirm: true, text: tarsName_(x) + ' is already logged later than that, ' + tarsDay_(x.lastDone) + '. Use the earlier date anyway?' };
    const cycle = nextDueIdx_(idx(x.lastDone), x.freq, x.dom) - idx(x.lastDone);   // real days until the next one, not just Frequency
    if (gap === 0 || gap < cycle / 2) return { ok: false, confirm: true, text: tarsName_(x) + ' is already logged for ' + tarsDay_(x.lastDone) + '. Log it again?' };
  }
  const r = completeItem(x.module, x.id, ymd, str_(b.note).slice(0, 200));
  CacheService.getUserCache().put(TARS_UNDO_KEY, JSON.stringify({ module: x.module, id: x.id, prev: x.lastDone, row: r.petLogRow, name: tarsName_(x) }), 3600);
  return { ok: true, text: tarsName_(x) + ', logged for ' + tarsDay_(ymd) + '.' + (x.freq ? ' Next due ' + tarsDay_(idxToYmd_(nextDueIdx_(idx(ymd), x.freq, x.dom))) + '.' : '') };
}
function tarsUndo_() {
  const raw = CacheService.getUserCache().get(TARS_UNDO_KEY);
  if (!raw) return { ok: false, error: 'There\'s nothing from the last hour to take back.' };
  const l = JSON.parse(raw);
  revertItem(l.module, l.id, l.prev, l.row);
  CacheService.getUserCache().remove(TARS_UNDO_KEY);
  return { ok: true, text: 'Taken back: ' + l.name + '. ' + (l.prev ? 'It\'s back to ' + tarsDay_(l.prev) + '.' : 'It has no date again.') };
}

/* ---------- shopping list (its own tab: Item | Got It | Added | Added By) ---------- */
function tarsShopSheet_(make) {
  let sh = ss_().getSheetByName(TARS_SHOP);
  if (!sh && make) {
    sh = ss_().insertSheet(TARS_SHOP);
    sh.getRange(1, 1, 1, 4).setValues([['Item', 'Got It', 'Added', 'Added By']]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.setColumnWidth(1, 260);
  }
  return sh;
}
function tarsShopRows_() {
  const sh = tarsShopSheet_(false); if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().map((r, i) => ({ row: i + 2, item: str_(r[0]), got: r[1] === true || /^true$/i.test(str_(r[1])) })).filter(r => r.item);
}
function tarsSplit_(s) { return str_(s).split(/\s*;\s*/).map(x => x.replace(/^[=+@-]+/, '').replace(/\s+/g, ' ').trim().slice(0, 80)).filter(Boolean).slice(0, 20); }
// b: { add: 'dog food; milk' } | { got: 'milk' } | { clear: true }
function tarsShop_(b) {
  return withLock_(() => {
    const list = xs => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
    const key = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/s\b/g, '').trim();
    if (b.add) {
      const open = tarsShopRows_().filter(r => !r.got).map(r => key(r.item)), want = tarsSplit_(b.add), fresh = want.filter((x, i) => open.indexOf(key(x)) === -1 && want.findIndex(y => key(y) === key(x)) === i);
      if (!want.length) return { ok: false, error: 'I didn\'t catch what to add.' };
      const sh = tarsShopSheet_(true);
      if (fresh.length) {      // all in one write: one row at a time took about a second each
        const who = userName_(settings_()), now = new Date(), at = sh.getLastRow() + 1, short = at + fresh.length - 1 - sh.getMaxRows();
        if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short);
        sh.getRange(at, 2, fresh.length, 1).insertCheckboxes();
        sh.getRange(at, 1, fresh.length, 4).setValues(fresh.map(x => [x, false, now, who]));
      }
      const n = open.length + fresh.length;
      return { ok: true, text: fresh.length ? 'Added ' + list(fresh) + '. ' + n + (n === 1 ? ' thing' : ' things') + ' on the list.' : (want.length === 1 ? 'That\'s' : 'Those are') + ' already on the list.' };
    }
    const open = tarsShopRows_().filter(r => !r.got), sh = tarsShopSheet_(false);
    if (b.clear) {
      open.forEach(r => sh.getRange(r.row, 2).setValue(true));
      return { ok: true, text: open.length ? 'List cleared. ' + open.length + ' checked off.' : 'The list was already empty.' };
    }
    const want = tarsSplit_(b.got), hit = [], miss = [];
    want.forEach(w => {
      const k = key(w), m = open.filter(r => key(r.item) === k), part = m.length ? m : open.filter(r => (' ' + key(r.item) + ' ').indexOf(' ' + k + ' ') !== -1);
      if (part.length === 1) { sh.getRange(part[0].row, 2).setValue(true); hit.push(part[0].item); } else miss.push(w);
    });
    const left = open.length - hit.length;
    if (!hit.length) return { ok: false, error: miss.length ? list(miss) + (miss.length === 1 ? ' isn\'t' : ' aren\'t') + ' on the list as one clear item.' : 'I didn\'t catch which one.' };
    return { ok: true, text: 'Checked off ' + list(hit) + '. ' + (left ? left + ' left.' : 'That\'s everything.') + (miss.length ? ' Not found: ' + list(miss) + '.' : '') };
  });
}
