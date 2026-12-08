// App data. Everything is kept in this browser's storage on this device; nothing is sent to a server.
import { service } from './catalog.js';
import * as D from './detect.js';

const KEY = 'subs.v1';
const blank = () => ({
  v: 2, profile: null, lock: { on: false, credId: '', pinHash: '', pinSalt: '' },
  settings: { theme: 'dark', limit: 300, alert70: true, alertOver: true, lockAfter: 0, syncOnOpen: false, rate: 90, rateDate: '', rateAuto: true, clientId: '' },
  subs: [], offers: [], ledger: [], ignored: [], emails: [], cards: [], merchants: {}, sectionNames: {}, hidden: [], lastData: '', updatedAt: 0, syncedAt: 0, driveId: ''
});

// Version 2 changed two rules: mail from a store that also sells a membership (Amazon, Apple, Uber and so on) only counts as the
// membership when it says so, and offers are limited to subscription discounts. Drop what the old rules collected; the next scan rebuilds it.
function migrate(d) {
  if ((d.v || 1) >= 2) return d;
  d.offers = (d.offers || []).filter(o => o.sample);
  d.subs = (d.subs || []).filter(s => {
    const sv = service(s.serviceId); if (!sv || !sv.strict || s.sample) return true;
    s.payments = (s.payments || []).filter(p => p.src !== 'email');
    if (s.payments.length) { if (!s.locked) s.price = s.payments[s.payments.length - 1].a; return true; }
    return !!s.locked || !(s.sources || []).length;
  });
  d.ledger = (d.ledger || []).filter(l => { const sv = service(l.serviceId); return !(sv && sv.strict && l.src === 'email'); });
  d.v = 2; return d;
}

export let state = blank();
export const today = () => D.iso(new Date());

export function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) { const s = JSON.parse(raw), b = blank(); state = migrate({ ...b, ...s, v: s.v || 1, lock: { ...b.lock, ...s.lock }, settings: { ...b.settings, ...s.settings } }); } } catch (e) { state = blank(); }
  D.refresh(state.subs, today(), state.lastData || '1970-01-01');
  return state;
}
let onSave = null; export const setOnSave = f => { onSave = f; };
export function save(touch = true) { if (touch) state.updatedAt = Date.now(); let ok = true; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { ok = false; } if (touch && onSave) onSave(); return ok; }
export function wipe() { try { localStorage.removeItem(KEY); } catch (e) {} state = blank(); }

// ---------- money ----------
export const toUsd = (amount, currency) => currency === 'INR' ? amount / (state.settings.rate || 90) : amount;
export const live = s => s.status === 'active';
export function totals() {
  let usd = 0, inr = 0, nUsd = 0, nInr = 0; const r2 = n => Math.round(n * 100) / 100;
  for (const s of state.subs) { if (s.status === 'cancelled') continue; if (s.currency === 'INR') nInr++; else nUsd++; if (!live(s)) continue; const m = s.price * D.CYCLES[s.cycle].perMonth; if (s.currency === 'INR') inr += m; else usd += m; }
  // The total is the sum of the two figures as shown, so the three numbers on screen always add up.
  return { usd: r2(usd), inr: r2(inr), nUsd, nInr, all: r2(r2(usd) + r2(toUsd(inr, 'INR'))), count: nUsd + nInr };
}

export async function updateRate() {
  if (!state.settings.rateAuto || state.settings.rateDate === today()) return false;
  for (const [url, pick] of [['https://open.er-api.com/v6/latest/USD', j => j.rates && j.rates.INR], ['https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR', j => j.rates && j.rates.INR]]) {
    try { const r = await fetch(url); if (!r.ok) continue; const v = pick(await r.json()); if (v > 20 && v < 500) { state.settings.rate = Math.round(v * 100) / 100; state.settings.rateDate = today(); save(); return true; } } catch (e) {}
  }
  return false;
}

// ---------- reading new data in ----------
// Take charges found in a statement or an inbox, work out what repeats, and fold it into what is already known.
export function ingest({ items = [], events = [], offers = [] }) {
  const t = today(), before = new Set(state.subs.map(s => s.id));
  const known = state.subs.flatMap(s => (s.payments || []).map(p => ({ key: s.id, svc: service(s.serviceId), name: s.name, date: p.d, amount: p.a, currency: s.currency, src: p.src, card: s.card })));
  const seen = new Set(), all = [];
  for (const it of [...known, ...state.ledger.map(l => ({ ...l, svc: service(l.serviceId) })), ...items]) { const k = it.key + '|' + it.date + '|' + it.amount.toFixed(2); if (seen.has(k) || state.ignored.includes(it.key)) continue; seen.add(k); all.push(it); }
  const found = D.buildSubs(all, t);
  state.subs = D.applyEvents(D.mergeSubs(state.subs, found, t), events.filter(e => !state.ignored.includes(e.key)), t);
  state.lastData = t;
  D.refresh(state.subs, t, t);
  const ids = new Set(state.subs.map(s => s.id)), cut = D.addDays(t, -420);
  state.ledger = all.filter(i => !ids.has(i.key) && i.date >= cut).slice(-4000).map(i => ({ key: i.key, serviceId: i.svc ? i.svc.id : null, name: i.name, date: i.date, amount: i.amount, currency: i.currency, src: i.src, srcLabel: i.srcLabel || '', card: i.card || '' }));
  const have = new Set(state.offers.map(o => o.id)), old = D.addDays(t, -45);
  state.offers = [...state.offers, ...offers.filter(o => !have.has(o.id))].filter(o => o.date >= old).sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 60);
  save();
  return { added: state.subs.filter(s => !before.has(s.id)).length, total: state.subs.length };
}

export function importStatement(text, label, currency) {
  const { txns, error } = D.statementToTxns(text, currency);
  if (error) return { error };
  if (!txns.length) return { error: 'No charges were found in this file.' };
  const res = ingest({ items: D.txnsToItems(txns, { currency, card: label }) });
  let card = state.cards.find(c => c.label === label);
  if (!card) state.cards.push(card = { label, currency });
  card.lastImport = today(); card.rows = txns.length; save();
  return { ...res, rows: txns.length };
}

export function activeOffers() { const old = D.addDays(today(), -30); return state.offers.filter(o => !o.dismissed && o.date >= old); }
export const offerFor = s => s.serviceId ? activeOffers().find(o => o.serviceId === s.serviceId) : null;

// Bills that fall between today and `days` from now, soonest first.
export function upcoming(days) {
  const t = today(), end = D.addDays(t, days), out = [];
  for (const s of state.subs) {
    if (s.status === 'cancelled' || s.status === 'cancel_pending' || !s.nextBill) continue;
    let d = s.nextBill, guard = 0;
    while (d <= end && guard++ < 80) { if (d >= t) out.push({ sub: s, date: d, days: D.diffDays(t, d) }); d = D.stepCycle(d, s.cycle); }
  }
  return out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}

export function removeSub(id, forget) { state.subs = state.subs.filter(s => s.id !== id); if (forget && !state.ignored.includes(id)) state.ignored.push(id); state.ledger = state.ledger.filter(l => l.key !== id); save(); }

// ---------- sample data ----------
export function loadSample() {
  const t = today();
  const mk = (id, name, price, currency, cycle, inDays, months, card, extra = {}) => {
    const next = D.addDays(t, inDays), pays = [];
    for (let k = months; k >= 1; k--) pays.push({ d: D.stepCycle(next, cycle, -k), a: extra.was && k > extra.wasUntil ? extra.was : price, src: 'card' });
    return { id, serviceId: id, name, price, currency, cycle, since: pays.length ? pays[0].d : t, payments: pays, nextBill: next, status: 'active', conf: 'sure', card, sources: [card, 'sample inbox'], sample: true, ...(extra.set || {}) };
  };
  const usd = 'Card ending 4821', inr = 'Card ending 7730';
  const subs = [
    mk('spotify', 'Spotify', 11.99, 'USD', 'monthly', 0, 14, usd),
    mk('youtube', 'YouTube Premium', 13.99, 'USD', 'monthly', 2, 9, usd),
    mk('netflix', 'Netflix', 17.99, 'USD', 'monthly', 4, 16, usd, { was: 15.99, wasUntil: 2 }),
    mk('icloud', 'iCloud+', 2.99, 'USD', 'monthly', 9, 20, usd),
    mk('hotstar', 'JioHotstar', 299, 'INR', 'monthly', 12, 7, inr),
    mk('claude', 'Claude', 100, 'USD', 'monthly', 16, 5, usd),
    mk('chatgpt', 'ChatGPT Plus', 20, 'USD', 'monthly', 21, 11, usd),
    mk('prime', 'Amazon Prime', 139, 'USD', 'yearly', 96, 2, usd),
    { id: 'audible', serviceId: 'audible', name: 'Audible', price: 14.95, currency: 'USD', cycle: 'monthly', since: D.addDays(t, -24), payments: [], nextBill: D.addDays(t, 6), status: 'trial', conf: 'sure', card: usd, sources: ['sample inbox'], sample: true }
  ];
  state.subs = [...state.subs.filter(s => !subs.some(x => x.id === s.id)), ...subs];
  state.offers = [...state.offers.filter(o => !o.sample),
    { id: 'netflix:sample', key: 'netflix', serviceId: 'netflix', name: 'Netflix', title: '3 months at $9.99', text: 'A limited-time price for members who switch to the plan with ads.', date: D.addDays(t, -1), sample: true },
    { id: 'hotstar:sample', key: 'hotstar', serviceId: 'hotstar', name: 'JioHotstar', title: 'Yearly plan at ₹1,499', text: 'Pay once for the year instead of ₹299 every month.', date: D.addDays(t, -3), sample: true }];
  for (const [label, currency] of [[usd, 'USD'], [inr, 'INR']]) if (!state.cards.some(c => c.label === label)) state.cards.push({ label, currency, sample: true });
  save();
}
export function clearSample() { state.subs = state.subs.filter(s => !s.sample); state.offers = state.offers.filter(o => !o.sample); state.cards = state.cards.filter(c => !c.sample); save(); }
export const hasSample = () => state.subs.some(s => s.sample);

// ---------- backup ----------
export function exportBackup() { const copy = JSON.parse(JSON.stringify(state)); copy.lock = { on: false, credId: '', pinHash: '', pinSalt: '' }; return JSON.stringify({ app: 'subscriptions', exported: today(), data: copy }, null, 1); }
export function importBackup(text) {
  let j; try { j = JSON.parse(text); } catch (e) { return 'That file is not a backup from this app.'; }
  if (!j || j.app !== 'subscriptions' || !j.data || !Array.isArray(j.data.subs)) return 'That file is not a backup from this app.';
  const b = blank(), lock = state.lock;
  state = { ...b, ...j.data, lock, settings: { ...b.settings, ...j.data.settings } }; save(); return '';
}

// ---------- Google Drive copy ----------
// What goes to the person's Drive: everything except this device's lock and any sample data.
export function syncData() {
  const c = JSON.parse(JSON.stringify(state)); delete c.lock; delete c.driveId; delete c.syncedAt; delete c.loggedOut;
  c.subs = c.subs.filter(s => !s.sample); c.offers = c.offers.filter(o => !o.sample); c.cards = c.cards.filter(x => !x.sample);
  return c;
}
// Fold the Drive copy into this device. Returns true when this device then holds something Drive does not, so it should be uploaded.
export function applyRemote(remote) {
  const mine = state.subs.filter(s => !s.sample), changed = state.updatedAt > state.syncedAt && (mine.length || state.ignored.length);
  if (!remote) return true;
  remote = migrate({ ...remote, v: remote.v || 1 });
  const keep = { lock: state.lock, profile: state.profile, driveId: state.driveId, loggedOut: state.loggedOut, sample: { subs: state.subs.filter(s => s.sample), offers: state.offers.filter(o => o.sample), cards: state.cards.filter(c => c.sample) } };
  const b = blank(), r = { ...b, ...remote, settings: { ...b.settings, ...remote.settings } };
  if (changed) {   // both sides have something: join them, this device wins where they disagree
    const by = (list, key) => new Map(list.map(x => [x[key], x]));
    const join = (a, c, key) => [...new Map([...by(a, key), ...by(c, key)]).values()];
    r.ignored = [...new Set([...r.ignored, ...state.ignored])];
    r.subs = join(r.subs, mine, 'id').filter(s => !r.ignored.includes(s.id));
    r.cards = join(r.cards, state.cards.filter(c => !c.sample), 'label'); r.emails = join(r.emails, state.emails, 'email'); r.offers = join(r.offers, state.offers.filter(o => !o.sample), 'id');
    r.ledger = state.ledger; r.merchants = { ...r.merchants, ...state.merchants }; r.sectionNames = { ...r.sectionNames, ...state.sectionNames }; r.hidden = [...new Set([...r.hidden, ...state.hidden])]; r.settings = { ...r.settings, ...state.settings }; r.lastData = state.lastData > r.lastData ? state.lastData : r.lastData;
  }
  state = { ...r, lock: keep.lock, profile: keep.profile, driveId: keep.driveId, loggedOut: keep.loggedOut, subs: [...r.subs, ...keep.sample.subs], offers: [...r.offers, ...keep.sample.offers], cards: [...r.cards, ...keep.sample.cards] };
  D.refresh(state.subs, today(), state.lastData || '1970-01-01');
  return !!changed;
}
export function markSynced(id) { state.driveId = id; state.updatedAt = state.syncedAt = Date.now(); save(false); }

// ---------- spending: purchases that are not subscriptions ----------
// A section is the name purchases are grouped under. It starts as the shop's own name; renaming it sticks for that shop from then on.
// The person's own choice for a shop wins. Otherwise a suggested section (Groceries, Eating out...) or the shop's name, under whatever
// name the person last gave that section, so new shops of the same kind follow it.
export function sectionOf(item) {
  const own = state.merchants[item.key] && state.merchants[item.key].section; if (own) return own;
  const base = D.suggestSection(item.name) || item.name || 'Other';
  return state.sectionNames[base.toLowerCase()] || base;
}
// keys: the shops to move. was: the section's current name when the whole section is being renamed, so the new name also applies to shops seen later.
export function setSection(keys, name, was) {
  name = String(name).trim().slice(0, 40); if (!name) return;
  for (const k of keys) state.merchants[k] = { ...(state.merchants[k] || {}), section: name };
  if (was) { for (const k in state.sectionNames) if (state.sectionNames[k] === was) state.sectionNames[k] = name; state.sectionNames[was.toLowerCase()] = name; }
  save();
}
export function hideMerchant(key) { if (!state.hidden.includes(key)) state.hidden.push(key); save(); }
export function purchases() {
  // One purchase can arrive several times: the order email, a second email about it, and the card alert or statement line.
  // Same amount within 5 days counts once when it is the same shop, or when one side is email and the other is the card.
  const hid = new Set(state.hidden), rows = state.ledger.filter(l => !hid.has(l.key)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0), kept = [];
  for (const r of rows) {
    let dup = null;
    for (let i = kept.length - 1; i >= 0 && D.diffDays(kept[i].date, r.date) <= 5; i--) { const k = kept[i]; if (Math.abs(k.amount - r.amount) < 0.01 && k.currency === r.currency && (k.key === r.key || (k.src === 'card') !== (r.src === 'card'))) { dup = k; break; } }
    if (dup) { if (r.src === 'card' && dup.src !== 'card') { dup.card = r.card || r.srcLabel; dup.paid = true; } continue; }
    kept.push({ ...r });
  }
  return kept;
}
// Purchases between two days, grouped by section, largest first, with what subscriptions took in the same period for comparison.
export function spending(from, to) {
  const groups = new Map(), cards = new Map(); let usd = 0, inr = 0, subUsd = 0, subInr = 0;
  const add = (o, p) => { if (p.currency === 'INR') o.inr += p.amount; else o.usd += p.amount; o.n++; };
  for (const p of purchases()) {
    if (p.date < from || p.date > to) continue; const name = sectionOf(p);
    let g = groups.get(name.toLowerCase()); if (!g) groups.set(name.toLowerCase(), g = { name, usd: 0, inr: 0, n: 0, items: [], keys: [] });
    add(g, p); if (p.currency === 'INR') inr += p.amount; else usd += p.amount;
    g.items.push(p); if (!g.keys.includes(p.key)) g.keys.push(p.key);
    // by card: the last four digits identify the card, whatever each email calls it
    const label = p.card || '', id = (label.match(/(\d{4})\s*$/) || [])[1] || label.toLowerCase();
    let c = cards.get(id); if (!c) cards.set(id, c = { id, name: label, usd: 0, inr: 0, n: 0, shops: new Map() });
    if (label && (!c.name || (/^Card /.test(c.name) && !/^Card /.test(label)))) c.name = label;
    add(c, p); let sh = c.shops.get(name.toLowerCase()); if (!sh) c.shops.set(name.toLowerCase(), sh = { name, usd: 0, inr: 0, n: 0, items: [] }); add(sh, p); sh.items.unshift(p);
  }
  for (const s of state.subs) for (const p of s.payments || []) if (p.d >= from && p.d <= to) { if (s.currency === 'INR') subInr += p.a; else subUsd += p.a; }
  const tot = o => ({ ...o, total: o.usd + toUsd(o.inr, 'INR') }), desc = (a, b) => b.total - a.total;
  const list = [...groups.values()].map(g => ({ ...tot(g), items: g.items.reverse() })).sort(desc);
  const cardList = [...cards.values()].map(c => ({ ...tot(c), name: c.name || 'Card not named in the email', shops: [...c.shops.values()].map(tot).sort(desc) })).sort(desc);
  return { groups: list, cards: cardList, usd, inr, subUsd, subInr, sections: [...new Set([...Object.values(state.merchants).map(m => m.section).filter(Boolean), ...Object.values(state.sectionNames), ...list.map(g => g.name)])].sort() };
}
