/* Pure functions: money, dates, logos lookup, transfer format. No DOM, so easy to test. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const pad = n => String(n).padStart(2, '0');
  const parts = s => s.split('-').map(Number);
  const toUTC = s => { const [y, m, d] = parts(s); return Date.UTC(y, m - 1, d); };
  const fromUTC = t => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const addDays = (s, n) => fromUTC(toUTC(s) + n * DAY);
  const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const isDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(toUTC(s)) && fromUTC(toUTC(s)) === s;

  // Always counted from the original date, so the 31st goes 31 Jan, 28 Feb, 31 Mar.
  function addMonths(s, n) {
    const [y, m, d] = parts(s);
    const t = y * 12 + (m - 1) + n, ny = Math.floor(t / 12), nm = t % 12;
    const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
    return `${ny}-${pad(nm + 1)}-${pad(Math.min(d, last))}`;
  }

  const monthsIn = s => s.unit === 'year' ? s.every * 12 : s.every;

  // Cost per month in pence, unrounded. Only round when displaying.
  const monthly = s => s.unit === 'week' ? s.amount * 52 / 12 / s.every : s.amount / monthsIn(s);
  const totalMonthly = list => list.reduce((t, s) => t + monthly(s), 0);

  const occurrence = (s, k) => s.unit === 'week' ? addDays(s.date, 7 * s.every * k) : addMonths(s.date, monthsIn(s) * k);
  function nextIndex(s, from) {
    if (s.date >= from) return 0;
    let k;
    if (s.unit === 'week') k = Math.floor(daysBetween(s.date, from) / (7 * s.every));
    else {
      const [y1, m1] = parts(s.date), [y2, m2] = parts(from);
      k = Math.floor(((y2 - y1) * 12 + m2 - m1) / monthsIn(s));
    }
    while (occurrence(s, k) < from) k++;
    return k;
  }
  const nextPayment = (s, from) => occurrence(s, nextIndex(s, from));
  function paymentsBetween(s, from, to) {
    const out = [];
    for (let k = nextIndex(s, from), d; (d = occurrence(s, k)) <= to; k++) out.push(d);
    return out;
  }

  function cycleLabel(s) {
    if (s.every === 1) return { week: 'Weekly', month: 'Monthly', year: 'Yearly' }[s.unit];
    return `Every ${s.every} ${s.unit}s`;
  }

  // "9.99", "£1,200", "9,99" -> pence. Returns null if it is not a valid amount.
  function parseAmount(text) {
    let t = String(text).replace(/[^\d.,]/g, '');
    if (/,\d{1,2}$/.test(t) && !t.includes('.')) t = t.replace(',', '.');
    t = t.replace(/,/g, '');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    const p = Math.round(parseFloat(t) * 100);
    return p > 0 && p < 1e9 ? p : null;
  }

  // Add your own here: name in lower case with no spaces or punctuation.
  const DOMAINS = {
    amazon: 'amazon.co.uk', amazonprime: 'amazon.co.uk', prime: 'amazon.co.uk', primevideo: 'primevideo.com',
    apple: 'apple.com', applemusic: 'music.apple.com', appletv: 'tv.apple.com', appleone: 'apple.com', icloud: 'icloud.com', 
    audible: 'audible.co.uk', bt: 'bt.com', chatgpt: 'chatgpt.com', claude: 'claude.ai', claudepro: 'claude.ai',
    disney: 'disneyplus.com', disneyplus: 'disneyplus.com', ee: 'ee.co.uk', gamepass: 'xbox.com', xboxgamepass: 'xbox.com', xbox: 'xbox.com',
    giffgaff: 'giffgaff.com', googleone: 'one.google.com', microsoft365: 'microsoft.com', office365: 'microsoft.com',
    nintendo: 'nintendo.com', nintendoswitchonline: 'nintendo.com', notion: 'notion.so', nowtv: 'nowtv.com', now: 'nowtv.com',
    o2: 'o2.co.uk', playstation: 'playstation.com', playstationplus: 'playstation.com', psplus: 'playstation.com',
    puregym: 'puregym.com', thegym: 'thegymgroup.com', thegymgroup: 'thegymgroup.com', sky: 'sky.com', skymobile: 'sky.com',
    three: 'three.co.uk', tvlicence: 'tvlicensing.co.uk', virginmedia: 'virginmedia.com', vodafone: 'vodafone.co.uk',
    youtubepremium: 'youtube.com', youtubemusic: 'music.youtube.com', youtube: 'youtube.com', tesco: 'tesco.com', tescomobile: 'tescomobile.com',
    spotifypremium: 'spotify.com', adobecreativecloud: 'adobe.com', creativecloud: 'adobe.com', copilot: 'github.com', githubcopilot: 'github.com'
  };
  // UK banks, building societies and card issuers for "Paid from". Colours are approximate brand colours;
  // logos come from each domain the same way subscription logos do. Add your own: key: [name, domain, colour, style].
  // Logos sit straight on the card. Style 'chip' puts a white square behind a logo that would vanish on its card;
  // 'round' clips a round logo whose image has white corners; 'flat' drops the card's sheen for a solid brand colour;
  // 'nologo' shows the initial instead; 'mark' draws the card's own mark (see MARKS in app.js) instead of the web logo.
  const BANKS = Object.fromEntries(Object.entries({
    monzo: ['Monzo', 'monzo.com', '#ff5360', 'flat mark'], starling: ['Starling Bank', 'starlingbank.com', '#2fd0c4'],
    revolut: ['Revolut', 'revolut.com', '#191c1f'], chase: ['Chase UK', 'chase.co.uk', '#117aca'],
    kroo: ['Kroo', 'kroo.com', '#00a86b'], zopa: ['Zopa', 'zopa.com', '#5fe3a6', 'flat mark'], atom: ['Atom bank', 'atombank.co.uk', '#272b5c'],
    barclays: ['Barclays', 'barclays.co.uk', '#00aeef', 'chip'], barclaycard: ['Barclaycard', 'barclaycard.co.uk', '#0069b4'],
    hsbc: ['HSBC UK', 'hsbc.co.uk', '#db0011'], firstdirect: ['first direct', 'firstdirect.com', '#1a1a1a'],
    lloyds: ['Lloyds Bank', 'lloydsbank.com', '#006a4d'], halifax: ['Halifax', 'halifax.co.uk', '#005eb8'],
    bos: ['Bank of Scotland', 'bankofscotland.co.uk', '#1c3f94'], natwest: ['NatWest', 'natwest.com', '#42145f'],
    rbs: ['Royal Bank of Scotland', 'rbs.co.uk', '#0a2f5f'], ulster: ['Ulster Bank', 'ulsterbank.co.uk', '#1f3a93'],
    santander: ['Santander', 'santander.co.uk', '#ec0000'], nationwide: ['Nationwide', 'nationwide.co.uk', '#002d72'],
    tsb: ['TSB', 'tsb.co.uk', '#0055a5'], virgin: ['Virgin Money', 'virginmoney.com', '#d0021b'],
    coop: ['The Co-operative Bank', 'co-operativebank.co.uk', '#00a3e0'], metro: ['Metro Bank', 'metrobankonline.co.uk', '#e4002b'],
    danske: ['Danske Bank', 'danskebank.co.uk', '#003755'], boi: ['Bank of Ireland UK', 'bankofireland.com', '#0066b3'],
    tesco: ['Tesco Bank', 'tescobank.com', '#00539f', 'flat mark'], sainsburys: ['Sainsbury\'s Bank', 'sainsburysbank.co.uk', '#f06c00'],
    mands: ['M&S Bank', 'bank.marksandspencer.com', '#2b2b2b'], yorkshire: ['Yorkshire Building Society', 'ybs.co.uk', '#1e8b3a', 'chip'],
    coventry: ['Coventry Building Society', 'thecoventry.co.uk', '#003a70'], skipton: ['Skipton Building Society', 'skipton.co.uk', '#1b365d', 'chip'],
    amex: ['American Express', 'americanexpress.com', '#006fcf'], capitalone: ['Capital One', 'capitalone.co.uk', '#004879'],
    mbna: ['MBNA', 'mbna.co.uk', '#0f3c7d'], aqua: ['Aqua', 'aquacard.co.uk', '#00a5c8', 'round'], vanquis: ['Vanquis', 'vanquis.co.uk', '#3c1053'],
    curve: ['Curve', 'curve.com', '#1a1a1a'], paypal: ['PayPal', 'paypal.com', '#003087'],
    other: ['Other', '', '#6e6e73']
  }).map(([k, [name, domain, colour, style = '']]) => [k, { name, domain, colour, style }]));
  const slug = n => n.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
  function cleanDomain(t) {
    const d = String(t || '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0];
    return /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d) ? d : '';
  }
  function guessDomain(name) {
    if (cleanDomain(name)) return cleanDomain(name);
    const s = slug(name);
    return s.length < 2 ? '' : (DOMAINS[s] || s + '.com');
  }
  const logoUrls = d => d ? [
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(d)}&sz=128`,
    `https://icons.duckduckgo.com/ip3/${encodeURIComponent(d)}.ico`
  ] : [];

  // ---------- Records and transfer ----------
  const UNITS = ['week', 'month', 'year'];
  // Anything imported goes through here, so a bad code cannot corrupt the database.
  function cleanRecord(r) {
    if (!r || typeof r.id !== 'string' || !/^[\w-]{4,40}$/.test(r.id) || !Number.isFinite(r.updatedAt)) return null;
    // Clamp future times, otherwise a wrong clock would block later edits.
    const updatedAt = Math.min(r.updatedAt, Date.now());
    if (r.deleted) return { id: r.id, updatedAt, deleted: true };
    const name = String(r.name || '').trim().slice(0, 60);
    if (!name || !Number.isInteger(r.amount) || r.amount <= 0 || r.amount >= 1e9 || !UNITS.includes(r.unit) ||
      !Number.isInteger(r.every) || r.every < 1 || r.every > 99 || !isDate(r.date)) return null;
    const out = { id: r.id, updatedAt, deleted: false, name, domain: cleanDomain(r.domain), amount: r.amount,
      every: r.every, unit: r.unit, date: r.date, termEnd: isDate(r.termEnd) ? r.termEnd : '', excluded: r.excluded === true,
      bank: BANKS[r.bank] ? r.bank : '', account: BANKS[r.bank] ? String(r.account || '').trim().slice(0, 30) : '',
      notes: String(r.notes || '').trim().slice(0, 500) };
    if (typeof r.img === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(r.img)) out.img = r.img;
    else if (r.img === '') out.img = '';
    return out;
  }

  // Newest edit wins. Returns only the records that need saving.
  function merge(local, incoming) {
    const have = new Map(local.map(r => [r.id, r]));
    const save = []; let added = 0, updated = 0, removed = 0;
    for (const raw of incoming) {
      const r = cleanRecord(raw); if (!r) continue;
      const mine = have.get(r.id);
      if (mine && mine.updatedAt >= r.updatedAt) continue;
      if (r.deleted) { if (mine && !mine.deleted) removed++; }
      else {
        if (r.img === undefined) r.img = (mine && mine.img) || ''; // codes leave photos out, so keep ours
        if (mine && !mine.deleted) updated++; else added++;
      }
      save.push(r); have.set(r.id, r);
    }
    return { save, added, updated, removed };
  }

  // SUBS1. = compressed, readable by anyone. SUBS2. = compressed, then encrypted with a one-time password.
  const PREFIX = 'SUBS1.', LOCKED = 'SUBS2.';
  const b64 = u => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64 = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const deflate = bytes => pipe(bytes, new CompressionStream('deflate-raw'));
  const inflate = bytes => pipe(bytes, new DecompressionStream('deflate-raw'));

  // ---------- Encryption: PBKDF2-SHA256 (600k rounds) -> AES-256-GCM ----------
  // GCM checks integrity, so a wrong password or an edited code fails instead of giving junk.
  const ROUNDS = 600000, SALT = 16, IV = 12;
  const WrongPassword = () => Object.assign(new Error('Wrong password'), { code: 'password' });
  async function keyFrom(password, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function seal(bytes, password) {
    const salt = crypto.getRandomValues(new Uint8Array(SALT)), iv = crypto.getRandomValues(new Uint8Array(IV));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), bytes));
    const out = new Uint8Array(SALT + IV + ct.length); out.set(salt); out.set(iv, SALT); out.set(ct, SALT + IV);
    return out;
  }
  async function unseal(bytes, password) {
    if (bytes.length < SALT + IV + 16) throw new Error('Not a transfer code');
    const salt = bytes.slice(0, SALT), iv = bytes.slice(SALT, SALT + IV);
    try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), bytes.slice(SALT + IV))); }
    catch { throw WrongPassword(); }
  }

  // One-time transfer password: 8 characters with no look-alikes (0/O, 1/I/L), shown as ABCD-EFGH.
  const PW_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  function makePassword() {
    let out = '';
    while (out.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 8) out += PW_CHARS[b % 31];
    return out.slice(0, 4) + '-' + out.slice(4);
  }
  // Forgiving about case, spaces and dashes when it is typed back in.
  const cleanPassword = t => String(t).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2');

  async function encode(records, password) {
    const rows = records.map(r => r.deleted ? [r.id, r.updatedAt] :
      [r.id, r.updatedAt, r.name, r.domain, r.amount, r.every, UNITS.indexOf(r.unit), r.date, r.termEnd, r.excluded ? 1 : 0, r.bank || '', r.account || '', r.notes || '']);
    const packed = await deflate(new TextEncoder().encode(JSON.stringify(rows)));
    return password ? LOCKED + b64(await seal(packed, password)) : PREFIX + b64(packed);
  }
  const tidy = text => String(text).replace(/\s+/g, '');
  const isLocked = text => tidy(text).startsWith(LOCKED);
  async function decode(text, password) {
    const t = tidy(text);
    let packed;
    if (t.startsWith(LOCKED)) {
      if (!password) throw WrongPassword();
      let raw; try { raw = unb64(t.slice(LOCKED.length)); } catch { throw new Error('Not a transfer code'); }
      packed = await unseal(raw, password);
    } else if (t.startsWith(PREFIX)) packed = unb64(t.slice(PREFIX.length));
    else throw new Error('Not a transfer code');
    const rows = JSON.parse(new TextDecoder().decode(await inflate(packed)));
    if (!Array.isArray(rows)) throw new Error('Not a transfer code');
    return rows.map(a => a.length === 2 ? { id: a[0], updatedAt: a[1], deleted: true } :
      { id: a[0], updatedAt: a[1], name: a[2], domain: a[3], amount: a[4], every: a[5], unit: UNITS[a[6]], date: a[7], termEnd: a[8], excluded: a[9] === 1, bank: a[10] || '', account: a[11] || '', notes: a[12] || '' });
  }

  // Backup files. Version 1 is plain JSON; version 2 holds the same JSON, compressed and encrypted with your password.
  async function makeBackup(records, password) {
    if (!password) return { app: 'subscriptions', version: 1, records };
    const packed = await deflate(new TextEncoder().encode(JSON.stringify(records)));
    return { app: 'subscriptions', version: 2, encrypted: b64(await seal(packed, password)) };
  }
  const backupLocked = d => d && d.app === 'subscriptions' && typeof d.encrypted === 'string';
  async function readBackup(d, password) {
    if (!d || d.app !== 'subscriptions') throw new Error('Not a backup');
    if (Array.isArray(d.records)) return d.records;
    if (!backupLocked(d)) throw new Error('Not a backup');
    let raw; try { raw = unb64(d.encrypted); } catch { throw new Error('Not a backup'); }
    const records = JSON.parse(new TextDecoder().decode(await inflate(await unseal(raw, password || ''))));
    if (!Array.isArray(records)) throw new Error('Not a backup');
    return records;
  }

  root.Logic = { today, addDays, addMonths, daysBetween, isDate, monthly, totalMonthly, nextPayment, paymentsBetween, cycleLabel,
    parseAmount, cleanDomain, guessDomain, logoUrls, cleanRecord, merge, encode, decode, isLocked, BANKS,
    makePassword, cleanPassword, makeBackup, backupLocked, readBackup };
  if (typeof module !== 'undefined') module.exports = root.Logic;
})(typeof self !== 'undefined' ? self : globalThis);
