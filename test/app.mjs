// End-to-end check of the Duewise app in a real browser, at phone and desktop sizes.
// Run from the repo root with a static server on port 8099:  python3 -m http.server 8099 &  node test/app.mjs
// Google sign-in, the Gmail API, the rates service and Face ID are stood in for by local fakes.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';

const URL0 = 'http://localhost:8099/', SHOTS = process.env.SHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
// In a plain browser tab Face ID must not be offered; the lock is the passcode.
{ const tab = await ctx.newPage(); await tab.route(/fonts\.|google\.com|er-api/, r => r.abort()); await tab.goto(URL0); await tab.click('[data-act=create]'); await tab.fill('[name=name]', 'Tab'); await tab.fill('[name=pin]', '123456'); await tab.fill('[name=pin2]', '123456'); await tab.click('button[type=submit]');
  await tab.waitForSelector('.empty'); assert.equal(await tab.locator('.sheet').count(), 0, 'no Face ID offer in a browser tab'); await tab.evaluate(() => { location.hash = '#/settings'; }); await tab.waitForSelector('.limit'); assert.match(await tab.locator('.main').innerText(), /Passcode when opening/); assert.match(await tab.locator('.main').innerText(), /Account on this device only[\s\S]*Log out/);
  // log out of a device account, then sign in again with its username and passcode
  await tab.click('.main [data-act=logout]'); await tab.waitForSelector('form[data-form=unlock] [name=user]'); assert.match(await tab.locator('.gate').innerText(), /Sign in[\s\S]*Username[\s\S]*Passcode/);
  await tab.reload(); await tab.waitForSelector('form[data-form=unlock] [name=user]');   // still signed out after closing and reopening
  await tab.fill('[name=user]', 'someone'); await tab.fill('[name=pin]', '123456'); await tab.click('button[type=submit]'); await tab.waitForSelector('.err'); assert.match(await tab.locator('.err').innerText(), /Wrong username or passcode/);
  await tab.fill('[name=user]', 'tab'); await tab.fill('[name=pin]', '123456'); await tab.click('button[type=submit]'); await tab.waitForSelector('.empty'); assert.equal(await tab.evaluate(() => JSON.parse(localStorage.getItem('subs.v1')).loggedOut), false);
  await tab.reload(); await tab.waitForSelector('form[data-form=unlock]'); assert.equal(await tab.locator('[data-act=face]').count(), 0); await tab.evaluate(() => localStorage.clear()); await tab.close(); console.log('ok  browser tab: passcode only, no Face ID'); }
await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));   // from here on, behave like the Home Screen app
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
let n = 0; const ok = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const shot = async name => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const text = sel => page.locator(sel).first().innerText();

// ---- fakes for everything outside this machine ----
const icon = readFileSync(new URL('../icon-192.png', import.meta.url));
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
await ctx.route(/google\.com\/s2\/favicons/, r => /netflix|spotify/.test(r.request().url()) ? r.fulfill({ contentType: 'image/png', body: icon }) : r.abort());
await ctx.route(/open\.er-api\.com/, r => r.fulfill({ json: { rates: { INR: 90 } } }));
await ctx.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const GOOGLE_CLIENT_ID = '';" }));   // the first part tests the app with no built-in Google client
await ctx.route(/accounts\.google\.com\/o\/oauth2/, r => { const u = new URL(r.request().url()), q = u.searchParams;
  assert.equal(q.get('response_type'), 'token'); assert.equal(q.get('scope'), 'https://www.googleapis.com/auth/gmail.readonly'); assert.equal(q.get('redirect_uri'), URL0);
  r.fulfill({ status: 302, headers: { location: q.get('redirect_uri') + '#access_token=fake-token&token_type=Bearer&expires_in=3599&state=' + q.get('state') } }); });
const day = k => Date.now() - k * 86400000, b64 = s => Buffer.from(s).toString('base64url');
const MAIL = {
  h1: { from: 'Hulu <no-reply@hulumail.hulu.com>', subject: 'Your Hulu receipt', snippet: 'Thanks for your payment of $9.99', at: day(65) },
  h2: { from: 'Hulu <no-reply@hulumail.hulu.com>', subject: 'Your Hulu receipt', snippet: 'Thanks for your payment of $9.99', at: day(35) },
  h3: { from: 'Hulu <no-reply@hulumail.hulu.com>', subject: 'Your Hulu receipt', snippet: 'Thanks for your payment of $9.99', at: day(5) },
  z1: { from: 'ZEE5 <billing@zee5.com>', subject: 'Payment receipt', snippet: 'Your payment is complete. View details below.', body: '<html><style>p{color:red}</style><p>Plan: Premium</p><p>Total paid: &#8377;149.00</p></html>', at: day(40) },
  z2: { from: 'ZEE5 <billing@zee5.com>', subject: 'Payment receipt', snippet: 'Your payment is complete. View details below.', body: '<html><p>Plan: Premium</p><p>Total paid: &#8377;149.00</p></html>', at: day(10) },
  o1: { from: 'Spotify <no-reply@spotify.com>', subject: 'Save 50% off Premium Duo', snippet: 'A limited-time offer for you <script>alert(1)</script>', at: day(2) },
  c1: { from: 'YouTube <no-reply@youtube.com>', subject: 'Your YouTube Premium membership has been cancelled', snippet: 'We are sorry to see you go', at: day(0) },
  b1: { from: 'Chase <no.reply.alerts@chase.com>', subject: 'Your $24.99 transaction with PLANET FITNESS', snippet: 'You made a $24.99 transaction with PLANET FITNESS on card ending in 5544', at: day(33) },
  b2: { from: 'Chase <no.reply.alerts@chase.com>', subject: 'Your $24.99 transaction with PLANET FITNESS', snippet: 'You made a $24.99 transaction with PLANET FITNESS on card ending in 5544', at: day(3) },
  x1: { from: 'Mom <mom@example.org>', subject: 'lunch', snippet: 'I paid $30 for lunch', at: day(3) }
};
let gmailCalls = 0;
await ctx.route(/gmail\.googleapis\.com/, r => { gmailCalls++; const u = new URL(r.request().url());
  assert.equal(r.request().headers().authorization, 'Bearer fake-token');
  if (u.pathname.endsWith('/profile')) return r.fulfill({ json: { emailAddress: 'bharath.test@gmail.com' } });
  if (u.pathname.endsWith('/messages')) return r.fulfill({ json: { messages: Object.keys(MAIL).map(id => ({ id })) } });
  const m = MAIL[u.pathname.split('/').pop()], full = u.searchParams.get('format') === 'full';
  r.fulfill({ json: { snippet: m.snippet, internalDate: String(m.at), payload: { headers: [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject }], ...(full && m.body ? { mimeType: 'text/html', body: { data: b64(m.body) } } : {}) } } }); });
const cdp = await ctx.newCDPSession(page); await cdp.send('WebAuthn.enable');
const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

await ok('first open shows sign-up, wrong passcodes are refused', async () => {
  await page.goto(URL0); await page.waitForSelector('.gate'); await shot('01-welcome');
  await page.click('[data-act=create]'); await page.fill('[name=name]', 'Bharath'); await page.fill('[name=pin]', '123456'); await page.fill('[name=pin2]', '999999'); await page.click('button[type=submit]');
  assert.match(await text('.err'), /do not match/);
  await page.fill('[name=name]', 'Bharath'); await page.fill('[name=pin]', '1234'); await page.fill('[name=pin2]', '1234'); await page.click('button[type=submit]'); assert.equal(await page.locator('.gate form').count(), 1, 'a 4-digit passcode is not accepted');
  await page.fill('[name=name]', 'Bharath'); await page.fill('[name=pin]', '123456'); await page.fill('[name=pin2]', '123456'); await page.click('button[type=submit]');
});
await ok('Face ID is offered and can be turned on', async () => {
  await page.waitForSelector('.sheet [data-act=faceOn]'); await page.click('.sheet [data-act=faceOn]');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('subs.v1')).lock.credId.length > 10);
  assert.match(await text('#toast'), /Face ID is on/);
});
await ok('empty home offers the three ways in, sample data fills it', async () => {
  assert.match(await text('.empty'), /Scan Gmail[\s\S]*Import a card[\s\S]*Add one by hand/); await shot('02-empty');
  await page.click('[data-act=sample]'); await page.waitForSelector('.rows .row');
  await page.waitForFunction(() => document.querySelector('[data-total]').textContent === '≈ $181.86');
  assert.match(await text('.gauge-mid small'), /9 subscriptions/); assert.match(await text('.limit-tag'), /61% of your \$300 limit/);
  const cur = await page.locator('.cur').allInnerTexts(); assert.match(cur[0], /US dollars \(8\)[\s\S]*\$178\.54/); assert.match(cur[1], /Indian rupees \(1\)[\s\S]*₹299[\s\S]*≈ \$3\.32/);
  const rows = await page.locator('.rows .row').allInnerTexts();
  assert.match(rows[0], /Spotify[\s\S]*Bills today/); assert.match(rows[1], /YouTube Premium[\s\S]*Due in 2 days/); assert.match(rows[2], /Netflix[\s\S]*New offer · 3 months at \$9\.99/);
  assert.ok(await page.locator('.rows .row.today').count() === 1); assert.match(rows.join('|'), /JioHotstar[\s\S]*₹299[\s\S]*INR \/ month · ≈ \$3\.32/); assert.match(rows.join('|'), /Amazon Prime[\s\S]*USD \/ year · \$11\.58 a month/);
  await page.waitForSelector('.row .tile.has img'); assert.equal(await page.locator('.row .tile.has').count(), 2, 'real icons show where they load, letters where they do not');
  await shot('03-home');
});
await ok('tapping a subscription shows its detail', async () => {
  await page.click('.row:has-text("Netflix")'); await page.waitForSelector('.detail');
  const d = await text('.detail');
  for (const re of [/Netflix/, /\$17\.99/, /Due in 4 days/, /New offer found/, /Paid so far[\s\S]*\$259\.84[\s\S]*16 payments/, /Next 12 months[\s\S]*\$215\.88/, /Up \$2\.00 in/, /Card ending 4821/, /Last payment/, /Cancel in Netflix app/]) assert.match(d, re);
  await shot('04-detail');
});
await ok('cancel opens the service and tracks waiting for bank', async () => {
  await page.click('[data-sheet=cancel]'); assert.equal(await page.locator('.sheet a.btn').getAttribute('href'), 'https://www.netflix.com/account');
  await page.click('[data-act=cancelled]'); assert.match(await text('.detail'), /Waiting for bank[\s\S]*Cancelled, waiting for bank/);
  await page.click('.back'); await page.waitForSelector('.rows');
  await page.waitForFunction(() => document.querySelector('[data-total]').textContent === '≈ $163.87');
  await page.click('.row:has-text("Netflix")'); await page.click('[data-act=reactivate]'); assert.match(await text('.pill'), /Active/); await page.click('.back');
});
await ok('limit setting drives the ring text and color', async () => {
  await page.click('.limit-tag'); await page.waitForSelector('.limit');
  for (let k = 0; k < 10; k++) await page.click('[data-act=limit][data-d="-10"]');
  assert.match(await text('.track-l'), /\$181\.86 · 91%/); await shot('06-settings');
  await page.fill('[data-change=limit]', '150'); await page.locator('[data-change=limit]').blur(); await page.click('.back');
  assert.match(await text('.limit-tag'), /Over your \$150 limit by \$31\.86/);
  assert.equal(await page.locator('.limit-tag').evaluate(e => getComputedStyle(e).color), 'rgb(255, 90, 95)'); await shot('07-over-limit');
  await page.click('.limit-tag'); await page.fill('[data-change=limit]', '300'); await page.locator('[data-change=limit]').blur(); await page.click('.back');
});
await ok('a card statement adds what email missed', async () => {
  let csv = 'Transaction Date,Description,Amount\n'; const d = k => { const x = new Date(day(k)); return `${x.getMonth() + 1}/${x.getDate()}/${x.getFullYear()}`; };
  for (const k of [100, 70, 40, 10]) csv += `${d(k)},CITY GYM MEMBERSHIP 0042,-29.00\n${d(k + 3)},"TRADER JOE'S #552",-${(50 + k).toFixed(2)}\n${d(k - 2)},ADOBE *CREATIVE CLOUD,-22.99\n`;
  await page.click('.nav .plus'); await page.click('.sheet [data-sheet=import]');
  await page.setInputFiles('[name=file]', { name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }); await page.fill('[name=label]', 'Card ending 9001'); await page.click('.sheet button[type=submit]');
  await page.waitForSelector('.acct'); assert.match(await text('#toast'), /Read 12 charges: 2 new subscriptions found/);
  const card = await text('.acct:has-text("9001")'); assert.match(card, /2 subscriptions[\s\S]*\$51\.99[\s\S]*City Gym Membership[\s\S]*\$29\.00[\s\S]*Adobe[\s\S]*\$22\.99/); assert.doesNotMatch(card, /Trader/);
  await page.click('.acct-h:has-text("4821")'); assert.match(await text('.acct:has-text("4821")'), /8 subscriptions[\s\S]*Claude[\s\S]*\$100\.00/); await shot('08-accounts');
});
await ok('Gmail scan: sign-in round trip, receipts, body totals, offers, cancellations', async () => {
  await page.click('.pad > [data-act=scan]'); await page.waitForSelector('.sheet [name=clientId]'); await shot('09-gmail-setup');
  await page.fill('[name=clientId]', 'nope'); await page.click('.sheet button[type=submit]'); assert.match(await text('.sheet .err'), /does not look like/);
  await page.fill('[name=clientId]', '1234567890-abc.apps.googleusercontent.com'); await page.click('.sheet button[type=submit]');
  await page.waitForFunction(() => /new subscriptions? found/.test((document.getElementById('toast') || {}).textContent || ''), null, { timeout: 15000 });
  assert.match(await text('#toast'), /bharath\.test@gmail\.com: read 10 emails from the last year, 3 new subscriptions found/); assert.equal(page.url(), URL0 + '#/accounts');
  assert.match(await text('.inbox'), /bharath\.test@gmail\.com[\s\S]*2 subscriptions found/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('subs.v1'))), by = id => saved.subs.find(s => s.id === id);
  assert.equal(by('hulu').price, 9.99); assert.equal(by('hulu').cycle, 'monthly'); assert.equal(by('zee5').currency, 'INR'); assert.equal(by('zee5').price, 149, 'amount read from the email body');
  assert.equal(by('youtube').status, 'cancel_pending'); assert.equal(by('planetfitness').price, 24.99); assert.equal(by('planetfitness').card, 'Chase ending 5544', 'a bank alert is card data and names the card');
  assert.equal(saved.emails[0].rules, 3); assert.ok(!saved.subs.some(s => s.id.includes('example')));
  assert.ok(!JSON.stringify(saved).includes('fake-token'), 'the Google token is never stored');
  await page.evaluate(() => { location.hash = '#/offers'; }); await page.waitForSelector('.main .box.offer'); const o = await text('.main'); assert.match(o, /Save 50% off Premium Duo/); assert.match(o, /<script>alert\(1\)<\/script>/, 'email text is shown as text, not run');
  assert.equal(await page.locator('.main script').count(), 0); await shot('10-offers');
});
await ok('spending: by card and by shop, suggested sections, names that stick', async () => {
  await page.evaluate(() => { location.hash = '#/spending'; }); await page.waitForSelector('.main .seg');
  for (let k = 0; k < 5 && !(await page.locator('.acct-h:has-text("9001")').count()); k++) await page.click('[data-act=smonth][data-d="-1"]');
  assert.match(await text('.acct:has-text("9001")'), /Card ending 9001[\s\S]*1 purchase at 1 place[\s\S]*\$/, 'the card the statement was imported for lists its spending');
  await page.click('.acct-h:has-text("9001")'); assert.match(await text('.acct:has-text("9001")'), /Groceries[\s\S]*1 purchase/, 'a grocery store is suggested into Groceries');
  await page.click('.buy.shop'); assert.match(await text('.buys'), /Trader Joe's[\s\S]*\$/); assert.doesNotMatch(await text('.main'), /City Gym|Adobe/, 'subscriptions are not listed as purchases');
  await page.click('[data-act=sview][data-id=shop]'); await page.waitForSelector('.acct-h:has-text("Groceries")'); await page.click('.acct-h:has-text("Groceries")');
  await page.click('[data-sheet=section]'); await page.fill('.sheet [name=name]', 'Food at home'); await page.click('.sheet button[type=submit]'); await page.waitForSelector('.acct-h:has-text("Food at home")');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('subs.v1'))); assert.equal(saved.merchants["m:TRADER JOE'S"].section, 'Food at home'); assert.equal(saved.sectionNames.groceries, 'Food at home', 'other grocery stores will follow the new name');
  await page.click('.buy'); await page.fill('.sheet [name=name]', 'Trader Joe only'); await page.click('.sheet button[type=submit]'); await page.waitForSelector('.acct-h:has-text("Trader Joe only")'); await shot('16-spending');
});
await ok('menu: who is signed in, offers, settings, name', async () => {
  await page.evaluate(() => { location.hash = '#/'; }); await page.waitForSelector('.rows'); await page.click('.top [data-act=menu]'); await page.waitForSelector('.drawer');
  assert.match(await text('.drawer'), /Bharath[\s\S]*Account on this device only[\s\S]*Offers[\s\S]*Settings[\s\S]*Log out/); await shot('17-menu');
  await page.click('.drawer [data-sheet=name]'); await page.fill('.sheet [name=name]', 'Vayu'); await page.click('.sheet button[type=submit]'); await page.click('.top [data-act=menu]'); assert.match(await text('.drawer .who'), /Vayu/);
  await page.click('.drawer a[href="#/offers"]'); await page.waitForSelector('.main .box.offer'); assert.equal(await page.locator('.drawer').count(), 0);
});
await ok('upcoming bills', async () => {
  await page.click('.nav a[href="#/upcoming"]'); await page.waitForSelector('.track'); const u = await text('.main'); assert.match(u, /Upcoming bills[\s\S]*Still to pay in dollars[\s\S]*Still to pay in rupees/); assert.match(u, /Today[\s\S]*Spotify[\s\S]*Bills today/);
  await shot('11-upcoming'); await page.click('[data-act=month][data-d="1"]'); assert.match(await text('.main'), /To pay in dollars/);
});
await ok('add by hand, edit, remove', async () => {
  await page.click('.nav .plus'); await page.click('.sheet [data-sheet=sub]'); await page.fill('[name=name]', 'Gym <b>locker</b>'); await page.fill('[name=price]', '5'); await page.click('.sheet button[type=submit]');
  await page.waitForSelector('.detail'); assert.match(await text('.hero-t h1'), /Gym <b>locker<\/b>/); assert.match(await text('.detail'), /Added by hand/);
  await page.click('.detail [data-sheet=sub]'); await page.fill('[name=price]', '6.5'); await page.click('.sheet button[type=submit]'); assert.match(await text('.hero-t .price'), /\$6\.50/);
  await page.click('.detail [data-sheet=sub]'); await page.click('[data-act=askRemove]'); await page.click('[data-act=remove]'); await page.waitForSelector('.rows'); assert.doesNotMatch(await text('.rows'), /locker/);
});
await ok('lock: Face ID on open, passcode fallback, switch off in settings', async () => {
  await page.reload(); await page.waitForSelector('.rows', { timeout: 8000 });   // the fake Face ID says yes
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await page.reload(); await page.waitForSelector('.lock-ic'); assert.equal(await page.locator('.rows').count(), 0, 'nothing shows behind the lock'); await shot('12-lock');
  await page.click('[data-act=pinMode]'); await page.fill('[name=pin]', '000000'); await page.click('button[type=submit]'); assert.match(await text('.err'), /Wrong passcode/);
  await page.fill('[name=pin]', '123456'); await page.click('button[type=submit]'); await page.waitForSelector('.rows');
  await page.evaluate(() => { location.hash = '#/settings'; }); await page.click('[data-act=lockToggle]'); await page.reload(); await page.waitForSelector('.limit');
  assert.equal(await page.locator('.lock-ic').count(), 0, 'with the switch off it opens straight in');
});
await ok('light theme, backup round trip', async () => {
  await page.click('[data-act=theme]'); assert.equal(await page.evaluate(() => document.documentElement.className), 'light');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export]')]); const file = await dl.path(), json = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(json.app, 'subscriptions'); assert.equal(json.data.lock.pinHash, '', 'the passcode is not written into the backup');
  await page.click('.back'); await shot('13-home-light');
});
await ok('desktop: rail, list and detail side by side', async () => {
  await page.setViewportSize({ width: 1280, height: 900 }); await page.click('[data-act=theme]'); await page.click('.row:has-text("Netflix")');
  await page.waitForSelector('.side .detail'); assert.ok(await page.locator('.main .rows').isVisible()); assert.match(await text('.side'), /Netflix[\s\S]*Paid so far/);
  const nav = await page.locator('.nav').boundingBox(), main = await page.locator('.main').boundingBox(), side = await page.locator('.side').boundingBox();
  assert.ok(nav.x < main.x && main.x + main.width <= side.x, 'three columns'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  await shot('14-desktop'); await page.setViewportSize({ width: 820, height: 1180 }); await page.goto(URL0 + '#/'); await page.waitForSelector('.rows'); await shot('15-ipad');
  for (const w of [320, 390]) { await page.setViewportSize({ width: w, height: 800 }); for (const h of ['#/', '#/offers', '#/upcoming', '#/accounts', '#/settings']) { await page.goto(URL0 + h); await page.waitForSelector('.main'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${w} on ${h}`); } }
});

// ---- Continue with Google: two "devices" sharing one Drive copy ----
const drive = { body: null, scopes: [] };
async function device(standalone, userAgent) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, ...(userAgent ? { userAgent } : {}) });
  if (standalone) await c.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await c.route(/fonts\.|google\.com\/s2|er-api/, r => r.abort());
  await c.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const GOOGLE_CLIENT_ID = 'test-123.apps.googleusercontent.com';" }));
  await c.route(/accounts\.google\.com\/o\/oauth2/, r => { const q = new URL(r.request().url()).searchParams; drive.scopes.push(q.get('scope')); assert.equal(q.get('client_id'), 'test-123.apps.googleusercontent.com');
    r.fulfill({ status: 302, headers: { location: q.get('redirect_uri') + '#access_token=drive-token&token_type=Bearer&expires_in=3599&scope=' + encodeURIComponent(q.get('scope')) + '&state=' + q.get('state') } }); });
  await c.route(/gmail\.googleapis\.com/, r => r.fulfill({ json: new URL(r.request().url()).pathname.endsWith('/profile') ? { emailAddress: 'bharath.test@gmail.com' } : { messages: [] } }));
  await c.route(/^https:\/\/www\.googleapis\.com/, r => { const req = r.request(), u = new URL(req.url());
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH' } });
    assert.equal(req.headers().authorization, 'Bearer drive-token', req.method() + ' ' + req.url());
    if (u.pathname.endsWith('/userinfo')) return r.fulfill({ json: { email: 'bharath.test@gmail.com', given_name: 'Bharath' } });
    if (u.pathname.startsWith('/upload/')) { const raw = (req.postDataBuffer() || Buffer.from('')).toString('utf8'), m = raw.match(/name="file"[\s\S]*?\r\n\r\n([\s\S]*?)\r\n--/); drive.body = JSON.parse(m ? m[1] : raw); return r.fulfill({ json: { id: 'f1' } }); }
    if (u.pathname.endsWith('/files')) { assert.equal(u.searchParams.get('spaces'), 'appDataFolder'); return r.fulfill({ json: { files: drive.body ? [{ id: 'f1' }] : [] } }); }
    r.fulfill({ json: drive.body }); });
  const pg = await c.newPage(); pg.on('pageerror', e => errors.push(String(e))); await pg.goto(URL0); return pg;
}
const toastOf = pg => pg.locator('#toast').innerText();
await ok('Google sign-in creates the account and saves to Drive', async () => {
  const a = await device(true); assert.match(await a.locator('.gate').innerText(), /Sign in with Google[\s\S]*Create an account on this device only/);
  await a.click('[data-act=google]'); await a.waitForSelector('.sheet form[data-form=setlock]', { timeout: 15000 }); assert.match(await toastOf(a), /Signed in as bharath\.test@gmail\.com/);
  assert.match(drive.scopes[0], /drive\.appdata/); assert.match(drive.scopes[0], /gmail\.readonly/, 'one Google prompt covers sign-in and reading mail');
  await a.waitForFunction(() => { const e = JSON.parse(localStorage.getItem('subs.v1')).emails[0]; return e && e.email === 'bharath.test@gmail.com' && e.rules === 3; }, null, { timeout: 10000 });   // its inbox was read right after sign-in, with no second prompt
  await a.fill('[name=pin]', '246802'); await a.click('.sheet button[type=submit]'); await a.waitForSelector('.sheet [data-act=faceOn]'); await a.click('.sheet [data-act=close]');
  await a.click('.empty [data-sheet=sub]'); await a.fill('[name=name]', 'Hulu'); await a.fill('[name=price]', '9.99'); await a.click('.sheet button[type=submit]'); await a.waitForSelector('.detail');
  await a.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('subs.v1')); return s.syncedAt >= s.updatedAt && s.driveId === 'f1'; }, null, { timeout: 10000 });
  assert.equal(drive.body.subs.length, 1); assert.equal(drive.body.subs[0].id, 'hulu'); assert.equal(drive.body.lock, undefined, 'the passcode never leaves the device'); assert.equal(drive.body.profile.email, 'bharath.test@gmail.com');
  await a.context().close();
});
await ok('a second device signs in and gets the same data, then both sides join', async () => {
  const b = await device(false); await b.click('[data-act=google]'); await b.waitForSelector('.rows .row', { timeout: 15000 });
  assert.match(await b.locator('.rows').innerText(), /Hulu[\s\S]*\$9\.99/); assert.match(await toastOf(b), /1 subscription in sync/);
  await b.click('.sheet [data-act=close]'); await b.evaluate(() => { location.hash = '#/settings'; }); await b.waitForSelector('.limit'); assert.match(await b.locator('.main').innerText(), /Bharath[\s\S]*bharath\.test@gmail\.com[\s\S]*Log out[\s\S]*Saved to your Google Drive/);
  // the other device adds something meanwhile; reopening this one pulls it with nothing tapped, and what is added here goes up by itself
  drive.body.subs.push({ ...drive.body.subs[0], id: 'spotify', serviceId: 'spotify', name: 'Spotify', price: 11.99 }); drive.body.updatedAt = Date.now();
  await b.evaluate(() => { localStorage.removeItem('subs.autosync'); location.hash = '#/'; }); await b.reload();
  await b.waitForFunction(() => /Spotify/.test((document.querySelector('.rows') || {}).textContent || ''), null, { timeout: 15000 });
  await b.click('.nav .plus'); await b.click('.sheet [data-sheet=sub]'); await b.fill('[name=name]', 'Notion'); await b.fill('[name=price]', '10'); await b.click('.sheet button[type=submit]'); await b.waitForSelector('.detail');
  await b.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('subs.v1')); return s.syncedAt >= s.updatedAt; }, null, { timeout: 10000 });
  assert.deepEqual(drive.body.subs.map(x => x.id).sort(), ['hulu', 'notion', 'spotify']); await b.click('.back'); await b.waitForSelector('.rows'); assert.doesNotMatch(await b.locator('.main').innerText(), /not in your Google Drive yet/);
  // opening again when nothing changed: the background sync must not redraw the screen
  await b.context().addInitScript(() => { window.__draws = 0; new MutationObserver(list => { window.__draws += list.filter(m => m.target.id === 'app' && m.addedNodes.length).length; }).observe(document, { childList: true, subtree: true }); });
  const settled = () => b.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('subs.v1')); return Date.now() - (+localStorage.getItem('subs.autosync') || 0) < 60000 && s.syncedAt >= s.updatedAt; }, null, { timeout: 15000 });
  await b.evaluate(() => localStorage.removeItem('subs.autosync')); await b.reload(); await b.waitForSelector('.rows .row'); await settled(); await b.waitForTimeout(3500); await settled();   // one opening to let everything reach Drive
  const trips = drive.scopes.length; await b.evaluate(() => localStorage.removeItem('subs.autosync')); await b.reload(); await b.waitForSelector('.rows .row');
  await b.waitForFunction(() => Date.now() - (+localStorage.getItem('subs.autosync') || 0) < 60000 && JSON.parse(localStorage.getItem('subs.v1')).syncedAt > Date.now() - 20000, null, { timeout: 15000 }); await b.waitForTimeout(1500);
  assert.equal(drive.scopes.length, trips + 1, 'it did sync'); assert.equal(await b.evaluate(() => window.__draws), 1, 'the screen was drawn once, not again after the sync');
  await b.evaluate(() => { location.hash = '#/settings'; }); await b.waitForSelector('.limit'); await b.click('[data-sheet=signout]'); assert.match(await b.locator('.sheet').innerText(), /Log out\?[\s\S]*stays in your Google Drive/);
  await b.click('.sheet [data-act=erase]'); await b.waitForSelector('.gate [data-act=google]'); assert.equal(await b.evaluate(() => localStorage.getItem('subs.v1')), null, 'logging out leaves nothing on the device');
  await b.context().close();
});
await ok('on an iPhone the sync on opening makes the trip itself and still needs no tap', async () => {
  const c = await device(false, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1');
  await c.click('[data-act=google]'); await c.waitForSelector('.rows .row', { timeout: 15000 }); await c.click('.sheet [data-act=close]');
  drive.body.subs.push({ ...drive.body.subs[0], id: 'hulu2', serviceId: null, name: 'Gym Pass', price: 30 }); drive.body.updatedAt = Date.now(); const before = drive.scopes.length;
  await c.evaluate(() => localStorage.removeItem('subs.autosync')); await c.reload(); await c.waitForFunction(() => /Gym Pass/.test((document.querySelector('.rows') || {}).textContent || ''), null, { timeout: 15000 });
  assert.equal(drive.scopes.length, before + 1, 'one quiet trip to Google');
  await c.reload(); await c.waitForSelector('.rows .row'); assert.equal(drive.scopes.length, before + 1, 'and not again for hours, because on an iPhone the trip is visible');
  await c.context().close();
});
await ok('data saved by the first version is cleaned up: store mail is not a membership, old offers are dropped', async () => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 } }); await c.route(/fonts\.|google\.com\/s2|er-api/, r => r.abort()); const pg = await c.newPage(); await pg.goto(URL0);
  await pg.evaluate(() => { const pay = (d, a, src) => ({ d, a, src }), sub = (id, name, payments, extra) => ({ id, serviceId: id, name, price: payments[payments.length - 1].a, currency: 'USD', cycle: 'monthly', since: payments[0].d, payments, nextBill: '2099-01-01', status: 'active', conf: 'sure', card: '', sources: ['me@gmail.com'], ...extra });
    localStorage.setItem('subs.v1', JSON.stringify({ v: 1, profile: { name: 'Old' }, lock: { on: false }, settings: {}, ignored: [], emails: [], cards: [], ledger: [], offers: [{ id: 'amazon:x', serviceId: 'prime', name: 'Amazon Prime', title: '60% off headphones', date: new Date().toISOString().slice(0, 10) }],
      subs: [sub('prime', 'Amazon Prime', [pay('2026-10-01', 23.18, 'email'), pay('2026-11-01', 7.58, 'email')]), sub('uberone', 'Uber One', [pay('2026-10-03', 9.99, 'card'), pay('2026-11-03', 9.99, 'card'), pay('2026-11-20', 31.4, 'email')]), sub('netflix', 'Netflix', [pay('2026-10-12', 17.99, 'email'), pay('2026-11-12', 17.99, 'email')])] })); });
  await pg.reload(); await pg.waitForSelector('.rows .row'); const rows = await pg.locator('.rows').innerText();
  assert.doesNotMatch(rows, /Amazon Prime/); assert.match(rows, /Uber One[\s\S]*\$9\.99/); assert.match(rows, /Netflix[\s\S]*\$17\.99/);
  await pg.evaluate(() => { location.hash = '#/offers'; }); await pg.waitForSelector('.empty'); assert.match(await pg.locator('.main').innerText(), /No offers right now/);
  await pg.click('.nav a[href="#/"]'); await pg.evaluate(() => { location.hash = '#/settings'; }); await pg.waitForSelector('.limit'); await pg.click('[data-act=lockToggle]'); await pg.fill('.sheet [name=pin]', '135790'); await pg.click('.sheet button[type=submit]');
  await pg.waitForSelector('[data-act=lockAfter]'); assert.match(await pg.locator('[data-act=lockAfter]').innerText(), /Every time/); await pg.reload(); await pg.waitForSelector('form[data-form=unlock]');
  for (let k = 0; k < 5; k++) { await pg.fill('[name=pin]', '000000'); await pg.click('button[type=submit]'); await pg.waitForFunction(() => document.querySelector('.err') && document.querySelector('[name=pin]').value === ''); }
  await pg.reload(); await pg.fill('[name=pin]', '135790'); await pg.click('button[type=submit]'); assert.match(await pg.locator('.err').innerText(), /Too many tries/, 'the lockout survives a reload');
  await pg.evaluate(() => { const s = JSON.parse(localStorage.getItem('subs.v1')); s.lock.until = 0; s.lock.fails = 0; localStorage.setItem('subs.v1', JSON.stringify(s)); }); await pg.reload();
  await pg.fill('[name=pin]', '135790'); await pg.click('button[type=submit]'); await pg.waitForSelector('.limit'); await pg.click('[data-act=lockAfter]'); assert.match(await pg.locator('[data-act=lockAfter]').innerText(), /15 minutes/);
  await pg.reload(); await pg.waitForSelector('.limit'); assert.equal(await pg.locator('form[data-form=unlock]').count(), 0, 'within the chosen time it opens without asking');
  await c.close();
});
assert.deepEqual(errors, [], 'no script errors');
await browser.close();
console.log(`\n${n} checks passed`);
