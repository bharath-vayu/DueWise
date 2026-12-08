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


ok('store emails are not the membership unless they say so', () => {
  const day = k => D.addDays(today, -k), from = 'Amazon.com <auto-confirm@amazon.com>';
  const orders = [70, 41, 9].map((k, i) => ({ from, subject: 'Your Amazon.com order of "USB cable"', snippet: 'Order total: $' + [23.18, 51.02, 7.58][i], date: day(k), account: 'me@gmail.com' }));
  let r = D.readEmails(orders); assert.equal(r.items.length, 3, 'each order is read as a purchase'); assert.ok(r.items.every(i => i.key === 'amazon'), 'orders stay plain Amazon');
  assert.equal(D.readEmails([{ ...orders[0], subject: 'Your Amazon.com order has shipped' }]).items.length, 0, 'a shipping notice is not a second purchase');
  assert.equal(D.buildSubs(r.items, today).length, 0, 'three different orders are not a subscription');
  const prime = [65, 35, 5].map(k => ({ from, subject: 'Your Amazon Prime membership payment', snippet: 'We charged $14.99 plus tax. Total: $16.04', date: day(k), account: 'me@gmail.com' }));
  r = D.readEmails([...orders, ...prime]); const subs = D.buildSubs(r.items, today);
  assert.equal(subs.length, 1); assert.equal(subs[0].id, 'prime'); assert.equal(subs[0].price, 16.04, 'the total with tax, not an order amount');
  const uber = [1, 2, 3].map(k => ({ from: 'Uber Receipts <noreply@uber.com>', subject: 'Your Tuesday trip with Uber', snippet: 'Total $' + (11 + k * 7), date: day(k * 30), account: 'me@gmail.com' }));
  assert.ok(!D.readEmails(uber).items.some(i => i.key === 'uberone'), 'ride receipts are not Uber One');
});

ok('totals include tax', () => {
  assert.deepEqual(D.findTotal('Max plan $100.00 Subtotal $100.00 Tax (18%) $18.00 Total $118.00 Amount paid $118.00'), { amount: 118, currency: 'USD' });
  assert.deepEqual(D.findTotal('Total excluding tax $100.00 Total $118.00'), { amount: 118, currency: 'USD' });
  assert.deepEqual(D.findTotal('Total savings $40.00 Order total: ₹1,499.00'), { amount: 1499, currency: 'INR' });
  assert.equal(D.findTotal('Premium Individual $11.99'), null);
  const stripe = k => ({ from: 'Anthropic, PBC <receipts@mail.anthropic.com>', subject: 'Your receipt from Anthropic, PBC', snippet: 'Max plan $100.00', body: 'Receipt Max plan $100.00 Subtotal $100.00 Tax $18.00 Total $118.00 Amount paid $118.00', date: D.addDays(today, -k), account: 'me@gmail.com' });
  const fresh = D.buildSubs(D.readEmails([stripe(64), stripe(34), stripe(4)]).items, today)[0]; assert.equal(fresh.id, 'claude'); assert.equal(fresh.price, 118);
  // an earlier scan saved $100 for the same days; the new reading replaces it instead of sitting beside it
  const old = { ...fresh, price: 100, payments: fresh.payments.map(p => ({ ...p, a: 100 })) };
  const merged = D.mergeSubs([old], [fresh], today)[0]; assert.equal(merged.payments.length, 3); assert.equal(merged.price, 118); assert.equal(D.paidTotal(merged), 354);
});

ok('offers are subscription discounts only', () => {
  const yes = ['Come back for less: 3 months at $9.99', 'Save 50% off Premium Duo', 'Get 3 months free when you rejoin', 'Special offer: annual plan at half price', '40% off your first year of membership'];
  const no = ['Up to 60% off headphones. Shop now', 'Your order has shipped', 'New on Netflix this week', 'Your plan renews on Dec 12 at $17.99 a month', '20% off gift cards this weekend', 'Sale: 30% off items in your cart'];
  for (const t of yes) assert.ok(D.offerLike(t), 'should be an offer: ' + t);
  for (const t of no) assert.ok(!D.offerLike(t), 'should not be an offer: ' + t);
  const r = D.readEmails([{ from: 'Amazon <store-news@amazon.com>', subject: 'Save 30% off your next plan upgrade', snippet: '', date: today, account: 'a' }, { from: 'Spotify <no-reply@spotify.com>', subject: 'Your Spotify receipt', snippet: 'Premium plan, 3 months at $9.99 charged', date: today, account: 'a' }]);
  assert.equal(r.offers.length, 0, 'a store newsletter and a receipt are not offers');
});

ok('bank and card charge alerts', () => {
  const cases = [
    ['You made a $16.04 transaction with AMAZON PRIME*2K4LL9', 16.04, 'USD', 'prime', ''],
    ['A $17.99 transaction was made at NETFLIX.COM on card ending in 4821', 17.99, 'USD', 'netflix', '4821'],
    ['As requested, we are notifying you that on DEC 5, at NETFLIX.COM, a pending authorization or purchase in the amount of $17.99 was placed or charged on your account', 17.99, 'USD', 'netflix', ''],
    ['Credit card transaction exceeds alert limit you set. Amount: $11.99 Card ending in: 1234 Where: SPOTIFY USA When: December 5', 11.99, 'USD', 'spotify', '1234'],
    ['You made a credit card purchase of $29.00 at CITY GYM MEMBERSHIP 0042.', 29, 'USD', 'm:CITY GYM MEMBERSHIP', ''],
    ['Rs.299.00 has been debited from account **7730 to VPA hotstar@icici NOVI DIGITAL on 20-11-26', 299, 'INR', 'hotstar', '7730'],
    ['Your ICICI Bank Credit Card XX1234 has been used for a transaction of INR 299.00 on Nov 20, 2026 at NOVI DIGITAL.', 299, 'INR', 'hotstar', '1234'],
    ['Rs.149 spent on your SBI Credit Card ending 5566 at ZEE5 on 20/11/26', 149, 'INR', 'zee5', '5566'],
    ['Paid ₹299 to JioHotstar', 299, 'INR', 'hotstar', '']
  ];
  for (const [text, amount, currency, key, last4] of cases) {
    const a = D.parseAlert(text); assert.ok(a, 'not read: ' + text); assert.equal(a.amount, amount, text); assert.equal(a.currency, currency, text); assert.equal(a.last4, last4, text);
    const it = D.readEmails([{ from: 'Bank Alerts <alerts@examplebank.com>', subject: 'Transaction alert', snippet: text, date: today, account: 'me@gmail.com' }]).items[0];
    assert.equal(it.key, key, text); assert.equal(it.src, 'card'); assert.equal(it.card, last4 ? 'Card ending ' + last4 : 'Bank Alerts');
  }
  for (const text of ['Your payment of $612.40 has been received. Thank you for your payment.', 'Your $50.00 transaction at SHELL OIL was declined', 'A refund of $17.99 from NETFLIX.COM was credited', 'Your statement is ready. Minimum payment due $35.00', 'The $9.99 was charged to your account ending 4821'])
    assert.equal(D.parseAlert(text), null, 'should be ignored: ' + text);
  // a year of monthly alerts makes the subscription, on the right card, and the bank amount beats the emailed receipt without tax
  const day = k => D.addDays(today, -k), alert = k => ({ from: 'Chase <no.reply.alerts@chase.com>', subject: 'Your $118.00 transaction with ANTHROPIC', snippet: 'You made a $118.00 transaction with ANTHROPIC on card ending in 4821', date: day(k), account: 'me@gmail.com' });
  const receipt = k => ({ from: 'Anthropic, PBC <receipts@mail.anthropic.com>', subject: 'Your receipt from Anthropic, PBC', snippet: 'Max plan $100.00', date: day(k + 1), account: 'me@gmail.com' });
  const subs = D.buildSubs(D.readEmails([alert(64), alert(34), alert(4), receipt(64), receipt(34), receipt(4)]).items, today);
  assert.equal(subs.length, 1); assert.equal(subs[0].id, 'claude'); assert.equal(subs[0].price, 118); assert.equal(subs[0].payments.length, 3); assert.equal(subs[0].card, 'Chase ending 4821');
});

ok('which card paid, and suggested sections', () => {
  assert.equal(D.cardFrom('Payment method: Visa ending in 4821'), 'Visa ending 4821');
  assert.equal(D.cardFrom('Charged to American Express •••• 1005'), 'Amex ending 1005');
  assert.equal(D.cardFrom('Discover card xxxx-9920'), 'Discover ending 9920');
  assert.equal(D.cardFrom('on card ending in 7730', 'HDFC Bank'), 'HDFC Bank ending 7730');
  assert.equal(D.cardFrom('Order total $51.02. Arriving Tuesday.'), '');
  const order = D.readEmails([{ from: 'Amazon.com <auto-confirm@amazon.com>', subject: 'Your Amazon.com order of USB cable', snippet: 'Order total: $23.18', body: 'Order total: $23.18 Payment method American Express ending in 1005', date: today, account: 'a' }]).items[0];
  assert.equal(order.key, 'amazon'); assert.equal(order.card, 'Amex ending 1005');
  for (const [name, sec] of [["Trader Joe's", 'Groceries'], ['Publix Super Markets', 'Groceries'], ['Patel Brothers', 'Groceries'], ['DoorDash', 'Eating out'], ['Shell Oil', 'Fuel and rides'], ['Frontier Airlines', 'Travel'], ['Amazon', ''], ['Best Buy', '']])
    assert.equal(D.suggestSection(name), sec, name);
});

ok('calendar reminders', () => {
  const sub = (id, name, price, currency, cycle, nextBill, status = 'active') => ({ id, name, price, currency, cycle, nextBill, status, card: 'Amex ending 1005' });
  const ics = D.billsIcs([sub('netflix', 'Netflix', 17.99, 'USD', 'monthly', '2026-12-12'), sub('hotstar', 'JioHotstar', 299, 'INR', 'monthly', '2026-12-31'), sub('prime', 'Amazon Prime', 139, 'USD', 'yearly', '2027-03-03'),
    sub('m:CITY GYM, LLC', 'City Gym; LLC', 29, 'USD', 'weekly', '2026-12-10'), sub('old', 'Gone', 5, 'USD', 'monthly', '2026-12-09', 'cancelled')], null, new Date('2026-12-08T19:00:00Z'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n')); assert.equal(ics.split('BEGIN:VEVENT').length - 1, 4, 'cancelled ones are left out');
  for (const part of ['DTSTART;VALUE=DATE:20261212\r\nDTEND;VALUE=DATE:20261213\r\nRRULE:FREQ=MONTHLY\r\nSUMMARY:Netflix bill $17.99', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1\r\nSUMMARY:JioHotstar bill ₹299', 'RRULE:FREQ=YEARLY', 'RRULE:FREQ=WEEKLY\r\nSUMMARY:City Gym\\; LLC bill $29.00',
    'TRIGGER:-PT15H', 'TRIGGER:PT9H', 'DESCRIPTION:Netflix bills tomorrow: $17.99', 'UID:netflix@duewise', 'DTSTAMP:20261208T190000Z']) assert.ok(ics.includes(part), 'missing: ' + part);
  assert.ok(!ics.includes('Gone'));
});
console.log(`\n${n} test groups passed`);
