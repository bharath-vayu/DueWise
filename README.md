# Duewise

A personal subscription tracker. It finds recurring charges in your Gmail receipts and card statements, shows what you pay each month in US dollars and Indian rupees, warns about bills due today or in the next two days, and flags offers the services email you.

Live: https://bharath-vayu.github.io/DueWise/

## How it works

- **No server.** It is a static page. Everything is stored in the browser on the device you use it on. Nothing is uploaded.
- **Card statements.** Download transactions as CSV from the bank or card site and import the file. Charges that repeat on a weekly, monthly, quarterly or yearly cycle at a steady price become subscriptions. Known services (Netflix, Spotify, JioHotstar and about 60 more) are recognised by name.
- **Gmail.** Read-only scan of receipts, trial notices, cancellation emails, price notices and promo emails. Needs a free Google OAuth client ID that you create once; the steps are in the app under Settings, Gmail connection.
- **Bank and card alerts.** If the bank emails an alert for each charge, the Gmail scan reads those as card data: the real amount, on the right card.
- **Spending.** Purchases that are not subscriptions are grouped by shop for each month. A shop can be moved to a section with any name, and it stays there for later purchases.
- **Cancelling.** The app cannot cancel for you. The button opens the service's own account page. After you say you cancelled, the subscription shows "waiting for bank" until a later scan or statement shows no new charge.
- **Sign in with Google.** Optional. The account's data is saved as one file in the hidden app folder of the person's own Google Drive, so the same account works in Safari, the Home Screen app and other devices. Needs the Google client ID in `config.js`. Changes sync on sign-in, on Sync now, and for the hour after signing in.
- **Lock.** Face ID, Touch ID or Windows Hello through a passkey on the device, with a passcode as backup. Face ID is only used when the app runs from its Home Screen or installed icon. This is a screen lock; the saved data is not encrypted.

## What this version does not do

- No sync between devices. Use Settings, Backup to move data by file.
- No Yahoo or Outlook inbox reading (a web page cannot speak IMAP).
- No live bank connection (Plaid needs a server). Statements are imported by file.
- No PDF statements, CSV only.
- No push notifications. Alerts show when the app is opened.

## Files

- `index.html`, `styles.css`, `app.js`: screens and actions
- `store.js`: saved data, totals, sample data, backup
- `detect.js`: statement parsing, recurring-charge detection, email reading, merging
- `catalog.js`: known services
- `gmail.js`: Google sign-in round trip and Gmail API calls
- `sync.js`: who signed in, and the Drive copy
- `config.js`: the Google client ID
- `lock.js`: passkey and passcode
- `sw.js`, `manifest.webmanifest`, icons: install to home screen, open offline

## Tests

```
node test/detect.mjs
python3 -m http.server 8099 &
node test/app.mjs
```

The browser test stands in local fakes for Google sign-in, the Gmail API, Google Drive, the exchange-rate service and Face ID. A real inbox scan and a real Drive sync have not been run by these tests.
