// Duewise: screens and actions. Data lives in store.js, detection in detect.js.
import { CATALOG, service, findByName, logoUrl } from './catalog.js';
import * as D from './detect.js';
import * as S from './store.js';
import * as L from './lock.js';
import * as G from './gmail.js';
import * as Y from './sync.js';
import { GOOGLE_CLIENT_ID } from './config.js';

const RELAY = G.relayIfFramed();   // true when this copy only exists to pass Google's answer to the real page
const root = document.getElementById('app');
const toastEl = Object.assign(document.createElement('div'), { id: 'toast' }); toastEl.setAttribute('role', 'status');
const busyEl = Object.assign(document.createElement('div'), { id: 'busy', hidden: true, innerHTML: '<span class="spinner"></span><span></span>' });
document.body.append(toastEl, busyEl);

const wideQ = matchMedia('(min-width: 960px)');
const ui = { locked: false, pinMode: false, err: '', sheet: null, sel: '', openCard: null, month: 0, smonth: 0, sview: 'card', openSection: '', openCardSp: '', openShop: '', menu: false, bio: false, creating: false };
let pendingAuth = null, driveToken = null, syncTimer = 0, toastTimer = 0, lastTotal = null, hiddenAt = 0;
const logoOK = new Set(), logoBad = new Set();
// Inside another page's frame (a preview), Google sign-in and file downloads are blocked by the browser.
const framed = (() => { try { return window.top !== window; } catch (e) { return true; } })(), FRAMED = 'This only works when the app is opened at its own address, not inside a preview.';
// On iPhone and iPad, Safari and the Home Screen icon keep separate storage, so an account made in one is not in the other.
// Face ID is only used when the app runs from its Home Screen (or installed) icon, never in a browser tab.
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
ui.bio = installed && !!window.PublicKeyCredential;
const iosTab = (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) && navigator.standalone !== true && !framed;
const IOS_HINT = iosTab ? `<div class="box warn" style="margin-bottom:14px"><b class="hd">Add it to your Home Screen first</b><span>Tap Share, then Add to Home Screen, and create your account from the Duewise icon. Safari and the icon do not share data, so an account made here will not show up there.</span></div>` : '';

// ---------- small helpers ----------
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const st = () => S.state, t0 = () => S.today(), cid = () => GOOGLE_CLIENT_ID || st().settings.clientId;
const usd = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr = n => '₹' + n.toLocaleString('en-IN', Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n, c) => c === 'INR' ? inr(n) : usd(n);
const dt = (s, opt) => D.fromIso(s).toLocaleDateString('en-US', opt);
const dShort = s => dt(s, { month: 'short', day: 'numeric' });
const dLong = s => dt(s, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const CUR = { USD: 'US dollars', INR: 'Indian rupees' }, CYCLE = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Every 3 months', yearly: 'Yearly' };
const ICON = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', offers: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  upcoming: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', accounts: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>',
  settings: '<path d="M4 6h8M20 6h-2M4 12h2M12 12h8M4 18h10M20 18h0"/><circle cx="15" cy="6" r="2.4"/><circle cx="9" cy="12" r="2.4"/><circle cx="17" cy="18" r="2.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', theme: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.5v2.5"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  spending: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>', pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>'
};
const svg = (k, size = 22, sw = 2) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

function toast(msg) { toastEl.textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.textContent = ''; }, 5200); }
function busy(msg) { busyEl.hidden = !msg; busyEl.lastChild.textContent = msg || ''; }
function route() { const [name, ...rest] = location.hash.replace(/^#\/?/, '').split('/'); let arg = ''; try { arg = decodeURIComponent(rest.join('/')); } catch (e) {} return { name: name || 'home', arg }; }
const go = h => { if (location.hash === h) render(); else location.hash = h; };

// Logo tile: the first letter, with the service's own icon loaded over it when it is reachable.
function tile(s, cls = '') {
  const svc = service(s.serviceId), id = s.id || '', dom = svc ? svc.domain : (id.startsWith('e:') ? id.slice(2) : '');
  const img = dom && !logoBad.has(dom) ? `<img src="${esc(logoUrl(dom))}" data-dom="${esc(dom)}" alt="" referrerpolicy="no-referrer">` : '';
  return `<span class="tile ${cls}${dom && logoOK.has(dom) ? ' has' : ''}" aria-hidden="true"><b>${esc((s.name || '?').trim().charAt(0).toUpperCase())}</b>${img}</span>`;
}
document.addEventListener('load', e => { const i = e.target; if (i.tagName !== 'IMG' || !i.dataset.dom) return; if (i.naturalWidth >= 32) { logoOK.add(i.dataset.dom); i.parentNode.classList.add('has'); } else { logoBad.add(i.dataset.dom); i.remove(); } }, true);
document.addEventListener('error', e => { const i = e.target; if (i.tagName === 'IMG' && i.dataset && i.dataset.dom) { logoBad.add(i.dataset.dom); i.remove(); } }, true);

// What a subscription's row says: when it bills, how urgent that is, and the price line.
function info(s) {
  const days = s.nextBill ? D.diffDays(t0(), s.nextBill) : null, offer = S.offerFor(s), per = D.CYCLES[s.cycle];
  let due, tone = '';
  if (s.status === 'cancelled') due = 'Cancelled';
  else if (s.status === 'cancel_pending') due = 'Cancelled, waiting for bank';
  else if (s.status === 'trial') { due = days <= 0 ? 'Trial ends today' : days === 1 ? 'Trial ends tomorrow' : 'Trial ends in ' + days + ' days'; tone = days <= 0 ? 'today' : days <= 2 ? 'soon' : ''; }
  else if (days === 0) { due = 'Bills today'; tone = 'today'; }
  else if (days === 1) { due = 'Bills tomorrow'; tone = 'soon'; }
  else if (days === 2) { due = 'Due in 2 days'; tone = 'soon'; }
  else if (days != null && days <= 21) due = 'Due in ' + days + ' days';
  else due = s.nextBill ? 'Next bill ' + dShort(s.nextBill) : 'No bill date';
  let cur = s.currency + ' / ' + per.label + (s.status === 'trial' ? ' after trial' : '');
  const monthly = s.price * per.perMonth;
  if (s.currency === 'INR') cur += ' · ≈ ' + usd(S.toUsd(monthly, 'INR')) + (s.cycle === 'monthly' ? '' : ' a month');
  else if (s.cycle !== 'monthly') cur += ' · ' + usd(monthly) + ' a month';
  return { days, due, tone, offer, cur };
}

const MENU = `<button class="icon-btn menu" data-act="menu" aria-label="Menu">${svg('menu')}</button>`;

// ---------- gauge ----------
function limitLook() {
  const T = S.totals(), limit = st().settings.limit, pct = limit > 0 ? T.all / limit : 0, Lt = st().settings.theme === 'light';
  const base = Lt ? [11, 11, 13] : [255, 255, 255], amber = Lt ? [138, 90, 0] : [255, 178, 63], red = Lt ? [198, 40, 40] : [255, 90, 95], green = Lt ? [15, 123, 79] : [52, 211, 153];
  const mix = (a, b, f) => a.map((v, n) => Math.round(v + (b[n] - v) * f));
  const w = Math.max(0, Math.min(1, (pct - 0.7) / 0.3));
  const ring = pct > 1 ? red : (w <= 0.5 ? mix(base, amber, w * 2) : mix(amber, red, w * 2 - 1));
  const num = !limit || pct < 0.7 ? green : ring;
  const text = !limit ? 'Set a monthly limit' : pct > 1 ? 'Over your $' + limit + ' limit by ' + usd(T.all - limit) : Math.round(pct * 100) + '% of your $' + limit + ' limit';
  return { T, limit, pct, Lt, ring, num, text };
}
function gauge() {
  const { T, pct, Lt, ring, num, text } = limitLook();
  const rgb = c => 'rgb(' + c.join(',') + ')', rgba = (c, a) => 'rgba(' + c.join(',') + ',' + a + ')';
  const deg = Math.round(Math.min(pct, 1) * 270), ang = (225 + deg) * Math.PI / 180;
  const tipX = Math.round(110 + 103 * Math.sin(ang) - 7.5), tipY = Math.round(110 - 103 * Math.cos(ang) - 7.5), glow = rgba(ring, Lt ? 0.35 : 0.6);
  const approx = T.nInr ? '≈ ' : '';
  return `<div class="gauge"><div class="gauge-in" role="img" aria-label="All subscriptions together cost ${approx ? 'about ' : ''}${usd(T.all)} a month">
<div class="ring-out"></div><div class="halo"></div>
<div class="arc" style="background:conic-gradient(from 225deg,transparent,${rgb(ring)} ${deg}deg,transparent ${deg}deg);filter:blur(13px);opacity:.7"></div>
<div class="arc" style="background:conic-gradient(from 225deg,var(--track) 0 270deg,transparent 270deg)"></div>
<div class="arc" style="background:conic-gradient(from 225deg,${rgba(ring, 0.16)},${rgb(ring)} ${deg}deg,transparent ${deg}deg)"></div>
${T.all > 0 ? `<div class="tip" style="left:${tipX}px;top:${tipY}px;background:${rgb(ring)};box-shadow:0 0 10px 2px ${glow},0 0 24px 6px ${glow}"></div>` : ''}
<div class="ring-in"></div>
<div class="gauge-mid"><span class="lt"><i class="live"></i>Live total</span>
<h1 style="color:${rgb(num)};text-shadow:0 0 22px ${rgba(num, 0.4)}" data-total="${T.all.toFixed(2)}" data-pre="${approx}">${approx}${usd(T.all)}</h1>
<small>a month · ${plural(T.count, 'subscription')}</small></div></div>
<a class="limit-tag" href="#/settings" style="color:${rgb(num)}">${esc(text)}</a></div>`;
}

// ---------- home ----------
function row(s, selId) {
  const i = info(s), cls = ['row', i.tone === 'today' ? 'today' : i.offer ? 'offer' : '', s.id === selId ? 'sel' : '', s.status === 'cancelled' ? 'off' : ''].join(' ');
  return `<a class="${cls}" href="#/sub/${encodeURIComponent(s.id)}"><span class="row-main">${tile(s)}<span class="row-name"><b>${esc(s.name)}</b><span class="due ${i.tone}">${esc(i.due)}</span></span>
<span class="row-price"><b class="${i.tone}">${money(s.price, s.currency)}</b><span>${esc(i.cur)}</span></span></span>
${i.offer ? `<span class="row-offer"><i class="dot live"></i>New offer · ${esc(i.offer.title)}</span>` : ''}</a>`;
}
function starters() {
  return `<button class="choice" data-act="scan"><span class="ic">${svg('mail')}</span><span>Scan Gmail for receipts<small>Read-only. Finds subscriptions, trials, cancellations and offers.</small></span></button>
<button class="choice" data-act="sheet" data-sheet="import"><span class="ic">${svg('file')}</span><span>Import a card or bank statement<small>A CSV file from your bank. Catches what email misses.</small></span></button>
<button class="choice" data-act="sheet" data-sheet="sub"><span class="ic">${svg('pen')}</span><span>Add one by hand<small>Name, price and next bill date.</small></span></button>`;
}
function home(selId) {
  const T = S.totals(), rank = s => s.status === 'cancelled' ? 3 : s.status === 'cancel_pending' ? 2 : 0;
  const subs = [...st().subs].sort((a, b) => (rank(a) - rank(b)) || ((a.nextBill || '9') < (b.nextBill || '9') ? -1 : 1));
  const dueNow = subs.filter(s => s.status === 'active' && s.nextBill === t0());
  return `<div class="screen"><div class="top">
<div class="bar"><span class="bar" style="gap:2px">${MENU}<span class="title">Duewise</span></span>
<button class="icon-btn dim" data-act="theme" aria-label="${st().settings.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}">${svg('theme')}</button></div>
${gauge()}
<div class="two"><div class="cur"><span class="sym" aria-hidden="true">$</span><div><span>US dollars (${T.nUsd})</span><b>${usd(T.usd)}</b></div></div>
<div class="cur"><span class="sym" aria-hidden="true">₹</span><div><span>Indian rupees (${T.nInr})</span><b>${inr(Math.round(T.inr * 100) / 100)} ${T.nInr ? `<small>≈ ${usd(S.toUsd(T.inr, 'INR'))}</small>` : ''}</b></div></div></div></div>
${S.hasSample() ? `<div class="notice"><span>This is sample data so you can see how it looks.</span><button data-act="sampleClear">Clear it</button></div>` : ''}
${st().profile.google && st().updatedAt > st().syncedAt ? `<div class="notice"><span>Changes on this device are not in your Google Drive yet.</span><button data-act="google">Sync now</button></div>` : ''}
${S.activeOffers().length ? `<a class="notice" href="#/offers"><span><i class="dot live" style="margin-right:8px"></i><b class="good">${plural(S.activeOffers().length, 'subscription offer')}</b> found in your mail</span><b>View</b></a>` : ''}
${dueNow.length ? `<div class="notice"><span><b class="today">${plural(dueNow.length, 'bill')} today:</b> ${esc(dueNow.map(s => s.name).join(', '))}</span></div>` : ''}
${subs.length ? `<div class="list-head"><b>Your subscriptions</b><span>by next bill</span></div><div class="rows">${subs.map(s => row(s, selId)).join('')}</div>`
    : `<div class="empty"><b style="font-size:17px">Nothing here yet</b><span class="muted">Pick how you want to find your subscriptions. You can use all three.</span>${starters()}<button class="link" data-act="sample">Or look around with sample data first</button></div>`}
</div>`;
}

// ---------- one subscription ----------
function detail(s) {
  const svc = service(s.serviceId), rgb = svc ? svc.rgb : '140,140,150', i = info(s), per = D.CYCLES[s.cycle], len = per.days || Math.round(per.months * 30.44);
  const prog = i.days == null ? 0 : Math.max(4, Math.min(100, Math.round((1 - i.days / len) * 100)));
  const pays = s.payments || [], paid = D.paidTotal(s), pc = D.priceChange(s), year = s.price * per.perMonth * 12, months = D.diffDays(s.since || t0(), t0()) / 30.44;
  const status = { active: s.conf === 'likely' ? 'Seen once' : 'Active', trial: 'Free trial', cancel_pending: 'Waiting for bank', cancelled: 'Cancelled' }[s.status];
  const sinceTxt = s.since ? dt(s.since, { month: 'short', year: 'numeric' }) + ' · ' + (months < 1 ? 'new' : months < 24 ? plural(Math.round(months), 'month') : (months / 12).toFixed(1) + ' years') : 'Not known';
  const approx = n => s.currency === 'INR' ? ` <small class="muted">≈ ${usd(S.toUsd(n, 'INR'))}</small>` : '';
  const id = esc(s.id), nm = esc(s.name), site = svc ? svc.manage : 'https://www.google.com/search?q=' + encodeURIComponent('cancel ' + s.name + ' subscription');
  let boxes = '';
  if (s.chargedAfterCancel) boxes += `<div class="box warn"><b class="hd">Charged after you cancelled</b><span>A charge showed up on ${dShort(s.chargedAfterCancel)}. Check ${nm}, the cancellation may not have gone through.</span></div>`;
  if (s.status === 'cancel_pending') boxes += `<div class="box warn"><b class="hd">Cancelled, waiting for bank</b><span>Next bill would be ${s.nextBill ? dShort(s.nextBill) : 'soon'}. Scan Gmail or import a statement after that day. If no charge shows up, it is marked cancelled.</span></div>`;
  if (s.conf === 'likely' && s.status === 'active') boxes += `<div class="box"><span>Seen once so far, so the cycle is a guess. It firms up after the next bill.</span></div>`;
  if (i.offer && s.status !== 'cancelled') boxes += `<div class="box offer"><b class="hd"><i class="dot live"></i>New offer found · ${dShort(i.offer.date)}</b><span><b>${esc(i.offer.title)}</b>${i.offer.text ? '<br>' + esc(i.offer.text) : ''}</span></div>`;
  if (s.priceNotice) boxes += `<div class="box warn"><b class="hd">Price notice · ${dShort(s.priceNotice.date)}</b><span>${esc(s.priceNotice.text)}</span></div>`;
  const acts = s.status === 'cancelled' ? `<button class="btn ghost danger" data-act="askRemove" data-id="${id}">Remove</button><button class="btn big" data-act="reactivate" data-id="${id}">It is active again</button>`
    : s.status === 'cancel_pending' ? `<button class="btn ghost" data-act="reactivate" data-id="${id}">I did not cancel</button><a class="btn big" href="${esc(site)}" target="_blank" rel="noopener noreferrer">Open ${nm}</a>`
      : `<button class="btn ghost" data-act="keep" data-id="${id}">Keep it</button><button class="btn big" data-act="sheet" data-sheet="cancel" data-id="${id}">${svc ? 'Cancel in ' + nm + ' app' : 'Cancel ' + nm}</button>`;
  return `<div class="detail" style="--b:${rgb}">
<div class="bar"><a class="back" href="#/">&larr; All subscriptions</a><span class="bar"><span class="pill">${status}</span><button class="icon-btn" data-act="sheet" data-sheet="sub" data-id="${id}" aria-label="Edit ${nm}">${svg('pen', 20)}</button></span></div>
<div class="hero">${tile(s, 'big')}<div class="hero-t"><h1>${nm}</h1>
<span class="price">${money(s.price, s.currency)} <small>/ ${per.label} · ${CUR[s.currency]}${s.currency === 'INR' ? ' · ≈ ' + usd(S.toUsd(s.price, 'INR')) : ''}</small></span>
<div class="duebar"><span class="${i.tone}">${esc(i.due)}</span>${s.status === 'active' || s.status === 'trial' ? `<span class="tr"><i style="width:${prog}%"></i></span>` : ''}</div></div></div>
${boxes}
<div class="two"><div class="stat"><span>Paid so far</span><b>${money(paid, s.currency)}</b><small>${pays.length ? plural(pays.length, 'payment') + ' seen' : 'no payments seen yet'}</small></div>
<div class="stat"><span>Next 12 months</span><b>${money(year, s.currency)}${approx(year)}</b><small>if you keep it</small></div></div>
<div class="kv">
<div><span class="k">Payment cycle</span><span class="v">${CYCLE[s.cycle]}</span></div>
<div><span class="k">${s.status === 'trial' ? 'First charge' : 'Next payment'}</span><span class="v">${s.nextBill && s.status !== 'cancelled' ? dLong(s.nextBill) : 'None'}</span></div>
<div><span class="k">Subscribed since</span><span class="v">${sinceTxt}</span></div>
<div><span class="k">Paid with</span><span class="v">${esc(s.card || 'Not set')}</span></div>
<div><span class="k">Price changes</span><span class="v ${pc && pc.to > pc.from ? 'soon' : ''}">${pc ? (pc.to > pc.from ? 'Up ' : 'Down ') + money(Math.abs(pc.to - pc.from), s.currency) + ' in ' + dt(pc.date, { month: 'long' }) : 'None seen'}</span></div>
<div><span class="k">Found in</span><span class="v">${esc((s.sources || []).join(' + ') || 'Added by hand')}</span></div>
${pays.slice(-4).reverse().map((p, k) => `<div><span class="k">${k ? 'Before that' : 'Last payment'} · ${dShort(p.d)}</span><span class="v">${money(p.a, s.currency)}</span></div>`).join('')}
</div>
<div class="actions">${acts}</div></div>`;
}

// ---------- offers ----------
function offers() {
  const list = S.activeOffers();
  return `<div class="screen"><div class="plain-top"><div class="bar" style="justify-content:flex-start;gap:2px">${MENU}<h1 class="h1">Offers</h1></div><p class="sub">Deals these services emailed you in the last 30 days. Scan Gmail to refresh the list.</p></div><div class="pad">
${list.length ? list.map(o => { const svc = service(o.serviceId), sub = st().subs.find(s => s.serviceId === o.serviceId); return `<div class="box offer">
<div class="row-main">${tile(o)}<span class="row-name"><b>${esc(o.name)}</b><span class="due">${dShort(o.date)}${sub ? ' · you pay ' + money(sub.price, sub.currency) + ' / ' + D.CYCLES[sub.cycle].label : ''}</span></span></div>
<b style="font-size:15px">${esc(o.title)}</b>${o.text ? `<span>${esc(o.text)}</span>` : ''}
<div class="bar" style="justify-content:flex-start;margin-top:6px">${svc ? `<a class="btn small" href="${esc(svc.manage)}" target="_blank" rel="noopener noreferrer">Open ${esc(svc.name)}</a>` : ''}<button class="btn ghost small" data-act="dismissOffer" data-id="${esc(o.id)}">Dismiss</button></div></div>`; }).join('')
    : `<div class="empty"><b>No offers right now</b><span class="muted">When a service you use emails a discount or a cheaper plan, it shows here and on that subscription's row.</span><button class="btn small" data-act="scan">Scan Gmail</button></div>`}
</div></div>`;
}

// ---------- spending ----------
function spendingScreen() {
  const t = t0(), base = D.addMonths(t.slice(0, 8) + '01', ui.smonth), dim = new Date(+base.slice(0, 4), +base.slice(5, 7), 0).getDate(), end = base.slice(0, 8) + String(dim).padStart(2, '0');
  const sp = S.spending(base, end), amt = g => g.inr && !g.usd ? inr(Math.round(g.inr * 100) / 100) : (g.inr ? '≈ ' : '') + usd(g.total), bar = (g, top) => `<span class="spbar"><i style="width:${top ? Math.max(3, Math.round(g.total / top * 100)) : 0}%"></i></span>`;
  const buy = p => `<button class="buy" data-act="sheet" data-sheet="merchant" data-id="${esc(p.key)}"><span>${dShort(p.date)} · ${esc(p.name)}<small>${esc(p.card || p.srcLabel || '')}</small></span><b>${money(p.amount, p.currency)}</b></button>`;
  let list = '';
  if (ui.sview === 'shop') { const top = sp.groups.length ? sp.groups[0].total : 0;
    list = sp.groups.map(g => { const open = ui.openSection === g.name, first = g.items[0];
      return `<div class="acct"><button class="acct-h" data-act="section" data-id="${esc(g.name)}" aria-expanded="${open}">${tile({ serviceId: first.serviceId, name: g.name, id: g.keys.length === 1 ? first.key : '' })}
<span class="n"><b>${esc(g.name)}</b><span>${plural(g.n, 'purchase')}${g.inr && !g.usd ? ' · ≈ ' + usd(g.total) : ''}</span>${bar(g, top)}</span><span class="t"><b>${amt(g)}</b><span>${open ? '▴' : '▾'}</span></span></button>
${open ? `<div class="acct-b">${g.items.map(buy).join('')}<div class="bar" style="justify-content:flex-start;padding-top:8px"><button class="btn ghost small" data-act="sheet" data-sheet="section" data-id="${esc(g.name)}">Rename this section</button></div></div>` : ''}</div>`; }).join('');
  } else { const top = sp.cards.length ? sp.cards[0].total : 0;
    list = sp.cards.map(c => { const open = ui.openCardSp === c.id, stop = c.shops.length ? c.shops[0].total : 0;
      return `<div class="acct"><button class="acct-h" data-act="spcard" data-id="${esc(c.id)}" aria-expanded="${open}"><span class="ic">${svg('accounts')}</span>
<span class="n"><b>${esc(c.name)}</b><span>${plural(c.n, 'purchase')} at ${plural(c.shops.length, 'place')}${c.inr && !c.usd ? ' · ≈ ' + usd(c.total) : ''}</span>${bar(c, top)}</span><span class="t"><b>${amt(c)}</b><span>${open ? '▴' : '▾'}</span></span></button>
${open ? `<div class="acct-b">${c.shops.map(sh => { const so = ui.openShop === c.id + '|' + sh.name; return `<button class="buy shop" data-act="spshop" data-id="${esc(c.id + '|' + sh.name)}" aria-expanded="${so}"><span><b>${esc(sh.name)}</b><small>${plural(sh.n, 'purchase')} ${so ? '▴' : '▾'}</small>${bar(sh, stop)}</span><b>${amt(sh)}</b></button>${so ? `<div class="buys">${sh.items.map(buy).join('')}</div>` : ''}`; }).join('')}</div>` : ''}</div>`; }).join('');
  }
  const seg = (k, label) => `<button class="${ui.sview === k ? 'on' : ''}" data-act="sview" data-id="${k}" aria-pressed="${ui.sview === k}">${label}</button>`;
  return `<div class="screen"><div class="top"><div class="bar"><span class="bar" style="gap:2px">${MENU}<div><span class="sub">Spending</span><h1 class="h1">${dt(base, { month: 'long' })}${base.slice(0, 4) !== t.slice(0, 4) ? ' ' + base.slice(0, 4) : ''}</h1></div></span>
<div class="bar" style="gap:6px"><button class="round" data-act="smonth" data-d="-1" aria-label="Previous month" ${ui.smonth <= -12 ? 'disabled' : ''}>&lsaquo;</button><button class="round" data-act="smonth" data-d="1" aria-label="Next month" ${ui.smonth >= 0 ? 'disabled' : ''}>&rsaquo;</button></div></div>
<div class="two"><div class="stat"><span>Purchases in dollars</span><b>${usd(sp.usd)}</b></div><div class="stat"><span>Purchases in rupees</span><b>${inr(Math.round(sp.inr * 100) / 100)}</b>${sp.inr ? `<small>≈ ${usd(S.toUsd(sp.inr, 'INR'))}</small>` : ''}</div></div>
<div class="seg" role="group" aria-label="Group purchases by">${seg('card', 'By card')}${seg('shop', 'By shop')}</div>
<p class="sub">Subscriptions in the same month: ${usd(sp.subUsd)}${sp.subInr ? ' and ' + inr(Math.round(sp.subInr * 100) / 100) : ''}. They are not counted above.</p></div>
<div class="pad">${list || `<div class="empty"><b>No purchases found for this month</b><span class="muted">Purchases come from receipts and card alerts in your Gmail, and from statements you import. Subscriptions are kept on the home screen, not here.</span><button class="btn small" data-act="scan">Scan Gmail</button></div>`}
${list ? `<p class="sub">${ui.sview === 'shop' ? 'Biggest first. Tap a section to see its purchases. Tap a purchase to move that shop to another section. It stays there for future purchases.' : 'Biggest first. Tap a card to see where the money went, then a place to see each purchase. A card shows here when a receipt or a bank alert names it.'}</p>` : ''}</div></div>`;
}

// ---------- upcoming bills ----------
function upcomingScreen() {
  const t = t0(), base = D.addMonths(t.slice(0, 8) + '01', ui.month), dim = new Date(+base.slice(0, 4), +base.slice(5, 7), 0).getDate();
  const start = ui.month ? base : t, end = base.slice(0, 8) + String(dim).padStart(2, '0');
  const bills = S.upcoming(D.diffDays(t, end)).filter(b => b.date >= start);
  let du = 0, di = 0; bills.forEach(b => { if (b.sub.currency === 'INR') di += b.sub.price; else du += b.sub.price; });
  const x = d => ((+d.slice(8) - 0.5) / dim * 100).toFixed(1), nowX = x(t);
  const group = b => ui.month ? '' : b.days === 0 ? 'Today' : b.days <= 7 ? 'This week' : b.days <= 14 ? 'Next week' : 'Later this month';
  let last = null;
  const rows = bills.map(b => { const g = group(b), s = b.sub, tone = b.days === 0 ? 'today' : b.days <= 2 ? 'soon' : '';
    const note = s.status === 'trial' ? 'Trial ends, first charge' : b.days === 0 ? 'Bills today' : CYCLE[s.cycle] + (s.currency === 'INR' ? ' · ≈ ' + usd(S.toUsd(s.price, 'INR')) : '');
    const head = g && g !== last ? `<span class="label">${g}</span>` : ''; last = g;
    return `${head}<a class="bill" href="#/sub/${encodeURIComponent(s.id)}"><span class="d"><b>${+b.date.slice(8)}</b><small>${dt(b.date, { weekday: 'short' })}</small></span><span class="n"><b>${esc(s.name)}</b><span class="${tone}">${esc(note)}</span></span><span class="a ${tone}">${money(s.price, s.currency)}</span></a>`; }).join('');
  return `<div class="screen"><div class="top"><div class="bar"><span class="bar" style="gap:2px">${MENU}<div><span class="sub">Upcoming bills</span><h1 class="h1">${dt(base, { month: 'long' })}${ui.month && base.slice(0, 4) !== t.slice(0, 4) ? ' ' + base.slice(0, 4) : ''}</h1></div></span>
<div class="bar" style="gap:6px"><button class="round" data-act="month" data-d="-1" aria-label="Previous month" ${ui.month ? '' : 'disabled'}>&lsaquo;</button><button class="round" data-act="month" data-d="1" aria-label="Next month" ${ui.month >= 11 ? 'disabled' : ''}>&rsaquo;</button></div></div>
<div class="two"><div class="stat"><span>${ui.month ? 'To pay' : 'Still to pay'} in dollars</span><b>${usd(du)}</b></div><div class="stat"><span>${ui.month ? 'To pay' : 'Still to pay'} in rupees</span><b>${inr(di)}</b></div></div>
<div><div class="track" role="img" aria-label="${plural(bills.length, 'bill')} ${ui.month ? 'in this month' : 'still ahead this month'}"><span class="ln"></span>${ui.month ? '' : `<span class="dn" style="width:${nowX}%"></span>`}
${bills.map(b => `<span class="mk" style="left:${x(b.date)}%"></span>`).join('')}${ui.month ? '' : `<span class="now" style="left:${nowX}%"></span>`}</div>
<div class="track-l"><span>1</span>${ui.month ? '' : `<span style="color:var(--text);font-weight:700">Today, ${dShort(t)}</span>`}<span>${plural(bills.length, 'bill')}${ui.month ? '' : ' ahead'}</span><span>${dim}</span></div></div></div>
<div class="pad" style="gap:8px">${rows ? `<button class="btn ghost small" data-act="sheet" data-sheet="remind" style="align-self:flex-start">Remind me the day before each bill</button>` : ''}${rows || `<div class="empty"><span class="muted">${st().subs.length ? 'No more bills this month.' : 'Bills show here once you have subscriptions.'}</span></div>`}</div></div>`;
}

// ---------- accounts ----------
function accounts() {
  const s = st(), act = s.subs.filter(x => x.status !== 'cancelled');
  const labels = [...new Set([...s.cards.map(c => c.label), ...act.map(x => x.card).filter(Boolean)])];
  const groups = labels.map(l => ({ label: l, card: s.cards.find(c => c.label === l), subs: act.filter(x => x.card === l) }));
  const none = act.filter(x => !x.card); if (none.length) groups.push({ label: 'No card set', subs: none });
  const cardHtml = g => {
    let u = 0, r = 0; g.subs.forEach(x => { const m = D.monthlyAmount(x); if (x.currency === 'INR') r += m; else u += m; });
    const cur = g.card ? g.card.currency : (r && !u ? 'INR' : 'USD'), open = ui.openCard === g.label;
    const total = r && !u ? inr(Math.round(r * 100) / 100) : (r ? '≈ ' : '') + usd(u + S.toUsd(r, 'INR'));
    return `<div class="acct"><button class="acct-h" data-act="card" data-id="${esc(g.label)}" aria-expanded="${open}"><span class="ic">${svg('accounts')}</span>
<span class="n"><b>${esc(g.label)}</b><span>${CUR[cur]} · ${plural(g.subs.length, 'subscription')}${g.card && g.card.lastImport ? ' · statement ' + dShort(g.card.lastImport) : ''}</span></span>
<span class="t"><b>${total}</b><span>${r && !u ? '≈ ' + usd(S.toUsd(r, 'INR')) + ' ' : ''}a month ${open ? '▴' : '▾'}</span></span></button>
${open ? `<div class="acct-b">${g.subs.map(x => `<a href="#/sub/${encodeURIComponent(x.id)}"><span>${esc(x.name)} <small>${x.status === 'trial' ? 'trial' : D.CYCLES[x.cycle].label + 'ly'}${x.nextBill ? ' · next ' + dShort(x.nextBill) : ''}</small></span><b>${money(x.price, x.currency)}</b></a>`).join('') || '<small style="padding:8px 0">Nothing bills to this card yet.</small>'}
${g.card ? `<div class="bar" style="justify-content:flex-start;padding-top:6px"><button class="btn ghost small" data-act="sheet" data-sheet="import" data-id="${esc(g.label)}">Import a newer statement</button>${g.subs.length ? '' : `<button class="link" data-act="removeCard" data-id="${esc(g.label)}">Remove</button>`}</div>` : ''}</div>` : ''}</div>`;
  };
  return `<div class="screen"><div class="plain-top"><div class="bar"><span class="bar" style="gap:2px;align-items:flex-start">${MENU}<div><h1 class="h1">Accounts</h1><span class="sub">${plural(s.cards.length, 'card')} and ${plural(s.emails.length, 'inbox').replace('inboxs', 'inboxes')}${s.lastData ? ' · last checked ' + dShort(s.lastData) : ''}</span></div></span><button class="btn small" data-act="add">Add</button></div></div>
<div class="pad"><span class="label">Cards · tap one to see what's on it</span>
${groups.map(cardHtml).join('') || `<div class="empty"><span class="muted">No cards yet. Import a statement and the subscriptions on that card are listed here with the card's monthly total.</span><button class="btn small" data-act="sheet" data-sheet="import">Import a statement</button></div>`}
<span class="label">Email inboxes · read-only</span>
<div>${s.emails.map(e => { const n = s.subs.filter(x => (x.sources || []).includes(e.email)).length; return `<div class="inbox"><span class="n"><b>${esc(e.email)}</b><span>${n ? plural(n, 'subscription') + ' found' : 'none found'}${e.lastScan ? ' · scanned ' + dShort(e.lastScan) : ''}</span></span><button class="btn ghost small" data-act="scan" data-id="${esc(e.email)}">Scan</button><button class="link" data-act="removeEmail" data-id="${esc(e.email)}" aria-label="Remove ${esc(e.email)}">Remove</button></div>`; }).join('')}
<div class="inbox" style="border:0"><span class="n"><span>Tip: in your bank or card app, turn on an email alert for every charge. Each scan then reads the real amount charged to the card, tax included, with no statement to upload.<br><br>Yahoo and Outlook can't be read by this version.</span></span></div></div>
<button class="btn ghost" data-act="scan">Add a Gmail account</button></div></div>`;
}

// ---------- settings ----------
function settings() {
  const s = st().settings, { T, limit, pct, ring } = limitLook(), on = v => `aria-checked="${v ? 'true' : 'false'}"`;
  return `<div class="screen"><div class="plain-top"><a class="back" href="#/">&larr; Home</a><h1 class="h1">Settings</h1><p class="sub">Monthly limit: the most you want to spend on subscriptions. The home circle changes color as you get close.</p></div>
<div class="pad" style="gap:12px">
<div class="kv"><div><span class="k2"><button class="link" data-act="sheet" data-sheet="name" style="padding:0;min-height:0;text-align:left">${esc(st().profile.name || 'Add a username')}</button><small>${st().profile.google ? esc(st().profile.email) : 'Account on this device only'}</small></span>${logoutBtn('btn ghost small')}</div>
${st().profile.google ? `<div><span class="k2"><span>Saved to your Google Drive</span><small>${st().updatedAt > st().syncedAt ? 'Changes on this device are waiting to sync' : st().syncedAt ? 'Last sync ' + new Date(st().syncedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Not synced yet'}</small></span><button class="btn ghost small" data-act="google">Sync now</button></div>`
    : GOOGLE_CLIENT_ID ? `<div><span class="k2"><span>Google account</span><small>Sign in to back up your data and use it on other devices</small></span><button class="btn ghost small" data-act="google">Sign in</button></div>` : ''}</div>
<div class="limit"><div class="limit-row"><button class="round" data-act="limit" data-d="-10" aria-label="Lower the limit by 10 dollars">&minus;</button>
<div class="limit-num"><label>$<input type="number" inputmode="numeric" min="0" max="99999" step="1" value="${limit}" data-change="limit" aria-label="Monthly limit in dollars" style="width:${Math.max(2, String(limit).length) + 0.4}ch"></label><span>a month</span></div>
<button class="round" data-act="limit" data-d="10" aria-label="Raise the limit by 10 dollars">+</button></div>
<div><div class="lbar" role="img" aria-label="You are at ${Math.round(pct * 100)} percent of the limit"><i style="width:${Math.min(100, Math.round(pct * 100))}%;background:rgb(${ring.join(',')})"></i><u></u></div>
<div class="track-l" style="margin-top:8px"><span>You're at ${usd(T.all)} · ${Math.round(pct * 100)}%</span><span>warning at 70%</span></div></div></div>
<span class="label" style="color:var(--text);font-size:15px">What the colors mean</span>
<div><div class="key"><i style="background:var(--ink)"></i><div><b>${s.theme === 'light' ? 'Black' : 'White'} ring · comfortable</b><span>Under 70% of your limit, up to ${usd(limit * 0.7)}</span></div></div>
<div class="key"><i style="background:#FFB23F"></i><div><b class="soon">Amber · getting close</b><span>Shifts little by little from 70% to the limit</span></div></div>
<div class="key"><i style="background:#FF5A5F"></i><div><b class="today">Red · over</b><span>Above ${usd(limit)} a month</span></div></div></div>
<div class="kv">
<div><span>Appearance</span><button class="btn ghost small" data-act="theme">${s.theme === 'light' ? 'Light' : 'Dark'}</button></div>
<div><span class="k2"><span>${ui.bio ? 'Face ID when opening' : 'Passcode when opening'}</span><small>${ui.bio ? 'Off means it opens straight to home' : 'Face ID works from the Home Screen icon. Off means it opens straight to home'}</small></span><button class="switch" role="switch" ${on(st().lock.on)} data-act="lockToggle" aria-label="Lock when opening"></button></div>
${ui.bio && st().lock.on && !st().lock.credId ? `<div><span class="k2"><span>Face ID is not set up on this device</span><small>Right now it asks for your passcode</small></span><button class="btn ghost small" data-act="faceOn">Set up</button></div>` : ''}
${st().lock.on ? `<div><span class="k2"><span>Ask again after</span><small>How long the app can be closed before it locks</small></span><button class="btn ghost small" data-act="lockAfter">${GRACE[s.lockAfter] || GRACE[0]}</button></div>` : ''}
<div><span>Passcode</span><button class="btn ghost small" data-act="sheet" data-sheet="pin">${st().lock.pinHash ? 'Change' : 'Set'}</button></div>
${st().profile.google ? `<div><span class="k2"><span>Sync when the app opens</span><small>Pulls your data and checks for new mail as the app starts</small></span><button class="switch" role="switch" ${on(s.openSync !== false)} data-act="flag" data-id="openSync" aria-label="Sync when the app opens"></button></div>` : ''}
<div><span class="k2"><span>Bill reminders</span><small>An alert the day before each bill, through your Calendar</small></span><button class="btn ghost small" data-act="sheet" data-sheet="remind">Set up</button></div>
<div><span>Alert me at 70%</span><button class="switch" role="switch" ${on(s.alert70)} data-act="flag" data-id="alert70" aria-label="Alert me at 70 percent"></button></div>
<div><span>Alert me when I go over</span><button class="switch" role="switch" ${on(s.alertOver)} data-act="flag" data-id="alertOver" aria-label="Alert me when I go over"></button></div>
</div>
<div class="kv">
<div><span class="k2"><span>Rupee subscriptions</span><small>Counted in dollars at ₹${s.rate} = $1${s.rateDate ? ' · rate from ' + dShort(s.rateDate) : ''}</small></span></div>
<div><span class="k2"><span>Update the rate automatically</span><small>Once a day, from a public rates service</small></span><button class="switch" role="switch" ${on(s.rateAuto)} data-act="flag" data-id="rateAuto" aria-label="Update the rupee rate automatically"></button></div>
${s.rateAuto ? '' : `<label><span>Rupees for one dollar</span><input class="rate-in" type="number" inputmode="decimal" min="20" max="500" step="0.01" value="${s.rate}" data-change="rate"></label>`}
</div>
<div class="kv">
${GOOGLE_CLIENT_ID ? '' : `<div><span class="k2"><span>Gmail connection</span><small>${s.clientId ? 'Google client ID saved' : 'Needs a one-time Google setup'}</small></span><button class="btn ghost small" data-act="sheet" data-sheet="gmail">${s.clientId ? 'Change' : 'Set up'}</button></div>`}
<div><span class="k2"><span>Backup</span><small>Save everything to a file, or load a file</small></span><span class="bar" style="gap:6px"><button class="btn ghost small" data-act="export">Save</button><label class="btn ghost small" style="cursor:pointer">Load<input type="file" accept=".json,application/json" data-change="restore" hidden></label></span></div>
<div><span>Sample data</span><button class="btn ghost small" data-act="${S.hasSample() ? 'sampleClear' : 'sample'}">${S.hasSample() ? 'Clear' : 'Load'}</button></div>
<div><span class="k2"><span>Erase everything on this device</span><small>Subscriptions, accounts, passcode</small></span><button class="btn ghost small danger" data-act="sheet" data-sheet="erase">Erase</button></div>
</div>
<p class="sub">Everything is kept in this browser on this device. Nothing is uploaded, and no card numbers or bank passwords are ever asked for. To put it on your phone: open this page in Safari, tap Share, then Add to Home Screen. <a href="privacy.html"><u>Privacy</u></a> · <a href="terms.html"><u>Terms</u></a></p>
</div></div>`;
}

// ---------- first run and lock ----------
const GLOGO = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" style="margin-right:10px" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M20 12h-8M20 12a8 8 0 1 1-2.3-5.6"/></svg>';
function welcome() {
  const pod = (id, l, t, sz, rot) => `<div class="pod" style="left:${l}px;top:${t}px;width:${sz}px;height:${sz}px;border-radius:${Math.round(sz / 3)}px;transform:rotate(${rot}deg)">${tile({ serviceId: id, name: service(id).name })}</div>`;
  if (ui.creating) return `<div class="gate"><span class="brand">DUEWISE</span><form class="stack" data-form="profile" style="margin-top:36px">
<h1 class="h1">Create your account</h1>${IOS_HINT}<p class="sub">Pick a username and a passcode of at least 6 digits. This account stays on this device and does not sync. The passcode opens the app, and is the backup when Face ID is not available.</p>
<label class="field">Username<input name="name" required maxlength="40" autocomplete="nickname" autocapitalize="words"></label>
<label class="field">Passcode (6 to 8 digits)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6,8}" required autocomplete="new-password"></label>
<label class="field">Passcode again<input name="pin2" type="password" inputmode="numeric" pattern="[0-9]{6,8}" required autocomplete="new-password"></label>
${ui.err ? `<span class="err" role="alert">${esc(ui.err)}</span>` : ''}
<button class="btn" type="submit">Create account</button><button class="btn ghost" type="button" data-act="createBack">Back</button></form></div>`;
  return `<div class="gate"><span class="brand">DUEWISE</span>
<div class="pods" aria-hidden="true">${pod('netflix', 150, 16, 84, -14)}${pod('youtube', 208, 86, 116, 12)}${pod('claude', 44, 150, 98, -9)}${pod('spotify', 118, 216, 124, -4)}</div>
<p style="text-align:center;font-size:17px;line-height:1.45;margin-bottom:8px">Find every subscription across your email and cards, and see what you pay each month.</p>
<p class="sub" style="text-align:center;margin-bottom:20px">${installed ? 'After the first sign-in, you unlock with Face ID.' : 'Face ID unlock works once the app is on your Home Screen. In the browser it uses your passcode.'}</p>
${ui.err ? `<span class="err" role="alert" style="text-align:center;margin-bottom:10px">${esc(ui.err)}</span>` : ''}${IOS_HINT}
<div class="stack">${GOOGLE_CLIENT_ID && !framed ? `<button class="btn" data-act="google">${GLOGO}Sign in with Google</button><p class="sub" style="text-align:center;margin:-4px 0 2px">New or returning, same button. It creates your account the first time and brings your data back after that.</p><button class="btn ghost" data-act="create">Create an account on this device only</button>` : `<button class="btn" data-act="create">Create account</button>`}<label class="link" style="cursor:pointer;text-align:center;display:flex;align-items:center;justify-content:center">Moving from another device? Load its backup file<input type="file" accept=".json,application/json" data-change="restore" hidden></label></div></div>`;
}
function lockScreen() {
  const out = !!st().loggedOut, face = !out && ui.bio && st().lock.credId && !ui.pinMode, err = ui.err ? `<span class="err" role="alert" style="text-align:center">${esc(ui.err)}</span>` : '';
  if (out) return `<div class="gate"><span class="brand">DUEWISE</span><div class="gate-mid"><span class="lock-ic">${svg('lock', 56, 1.8)}</span><h1 class="h1" style="font-size:28px">Sign in</h1><p class="sub" style="max-width:280px;font-size:15px">Enter the username and passcode of the account on this device.</p></div>
<form class="stack" data-form="unlock"><label class="field">Username<input name="user" required maxlength="40" autocomplete="username" autocapitalize="none" autofocus></label><label class="field">Passcode<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required></label>${err}
<button class="btn" type="submit">Sign in</button><button class="link" type="button" data-act="sheet" data-sheet="erase">Forgot it? Erase this account</button></form></div>`;
  return `<div class="gate"${face ? ' data-act="face"' : ''}><span class="brand">DUEWISE</span><div class="gate-mid"><span class="lock-ic">${svg('lock', 56, 1.8)}</span>
<h1 class="h1" style="font-size:28px">Welcome back${st().profile.name ? ', ' + esc(st().profile.name) : ''}</h1><p class="sub" style="max-width:280px;font-size:15px">${face ? 'Tap anywhere to unlock with Face ID.' : "Your subscriptions stay locked until it's you."}</p></div>
${face ? `<div class="stack">${err}<button class="btn" data-act="face">Unlock with Face ID</button><button class="btn ghost" data-act="pinMode">Use passcode instead</button></div>`
    : `<form class="stack" data-form="unlock"><label class="field">Passcode<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required autofocus></label>${err}
<button class="btn" type="submit">Unlock</button>${ui.bio && st().lock.credId ? `<button class="btn ghost" type="button" data-act="face">Use Face ID</button>` : ''}<button class="link" type="button" data-act="sheet" data-sheet="erase">Forgot the passcode?</button></form>`}</div>`;
}

// ---------- sheets ----------
function sheet() {
  const sh = ui.sheet; if (!sh) return '';
  const err = sh.err ? `<span class="err" role="alert">${esc(sh.err)}</span>` : '', opt = (v, l, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`;
  let body = '';
  if (sh.type === 'add') body = `<h2>Add</h2>${starters()}`;
  else if (sh.type === 'sub') {
    const e = st().subs.find(s => s.id === sh.id), s = e || { name: '', price: '', currency: 'USD', cycle: 'monthly', nextBill: D.addDays(t0(), 30), card: '' };
    body = `<form data-form="sub"><h2>${e ? 'Edit ' + esc(e.name) : 'Add a subscription'}</h2>
<label class="field">Name<input name="name" required maxlength="60" list="svc-list" value="${esc(s.name)}" autocomplete="off"></label><datalist id="svc-list">${CATALOG.filter(c => !c.loose).map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>
<div class="two"><label class="field">Price<input name="price" type="number" inputmode="decimal" min="0" step="0.01" required value="${esc(s.price)}"></label><label class="field">Currency<select name="currency">${opt('USD', 'US dollars', s.currency)}${opt('INR', 'Indian rupees', s.currency)}</select></label></div>
<div class="two"><label class="field">Billed<select name="cycle">${Object.keys(CYCLE).map(k => opt(k, CYCLE[k], s.cycle)).join('')}</select></label><label class="field">Next bill<input name="nextBill" type="date" required value="${esc(s.nextBill || '')}"></label></div>
<label class="field">Paid with (a label, not the card number)<input name="card" maxlength="40" list="card-list" placeholder="Card ending 4821" value="${esc(s.card || '')}" autocomplete="off"></label><datalist id="card-list">${st().cards.map(c => `<option value="${esc(c.label)}">`).join('')}</datalist>
${err}<button class="btn" type="submit">Save</button>${e ? `<button class="btn ghost danger" type="button" data-act="askRemove" data-id="${esc(e.id)}">Not a subscription, remove it</button>` : ''}</form>`;
  } else if (sh.type === 'import') body = `<form data-form="import"><h2>Import a statement</h2>
<p class="muted">On your bank or card website, download your transactions as a CSV file. A full year works best. The file is read on this device and is not uploaded. PDF statements are not supported yet.</p>
<label class="field">Statement file (.csv)<input name="file" type="file" accept=".csv,text/csv,.txt" required></label>
<label class="field">Name for this card or account<input name="label" required maxlength="40" list="card-list" placeholder="Card ending 4821" value="${esc(sh.id || '')}" autocomplete="off"></label><datalist id="card-list">${st().cards.map(c => `<option value="${esc(c.label)}">`).join('')}</datalist>
<label class="field">Currency of this account<select name="currency">${opt('USD', 'US dollars', sh.currency || (st().cards.find(c => c.label === sh.id) || {}).currency || 'USD')}${opt('INR', 'Indian rupees', sh.currency || (st().cards.find(c => c.label === sh.id) || {}).currency)}</select></label>
${err}<button class="btn" type="submit">Read the statement</button></form>`;
  else if (sh.type === 'gmail') body = `<form data-form="gmail"><h2>Connect Gmail</h2>
<p class="muted">Google only lets an app read mail through a Google project that you own. It is free and you do it once. The app asks for read-only access and reads receipts on this device.</p>
<ol><li>Open <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener noreferrer"><u>console.cloud.google.com</u></a> and create a project.</li>
<li>In APIs and Services, enable the <b>Gmail API</b>.</li>
<li>Set up the OAuth consent screen as <b>External</b>, leave it in <b>Testing</b>, and add each of your Gmail addresses as a test user.</li>
<li>Create credentials: OAuth client ID, type <b>Web application</b>. Add this as an authorized JavaScript origin:<div class="code"><span>${esc(location.origin)}</span><button class="btn ghost small" type="button" data-act="copy" data-id="${esc(location.origin)}">Copy</button></div>
and this as an authorized redirect URI:<div class="code"><span>${esc(G.redirectUri())}</span><button class="btn ghost small" type="button" data-act="copy" data-id="${esc(G.redirectUri())}">Copy</button></div></li>
<li>Paste the client ID here.</li></ol>
<label class="field">Google client ID<input name="clientId" required placeholder="1234567890-abc.apps.googleusercontent.com" value="${esc(st().settings.clientId)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
${err}<button class="btn" type="submit">Save and connect Gmail</button></form>`;
  else if (sh.type === 'cancel') { const s = st().subs.find(x => x.id === sh.id); if (!s) return ''; const svc = service(s.serviceId), nm = esc(s.name);
    body = `<h2>Cancel ${nm}</h2><p class="muted">Only ${nm} can cancel it, so this opens ${svc ? 'its account page' : 'a search for how to cancel it'}. If the app is on your phone it may open there. Cancel, then come back and tell me.</p>
<a class="btn" href="${esc(svc ? svc.manage : 'https://www.google.com/search?q=' + encodeURIComponent('cancel ' + s.name + ' subscription'))}" target="_blank" rel="noopener noreferrer">Open ${nm}</a>
<button class="btn ghost" data-act="cancelled" data-id="${esc(s.id)}">I cancelled it</button><button class="btn ghost" data-act="close">Not now</button>`; }
  else if (sh.type === 'remove') { const s = st().subs.find(x => x.id === sh.id); if (!s) return '';
    body = `<h2>Remove ${esc(s.name)}?</h2><p class="muted">It is taken off your list and will not be added back by later scans.</p><button class="btn danger ghost" data-act="remove" data-id="${esc(s.id)}">Remove it</button><button class="btn ghost" data-act="close">Keep it on the list</button>`; }
  else if (sh.type === 'erase') body = `<h2>${st().profile && st().profile.google ? 'Erase everything?' : 'Log out and erase?'}</h2><p class="muted">This deletes your subscriptions, accounts and passcode from this device. ${st().profile && !st().profile.google ? 'This account exists only on this device, so logging out erases it. ' : ''}It cannot be undone. Save a backup first if you want to keep anything.</p><button class="btn danger ghost" data-act="erase">Erase everything</button><button class="btn ghost" data-act="close">Cancel</button>`;
  else if (sh.type === 'face') body = `<h2>Turn on Face ID?</h2><p class="muted">Each time you open the app it asks for Face ID, Touch ID or Windows Hello, whichever this device has. Your passcode stays as the backup. You can switch this off in Settings.</p>${err}<button class="btn" data-act="faceOn">Turn on Face ID</button><button class="btn ghost" data-act="close">Not now</button>`;
  else if (sh.type === 'section') { const g = S.spending('0000-00-00', '9999-99-99').groups.find(x => x.name === sh.id); if (!g) return '';
    body = `<form data-form="section"><h2>Rename ${esc(g.name)}</h2><p class="muted">Use a name you already have to combine sections. New purchases from ${g.keys.length === 1 ? 'this shop' : 'these ' + g.keys.length + ' shops'} go to the new name on their own.</p><label class="field">Section name<input name="name" required maxlength="40" list="sec-list" value="${esc(g.name)}" autocomplete="off"></label><datalist id="sec-list">${S.spending('0000-00-00', '9999-99-99').sections.map(n => `<option value="${esc(n)}">`).join('')}</datalist>${err}<button class="btn" type="submit">Save</button></form>`; }
  else if (sh.type === 'merchant') { const all = S.purchases().filter(p => p.key === sh.id), p = all[all.length - 1]; if (!p) return '';
    body = `<form data-form="merchant"><h2>${esc(p.name)}</h2><p class="muted">${plural(all.length, 'purchase')} found. Choose the section this shop belongs to. It is remembered for future purchases.</p><label class="field">Section<input name="name" required maxlength="40" list="sec-list" value="${esc(S.sectionOf(p))}" autocomplete="off"></label><datalist id="sec-list">${S.spending('0000-00-00', '9999-99-99').sections.map(n => `<option value="${esc(n)}">`).join('')}</datalist>${err}<button class="btn" type="submit">Save</button><button class="btn ghost danger" type="button" data-act="hideMerchant" data-id="${esc(p.key)}">Not a purchase, hide it</button></form>`; }
  else if (sh.type === 'remind') { const n = st().subs.filter(x => (x.status === 'active' || x.status === 'trial') && x.nextBill).length;
    body = `<h2>Bill reminders</h2><p class="muted">A web app cannot send alerts while it is closed, so this puts your ${plural(n, 'bill')} into your phone's Calendar as repeating events. Calendar then alerts you at 9 AM the day before each bill and again on the day, whether Duewise is open or not.</p>
<p class="muted">Tap the button, then choose Add All when Calendar asks. If prices or dates change later, do it again and the events are updated.</p>${err}
<button class="btn" data-act="calendar">Add reminders to Calendar</button>${navigator.canShare ? `<button class="btn ghost" data-act="calendar" data-id="share">Nothing happened? Share the file instead</button>` : ''}<button class="btn ghost" data-act="close">Not now</button>`; }
  else if (sh.type === 'name') body = `<form data-form="name"><h2>Your username</h2><p class="muted">Shown in the menu and on the lock screen.</p><label class="field">Username<input name="name" required maxlength="40" value="${esc(st().profile.name || '')}" placeholder="${esc(st().profile.email || '')}" autocomplete="nickname"></label><button class="btn" type="submit">Save</button></form>`;
  else if (sh.type === 'setlock') body = `<form data-form="setlock"><h2>Lock Duewise on this device</h2><p class="muted">Choose a passcode. ${ui.bio ? 'Face ID is offered next, and the passcode is its backup.' : 'It is asked each time the app opens. Face ID works from the Home Screen icon.'}</p><label class="field">Passcode (6 to 8 digits)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6,8}" required autocomplete="new-password"></label>${err}<button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-act="close">Not now</button></form>`;
  else if (sh.type === 'signout') body = `<h2>Log out?</h2><p class="muted">This removes Duewise data and the passcode from this device. Your data stays in your Google Drive and comes back when you sign in again.${st().updatedAt > st().syncedAt ? ' <b class="soon">You have changes that are not synced yet. Tap Sync now first or they are lost.</b>' : ''}</p><button class="btn danger ghost" data-act="erase">Log out</button><button class="btn ghost" data-act="close">Cancel</button>`;
  else if (sh.type === 'pin') body = `<form data-form="pin"><h2>Change passcode</h2><label class="field">Current passcode<input name="old" type="password" inputmode="numeric" required autocomplete="current-password"></label><label class="field">New passcode (6 to 8 digits)<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{6,8}" required autocomplete="new-password"></label>${err}<button class="btn" type="submit">Save</button></form>`;
  return `<div class="scrim" data-scrim><div class="sheet" role="dialog" aria-modal="true">${body}</div></div>`;
}

// ---------- frame ----------
// Log out: a Google account is cleared from the device (its data is in Drive). A device account is kept and locked, and signing in again
// takes its username and passcode. A device account with no passcode can only be erased.
const logoutBtn = (cls, style = '') => { const p = st().profile, act = p.google ? 'data-act="sheet" data-sheet="signout"' : st().lock.pinHash ? 'data-act="logout"' : 'data-act="sheet" data-sheet="erase"'; return `<button class="${cls}" ${act}${style ? ` style="${style}"` : ''}>Log out</button>`; };
// The menu behind the three lines: who is signed in, offers, settings.
function drawer() {
  if (!ui.menu) return ''; const p = st().profile, n = S.activeOffers().length, shown = p.name || p.email || 'Your account';
  return `<div class="scrim left" data-scrim><aside class="drawer" role="dialog" aria-modal="true" aria-label="Menu">
<div class="who"><span class="avatar" aria-hidden="true">${esc(shown.charAt(0).toUpperCase())}</span><div><b>${esc(shown)}</b><small>${p.google ? esc(p.email) : 'Account on this device only'}</small></div></div>
<button class="link" data-act="sheet" data-sheet="name" style="align-self:flex-start">Change username</button>
<nav><a href="#/offers">${svg('offers')}<span>Offers</span>${n ? `<b class="count">${n}</b>` : ''}</a><a href="#/accounts">${svg('accounts')}<span>Accounts and inboxes</span></a><a href="#/settings">${svg('settings')}<span>Settings</span></a>
${p.google ? `<button data-act="google">${svg('upcoming')}<span>Sync now</span></button>` : ''}<button data-act="theme">${svg('theme')}<span>${st().settings.theme === 'light' ? 'Dark mode' : 'Light mode'}</span></button></nav>
${logoutBtn('btn ghost danger', 'margin-top:auto')}</aside></div>`;
}
function navBar(name) {
  const it = (k, href, label, extra = '') => `<a href="${href}" class="${name === k ? 'on' : ''}${extra}" aria-label="${label}"${name === k ? ' aria-current="page"' : ''}>${svg(k)}<span class="nl">${label.split(' ')[0]}</span>${k === 'offers' && S.activeOffers().length ? '<i class="badge"></i>' : ''}</a>`;   // on a phone Offers is reached from the home screen
  return `<div class="fade"></div><nav class="nav" aria-label="Sections">${it('home', '#/', 'Home')}${it('spending', '#/spending', 'Spending')}${it('offers', '#/offers', 'Offers', ' wide-only')}
<button class="plus" data-act="add" aria-label="Add a subscription, an inbox or a statement">${svg('plus', 24, 2.6)}</button>
${it('upcoming', '#/upcoming', 'Upcoming bills')}${it('accounts', '#/accounts', 'Accounts')}${it('settings', '#/settings', 'Settings', ' wide-only')}</nav>`;
}
function appShell() {
  const r = route(), wide = wideQ.matches, sub = r.name === 'sub' ? st().subs.find(s => s.id === r.arg) : null;
  if (sub) ui.sel = sub.id;
  const screens = { offers, spending: spendingScreen, upcoming: upcomingScreen, accounts, settings };
  const phoneDetail = sub && !wide, main = phoneDetail ? detail(sub) : (screens[r.name] ? screens[r.name]() : home(wide ? ui.sel : ''));
  const picked = wide ? st().subs.find(s => s.id === ui.sel) : null;
  return `<div class="shell${phoneDetail ? ' nonav' : ''}">${phoneDetail ? '' : navBar(screens[r.name] ? r.name : 'home')}<main class="main">${main}</main>
${wide ? `<aside class="side" aria-label="Subscription details">${picked ? detail(picked) : `<div class="side-hint">${svg('offers', 30)}<span>Pick a subscription to see what you have paid, what is coming and any offers.</span></div>`}</aside>` : ''}</div>`;
}
function render() {
  document.documentElement.className = st().settings.theme === 'light' ? 'light' : '';
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = st().settings.theme === 'light' ? '#F5F5F7' : '#000000';
  root.innerHTML = (!st().profile ? welcome() : ui.locked ? lockScreen() : appShell() + drawer()) + sheet();
  const el = root.querySelector('[data-total]');
  if (el) { const to = +el.dataset.total, from = lastTotal; lastTotal = to; if (from != null && from !== to && !matchMedia('(prefers-reduced-motion: reduce)').matches) countTo(el, from, to); }
  const af = root.querySelector('[autofocus]'); if (af) af.focus();
}
function countTo(el, from, to) { const t1 = performance.now(), step = now => { if (!el.isConnected) return; const k = Math.min(1, (now - t1) / 500), v = from + (to - from) * (1 - Math.pow(1 - k, 3)); el.textContent = el.dataset.pre + usd(v); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }

// ---------- lock ----------
const GRACE = { 0: 'Every time', 15: '15 minutes', 60: '1 hour', 480: '8 hours' };
const seen = () => { try { localStorage.setItem('subs.seen', String(Date.now())); } catch (e) {} };
const away = () => { try { return Date.now() - (+localStorage.getItem('subs.seen') || 0); } catch (e) { return Infinity; } };
// The only time a load skips the lock: coming straight back from Google sign-in that was started while unlocked.
const returning = () => { try { const at = +sessionStorage.getItem('subs.unlock') || 0; sessionStorage.removeItem('subs.unlock'); return Date.now() - at < 600000; } catch (e) { return false; } };
const stamp = () => { try { sessionStorage.setItem('subs.unlock', String(Date.now())); } catch (e) {} };
function unlocked() { ui.locked = false; ui.pinMode = false; ui.err = ''; if (st().lock.fails || st().loggedOut) { st().lock.fails = 0; st().lock.until = 0; S.state.loggedOut = false; S.save(false); } seen(); render(); afterUnlock(); }
async function tryFace(quiet) { const ok = await L.verify(st().lock.credId); if (ok) unlocked(); else if (!quiet) { ui.err = 'Face ID did not go through. Try again or use your passcode.'; render(); } }
function afterUnlock() {
  if (pendingAuth) { const a = pendingAuth; pendingAuth = null; if (a.purpose === 'gmail') runScan(a.token); else runSignIn(a.token, a.quiet, a.mail); }

  S.updateRate().then(ch => { if (ch && !ui.sheet) render(); });
  const { limit, pct } = limitLook(), s = st().settings;
  if (limit && s.alertDay !== t0()) { const msg = pct > 1 && s.alertOver ? 'You are over your monthly limit.' : pct >= 0.7 && pct <= 1 && s.alert70 ? 'You are at ' + Math.round(pct * 100) + '% of your monthly limit.' : ''; if (msg) { toast(msg); s.alertDay = t0(); S.save(); } }
}
// After "Continue with Google": find out who it is, fetch the copy in their Drive, join it with this device, save it back.
// Sync by itself when the app opens, with nothing to tap. Where the browser allows it, Google is asked from a hidden frame and the
// screen never changes. On Safari and every iPhone browser that is blocked, so the page makes the trip itself before anything is drawn,
// behind a "Syncing" screen. After a failed try it waits 6 hours, and the Sync now button stays available.
const NO_FRAME_COOKIES = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || (/Safari/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR|Android/.test(navigator.userAgent));
function openSyncDue() {
  const p = st().profile; if (!GOOGLE_CLIENT_ID || framed || !p || !p.google || st().loggedOut || st().settings.openSync === false || !navigator.onLine) return false;
  try { const now = Date.now(), last = +localStorage.getItem('subs.autosync') || 0, failed = +localStorage.getItem('subs.autosyncFail') || 0;
    if (now - last < 120000 || now - failed < 6 * 3600000) return false; localStorage.setItem('subs.autosync', String(now)); return true; } catch (e) { return false; }
}
const syncFailed = () => { try { localStorage.setItem('subs.autosyncFail', String(Date.now())); } catch (e) {} };
async function runSignIn(token, quiet, mail) {
  let okay = false;
  if (!quiet) busy('Signing in…');
  try {
    const who = await Y.whoAmI(token), p = st().profile; if (!who.email) throw new Error('Google did not share your email address.');
    if (p && p.google && p.email !== who.email) throw new Error('This device is signed in as ' + p.email + '. Sign out first to use ' + who.email + '.');
    S.state.profile = { name: (p && p.name) || who.name, created: (p && p.created) || t0(), email: who.email, google: true };
    if (!quiet) busy('Getting your saved data…');
    const remote = await Y.pull(token), upload = S.applyRemote(remote.data);
    S.markSynced(upload || !remote.id ? await Y.push(token, S.syncData(), remote.id) : remote.id);
    driveToken = { token, at: Date.now() };
    try { localStorage.setItem('subs.autosync', String(Date.now())); localStorage.removeItem('subs.autosyncFail'); } catch (e) {}
    const n = st().subs.filter(x => !x.sample).length; if (!quiet) toast('Signed in as ' + who.email + (n ? '. ' + plural(n, 'subscription') + ' in sync.' : '.'));
    if (!(p && p.google) && !st().lock.pinHash) ui.sheet = { type: 'setlock' };   // offered once, at the first sign-in
    okay = true;
  } catch (e) { if (!quiet) toast(e && e.message ? e.message : 'Google sign-in failed.'); }
  busy(''); render();
  if (okay && mail) runScan(token, quiet, true);   // the same permission covers this account's mail, so read it now instead of asking again
}
// For the hour that Google's access lasts after signing in, later changes are saved to Drive on their own.
S.setOnSave(() => { if (!driveToken || Date.now() - driveToken.at > 50 * 60000 || !st().profile || !st().profile.google) return; clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => { try { S.markSynced(await Y.push(driveToken.token, S.syncData(), st().driveId)); if (!ui.sheet && route().name === 'home') render(); } catch (e) { driveToken = null; } }, 2500); });
// quiet: no progress screen. chained: it follows a sign-in, so stay silent unless something was read.
async function runScan(token, quiet, chained) {
  if (!quiet) busy('Connecting to Gmail…');
  try {
    // An inbox read before under the current rules is only read from its last scan on; otherwise the full year.
    const sinceFor = em => { const a = st().emails.find(e => e.email === em); return a && a.rules === G.RULES && a.lastScan ? a.lastScan : ''; };
    const { email, messages, full } = await G.scan(token, (d, n) => { if (!quiet) busy(d ? 'Reading emails… ' + d + ' of ' + n : 'Finding receipts and card alerts… ' + n); }, sinceFor);
    const res = S.ingest(D.readEmails(messages));
    let acct = st().emails.find(e => e.email === email); if (!acct) st().emails.push(acct = { email });
    acct.lastScan = t0(); acct.rules = G.RULES; S.save();
    if (quiet ? res.added > 0 : !(chained && !messages.length)) toast(email + ': read ' + plural(messages.length, 'email') + (full ? ' from the last year' : ' since the last scan') + ', ' + plural(res.added, 'new subscription') + ' found');
  } catch (e) { if (!quiet) toast(e && e.message ? e.message : 'The Gmail scan failed.'); }
  busy(''); render();
}

// ---------- actions ----------
const find = id => st().subs.find(s => s.id === id);
const actions = {
  lockAfter() { const steps = [0, 15, 60, 480], k = st().settings; k.lockAfter = steps[(steps.indexOf(k.lockAfter || 0) + 1) % steps.length]; S.save(); render(); },
  theme() { st().settings.theme = st().settings.theme === 'light' ? 'dark' : 'light'; S.save(); render(); },
  add() { ui.sheet = { type: 'add' }; render(); },
  sheet(el) { ui.menu = false; const type = el.dataset.sheet === 'pin' && !st().lock.pinHash ? 'setlock' : el.dataset.sheet; ui.sheet = { type, id: el.dataset.id || '' }; render(); },
  close() { ui.sheet = null; render(); },
  create() { ui.creating = true; ui.err = ''; render(); },
  createBack() { ui.creating = false; ui.err = ''; render(); },
  sample() { S.loadSample(); ui.sheet = null; toast('Sample data loaded. Clear it in Settings.'); go('#/'); },
  sampleClear() { S.clearSample(); ui.sel = ''; render(); },
  scan(el) { if (framed) return toast(FRAMED); if (!cid()) { ui.sheet = { type: 'gmail' }; render(); return; } stamp(); G.startAuth(cid(), el.dataset.id || ''); },
  google() { if (framed) return toast(FRAMED); stamp(); G.startAuth(cid(), (st().profile && st().profile.email) || '', 'signin'); },
  removeEmail(el) { S.state.emails = st().emails.filter(e => e.email !== el.dataset.id); S.save(); render(); },
  removeCard(el) { S.state.cards = st().cards.filter(c => c.label !== el.dataset.id); S.save(); render(); },
  card(el) { ui.openCard = ui.openCard === el.dataset.id ? null : el.dataset.id; render(); },
  smonth(el) { ui.smonth = Math.max(-12, Math.min(0, ui.smonth + +el.dataset.d)); ui.openSection = ''; render(); },
  section(el) { ui.openSection = ui.openSection === el.dataset.id ? '' : el.dataset.id; render(); },
  sview(el) { ui.sview = el.dataset.id === 'shop' ? 'shop' : 'card'; render(); },
  spcard(el) { ui.openCardSp = ui.openCardSp === el.dataset.id ? '' : el.dataset.id; ui.openShop = ''; render(); },
  spshop(el) { ui.openShop = ui.openShop === el.dataset.id ? '' : el.dataset.id; render(); },
  menu() { ui.menu = !ui.menu; render(); },
  async calendar(el) {
    if (framed) return toast(FRAMED);
    const file = new File([D.billsIcs(st().subs)], 'duewise-bills.ics', { type: 'text/calendar' });
    if (el.dataset.id === 'share') { try { if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: 'Duewise bills' }); else toast('Sharing a file is not available here.'); } catch (e) {} return; }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  logout() { S.state.loggedOut = true; S.save(false); ui.locked = true; ui.menu = false; ui.sheet = null; ui.pinMode = false; ui.err = ''; location.hash = '#/'; render(); },
  hideMerchant(el) { S.hideMerchant(el.dataset.id); ui.sheet = null; toast('Hidden from spending.'); render(); },
  month(el) { ui.month = Math.max(0, Math.min(11, ui.month + +el.dataset.d)); render(); },
  limit(el) { st().settings.limit = Math.max(0, st().settings.limit + +el.dataset.d); S.save(); render(); },
  flag(el) { const k = el.dataset.id; st().settings[k] = !st().settings[k]; S.save(); render(); if (k === 'rateAuto' && st().settings[k]) S.updateRate().then(ch => ch && render()); },
  keep(el) { const s = find(el.dataset.id); if (s) { s.kept = t0(); S.save(); } toast('Keeping ' + (s ? s.name : 'it') + '.'); go('#/'); },
  cancelled(el) { const s = find(el.dataset.id); if (s) { s.status = 'cancel_pending'; s.cancelDate = t0(); s.userCancelled = true; delete s.chargedAfterCancel; S.save(); } ui.sheet = null; toast('Marked as cancelled, waiting for bank.'); render(); },
  reactivate(el) { const s = find(el.dataset.id); if (s) { s.status = 'active'; delete s.cancelDate; delete s.userCancelled; delete s.confirmedCancelled; if (!s.nextBill || s.nextBill < t0()) s.nextBill = D.nextBillAfter(s.nextBill || t0(), s.cycle, t0()); S.save(); } render(); },
  askRemove(el) { ui.sheet = { type: 'remove', id: el.dataset.id }; render(); },
  remove(el) { S.removeSub(el.dataset.id, true); ui.sheet = null; ui.sel = ''; go('#/'); },
  dismissOffer(el) { const o = st().offers.find(x => x.id === el.dataset.id); if (o) { o.dismissed = true; S.save(); } render(); },
  erase() { S.wipe(); try { sessionStorage.clear(); } catch (e) {} location.hash = ''; location.reload(); },
  export() { if (framed) return toast(FRAMED); const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([S.exportBackup()], { type: 'application/json' })), download: 'duewise-backup-' + t0() + '.json' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); },
  copy(el) { (navigator.clipboard ? navigator.clipboard.writeText(el.dataset.id) : Promise.reject()).then(() => toast('Copied.'), () => toast('Could not copy. Select the text and copy it.')); },
  face() { ui.err = ''; tryFace(false); },
  pinMode() { ui.pinMode = true; ui.err = ''; render(); },
  async faceOn() {
    try { st().lock.credId = await L.enroll(st().profile.name); st().lock.on = true; S.save(); ui.sheet = null; toast('Face ID is on.'); }
    catch (e) { const why = 'Face ID could not be set up' + (e && e.name ? ' (' + e.name + ')' : '') + '. Your passcode still works.'; if (ui.sheet && ui.sheet.type === 'face') ui.sheet.err = why; else toast(why); }
    render();
  },
  async lockToggle() {
    const lk = st().lock; if (!lk.on && !lk.pinHash) { ui.sheet = { type: 'setlock' }; return render(); }
    lk.on = !lk.on; S.save(); render();
    if (lk.on && !lk.credId && ui.bio) actions.faceOn();
  }
};
const forms = {
  async profile(fd) {
    const name = String(fd.get('name')).trim(), pin = String(fd.get('pin'));
    if (!/^\d{6,8}$/.test(pin)) { ui.err = 'The passcode must be 6 to 8 digits.'; return render(); }
    if (pin !== fd.get('pin2')) { ui.err = 'The two passcodes do not match.'; return render(); }
    const h = await L.hashPin(pin);
    S.state.profile = { name, created: t0() }; S.state.lock = { on: true, credId: '', pinHash: h.hash, pinSalt: h.salt }; S.save();
    ui.creating = false; ui.err = ''; if (ui.bio) ui.sheet = { type: 'face' };
    render(); afterUnlock();
  },
  async unlock(fd) {
    const lk = st().lock, wait = (lk.until || 0) - Date.now();
    if (wait > 0) { ui.err = 'Too many tries. Wait ' + (wait > 90000 ? Math.ceil(wait / 60000) + ' minutes.' : Math.ceil(wait / 1000) + ' seconds.'); return render(); }
    const userOk = !st().loggedOut || String(fd.get('user') || '').trim().toLowerCase() === String(st().profile.name || '').trim().toLowerCase();
    if (await L.checkPin(String(fd.get('pin')), lk) && userOk) return unlocked();
    lk.fails = (lk.fails || 0) + 1; if (lk.fails >= 5) lk.until = Date.now() + Math.min(30000 * Math.pow(2, lk.fails - 5), 3600000);   // 30s, 1m, 2m ... up to an hour
    S.save(false); const what = st().loggedOut ? 'Wrong username or passcode.' : 'Wrong passcode.'; ui.err = lk.fails >= 5 ? what + ' Too many tries, wait before the next one.' : what; render();
  },
  section(fd) { const g = S.spending('0000-00-00', '9999-99-99').groups.find(x => x.name === ui.sheet.id), name = String(fd.get('name')).trim(); if (g && name) { S.setSection(g.keys, name, g.name); ui.openSection = name; } ui.sheet = null; render(); },
  merchant(fd) { const name = String(fd.get('name')).trim(); if (name) { S.setSection([ui.sheet.id], name); ui.openSection = name; } ui.sheet = null; render(); },
  name(fd) { const n = String(fd.get('name')).trim().slice(0, 40); if (n) { st().profile.name = n; S.save(); } ui.sheet = null; render(); },
  async setlock(fd) {
    const pin = String(fd.get('pin')); if (!/^\d{6,8}$/.test(pin)) { ui.sheet.err = 'The passcode must be 6 to 8 digits.'; return render(); }
    const h = await L.hashPin(pin); S.state.lock = { ...st().lock, on: true, pinHash: h.hash, pinSalt: h.salt }; S.save();
    ui.sheet = ui.bio && !st().lock.credId ? { type: 'face' } : null; if (!ui.sheet) toast('Passcode set.'); render();
  },
  async pin(fd) {
    if (!(await L.checkPin(String(fd.get('old')), st().lock))) { ui.sheet.err = 'The current passcode is wrong.'; return render(); }
    if (!/^\d{6,8}$/.test(String(fd.get('pin')))) { ui.sheet.err = 'The passcode must be 6 to 8 digits.'; return render(); }
    const h = await L.hashPin(String(fd.get('pin'))); st().lock.pinHash = h.hash; st().lock.pinSalt = h.salt; S.save(); ui.sheet = null; toast('Passcode changed.'); render();
  },
  sub(fd) {
    const name = String(fd.get('name')).trim(), price = parseFloat(fd.get('price')), currency = fd.get('currency') === 'INR' ? 'INR' : 'USD', cycle = D.CYCLES[fd.get('cycle')] ? fd.get('cycle') : 'monthly', nextBill = String(fd.get('nextBill')), card = String(fd.get('card')).trim();
    if (!name || !(price >= 0) || !/^\d{4}-\d\d-\d\d$/.test(nextBill)) { ui.sheet.err = 'Fill in the name, the price and the next bill date.'; return render(); }
    let s = find(ui.sheet.id);
    if (s) { if (s.price !== price || s.cycle !== cycle) s.locked = true; Object.assign(s, { name, price, currency, cycle, nextBill, card }); }
    else {
      const svc = CATALOG.find(c => !c.loose && c.name.toLowerCase() === name.toLowerCase()) || findByName(name);
      const id = svc && !find(svc.id) ? svc.id : 'u:' + Date.now().toString(36);
      S.state.subs.push(s = { id, serviceId: svc ? svc.id : null, name, price, currency, cycle, since: t0(), payments: [], nextBill, status: 'active', conf: 'sure', card, sources: [] });
      S.state.ignored = st().ignored.filter(x => x !== id);
    }
    if (card && !st().cards.some(c => c.label === card)) st().cards.push({ label: card, currency });
    S.save(); ui.sheet = null; toast(name + ' saved.'); go('#/sub/' + encodeURIComponent(s.id));
  },
  async import(fd) {
    const file = fd.get('file'), label = String(fd.get('label')).trim() || 'Card', currency = fd.get('currency') === 'INR' ? 'INR' : 'USD', keep = { type: 'import', id: label, currency };
    if (!file || !file.size) { ui.sheet = { ...keep, err: 'Choose the statement file first.' }; return render(); }
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') { ui.sheet = { ...keep, err: 'That is a PDF. Download the statement as CSV instead.' }; return render(); }
    if (file.size > 8e6) { ui.sheet = { ...keep, err: 'That file is too large to be a statement.' }; return render(); }
    const res = S.importStatement(await file.text(), label, currency);
    if (res.error) { ui.sheet = { ...keep, err: res.error }; return render(); }
    ui.sheet = null; ui.openCard = label; toast('Read ' + plural(res.rows, 'charge') + ': ' + plural(res.added, 'new subscription') + ' found.'); go('#/accounts');
  },
  gmail(fd) {
    const id = String(fd.get('clientId')).trim();
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) { ui.sheet.err = 'That does not look like a Google client ID. It ends with .apps.googleusercontent.com'; return render(); }
    st().settings.clientId = id; S.save(); stamp(); G.startAuth(id, '');
  }
};
const changes = {
  limit(el) { st().settings.limit = Math.max(0, Math.min(99999, Math.round(+el.value || 0))); S.save(); render(); },
  rate(el) { const v = +el.value; if (v >= 20 && v <= 500) { st().settings.rate = v; st().settings.rateDate = ''; S.save(); render(); } },
  async restore(el) {
    const f = el.files[0]; if (!f) return; const had = !!st().profile, msg = S.importBackup(await f.text());
    if (msg) { if (had) toast(msg); else { ui.err = msg; render(); } return; }
    if (!had) { ui.err = ''; ui.creating = false; if (!st().profile) S.state.profile = { name: '', created: t0() }; S.state.lock.on = false; S.save(); toast('Backup loaded. Set a passcode in Settings to lock the app.'); }
    else toast('Backup loaded.');
    location.hash = '#/'; render();
  }
};

document.addEventListener('click', e => {
  if (e.target.hasAttribute && e.target.hasAttribute('data-scrim')) { ui.sheet = null; ui.menu = false; render(); return; }
  const el = e.target.closest && e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const fn = actions[el.dataset.act]; if (fn) { e.preventDefault(); fn(el); }
});
document.addEventListener('submit', e => { e.preventDefault(); const fn = forms[e.target.dataset.form]; if (fn) fn(new FormData(e.target)); });
document.addEventListener('change', e => { const k = e.target.dataset && e.target.dataset.change; if (k && changes[k]) changes[k](e.target); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && (ui.sheet || ui.menu)) { ui.sheet = null; ui.menu = false; render(); } });
addEventListener('hashchange', () => { ui.sheet = null; ui.menu = false; render(); if (!(wideQ.matches && route().name === 'sub')) scrollTo(0, 0); });
wideQ.addEventListener('change', render);
addEventListener('pagehide', () => { if (!ui.locked && st().profile) seen(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); if (!ui.locked && st().profile) seen(); return; }
  if (st().profile && st().lock.on && !ui.locked && hiddenAt && Date.now() - hiddenAt > Math.max(120000, (st().settings.lockAfter || 0) * 60000)) { ui.locked = true; ui.sheet = null; ui.pinMode = false; ui.err = ''; render(); if (ui.bio && st().lock.credId) tryFace(true); }
  else if (S.today() !== lastDay) { lastDay = S.today(); S.load(); render(); }
});

// ---------- start ----------
let lastDay = S.today();
(() => {
  if (RELAY) return;
  S.load();
  const auth = G.finishAuth();
  if (auth && auth.token) pendingAuth = auth;
  if (auth && auth.quietFail) syncFailed();
  const due = !auth && openSyncDue();
  if (due && NO_FRAME_COOKIES) {   // leave for Google before drawing anything; it sends the page straight back
    document.documentElement.className = st().settings.theme === 'light' ? 'light' : '';
    root.innerHTML = `<div class="gate"><span class="brand">DUEWISE</span><div class="gate-mid"><span class="spinner" style="border-color:var(--track);border-top-color:var(--text)"></span><p class="sub" style="font-size:15px">Syncing…</p></div></div>`;
    return G.startAuth(GOOGLE_CLIENT_ID, st().profile.email, 'signin', true);
  }
  ui.locked = !!(st().profile && (st().loggedOut || (st().lock.on && !(auth && !auth.quiet && returning()) && !(st().settings.lockAfter > 0 && away() < st().settings.lockAfter * 60000))));
  render();
  if (auth && auth.error) toast(auth.error);
  if (ui.locked && ui.bio && st().lock.credId && !st().loggedOut) tryFace(true);
  else if (st().profile && !ui.locked) afterUnlock();
  else if (!st().profile && pendingAuth && pendingAuth.purpose === 'signin') { const a = pendingAuth; pendingAuth = null; runSignIn(a.token, a.quiet, a.mail); }
  if (due) G.silentToken(GOOGLE_CLIENT_ID, st().profile.email).then(t => { if (!t) return syncFailed(); if (ui.locked) pendingAuth = { token: t.token, purpose: 'signin', quiet: true, mail: t.mail }; else runSignIn(t.token, true, t.mail); });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
