// Known subscription services: [id, name, domain, brand rgb, account page, statement pattern, flags]
// flags: 'r' = only count it when the charges actually repeat (the merchant also sells one-off things)
//        'x' = the sender also emails about things that are not this membership (orders, rides, purchases),
//              so an email only counts when it names the membership
const RAW = [
  ['netflix', 'Netflix', 'netflix.com', '229,35,35', 'https://www.netflix.com/account', 'NETFLIX'],
  ['spotify', 'Spotify', 'spotify.com', '30,200,100', 'https://www.spotify.com/account/subscription/', 'SPOTIFY'],
  ['youtube', 'YouTube Premium', 'youtube.com', '229,35,35', 'https://www.youtube.com/paid_memberships', 'YOUTUBE ?(PREMIUM|MUSIC|TV)|GOOGLE \\*?YOUTUBE'],
  ['hulu', 'Hulu', 'hulu.com', '28,231,131', 'https://secure.hulu.com/account', 'HULU'],
  ['disney', 'Disney+', 'disneyplus.com', '17,60,207', 'https://www.disneyplus.com/account', 'DISNEY ?PLUS|DISNEYPLUS|DISNEY\\+'],
  ['max', 'Max', 'max.com', '0,43,231', 'https://www.max.com', 'HBO ?MAX|MAX\\.COM|HELP\\.MAX'],
  ['prime', 'Amazon Prime', 'amazon.com', '0,168,225', 'https://www.amazon.com/gp/primecentral', 'AMAZON PRIME|AMZN PRIME|PRIME MEMBERSHIP', 'x'],
  ['apple', 'Apple', 'apple.com', '160,160,170', 'https://apps.apple.com/account/subscriptions', 'APPLE\\.COM/BILL|ITUNES\\.COM|APPLE SERVICES', 'x'],
  ['icloud', 'iCloud+', 'icloud.com', '60,150,255', 'https://apps.apple.com/account/subscriptions', 'ICLOUD'],
  ['audible', 'Audible', 'audible.com', '255,153,0', 'https://www.audible.com/account/overview', 'AUDIBLE'],
  ['adobe', 'Adobe', 'adobe.com', '235,16,0', 'https://account.adobe.com/plans', 'ADOBE'],
  ['microsoft365', 'Microsoft 365', 'microsoft.com', '0,120,212', 'https://account.microsoft.com/services', 'MICROSOFT ?\\*?(365|OFFICE)|MSFT ?\\*', 'x'],
  ['googleone', 'Google One', 'one.google.com', '66,133,244', 'https://one.google.com/settings', 'GOOGLE ?\\*?(ONE|STORAGE)', 'x'],
  ['dropbox', 'Dropbox', 'dropbox.com', '0,97,255', 'https://www.dropbox.com/account/plan', 'DROPBOX'],
  ['chatgpt', 'ChatGPT Plus', 'chatgpt.com', '16,163,127', 'https://chatgpt.com', 'OPENAI|CHATGPT'],
  ['claude', 'Claude', 'claude.ai', '217,119,87', 'https://claude.ai/settings/billing', 'ANTHROPIC|CLAUDE\\.AI'],
  ['github', 'GitHub', 'github.com', '110,118,129', 'https://github.com/settings/billing', 'GITHUB'],
  ['notion', 'Notion', 'notion.so', '120,120,120', 'https://www.notion.so', 'NOTION'],
  ['canva', 'Canva', 'canva.com', '0,196,204', 'https://www.canva.com/settings/billing-and-plans', 'CANVA'],
  ['linkedin', 'LinkedIn Premium', 'linkedin.com', '10,102,194', 'https://www.linkedin.com/premium/manage', 'LINKEDIN'],
  ['nytimes', 'New York Times', 'nytimes.com', '120,120,120', 'https://myaccount.nytimes.com/seg/subscription', 'NYTIMES|NEW YORK TIMES|NYT ?\\*'],
  ['duolingo', 'Duolingo', 'duolingo.com', '88,204,2', 'https://www.duolingo.com/settings/super', 'DUOLINGO'],
  ['xbox', 'Xbox Game Pass', 'xbox.com', '16,124,16', 'https://account.microsoft.com/services', 'XBOX|GAME ?PASS', 'x'],
  ['playstation', 'PlayStation Plus', 'playstation.com', '0,112,209', 'https://www.playstation.com/acct/management', 'PLAYSTATION', 'x'],
  ['nintendo', 'Nintendo Switch Online', 'nintendo.com', '230,0,18', 'https://accounts.nintendo.com', 'NINTENDO', 'x'],
  ['crunchyroll', 'Crunchyroll', 'crunchyroll.com', '244,117,33', 'https://www.crunchyroll.com/account/membership', 'CRUNCHYROLL'],
  ['tradingview', 'TradingView', 'tradingview.com', '41,98,255', 'https://www.tradingview.com', 'TRADINGVIEW'],
  ['paramount', 'Paramount+', 'paramountplus.com', '0,100,255', 'https://www.paramountplus.com/account/', 'PARAMOUNT'],
  ['peacock', 'Peacock', 'peacocktv.com', '120,120,120', 'https://www.peacocktv.com/account', 'PEACOCK'],
  ['appletv', 'Apple TV+', 'tv.apple.com', '160,160,170', 'https://apps.apple.com/account/subscriptions', 'APPLE TV', 'x'],
  ['zoom', 'Zoom', 'zoom.us', '45,140,255', 'https://zoom.us/billing', 'ZOOM\\.US|ZOOM VIDEO'],
  ['slack', 'Slack', 'slack.com', '97,31,105', 'https://slack.com', 'SLACK'],
  ['1password', '1Password', '1password.com', '0,110,255', 'https://my.1password.com', '1PASSWORD'],
  ['nordvpn', 'NordVPN', 'nordvpn.com', '65,135,255', 'https://my.nordaccount.com', 'NORDVPN|NORD ?\\*'],
  ['expressvpn', 'ExpressVPN', 'expressvpn.com', '218,55,50', 'https://www.expressvpn.com/subscriptions', 'EXPRESSVPN'],
  ['planetfitness', 'Planet Fitness', 'planetfitness.com', '122,45,145', 'https://www.planetfitness.com/my-account', 'PLANET FIT|PF ?\\*'],
  ['peloton', 'Peloton', 'onepeloton.com', '223,28,47', 'https://members.onepeloton.com/preferences/subscriptions', 'PELOTON'],
  ['strava', 'Strava', 'strava.com', '252,76,2', 'https://www.strava.com/account', 'STRAVA'],
  ['headspace', 'Headspace', 'headspace.com', '244,125,49', 'https://www.headspace.com/subscription/manage', 'HEADSPACE'],
  ['calm', 'Calm', 'calm.com', '56,122,223', 'https://www.calm.com/profile/subscription', 'CALM\\.COM'],
  ['grammarly', 'Grammarly', 'grammarly.com', '21,195,154', 'https://account.grammarly.com/subscription', 'GRAMMARLY'],
  ['cursor', 'Cursor', 'cursor.com', '120,120,120', 'https://www.cursor.com/settings', 'CURSOR'],
  ['midjourney', 'Midjourney', 'midjourney.com', '120,120,120', 'https://www.midjourney.com/account', 'MIDJOURNEY'],
  ['uberone', 'Uber One', 'uber.com', '120,120,120', 'https://www.uber.com', 'UBER ?\\*?ONE', 'x'],
  ['dashpass', 'DashPass', 'doordash.com', '235,23,0', 'https://www.doordash.com/consumer/membership/', 'DASHPASS', 'x'],
  ['walmartplus', 'Walmart+', 'walmart.com', '0,113,220', 'https://www.walmart.com/plus/account', 'WALMART ?\\+|WMT PLUS|WALMART PLUS', 'x'],
  ['costco', 'Costco membership', 'costco.com', '0,93,170', 'https://www.costco.com', 'COSTCO ?\\*?(ANNUAL|MEMBER)', 'x'],
  ['frontier', 'Frontier GoWild', 'flyfrontier.com', '0,110,60', 'https://www.flyfrontier.com', 'FRONTIER.*(GOWILD|PASS)', 'x'],
  ['hotstar', 'JioHotstar', 'hotstar.com', '90,100,255', 'https://www.hotstar.com', 'HOTSTAR|JIOSTAR|NOVI DIGITAL'],
  ['jiocinema', 'JioCinema', 'jiocinema.com', '217,0,142', 'https://www.jiocinema.com', 'JIOCINEMA|VIACOM18'],
  ['sonyliv', 'SonyLIV', 'sonyliv.com', '120,120,120', 'https://www.sonyliv.com', 'SONY ?LIV'],
  ['zee5', 'ZEE5', 'zee5.com', '130,20,220', 'https://www.zee5.com', 'ZEE5'],
  ['aha', 'aha', 'aha.video', '255,110,0', 'https://www.aha.video', 'AHA VIDEO|ARHA MEDIA'],
  ['sunnxt', 'Sun NXT', 'sunnxt.com', '255,120,0', 'https://www.sunnxt.com', 'SUN ?NXT'],
  ['etvwin', 'ETV Win', 'etvwin.com', '230,40,40', 'https://www.etvwin.com', 'ETV ?WIN'],
  ['gaana', 'Gaana', 'gaana.com', '225,35,45', 'https://gaana.com', 'GAANA'],
  ['jiosaavn', 'JioSaavn', 'jiosaavn.com', '30,190,150', 'https://www.jiosaavn.com', 'SAAVN'],
  ['primein', 'Amazon Prime India', 'amazon.in', '0,168,225', 'https://www.amazon.in/gp/primecentral', 'AMAZON ?PRIME.*(IN|INDIA)|AMAZON PAY.*PRIME', 'x'],
  ['primevideo', 'Prime Video', 'primevideo.com', '0,168,225', 'https://www.amazon.com/gp/video/settings', 'PRIME VIDEO', 'r'],
  ['googleplay', 'Google Play', 'play.google.com', '66,133,244', 'https://play.google.com/store/account/subscriptions', 'GOOGLE ?\\*', 'r'],
  ['amazon', 'Amazon', 'amazon.com', '255,153,0', 'https://www.amazon.com/yourmemberships', 'AMAZON|AMZN', 'r'],
  ['paypal', 'PayPal', 'paypal.com', '0,112,186', 'https://www.paypal.com/myaccount/autopay/', 'PAYPAL', 'r']
];

export const CATALOG = RAW.map(r => ({ id: r[0], name: r[1], domain: r[2], rgb: r[3], manage: r[4], re: new RegExp(r[5], 'i'), loose: r[6] === 'r', strict: r[6] === 'x' }));
const BY_ID = new Map(CATALOG.map(s => [s.id, s]));
export const service = id => BY_ID.get(id) || null;

// Match a statement line or an email subject to a known service. Specific services win over the loose catch-alls.
export function findByText(text) {
  if (!text) return null;
  let loose = null;
  for (const s of CATALOG) { if (!s.re.test(text)) continue; if (!s.loose) return s; loose = loose || s; }
  return loose;
}

// Match by the name as a whole word, for email subjects such as "Your Netflix receipt".
export function findByName(text) {
  if (!text) return null;
  const t = ' ' + text.toLowerCase().replace(/[^a-z0-9+]+/g, ' ') + ' ';
  for (const s of CATALOG) { if (s.loose) continue; if (t.includes(' ' + s.name.toLowerCase().replace(/[^a-z0-9+]+/g, ' ') + ' ')) return s; }
  return null;
}

// Match an email sender domain such as "mailer.netflix.com".
export function findBySender(domain) {
  if (!domain) return null;
  const d = domain.toLowerCase();
  let loose = null;
  for (const s of CATALOG) { if (d === s.domain || d.endsWith('.' + s.domain)) { if (!s.loose) return s; loose = loose || s; } }
  return loose;
}

// Which service an email is about. A sender such as amazon.com only counts as Amazon Prime when the email says so.
export function findForEmail(domain, text) {
  const d = String(domain || '').toLowerCase(), hits = CATALOG.filter(s => d === s.domain || d.endsWith('.' + s.domain));
  const named = s => s.re.test(text) || (' ' + String(text).toLowerCase().replace(/[^a-z0-9+]+/g, ' ') + ' ').includes(' ' + s.name.toLowerCase().replace(/[^a-z0-9+]+/g, ' ') + ' ');
  return hits.find(s => !s.loose && !s.strict) || hits.find(s => s.strict && named(s)) || hits.find(s => s.loose) || null;
}

export const logoUrl = domain => 'https://www.google.com/s2/favicons?sz=128&domain=' + encodeURIComponent(domain);
