// Read-only Gmail scan, run entirely in the browser.
// Sign-in is a redirect to Google and back. The access token is held in memory for the scan and never stored.
import { CATALOG } from './catalog.js';
import { iso, addDays, findTotal, parseAlert } from './detect.js';

const SCOPES = { gmail: 'https://www.googleapis.com/auth/gmail.readonly', signin: 'openid email profile https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/gmail.readonly' }, API = 'https://gmail.googleapis.com/gmail/v1/users/me/';
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

// Leave for Google's consent page. The page reloads when Google sends the person back.
// purpose 'signin' asks once for everything the main account needs: who the person is, the app's own Drive folder, and reading mail.
// purpose 'gmail' asks only to read mail, for extra inboxes.
const newNonce = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
// silent: ask Google not to show anything. It answers at once, with access if the person is still signed in and has agreed before, or with an error.
function authUrl(clientId, hint, purpose, silent, nonce) {
  const p = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(), response_type: 'token', scope: SCOPES[purpose], state: nonce });
  if (hint) p.set('login_hint', hint); else p.set('prompt', 'select_account');
  if (silent) p.set('prompt', 'none');
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
}
export function startAuth(clientId, hint, purpose = 'gmail', silent = false) {
  const nonce = newNonce();
  sessionStorage.setItem('subs.oauth', nonce + '|' + purpose + '|' + (silent ? 'quiet' : ''));
  location.assign(authUrl(clientId, hint, purpose, silent, nonce));
}

// The same silent question to Google, asked from a hidden frame so the screen never changes. Google answers by loading this app's own
// address inside the frame, and that copy hands the answer to the real page (relayIfFramed). Browsers that block cross-site cookies in
// frames (Safari, every iPhone browser) cannot do this; there the page itself has to make the trip.
export function relayIfFramed() {
  let mine = false; try { mine = window.parent !== window && window.parent.location.origin === location.origin; } catch (e) {}
  if (!mine || !/^#(access_token|error|state)=/.test(location.hash)) return false;
  window.parent.postMessage({ duewiseAuth: location.hash.slice(1) }, location.origin); return true;
}
export function silentToken(clientId, hint) {
  return new Promise(resolve => {
    const nonce = newNonce(), frame = document.createElement('iframe'); let done = false;
    const finish = v => { if (done) return; done = true; removeEventListener('message', onMsg); frame.remove(); resolve(v); };
    const onMsg = e => { if (e.origin !== location.origin || !e.data || typeof e.data.duewiseAuth !== 'string') return; const p = new URLSearchParams(e.data.duewiseAuth);
      finish(p.get('state') === nonce && p.get('access_token') ? { token: p.get('access_token'), mail: /gmail\.readonly/.test(p.get('scope') || '') } : null); };
    addEventListener('message', onMsg); setTimeout(() => finish(null), 8000);
    frame.hidden = true; frame.setAttribute('aria-hidden', 'true'); frame.src = authUrl(clientId, hint, 'signin', true, nonce); document.body.append(frame);
  });
}

// Called on every load. If Google just sent the person back, return { token, purpose } or { error }; otherwise null.
export function finishAuth() {
  const h = location.hash;
  if (!/^#(access_token|error|state)=/.test(h)) return null;
  const p = new URLSearchParams(h.slice(1)), [nonce, purpose, quiet] = (sessionStorage.getItem('subs.oauth') || '').split('|');
  sessionStorage.removeItem('subs.oauth');
  history.replaceState(null, '', location.pathname + location.search + (purpose === 'gmail' ? '#/accounts' : '#/'));
  if (p.get('error') && quiet) return { quietFail: true };
  if (p.get('error')) return { error: p.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google sign-in failed: ' + p.get('error') };
  if (!nonce || p.get('state') !== nonce) return { error: 'Google sign-in could not be checked. Try again.' };
  return p.get('access_token') ? { token: p.get('access_token'), purpose, quiet: !!quiet, mail: /gmail\.readonly/.test(p.get('scope') || '') } : { error: 'Google did not return access.' };
}

async function api(token, path) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(API + path, { headers: { Authorization: 'Bearer ' + token } });
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status === 403 || r.status >= 500) && attempt < 3) { await new Promise(res => setTimeout(res, 800 * (attempt + 1))); continue; }
    if (r.status === 401) throw new Error('Google access expired. Scan again.');
    if (r.status === 403) throw new Error('Gmail refused the request. Check that the Gmail API is enabled for your Google project.');
    throw new Error('Gmail error ' + r.status);
  }
}
async function pool(list, size, fn) { const out = new Array(list.length); let i = 0; await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]).catch(() => null); } })); return out; }

const decode = s => String(s || '').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const header = (msg, name) => { const h = ((msg.payload && msg.payload.headers) || []).find(x => x.name.toLowerCase() === name); return h ? h.value : ''; };
function bodyText(payload) {
  const parts = []; (function walk(p) { if (!p) return; if (p.body && p.body.data && /^text\/(plain|html)/.test(p.mimeType || '')) parts.push(p); (p.parts || []).forEach(walk); })(payload);
  const pick = parts.find(p => p.mimeType.startsWith('text/plain')) || parts[0]; if (!pick) return '';
  let t = ''; try { t = new TextDecoder().decode(Uint8Array.from(atob(pick.body.data.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))); } catch (e) { return ''; }
  if (pick.mimeType.startsWith('text/html')) t = t.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  return decode(t).replace(/\s+/g, ' ').slice(0, 8000);
}

// Subject words for receipts and account notices, and for the charge alerts banks and cards send.
const WORDS = ['receipt', 'invoice', 'subscription', 'renewal', 'renews', 'renewed', 'payment', 'membership', 'trial', 'billing', 'billed', 'charged', 'cancelled', 'canceled', 'price', 'order', 'plan', 'premium'];
const ALERTS = ['transaction', 'purchase', 'spent', 'debited', 'alert', 'charge', '"credit card"', '"debit card"'];
export const RULES = 3;   // raise when the reading rules change, so inboxes scanned under older rules are read in full once more

// Scan one inbox. onProgress(done, total). sinceFor(email) returns the day to start from for an inbox already read, or '' for the full year.
// Returns { email, messages, full } with messages in the shape detect.readEmails expects.
export async function scan(token, onProgress = () => {}, sinceFor = () => '') {
  const email = (await api(token, 'profile')).emailAddress, since = sinceFor(email);
  const range = since ? 'after:' + addDays(since, -7).replace(/-/g, '/') : 'newer_than:400d';
  const subj = list => '{' + list.map(w => 'subject:' + w).join(' ') + '}', senders = CATALOG.filter(s => !s.loose && !s.strict).map(s => s.domain).join(' OR ');
  const queries = [range + ' -in:chats ' + subj(WORDS), range + ' -in:chats ' + subj(ALERTS), range + ' -category:promotions -category:social from:(' + senders + ')', 'newer_than:45d from:(' + CATALOG.filter(s => !s.loose).map(s => s.domain).join(' OR ') + ')'];
  const ids = new Set();
  for (const q of queries) {
    let page = '';
    for (let n = 0; n < 12 && ids.size < 9000; n++) { const r = await api(token, 'messages?maxResults=500&q=' + encodeURIComponent(q) + (page ? '&pageToken=' + page : '')); (r.messages || []).forEach(m => ids.add(m.id)); onProgress(0, ids.size); page = r.nextPageToken; if (!page) break; }
  }
  const list = [...ids].slice(0, 9000); let done = 0, full = 0;
  const messages = (await pool(list, 6, async id => {
    let msg = await api(token, 'messages/' + id + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject');
    const out = { from: header(msg, 'from'), subject: header(msg, 'subject'), snippet: decode(msg.snippet), date: iso(new Date(+msg.internalDate)), account: email };
    // A receipt whose preview shows no amount: open the message itself to find the total.
    // Also when the preview shows a price but no total: the total with tax is further down.
    // A bank alert already carries the charged amount, so it is not opened.
    const text = out.subject + ' . ' + out.snippet;
    if (/receipt|invoice|payment|renew|billed|charged|order/i.test(out.subject) && !findTotal(text) && !parseAlert(text) && full < 1200) { full++; msg = await api(token, 'messages/' + id + '?format=full'); out.body = bodyText(msg.payload); }
    onProgress(++done, list.length);
    return out;
  })).filter(Boolean);
  return { email, messages, full: !since };
}
