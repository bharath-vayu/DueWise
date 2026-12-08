// Unit tests for the subscription detection engine. Run: node test/detect.mjs
import assert from 'node:assert/strict';
import * as D from '../detect.js';
import { findByText, findBySender, findByName } from '../catalog.js';

const today = '2026-12-08';
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

ok('dates', () => {
  assert.equal(D.parseDate('12/08/2026', false), '2026-12-08');
  assert.equal(D.parseDate('08/12/2026', true), '2026-12-08');
  assert.equal(D.parseDate('2026-12-08'), '2026-12-08');
  assert.equal(D.parseDate('08 Dec 2026'), '2026-12-08');
  assert.equal(D.parseDate('8-Dec-26'), '2026-12-08');
  assert.equal(D.parseDate('Dec 8, 2026'), '2026-12-08');
  assert.equal(D.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(D.nextBillAfter('2026-11-12', 'monthly', today), '2026-12-12');
  assert.equal(D.nextBillAfter('2026-03-03', 'yearly', today), '2027-03-03');
});

ok('amounts', () => {
  assert.equal(D.parseAmount('$1,234.56'), 1234.56);
  assert.equal(D.parseAmount('(17.99)'), -17.99);
  assert.equal(D.parseAmount('-17.99'), -17.99);
  assert.equal(D.parseAmount('₹ 1,49,900.00'), 149900);
  assert.equal(D.parseAmount('299,00'), 299);
  assert.deepEqual(D.findMoney('Your total was $17.99 today'), { amount: 17.99, currency: 'USD' });
  assert.deepEqual(D.findMoney('Paid Rs. 299 for JioHotstar'), { amount: 299, currency: 'INR' });
  assert.deepEqual(D.findMoney('Amount: ₹1,499.00'), { amount: 1499, currency: 'INR' });
});

ok('catalog matching', () => {
  assert.equal(findByText('NETFLIX.COM 866-579-7172 CA').id, 'netflix');
  assert.equal(findByText('GOOGLE *YouTubePremium g.co/helppay').id, 'youtube');
  assert.equal(findByText('OPENAI *CHATGPT SUBSCR').id, 'chatgpt');
  assert.equal(findByText('AMAZON PRIME*2K4LL9 Amzn.com/bill').id, 'prime');
  assert.equal(findByText('AMZN Mktp US*2B7YT').id, 'amazon');
  assert.equal(findBySender('mailer.netflix.com').id, 'netflix');
  assert.equal(findByName('Your Spotify receipt').id, 'spotify');
  assert.equal(findByText('TRADER JOES #552'), null);
});

// A card statement in the common US card export shape: charges negative, payments positive.
const months = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11'];
let csv = 'Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n';
for (const m of months) {
  csv += `${m}/12/2026,${m}/13/2026,NETFLIX.COM,Entertainment,Sale,-${+m >= 10 ? '17.99' : '15.99'},\n`;
  csv += `${m}/15/2026,${m}/16/2026,SPOTIFY USA,Entertainment,Sale,-11.99,\n`;
  csv += `${m}/24/2026,${m}/25/2026,ANTHROPIC CLAUDE.AI SUBSCRIPTION,Shopping,Sale,-100.00,\n`;
  csv += `${m}/05/2026,${m}/06/2026,"TRADER JOE'S #552, MIAMI FL",Groceries,Sale,-${(40 + +m * 7.31).toFixed(2)},\n`;
  csv += `${m}/19/2026,${m}/19/2026,TRADER JOES #552 MIAMI FL,Groceries,Sale,-${(18 + +m * 3.7).toFixed(2)},\n`;
  csv += `${m}/03/2026,${m}/04/2026,CITY GYM MEMBERSHIP 0042,Health,Sale,-29.00,\n`;
  csv += `${m}/28/2026,${m}/28/2026,Payment Thank You - Web,,Payment,612.40,\n`;
}
csv += '03/03/2025,03/04/2025,AMAZON PRIME*1A2B3 Amzn.com/bill,Shopping,Sale,-139.00,\n03/03/2026,03/04/2026,AMAZON PRIME*9Z8Y7 Amzn.com/bill,Shopping,Sale,-139.00,\n';
csv += '11/20/2026,11/21/2026,AMZN Mktp US*2B7YT,Shopping,Sale,-23.18,\n06/02/2026,06/03/2026,SHELL OIL 5744,Gas,Sale,-41.00,\n';

ok('statement to charges', () => {
  const { txns, error } = D.statementToTxns(csv, 'USD');
  assert.equal(error, undefined);
  assert.ok(txns.every(t => t.amount > 0));
  assert.ok(!txns.some(t => /Payment Thank You/.test(t.desc)), 'card payments are not charges');
  assert.equal(txns.filter(t => /NETFLIX/.test(t.desc)).length, 11);
});

const { txns } = D.statementToTxns(csv, 'USD');
const subs = D.buildSubs(D.txnsToItems(txns, { currency: 'USD', card: 'Card ending 4821' }), today);
const by = id => subs.find(s => s.id === id);

ok('recurring detection', () => {
  const ids = subs.map(s => s.id).sort();
  assert.deepEqual(ids, ['claude', 'm:CITY GYM MEMBERSHIP', 'netflix', 'prime', 'spotify'].sort(), 'got ' + ids.join(', '));
  assert.equal(by('netflix').price, 17.99); assert.equal(by('netflix').cycle, 'monthly'); assert.equal(by('netflix').nextBill, '2026-12-12');
  assert.equal(by('prime').cycle, 'yearly'); assert.equal(by('prime').nextBill, '2027-03-03');
  assert.equal(by('m:CITY GYM MEMBERSHIP').name, 'City Gym Membership');
  assert.equal(by('claude').card, 'Card ending 4821');
  assert.ok(!subs.some(s => /TRADER/.test(s.id)), 'groceries are not a subscription');
  assert.ok(!subs.some(s => s.id === 'amazon'), 'a one-off Amazon order is not a subscription');
});

ok('totals and price change', () => {
  assert.equal(D.paidTotal(by('netflix')).toFixed(2), (15.99 * 9 + 17.99 * 2).toFixed(2));
  assert.deepEqual(D.priceChange(by('netflix')), { from: 15.99, to: 17.99, date: '2026-10-12' });
  assert.equal(D.priceChange(by('spotify')), null);
  assert.equal(D.monthlyAmount(by('prime')).toFixed(2), '11.58');
});

ok('indian statement with debit and credit columns', () => {
  let inr = 'Statement of account\nAccount: XXXX7730\n\nTxn Date,Value Date,Description,Ref No,Debit,Credit,Balance\n';
  for (const m of ['09', '10', '11']) inr += `20/${m}/2026,20/${m}/2026,UPI/NOVI DIGITAL/hotstar@icici/AutoPay,${m}99,299.00,,10000.00\n05/${m}/2026,05/${m}/2026,NEFT SALARY,${m}11,,50000.00,60000.00\n`;
  const r = D.statementToTxns(inr, 'INR'); assert.equal(r.txns.length, 3); assert.equal(r.txns[0].date, '2026-09-20');
  const s = D.buildSubs(D.txnsToItems(r.txns, { currency: 'INR', card: 'Account 7730' }), today);
  assert.equal(s.length, 1); assert.equal(s[0].id, 'hotstar'); assert.equal(s[0].currency, 'INR'); assert.equal(s[0].nextBill, '2026-12-20');
});

const mail = [
  { from: 'Netflix <info@mailer.netflix.com>', subject: 'Your Netflix receipt', snippet: 'Thanks for your payment of $17.99 on November 12', date: '2026-11-12', account: 'me@gmail.com' },
  { from: 'Netflix <info@mailer.netflix.com>', subject: 'Come back for less: 3 months at $9.99', snippet: 'A limited-time offer for returning members', date: '2026-12-06', account: 'me@gmail.com' },
  { from: 'JioHotstar <no-reply@hotstar.com>', subject: 'Payment successful', snippet: 'We received Rs. 299 for your JioHotstar subscription', date: '2026-10-20', account: 'me@gmail.com' },
  { from: 'JioHotstar <no-reply@hotstar.com>', subject: 'Payment successful', snippet: 'We received Rs. 299 for your JioHotstar subscription', date: '2026-11-20', account: 'me@gmail.com' },
  { from: 'Audible <account@audible.com>', subject: 'Your free trial has started', snippet: 'Your trial ends on December 10. After that it is $14.95 a month', date: '2026-11-10', account: 'me@gmail.com' },
  { from: 'Audible <account@audible.com>', subject: 'Your membership has been cancelled', snippet: 'We are sorry to see you go', date: '2026-12-07', account: 'me@gmail.com' },
  { from: 'Spotify <no-reply@spotify.com>', subject: 'Your Spotify receipt', snippet: 'Premium Individual $11.99 charged', date: '2026-11-15', account: 'me@gmail.com' },
  { from: 'A friend <friend@example.org>', subject: 'dinner?', snippet: 'I paid $40 for the tickets', date: '2026-11-30', account: 'me@gmail.com' }
];

ok('email receipts, trials, cancellations and offers', () => {
  const r = D.readEmails(mail);
  assert.equal(r.items.filter(i => i.key === 'hotstar').length, 2);
  assert.equal(r.offers.length, 1); assert.equal(r.offers[0].serviceId, 'netflix');
  assert.ok(r.events.some(e => e.type === 'cancel' && e.key === 'audible'));
  assert.ok(r.events.some(e => e.type === 'trial' && e.key === 'audible'));
  let s = D.buildSubs(r.items, today);
  assert.ok(s.find(x => x.id === 'hotstar' && x.currency === 'INR' && x.nextBill === '2026-12-20'));
  assert.ok(!s.some(x => x.id.startsWith('e:example')), 'a chat email with a dollar amount is not a subscription');
  s = D.applyEvents(s, r.events, today);
  const aud = s.find(x => x.id === 'audible'); assert.equal(aud.status, 'cancel_pending'); assert.equal(aud.cancelDate, '2026-12-07');
});

ok('merge card and email, keep user edits, confirm cancellation', () => {
  const r = D.readEmails(mail); let fromMail = D.applyEvents(D.buildSubs(r.items, today), r.events, today);
  let all = D.mergeSubs(subs, fromMail, today);
  const nf = all.find(s => s.id === 'netflix');
  assert.equal(nf.payments.length, 11, 'the email receipt and the card charge on the same day are one payment');
  assert.ok(nf.sources.includes('Card ending 4821') && nf.sources.includes('me@gmail.com'));
  nf.locked = true; nf.price = 20; all = D.mergeSubs(all, subs, today);
  assert.equal(all.find(s => s.id === 'netflix').price, 20, 'a price the user typed is kept');
  const aud = all.find(s => s.id === 'audible'); assert.equal(aud.status, 'cancel_pending');
  D.refresh(all, '2026-12-20'); assert.equal(aud.status, 'cancelled'); assert.equal(aud.confirmedCancelled, '2026-12-20');
  const sp = all.find(s => s.id === 'spotify'); D.refresh(all, '2027-01-02'); assert.equal(sp.nextBill, '2027-01-15');
});

console.log(`\n${n} test groups passed`);
