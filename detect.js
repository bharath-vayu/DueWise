// Subscription detection: statement parsing, recurring-charge detection, email receipt parsing, merging.
// Pure functions, no DOM, so the same code runs in the page and in the node tests.
import { service, findByText, findByName, findForEmail } from './catalog.js';

const pad = n => String(n).padStart(2, '0');
export const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((fromIso(b) - fromIso(a)) / 86400000);
export function addMonths(s, n) {
  const d = fromIso(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d);
}

export const CYCLES = { weekly: { days: 7, perMonth: 52 / 12, label: 'week' }, monthly: { months: 1, perMonth: 1, label: 'month' }, quarterly: { months: 3, perMonth: 1 / 3, label: 'quarter' }, yearly: { months: 12, perMonth: 1 / 12, label: 'year' } };
export const stepCycle = (s, cycle, k = 1) => CYCLES[cycle].days ? addDays(s, CYCLES[cycle].days * k) : addMonths(s, CYCLES[cycle].months * k);
export function nextBillAfter(last, cycle, today) { let n = stepCycle(last, cycle); let guard = 0; while (n < today && guard++ < 600) n = stepCycle(n, cycle); return n; }
export const monthlyAmount = s => (s.status === 'trial' || s.status === 'cancelled') ? 0 : s.price * CYCLES[s.cycle].perMonth;

// ---------- CSV ----------
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/).find(l => l.trim()) || '';
  const delim = [',', ';', '\t', '|'].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const fixYear = y => y < 100 ? 2000 + y : y;
const valid = (y, m, d) => (y > 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) ? y + '-' + pad(m) + '-' + pad(d) : null;
export function parseDate(str, dmy) {
  const s = String(str || '').trim(); let m;
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) return valid(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/))) return dmy ? valid(fixYear(+m[3]), +m[2], +m[1]) : valid(fixYear(+m[3]), +m[1], +m[2]);
  if ((m = s.match(/^(\d{1,2})[\s\-\/]([A-Za-z]{3})[A-Za-z]*[\s\-\/,]+(\d{2,4})/)) && MONTHS[m[2].toLowerCase()]) return valid(fixYear(+m[3]), MONTHS[m[2].toLowerCase()], +m[1]);
  if ((m = s.match(/^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/)) && MONTHS[m[1].toLowerCase()]) return valid(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  return null;
}
export function parseAmount(str) {
  let s = String(str == null ? '' : str).trim(); if (!s) return NaN;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bDR\b/i.test(s);
  s = s.replace(/[^0-9.,]/g, ''); if (!s) return NaN;
  if (/,\d{1,2}$/.test(s) && !/\.\d/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const v = parseFloat(s); return neg ? -v : v;
}

const H = { date: /^(transaction |trans\.? |txn |posting |posted |post |value )?date$|^date/, desc: /desc|narration|merchant|details|particular|payee|^name$|memo|remarks/, amount: /^amount|amount$|^amt/, debit: /debit|withdrawal|^dr\b|paid out|money out/, credit: /credit|deposit|^cr\b|paid in|money in/ };
// Turn a statement CSV into charges: [{date, desc, amount}] with amount positive for money spent.
export function statementToTxns(text, currency) {
  const rows = parseCSV(text); let hi = -1, col = {};
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const c = {}; rows[i].forEach((h, k) => { const t = h.trim().toLowerCase(); for (const key in H) if (c[key] == null && H[key].test(t)) { c[key] = k; break; } });
    if (c.date != null && c.desc != null && (c.amount != null || c.debit != null)) { hi = i; col = c; break; }
  }
  if (hi < 0) return { txns: [], error: 'Could not find the date, description and amount columns in this file.' };
  const body = rows.slice(hi + 1);
  let dmy = currency === 'INR';
  for (const r of body) { const m = String(r[col.date] || '').trim().match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.]\d{2,4}/); if (!m) continue; if (+m[1] > 12) { dmy = true; break; } if (+m[2] > 12) { dmy = false; break; } }
  const raw = [];
  for (const r of body) {
    const date = parseDate(r[col.date], dmy), desc = String(r[col.desc] || '').replace(/\s+/g, ' ').trim(); if (!date || !desc) continue;
    if (col.debit != null) { const v = Math.abs(parseAmount(r[col.debit])); if (v > 0) raw.push({ date, desc, amount: v }); continue; }
    const v = parseAmount(r[col.amount]); if (!isNaN(v) && v !== 0) raw.push({ date, desc, v });
  }
  if (col.debit != null) return { txns: raw };
  const negs = raw.filter(t => t.v < 0).length, chargesNeg = negs >= raw.length - negs;
  return { txns: raw.filter(t => chargesNeg ? t.v < 0 : t.v > 0).map(t => ({ date: t.date, desc: t.desc, amount: Math.abs(t.v) })) };
}

// ---------- merchants ----------
export function merchantKey(desc) {
  let s = ' ' + String(desc).toUpperCase() + ' ';
  s = s.replace(/\b(POS|DEBIT CARD|CHECKCARD|CHECK CARD|PURCHASE|RECURRING|AUTOPAY|PAYMENT TO|ONLINE|ACH|WWW|HTTPS?|COM|INC|LLC|LTD|PVT|CARD \d+)\b/g, ' ').replace(/\b(SQ|TST|PP|PAYPAL|IN)\s*\*/g, ' ').replace(/UPI[\/\-]\S*/g, ' ');
  s = s.replace(/[^A-Z&+' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.split(' ').filter(w => w.length > 1).slice(0, 3).join(' ');
}
const pretty = k => k.toLowerCase().replace(/(^|\s)[a-z]/g, c => c.toUpperCase());

// ---------- recurring detection ----------
const WINDOWS = [['weekly', 5, 9], ['monthly', 26, 35], ['quarterly', 84, 97], ['yearly', 350, 381]];
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
// Decide if a merchant's charges repeat on a cycle. Returns { cycle } or null.
export function classify(items, known) {
  if (items.length < 2) return null;
  const tail = items.slice(-8), gaps = []; for (let i = 1; i < tail.length; i++) gaps.push(diffDays(tail[i - 1].date, tail[i].date));
  const m = median(gaps), win = WINDOWS.find(w => m >= w[1] && m <= w[2]); if (!win) return null;
  const inWin = gaps.filter(g => g >= win[1] && g <= win[2]).length / gaps.length; if (inWin < 0.6) return null;
  if (known) return { cycle: win[0] };
  // An unknown merchant only counts when the price barely moves: a subscription has a price, a grocery run does not.
  const amts = tail.map(t => t.amount), mid = median(amts), steady = amts.filter(a => Math.abs(a - mid) <= mid * 0.12).length / amts.length;
  if (steady < 0.75) return null;
  const same = amts.every(a => Math.abs(a - amts[0]) < 0.01);
  if (win[0] === 'yearly') return items.length >= 2 ? { cycle: 'yearly' } : null;
  return (items.length >= 3 || same) ? { cycle: win[0] } : null;
}

// Build subscriptions from keyed charges: [{key, svc, name, date, amount, currency, src, card}]
export function buildSubs(items, today) {
  const groups = new Map();
  for (const it of items) { if (!it.key) continue; let g = groups.get(it.key); if (!g) groups.set(it.key, g = { key: it.key, svc: it.svc, name: it.name, list: [] }); g.list.push(it); }
  const subs = [];
  for (const g of groups.values()) {
    let list = dedupe(g.list.sort((a, b) => a.date < b.date ? -1 : 1)); if (g.svc && !g.svc.loose) list = dropOutliers(list);
    const last = list[list.length - 1];
    if (diffDays(last.date, today) > 420) continue;
    let c = classify(list, !!g.svc && !g.svc.loose), conf = 'sure';
    if (!c) { if (g.svc && !g.svc.loose && diffDays(last.date, today) <= 45) { c = { cycle: 'monthly' }; conf = 'likely'; } else continue; }
    const cyc = CYCLES[c.cycle], span = cyc.days || cyc.months * 30.5, stale = diffDays(last.date, today) > span * 1.6 + 5;
    subs.push({ id: g.key, serviceId: g.svc ? g.svc.id : null, name: g.name, price: last.amount, currency: last.currency, cycle: c.cycle, since: list[0].date, payments: list.map(p => ({ d: p.date, a: p.amount, src: p.src })), nextBill: nextBillAfter(last.date, c.cycle, today), status: stale ? 'cancelled' : 'active', conf, card: last.card || list.map(p => p.card).filter(Boolean).pop() || '', sources: [...new Set(list.map(p => p.srcLabel).filter(Boolean))] });
  }
  return subs;
}
// One charge can show up twice: on the card and in an email, or in an email first without tax and then with it.
// Two entries within 3 days are the same charge when the amounts match, or when one came from email and they are within 30%.
function dedupe(list) {
  const out = [];
  for (const p of list) {
    const q = out[out.length - 1], hi = q && Math.max(q.amount, p.amount), lo = q && Math.min(q.amount, p.amount);
    if (q && diffDays(q.date, p.date) <= 3 && (hi - lo < 0.01 || ((q.src === 'email' || p.src === 'email') && hi <= lo * 1.3))) {
      const takeNew = p.src === 'card' ? q.src !== 'card' : q.src !== 'card' && p.amount > q.amount;   // the card amount is what was paid; otherwise the larger one includes tax
      if (takeNew) out[out.length - 1] = { ...p, srcLabel: q.srcLabel || p.srcLabel };
      continue;
    }
    out.push(p);
  }
  return out;
}
// A known service has one price. A charge far from the usual amount is something else bought from the same company.
function dropOutliers(list) { if (list.length < 3) return list; const med = median(list.slice(-8).map(p => p.amount)), keep = list.filter(p => Math.abs(p.amount - med) <= med * 0.4); return keep.length >= 2 ? keep : list; }

export function txnsToItems(txns, { currency, card }) {
  return txns.map(t => { const svc = findByText(t.desc), mk = merchantKey(t.desc); return { key: svc ? svc.id : (mk ? 'm:' + mk : ''), svc, name: svc ? svc.name : pretty(mk), date: t.date, amount: t.amount, currency, src: 'card', srcLabel: card, card }; });
}

// ---------- email ----------
const USD_RE = /(?:US\$|\$|USD\s?)\s?(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)/, INR_RE = /(?:₹|\bRs\.?|\bINR)\s?(\d{1,7}(?:,\d{2,3})*(?:\.\d{1,2})?)/i;
export function findMoney(text) {
  const u = text.match(USD_RE), r = text.match(INR_RE);
  if (r && (!u || r.index < u.index)) return { amount: parseFloat(r[1].replace(/,/g, '')), currency: 'INR' };
  if (u) return { amount: parseFloat(u[1].replace(/,/g, '')), currency: 'USD' };
  return null;
}
// In a full email body, take the amount that sits next to "total" or "charged", not the first number on the page.
export function findTotal(body) {
  // "Subtotal" and "total savings" are not what was charged. Of the real totals take the largest, because tax is added last.
  let best = null;
  for (const m of String(body).matchAll(/(sub\s?)?(?:grand total|order total|total(?: paid| charged| due| amount)?|amount (?:paid|charged|due|billed)|you paid|you were charged|payment of)( savings| discount| saved)?[^$₹\d]{0,40}((?:US\$|\$|USD\s?|₹|Rs\.?\s?|INR\s?)\s?\d[\d,]*(?:\.\d{1,2})?)/gi)) {
    if (m[1] || m[2]) continue; const v = findMoney(m[3]); if (v && (!best || v.amount > best.amount)) best = v;
  }
  return best;
}
const RX = {
  cancel: /(subscription|membership|plan|account)[^.]{0,40}(cancel+ed|has ended|been cancel)|cancel+ation (is )?(confirm|complete|request)|sorry to see you go|you.ve cancel+ed/i,
  trial: /free trial|trial (ends|is ending|will end|expires|period)/i,
  price: /price (change|increase|update|is changing|will (change|increase))|new price|updating (our|your) (price|plan)/i,
  receipt: /receipt|invoice|payment|charged|billed|renew|thank you for (your )?(order|purchase|subscri)|\border\b|purchase|\btotal\b|subscription|membership|statement/i,
  notice: /shipped|shipping|delivered|out for delivery|arriving|on its way|on the way|tracking|refund|return|review|rate your/i,   // same order again, or money coming back
  strong: /receipt|invoice|payment (?:received|successful|confirm)|charged|billed|thank you for your (?:payment|purchase|order)/i
};
// An offer here means a cheaper price on the subscription itself, not a sale on things the company sells.
const OFFER = {
  deal: /\d{1,2}\s?% off|half price|save (?:\$|₹|rs\.?\s?)\s?\d|\d+ months? (?:for|at|free)|for less|special (?:price|offer)|limited[- ]time (?:offer|price|deal)|\boffer\b|free for \d+ (?:month|week|day)|months? free|discount/i,
  plan: /subscri|member|\bplan\b|premium|\bplus\b|\bpro\b|annual|yearly|monthly|per month|\/mo\b|a month|months?\b|upgrade|renew|rejoin|come back|resubscribe|trial/i,
  shop: /\border|shipp|deliver|\bcart\b|deals? of the day|shop now|\bitems?\b|\bproducts?\b|gift card|\bsale\b/i
};
export const offerLike = text => OFFER.deal.test(text) && OFFER.plan.test(text) && !OFFER.shop.test(text);
// Which card paid, when the email says so: "Visa ending in 4821", "American Express •••• 1005", "card xx1234".
const BRANDS = [[/american express|amex/i, 'Amex'], [/discover/i, 'Discover'], [/master ?card/i, 'Mastercard'], [/visa/i, 'Visa'], [/rupay/i, 'RuPay'], [/diners/i, 'Diners']];
export function cardFrom(text, sender = '') {
  text = String(text || ''); const m = text.match(/(?:ending(?: in| with)?:?\s*|(?:x{2,}|\*{2,}|•{2,}|\.{3,})[\s-]?)(\d{4})\b/i); if (!m) return '';
  const near = text.slice(Math.max(0, m.index - 60), m.index + 12), b = BRANDS.find(x => x[0].test(near)) || BRANDS.find(x => x[0].test(sender));
  const bank = /^[A-Za-z][A-Za-z &]{1,18}$/.test(sender.trim()) && !/alert|notif|reply|service/i.test(sender) ? sender.trim() : '';
  return (b ? b[1] : bank || 'Card') + ' ending ' + m[1];
}
// A starting section for shops that are interchangeable, so groceries from different stores land together. Anything else keeps its own name.
const SECTIONS = [
  ['Groceries', /grocer|supermarket|\bmarket\b|kroger|publix|trader joe|whole foods|aldi\b|safeway|wegmans|sprouts|\bh-?e-?b\b|food lion|winn.?dixie|instacart|patel bro|fresh market|bigbasket|blinkit|zepto|d-?mart|more retail|reliance fresh/i],
  ['Eating out', /doordash|uber ?eats|grubhub|swiggy|zomato|starbucks|mcdonald|chipotle|restaurant|pizza|\bcafe\b|dunkin|subway|taco bell|burger|chick-?fil|panera|kfc|domino|biryani|\bgrill\b|\bdiner\b|bakery/i],
  ['Fuel and rides', /\buber\b|\blyft\b|\bola\b|rapido|shell|chevron|exxon|\bbp\b|sunoco|wawa|racetrac|\bfuel\b|\bgas\b|petrol|parking|sunpass|\btoll\b|e-?zpass|indian ?oil|hpcl|bpcl/i],
  ['Travel', /airline|airways|frontier|delta air|united air|american air|southwest|spirit air|jetblue|indigo|air india|vistara|marriott|hilton|hyatt|airbnb|booking\.com|expedia|makemytrip|irctc|hotel|\bflight/i],
  ['Bills and utilities', /electric|\bfpl\b|comcast|xfinity|at&t|verizon|t-?mobile|airtel|\bjio\b|vodafone|\bwater\b|utility|insurance|geico|progressive|state farm|internet|broadband|\brent\b/i],
  ['Pharmacy and health', /\bcvs\b|walgreens|pharmacy|hospital|clinic|dental|medical|apollo|1mg|pharmeasy|netmeds/i]
];
export const suggestSection = name => { const hit = SECTIONS.find(x => x[1].test(String(name || ''))); return hit ? hit[0] : ''; };

// A bank or card alert for one charge, such as "You made a $16.04 transaction with AMAZON PRIME" or
// "Rs.299 spent on your card ending 1234 at HOTSTAR". Returns { amount, currency, merchant, last4 } or null.
const ALERT = { is: /\b(transaction|purchase|spent|debited|charged|authori[sz]ation|has been used|you paid|paid)\b/i, not: /declin|refund|reversal|credited|payment (?:received|posted|scheduled)|thank you for your payment|autopay (?:is )?scheduled|statement is (?:ready|available)|\bOTP\b|one[- ]time (?:pass|code)/i,
  at: /(?:\b(?:at|with|to|towards)\b|where:|merchant(?: name)?:)\s+(?:VPA \S+\s+)?([A-Za-z0-9][A-Za-z0-9 &*'.\-\/+@]{1,40}?)(?=\s+(?:on|using|via|for|was|has|is|from|ending|when|card|ref|dated|at|in the)\b|[,;:\n]|\.(?:\s|$)|\s{2,}|$)/gi };
export function parseAlert(text) {
  text = String(text || ''); if (!ALERT.is.test(text) || ALERT.not.test(text)) return null;
  const money = findMoney(text); if (!money) return null;
  for (const m of text.matchAll(ALERT.at)) {
    const merchant = m[1].trim(); if (/^(your|the|a|an|my|you|card|account|acct|us|our|this|any)\b/i.test(merchant)) continue;
    if (!findByText(merchant) && merchantKey(merchant).length < 3) continue;
    const c = text.match(/ending(?: in)?:?\s*(\d{4})\b|(?:x{2,}|\*{2,})\s?(\d{4})\b/i);
    return { ...money, merchant, last4: c ? (c[1] || c[2]) : '' };
  }
  return null;
}
export function senderOf(from) { const m = String(from || '').match(/<?([^<>\s@]+)@([^<>\s]+)>?\s*$/); const name = String(from || '').replace(/<.*$/, '').replace(/"/g, '').trim(); return { domain: m ? m[2].toLowerCase() : '', name }; }
const rootDomain = d => d.split('.').slice(-2).join('.');

// messages: [{from, subject, snippet, date (ISO day), account}] -> { items, events, offers }
export function readEmails(messages) {
  const items = [], events = [], offers = [];
  for (const m of messages) {
    const { domain, name } = senderOf(m.from), text = (m.subject || '') + ' . ' + (m.snippet || '');
    const known = findForEmail(domain, text);
    // Not from a subscription service: it may be the bank telling us about a charge. That is the real card amount, so it counts as card data.
    const alert = known ? null : parseAlert(text);
    if (alert) { const sv = findByText(alert.merchant), mk = merchantKey(alert.merchant), card = cardFrom(text, name) || name || rootDomain(domain);
      items.push({ key: sv ? sv.id : 'm:' + mk, svc: sv, name: sv ? sv.name : pretty(mk), date: m.date, amount: alert.amount, currency: alert.currency, src: 'card', srcLabel: card, card }); continue; }
    const svc = known || findByName(m.subject) || findByText(m.subject);
    const key = svc ? svc.id : (domain ? 'e:' + rootDomain(domain) : ''); if (!key) continue;
    const label = svc ? svc.name : (name || rootDomain(domain));
    if (RX.cancel.test(text)) { events.push({ type: 'cancel', key, date: m.date }); continue; }
    if (RX.price.test(text)) events.push({ type: 'price', key, date: m.date, text: m.subject });
    const isOffer = !RX.strong.test(m.subject || '') && offerLike(text);
    const money = findTotal(text) || (m.body && !isOffer ? findTotal(m.body) : null) || findMoney(text), isReceipt = money && RX.receipt.test(text) && !isOffer && !((!svc || svc.loose) && RX.notice.test(m.subject || ''));
    if (RX.trial.test(text) && !isReceipt) events.push({ type: 'trial', key, date: m.date, name: label, svc, money });
    if (isReceipt) items.push({ key, svc, name: label, date: m.date, amount: money.amount, currency: money.currency, src: 'email', srcLabel: m.account, card: cardFrom(text + ' ' + (m.body || '')) });
    else if (isOffer && svc && !svc.loose) offers.push({ id: key + ':' + m.date, key, serviceId: svc.id, name: label, title: m.subject, text: m.snippet || '', date: m.date });
  }
  return { items, events, offers };
}

// ---------- merge ----------
// Fold newly found subscriptions into the saved ones, keeping the user's own edits and decisions.
export function mergeSubs(saved, found, today) {
  const out = saved.map(s => ({ ...s, payments: [...(s.payments || [])] })), byId = new Map(out.map(s => [s.id, s]));
  for (const f of found) {
    const s = byId.get(f.id);
    if (!s) { out.push(f); byId.set(f.id, f); continue; }
    let all = dedupe([...s.payments, ...f.payments].map(p => ({ date: p.d, amount: p.a, src: p.src })).sort((a, b) => a.date < b.date ? -1 : 1));
    const sv = service(s.serviceId); if (sv && !sv.loose) all = dropOutliers(all);
    s.payments = all.map(p => ({ d: p.date, a: p.amount, src: p.src }));
    s.sources = [...new Set([...(s.sources || []), ...(f.sources || [])])];
    if (!s.card && f.card) s.card = f.card;
    const last = all[all.length - 1];
    if (last) { s.since = all[0].date < (s.since || '9999') ? all[0].date : s.since; if (s.cancelDate && last.date > s.cancelDate) { s.chargedAfterCancel = last.date; s.status = 'active'; delete s.cancelDate; } }
    if (!s.locked && last) { s.price = last.amount; s.cycle = f.cycle; s.nextBill = nextBillAfter(last.date, s.cycle, today); if (s.status === 'trial' && last.amount > 0) s.status = 'active'; if (s.status === 'cancelled' && f.status === 'active' && !s.userCancelled) s.status = 'active'; }
  }
  return out;
}

export function applyEvents(subs, events, today) {
  const byId = new Map(subs.map(s => [s.id, s]));
  for (const e of [...events].sort((a, b) => a.date < b.date ? -1 : 1)) {
    let s = byId.get(e.key);
    if (e.type === 'trial' && !s && diffDays(e.date, today) <= 35) { s = { id: e.key, serviceId: e.svc ? e.svc.id : null, name: e.name, price: e.money ? e.money.amount : 0, currency: e.money ? e.money.currency : 'USD', cycle: 'monthly', since: e.date, payments: [], nextBill: nextBillAfter(e.date, 'monthly', today), status: 'trial', conf: 'likely', card: '', sources: [] }; subs.push(s); byId.set(s.id, s); continue; }
    if (!s) continue;
    const lastPay = s.payments.length ? s.payments[s.payments.length - 1].d : '';
    if (e.type === 'cancel' && e.date >= lastPay && s.status !== 'cancelled') { s.status = 'cancel_pending'; s.cancelDate = e.date; }
    if (e.type === 'price') s.priceNotice = { date: e.date, text: e.text };
  }
  return subs;
}

// Keep dates and statuses current: roll next bill forward, confirm cancellations once a bill date passes unpaid.
// lastData is the day card or email data was last read: a cancellation is only confirmed by data from after the bill date.
export function refresh(subs, today, lastData = today) {
  for (const s of subs) {
    if (s.status === 'cancel_pending' && s.nextBill && diffDays(s.nextBill, lastData) > 5) { const paidAfter = (s.payments || []).some(p => p.d > s.cancelDate); s.status = paidAfter ? 'active' : 'cancelled'; if (!paidAfter) s.confirmedCancelled = today; }
    if (s.status === 'trial' && s.nextBill && s.nextBill < today) { s.status = 'active'; s.conf = 'likely'; }
    if (s.status !== 'cancelled' && s.status !== 'cancel_pending' && s.nextBill && s.nextBill < today) s.nextBill = nextBillAfter(s.nextBill, s.cycle, today);
  }
  return subs;
}

export function priceChange(s) {
  const p = s.payments || []; if (p.length < 2) return null; const cur = p[p.length - 1].a;
  for (let i = p.length - 2; i >= 0; i--) if (Math.abs(p[i].a - cur) > 0.005) return { from: p[i].a, to: cur, date: p[i + 1].d };
  return null;
}
export const paidTotal = s => (s.payments || []).reduce((t, p) => t + p.a, 0);

// ---------- calendar reminders ----------
// A web app cannot schedule its own alerts for later, so the bill dates go into the phone's calendar: one repeating event per
// subscription, with an alert at 9 in the morning the day before and again on the day.
const icsText = t => String(t).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
export function billsIcs(subs, toUsd = null, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''), day = s => s.replace(/-/g, '');
  const amt = s => (s.currency === 'INR' ? '₹' + s.price.toLocaleString('en-IN') : '$' + s.price.toFixed(2));
  const rule = s => { const d = +s.nextBill.slice(8), last = d > 28 ? ';BYMONTHDAY=28,29,30,31;BYSETPOS=-1' : '';
    return { weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY' + last, quarterly: 'FREQ=MONTHLY;INTERVAL=3' + last, yearly: 'FREQ=YEARLY' }[s.cycle]; };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Duewise//Bills//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Duewise bills'];
  for (const s of subs) {
    if ((s.status !== 'active' && s.status !== 'trial') || !s.nextBill) continue;
    const what = s.name + (s.status === 'trial' ? ' trial ends, first charge ' : ' bill ') + amt(s);
    lines.push('BEGIN:VEVENT', 'UID:' + encodeURIComponent(s.id) + '@duewise', 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + day(s.nextBill), 'DTEND;VALUE=DATE:' + day(addDays(s.nextBill, 1)), 'RRULE:' + rule(s),
      'SUMMARY:' + icsText(what), 'DESCRIPTION:' + icsText('From Duewise.' + (s.card ? ' Paid with ' + s.card + '.' : '')), 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText(s.name + ' bills tomorrow: ' + amt(s)), 'TRIGGER:-PT15H', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText(s.name + ' bills today: ' + amt(s)), 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
