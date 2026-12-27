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
      every: r.every, unit: r.unit, date: r.date, termEnd: isDate(r.termEnd) ? r.termEnd : '' };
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

  const PREFIX = 'SUBS1.';
  const b64 = u => { let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64 = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

  async function encode(records) {
    const rows = records.map(r => r.deleted ? [r.id, r.updatedAt] :
      [r.id, r.updatedAt, r.name, r.domain, r.amount, r.every, UNITS.indexOf(r.unit), r.date, r.termEnd]);
    return PREFIX + b64(await pipe(new TextEncoder().encode(JSON.stringify(rows)), new CompressionStream('deflate-raw')));
  }
  async function decode(text) {
    const t = String(text).replace(/\s+/g, '');
    if (!t.startsWith(PREFIX)) throw new Error('Not a transfer code');
    const rows = JSON.parse(new TextDecoder().decode(await pipe(unb64(t.slice(PREFIX.length)), new DecompressionStream('deflate-raw'))));
    if (!Array.isArray(rows)) throw new Error('Not a transfer code');
    return rows.map(a => a.length === 2 ? { id: a[0], updatedAt: a[1], deleted: true } :
      { id: a[0], updatedAt: a[1], name: a[2], domain: a[3], amount: a[4], every: a[5], unit: UNITS[a[6]], date: a[7], termEnd: a[8] });
  }

  root.Logic = { today, addDays, addMonths, daysBetween, isDate, monthly, totalMonthly, nextPayment, paymentsBetween, cycleLabel,
    parseAmount, cleanDomain, guessDomain, logoUrls, cleanRecord, merge, encode, decode };
  if (typeof module !== 'undefined') module.exports = root.Logic;
})(typeof self !== 'undefined' ? self : globalThis);
