'use strict';
const L = Logic;
const $ = (s, el = document) => el.querySelector(s);
const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// ---------- On-device database (IndexedDB) ----------
const db = {
  open() {
    return this.p ||= new Promise((ok, no) => {
      const r = indexedDB.open('subscriptions', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('subs', { keyPath: 'id' });
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    });
  },
  async all() {
    const d = await this.open();
    return new Promise((ok, no) => { const r = d.transaction('subs').objectStore('subs').getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  },
  async put(records) {
    const d = await this.open();
    return new Promise((ok, no) => {
      const t = d.transaction('subs', 'readwrite'); records.forEach(r => t.objectStore('subs').put(r));
      t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error);
    });
  }
};

// ---------- State ----------
let records = [];                                   // includes deleted markers, needed for merging
const live = () => records.filter(r => !r.deleted);
const settings = { theme: 'auto', clear: 45, currency: 'GBP', sort: 'next' };
try { Object.assign(settings, JSON.parse(localStorage.getItem('settings') || '{}')); } catch {}
const saveSettings = () => { try { localStorage.setItem('settings', JSON.stringify(settings)); } catch {} };
let tab = 'overview';

const money = pence => new Intl.NumberFormat('en-GB', { style: 'currency', currency: settings.currency }).format(pence / 100);
const niceDate = (s, year) => new Date(s + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
function when(d) {
  const n = L.daysBetween(L.today(), d);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n < 60 ? `In ${n} days` : `In ${Math.round(n / 30.44)} months`;
}

async function save(list) {
  try { await db.put(list); }
  catch { toast('Could not save. Your phone may be low on storage.'); return false; }
  records = await db.all(); render(); return true;
}

// ---------- Logos: Google, then DuckDuckGo, then the initial ----------
function logoHTML(s, cls = '') {
  const letter = [...(s.name || '?').trim()][0] || '?';
  const hue = [...(s.name || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return `<div class="logo ${cls}" style="--h:${hue}" data-domain="${esc(s.img ? '' : s.domain || '')}" aria-hidden="true">${esc(letter.toUpperCase())}${s.img ? `<img class="photo ok" src="${esc(s.img)}" alt="">` : ''}</div>`;
}
function loadLogos(root) {
  root.querySelectorAll('.logo[data-domain]:not([data-domain=""])').forEach(box => {
    const urls = L.logoUrls(box.dataset.domain); box.removeAttribute('data-domain');
    const img = new Image(); img.alt = '';
    const next = () => { const u = urls.shift(); if (u) img.src = u; else img.remove(); };
    // Google sends a tiny 16px globe when it has nothing, so treat that as a miss.
    img.onload = () => img.naturalWidth > 16 ? img.classList.add('ok') : next();
    img.onerror = next;
    box.append(img); next();
  });
}

// ---------- Screens ----------
const row = (s, sub, end) => `<button class="row" data-edit="${esc(s.id)}">${logoHTML(s)}<span class="mid"><b>${esc(s.name)}</b><small>${sub}</small></span><span class="end">${end}</span></button>`;
const emptyHTML = `<div class="card empty"><h3>No subscriptions yet</h3><p>Add the first one to see what you pay each month.</p><button class="btn" data-add>Add subscription</button></div>`;

const screens = {
  overview() {
    const subs = live(), now = L.today(), end = L.addDays(now, 30);
    const ios = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
    const tip = ios ? `<div class="card tip"><b>Add this to your Home Screen first</b>Tap Share, then Add to Home Screen. The installed app keeps its own data, separate from Safari.</div>` : '';
    if (!subs.length) return tip + emptyHTML;
    const total = L.totalMonthly(subs);
    const due = subs.flatMap(s => L.paymentsBetween(s, now, end).map(d => ({ s, d }))).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
    const terms = subs.filter(s => s.termEnd && s.termEnd >= now).sort((a, b) => a.termEnd < b.termEnd ? -1 : 1);
    return `${tip}<div class="card total"><p>Per month</p><p class="big">${money(total)}</p>
      <dl><div><dt>Per year</dt><dd>${money(total * 12)}</dd></div>
      <div><dt>Due in the next 30 days</dt><dd>${money(due.reduce((t, x) => t + x.s.amount, 0))}</dd></div></dl></div>
      <h3>Next payments</h3><div class="card">${due.length ? due.slice(0, 6).map(({ s, d }) =>
        row(s, `<span class="${L.daysBetween(now, d) <= 3 ? 'soon' : ''}">${when(d)}</span>, ${niceDate(d)}`, money(s.amount))).join('') : '<p class="note" style="margin:18px">Nothing due in the next 30 days.</p>'}</div>
      ${terms.length ? `<h3>Minimum terms</h3><div class="card">${terms.map(s => row(s, `Ends ${niceDate(s.termEnd, true)}`, `<small>${when(s.termEnd)}</small>`)).join('')}</div>` : ''}`;
  },
  list() {
    const subs = live(), now = L.today();
    if (!subs.length) return emptyHTML;
    const next = new Map(subs.map(s => [s.id, L.nextPayment(s, now)]));
    const by = { next: (a, b) => next.get(a.id) < next.get(b.id) ? -1 : 1, cost: (a, b) => L.monthly(b) - L.monthly(a), name: (a, b) => a.name.localeCompare(b.name) };
    subs.sort(by[settings.sort] || by.next);
    return `<div class="card fields" style="margin-bottom:16px"><label>Sort by<select data-set="sort">${opts({ next: 'Next payment', cost: 'Monthly cost', name: 'Name' }, settings.sort)}</select></label></div>
      <div class="card">${subs.map(s => row(s, `${s.unit === 'month' && s.every === 1 ? 'Monthly' : `${money(s.amount)} ${L.cycleLabel(s).toLowerCase()}`}<br>Next ${niceDate(next.get(s.id), next.get(s.id).slice(0, 4) !== now.slice(0, 4))}`,
        `<b>${money(L.monthly(s))}</b><small>per month</small>`)).join('')}</div>`;
  },
  settings() {
    return `<div class="card fields">
        <label>Appearance<select data-set="theme">${opts({ auto: 'Automatic', light: 'Light', dark: 'Dark' }, settings.theme)}</select></label>
        <label>Glass tint<input type="range" min="0" max="100" value="${+settings.clear}" data-set="clear" aria-label="Glass tint, from clear to tinted"></label>
        <label>Currency<select data-set="currency">${opts({ GBP: 'Pounds (£)', EUR: 'Euros (€)', USD: 'US dollars ($)' }, settings.currency)}</select></label></div>
      <h3>Move to another device</h3>
      <div class="card"><button class="row-btn" data-do="send">Show transfer code</button><button class="row-btn" data-do="receive">Scan or paste a code</button></div>
      <p class="note">A code holds everything except photos you added. Anyone who has it can read your list.</p>
      <div class="card"><button class="row-btn" data-do="backup">Save a backup file</button><button class="row-btn" data-do="restore">Restore from a file</button></div>
      <p class="note">Your data is only on this device. Deleting the app deletes it, so save a backup now and then. To find logos, the app sends company web addresses to Google and DuckDuckGo.</p>`;
  }
};
const opts = (o, sel) => Object.entries(o).map(([v, t]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${t}</option>`).join('');
const TITLES = { overview: 'Overview', list: 'Subscriptions', settings: 'Settings' };

function render() {
  $('#main').innerHTML = `<h1>${TITLES[tab]}</h1>${screens[tab]()}`;
  $('#barTitle').textContent = TITLES[tab];
  $('#add').hidden = tab === 'settings';
  [...document.querySelectorAll('[data-tab]')].forEach((b, i) => {
    if (b.dataset.tab === tab) { b.setAttribute('aria-current', 'page'); $('#tabs').style.setProperty('--i', i); } else b.removeAttribute('aria-current');
  });
  loadLogos($('#main'));
}
function applyTheme() {
  const r = document.documentElement;
  if (settings.theme === 'auto') delete r.dataset.theme; else r.dataset.theme = settings.theme;
  r.style.setProperty('--clear', +settings.clear);
  $('meta[name=theme-color]').content = getComputedStyle(r).backgroundColor;
}
let toastTimer;
function toast(t) {
  const el = $('#toast'); (document.querySelector('dialog[open]') || document.body).append(el);
  el.textContent = t; el.offsetWidth; el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2800);
}

// ---------- Add and edit ----------
const form = $('#form'), F = form.elements;
let editing = null, logo = { mode: 'auto', img: '' }, logoTimer, shownLogo;

function readCycle() {
  if (F.cycle.value !== 'custom') { const [n, u] = F.cycle.value.split(' '); return { every: +n, unit: u }; }
  const n = Number(F.every.value);
  return { every: Number.isInteger(n) && n >= 1 && n <= 99 ? n : null, unit: F.unit.value };
}
const formDomain = () => logo.mode === 'auto' ? (F.site.value.trim() ? L.cleanDomain(F.site.value) : L.guessDomain(F.name.value)) : '';
function drawLogo() {
  const s = { name: F.name.value, domain: formDomain(), img: logo.mode === 'photo' ? logo.img : '' };
  const key = JSON.stringify(s); if (key === shownLogo) return; shownLogo = key;
  $('#logoPreview').innerHTML = logoHTML(s, 'large'); loadLogos($('#logoPreview'));
}
function syncForm() {
  $('#customRow').hidden = F.cycle.value !== 'custom';
  $('#termRow').hidden = !F.hasTerm.checked;
  $('#siteRow').hidden = logo.mode !== 'auto';
  document.querySelectorAll('[data-logo]').forEach(b => b.setAttribute('aria-pressed', b.dataset.logo === logo.mode));
  const amount = L.parseAmount(F.amount.value), c = readCycle();
  $('#perMonth').textContent = amount && c.every ? `${money(L.monthly({ amount, ...c }))} per month` : 'Add an amount';
  F.site.placeholder = L.guessDomain(F.name.value) || 'Found from the name';
}
function openEditor(id) {
  const s = editing = records.find(r => r.id === id && !r.deleted) || null;
  form.reset(); $('#error').hidden = true; shownLogo = null;
  $('#editorTitle').textContent = s ? 'Edit subscription' : 'New subscription';
  $('#deleteCard').hidden = !s;
  logo = { mode: !s ? 'auto' : s.img ? 'photo' : s.domain ? 'auto' : 'none', img: s?.img || '' };
  F.cycle.value = '1 month'; F.date.value = L.today();
  if (s) {
    F.name.value = s.name; F.site.value = s.domain && s.domain !== L.guessDomain(s.name) ? s.domain : '';
    F.amount.value = (s.amount / 100).toFixed(2);
    F.cycle.value = `${s.every} ${s.unit}`;
    if (!F.cycle.value) { F.cycle.value = 'custom'; F.every.value = s.every; F.unit.value = s.unit; }
    F.date.value = L.nextPayment(s, L.today()); F.hasTerm.checked = !!s.termEnd; F.termEnd.value = s.termEnd;
    editing.shownDate = F.date.value;
  }
  syncForm(); drawLogo(); $('#editor').showModal(); $('#editor').scrollTop = 0;
  if (!s) F.name.focus({ preventScroll: true });
}
form.addEventListener('input', () => { syncForm(); clearTimeout(logoTimer); logoTimer = setTimeout(drawLogo, 500); });
form.addEventListener('click', e => {
  const m = e.target.closest('[data-logo]')?.dataset.logo; if (!m) return;
  if (m === 'photo') return $('#photo').click();
  logo.mode = m; syncForm(); drawLogo();
});
$('#photo').addEventListener('change', async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const url = URL.createObjectURL(file), im = new Image(); im.src = url; await im.decode();
    const c = document.createElement('canvas'); c.width = c.height = 176;
    const k = Math.min(im.naturalWidth, im.naturalHeight), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 176, 176);
    g.drawImage(im, (im.naturalWidth - k) / 2, (im.naturalHeight - k) / 2, k, k, 0, 0, 176, 176);
    URL.revokeObjectURL(url);
    logo = { mode: 'photo', img: c.toDataURL('image/jpeg', .85) }; syncForm(); drawLogo();
  } catch { fail('That image could not be opened. Try another one.'); }
});
function fail(msg, field) {
  $('#error').textContent = msg; $('#error').hidden = false;
  field?.focus({ preventScroll: true }); $('#editor').scrollTo({ top: 0, behavior: 'smooth' });
}
const newId = () => [...crypto.getRandomValues(new Uint8Array(9))].map(b => 'abcdefghijklmnopqrstuvwxyz012345'[b & 31]).join('');

form.addEventListener('submit', async e => {
  e.preventDefault();
  const name = F.name.value.trim(), amount = L.parseAmount(F.amount.value), c = readCycle();
  if (!name) return fail('Add a company name.', F.name);
  if (F.site.value.trim() && logo.mode === 'auto' && !formDomain()) return fail('Check the website. It should look like netflix.com.', F.site);
  if (!amount) return fail('Add the amount as a number, like 9.99.', F.amount);
  if (!c.every) return fail('The custom cycle needs a whole number from 1 to 99.', F.every);
  if (!L.isDate(F.date.value)) return fail('Choose the payment date.', F.date);
  if (F.hasTerm.checked && !L.isDate(F.termEnd.value)) return fail('Choose when the minimum term ends, or turn it off.', F.termEnd);
  // Keep the original date if untouched, so a payment on the 31st does not drift to the 28th.
  const sameCycle = editing && editing.every === c.every && editing.unit === c.unit;
  const date = sameCycle && F.date.value === editing.shownDate ? editing.date : F.date.value;
  const s = { id: editing?.id || newId(), updatedAt: Date.now(), deleted: false, name, domain: formDomain(), img: logo.mode === 'photo' ? logo.img : '',
    amount, ...c, date, termEnd: F.hasTerm.checked ? F.termEnd.value : '' };
  if (await save([s])) { $('#editor').close(); toast(editing ? 'Changes saved' : `${name} added`); navigator.storage?.persist?.(); }
});
$('#delete').addEventListener('click', async () => {
  if (!confirm(`Delete ${editing.name}? This does not cancel it with the company.`)) return;
  if (await save([{ id: editing.id, updatedAt: Date.now(), deleted: true }])) { $('#editor').close(); toast('Deleted'); }
});

// ---------- Transfer ----------
let stopCamera = () => {};
const QR_LIMIT = 1500; // longer codes get too dense to scan from a phone screen
function openTransfer(title, html) { $('#transferTitle').textContent = title; $('#transferBody').innerHTML = html; $('#transfer').showModal(); }

const actions = {
  async send() {
    if (!live().length) return toast('Add a subscription first');
    const code = await L.encode(records);
    let picture = '<p class="note">Your list is too long for a QR code. Copy the text code instead.</p>';
    if (code.length <= QR_LIMIT) {
      const q = qrcode(0, 'L'); q.addData(code, 'Byte'); q.make();
      picture = `<div class="qr">${q.createSvgTag({ cellSize: 4, margin: 8, scalable: true })}</div><p class="note">On the other device, open this app, then Settings, then Scan or paste a code. The normal Camera app will not work.</p>`;
    }
    openTransfer('Transfer code', `${picture}<textarea readonly aria-label="Text code">${esc(code)}</textarea><div class="btns"><button class="btn" id="copy">Copy text code</button></div>`);
    $('#copy').onclick = async () => { try { await navigator.clipboard.writeText(code); toast('Code copied'); } catch { $('#transferBody textarea').select(); toast('Press and hold the code to copy it'); } };
  },
  receive() {
    openTransfer('Add from a code', `<video playsinline muted hidden></video><div class="btns"><button class="btn" id="scan">Scan QR code</button></div>
      <textarea id="pasted" placeholder="Or paste a text code here" aria-label="Text code" autocapitalize="none" autocorrect="off" spellcheck="false"></textarea>
      <div class="btns"><button class="btn plain" id="useCode">Add from text</button></div>
      <p class="note">This merges with what is already here. If both devices changed the same subscription, the newest change is kept.</p>`);
    $('#useCode').onclick = () => receiveCode($('#pasted').value);
    $('#scan').onclick = startCamera;
  },
  async backup() {
    const file = new File([JSON.stringify({ app: 'subscriptions', version: 1, records }, null, 1)], `subscriptions-${L.today()}.json`, { type: 'application/json' });
    if (/iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  restore() { $('#restore').click(); }
};
async function bringIn(incoming) {
  const m = L.merge(records, incoming);
  if (m.save.length && !(await save(m.save))) return;
  if ($('#transfer').open) $('#transfer').close();
  const bits = [m.added && `${m.added} added`, m.updated && `${m.updated} updated`, m.removed && `${m.removed} removed`].filter(Boolean);
  toast(bits.join(', ') || 'Already up to date');
}
async function receiveCode(text) {
  let list; try { list = await L.decode(text); } catch { toast('That is not a complete transfer code'); return false; }
  await bringIn(list); return true;
}
$('#restore').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let d; try { d = JSON.parse(await f.text()); if (d.app !== 'subscriptions' || !Array.isArray(d.records)) throw 0; } catch { return toast('That is not a backup from this app'); }
  await bringIn(d.records);
});
async function startCamera() {
  const v = $('#transferBody video'); let stream, on = true;
  $('#scan').disabled = true;
  stopCamera = () => { on = false; stream?.getTracks().forEach(t => t.stop()); };
  try {
    if (!window.jsQR) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/jsQR.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 1280 } } });
    if (!on) return stopCamera();
    v.srcObject = stream; v.hidden = false; $('#scan').hidden = true; await v.play();
  } catch { if (on) { toast('Camera not available. Paste the text code instead.'); $('#scan').disabled = false; } return; }
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  (async function tick() {
    if (!on) return;
    if (v.videoWidth) {
      const k = Math.min(v.videoWidth, v.videoHeight), z = Math.min(k, 900); c.width = c.height = z;
      g.drawImage(v, (v.videoWidth - k) / 2, (v.videoHeight - k) / 2, k, k, 0, 0, z, z);
      const hit = jsQR(g.getImageData(0, 0, z, z).data, z, z, { inversionAttempts: 'dontInvert' });
      if (hit?.data && await receiveCode(hit.data)) return stopCamera();
    }
    setTimeout(tick, 120);
  })();
}
$('#transfer').addEventListener('close', () => { stopCamera(); $('#transferBody').innerHTML = ''; });

// ---------- Events ----------
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.tab) { tab = t.dataset.tab; render(); scrollTo(0, 0); }
  else if (t.dataset.edit) openEditor(t.dataset.edit);
  else if (t.id === 'add' || 'add' in t.dataset) openEditor();
  else if ('close' in t.dataset) t.closest('dialog').close();
  else if (t.dataset.do) actions[t.dataset.do]();
});
$('#main').addEventListener('input', e => {
  const k = e.target.dataset.set; if (!k) return;
  settings[k] = k === 'clear' ? +e.target.value : e.target.value; saveSettings(); applyTheme();
  if (k !== 'clear') render();
});
addEventListener('scroll', () => $('#bar').classList.toggle('stuck', scrollY > 30), { passive: true });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
// Refresh "Today" and "In 3 days" when you come back to the app.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('dialog[open]')) render(); });

applyTheme();
db.all().then(r => { records = r; render(); }).catch(() => { render(); toast('Storage is not available. Private browsing may be on.'); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
