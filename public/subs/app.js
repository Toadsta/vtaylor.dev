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

// ---------- Bank cards ("Paid from") ----------
// A card in the bank's colour with its logo in the corner (falls back to the initial).
// Simplified white marks for cards whose web logo doesn't match the card itself.
const MARKS = {
  monzo: '<svg viewBox="0 0 24 20" class="mark-monzo"><path d="M0 4.2 4.2 0l7.8 7.8L19.8 0 24 4.2V20h-5.2V9.6L12 16.4 5.2 9.6V20H0z"/></svg>',
  tesco: '<img src="icons/banks/tesco.png" class="mark-img mark-tesco" alt="">',      // white Tesco Bank logo, transparent
  zopa: '<svg viewBox="0 0 40 14" class="mark-zopa"><text x="0" y="10.5" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="13" letter-spacing="-.3">zopa</text></svg>'
};
function cardHTML(key, cls = '') {
  const b = L.BANKS[key]; if (!b) return '';
  if (/mark/.test(b.style) && MARKS[key]) return `<span class="bank-card ${b.style} ${cls}" style="--bank:${b.colour}" aria-hidden="true">${MARKS[key]}</span>`;
  const letter = esc([...b.name][0].toUpperCase());
  const domain = /nologo/.test(b.style) ? '' : b.domain;
  return `<span class="bank-card ${b.style} ${cls}" style="--bank:${b.colour}" aria-hidden="true"><span class="logo bank-logo ${b.style}" data-domain="${esc(domain)}">${letter}</span></span>`;
}
const bankLabel = (key, account) => L.BANKS[key] ? [L.BANKS[key].name, account].filter(Boolean).join(' · ') : '';

// ---------- Where the money goes (donut) ----------
// Every subscription gets a slice, biggest first. Eight validated colours, repeated past eight.
// Neighbours always differ; where the ring wraps round, the last slice avoids clashing with the first.
const breakdown = subs => subs.map(s => ({ id: s.id, name: s.name, value: L.monthly(s) })).sort((a, b) => b.value - a.value);
function slotFor(i, n) {
  const k = i % 8;
  if (i === n - 1 && n > 1) { if (k === 0) return 2; if (k === 6) return 4; } // blue|blue and violet|blue are too alike
  return k;
}
const pct = (v, total) => { const p = v / total * 100; return p < 1 ? '<1%' : `${Math.round(p)}%`; };
function chartHTML(subs, total) {
  if (subs.length < 2 || !(total > 0)) return '';           // one slice says nothing
  const items = breakdown(subs), R = 96, r = 60;
  const pt = (a, rad) => `${(100 + rad * Math.cos(a)).toFixed(2)} ${(100 + rad * Math.sin(a)).toFixed(2)}`;
  let a = -Math.PI / 2;
  const slices = items.map((it, i) => {
    const a1 = a + it.value / total * Math.PI * 2, big = a1 - a > Math.PI ? 1 : 0;
    const d = `M${pt(a, R)}A${R} ${R} 0 ${big} 1 ${pt(a1, R)}L${pt(a1, r)}A${r} ${r} 0 ${big} 0 ${pt(a, r)}Z`;
    a = a1;
    return { ...it, d, c: `var(--s${slotFor(i, items.length) + 1})` };
  });
  const label = slices.map(s => `${s.name} ${pct(s.value, total)}`).join(', ');
  return `<h3>Where it goes</h3><div class="card chart" data-count="${subs.length}">
    <div class="donut">
      <svg viewBox="0 0 200 200" role="img" aria-label="Monthly cost by subscription: ${esc(label)}">${slices.map(s =>
        `<path d="${s.d}" style="--c:${s.c}" data-slice="${esc(s.id)}"><title>${esc(s.name)}: ${money(s.value)} per month, ${pct(s.value, total)}</title></path>`).join('')}</svg>
      <div class="donut-mid" aria-hidden="true"></div>
    </div>
    <details class="legend-wrap"${legendOpen ? ' open' : ''}>
      <summary><span>${legendOpen ? 'Hide' : 'Show'} all ${slices.length}</span><svg><use href="#i-chevron"/></svg></summary>
      <div class="legend">${slices.map(s =>
      `<button type="button" data-slice="${esc(s.id)}" aria-pressed="false" data-name="${esc(s.name)}" data-amt="${esc(money(s.value))}" data-pc="${esc(pct(s.value, total))}">
        <span class="sw" style="--c:${s.c}"></span><span class="nm">${esc(s.name)}</span><span class="amt">${money(s.value)}</span><span class="pc">${pct(s.value, total)}</span></button>`).join('')}</div>
    </details>
  </div>`;
}
let chartSel = null, legendOpen = false;          // kept across re-renders
function selectSlice(id) {
  const chart = $('#main .chart'); if (!chart) return;
  chartSel = id && chart.querySelector(`.legend [data-slice="${CSS.escape(id)}"]`) ? id : null;
  chart.querySelector('.donut').classList.toggle('has-sel', !!chartSel);
  chart.querySelectorAll('[data-slice]').forEach(el => {
    const on = el.dataset.slice === chartSel;
    el.classList.toggle('on', on);
    if (el.tagName === 'BUTTON') el.setAttribute('aria-pressed', on);
  });
  const b = chartSel && chart.querySelector(`.legend [data-slice="${CSS.escape(chartSel)}"]`), n = +chart.dataset.count;
  chart.querySelector('.donut-mid').innerHTML = b
    ? `<small>${esc(b.dataset.name)}</small><b>${esc(b.dataset.amt)}</b><small>${esc(b.dataset.pc)} of the total</small>`
    : `<b>${n}</b><small>subscriptions</small>`;
}

// ---------- Screens ----------
// In the All list each row sits on top of a red Delete button that a left swipe uncovers.
const swipeRow = (s, sub, end) => `<div class="swipe" data-id="${esc(s.id)}"><button type="button" class="swipe-del" tabindex="-1" aria-hidden="true"><span>Delete</span></button>${row(s, sub, end)}</div>`;
const row = (s, sub, end) => `<button class="row" data-edit="${esc(s.id)}">${logoHTML(s)}<span class="mid"><b>${esc(s.name)}</b><small>${sub}</small></span><span class="end">${end}</span></button>`;
const allExcludedHTML = `<div class="card empty"><h3>Nothing to show</h3><p>Every subscription is excluded from the overview. Turn the setting off on one to see it here.</p></div>`;
const emptyHTML = `<div class="card empty"><h3>No subscriptions yet</h3><p>Add the first one to see what you pay each month.</p><button class="btn" data-add>Add subscription</button></div>`;

const screens = {
  overview() {
    const subs = live().filter(s => !s.excluded), now = L.today(), end = L.addDays(now, 30);
    const ios = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
    const tip = ios ? `<div class="card tip"><b>Add this to your Home Screen first</b>Tap Share, then Add to Home Screen. The installed app keeps its own data, separate from Safari.</div>` : '';
    if (!subs.length) return tip + (live().length ? allExcludedHTML : emptyHTML);
    const total = L.totalMonthly(subs);
    const due = subs.flatMap(s => L.paymentsBetween(s, now, end).map(d => ({ s, d }))).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
    const terms = subs.filter(s => s.termEnd && s.termEnd >= now).sort((a, b) => a.termEnd < b.termEnd ? -1 : 1);
    return `${tip}<div class="card total"><p>Per month</p><p class="big">${money(total)}</p>
      <dl><div><dt>Per year</dt><dd>${money(total * 12)}</dd></div>
      <div><dt>Due in the next 30 days</dt><dd>${money(due.reduce((t, x) => t + x.s.amount, 0))}</dd></div></dl></div>
      ${chartHTML(subs, total)}
      <h3>Next payments</h3><div class="card">${due.length ? due.slice(0, 6).map(({ s, d }) =>
        row(s, `<span class="${L.daysBetween(now, d) <= 3 ? 'soon' : ''}">${when(d)}</span>, ${niceDate(d)}`, money(s.amount))).join('') : '<p class="note" style="margin:18px">Nothing due in the next 30 days.</p>'}</div>
      ${terms.length ? `<h3>Minimum terms</h3><div class="card">${terms.map(s => row(s, `Ends ${niceDate(s.termEnd, true)}`, `<small>${when(s.termEnd)}</small>`)).join('')}</div>` : ''}`;
  },
  list() {
    const subs = live(), now = L.today();
    if (!subs.length) return emptyHTML;
    const next = new Map(subs.map(s => [s.id, L.nextPayment(s, now)]));
    const by = { next: (a, b) => next.get(a.id) < next.get(b.id) ? -1 : 1, cost: (a, b) => L.monthly(b) - L.monthly(a), name: (a, b) => a.name.localeCompare(b.name) };
    const noteLine = s => s.notes ? `<span class="note-line">${esc(s.notes.split('\n')[0])}</span>` : '';
    const item = (s, showPaid) => swipeRow(s, `${noteLine(s)}${s.unit === 'month' && s.every === 1 ? 'Monthly' : `${money(s.amount)} ${L.cycleLabel(s).toLowerCase()}`}<br>Next ${niceDate(next.get(s.id), next.get(s.id).slice(0, 4) !== now.slice(0, 4))}${s.excluded ? ' · Not in overview' : ''}${showPaid && L.BANKS[s.bank] ? `<span class="paid">${cardHTML(s.bank, 'mini')}${esc(bankLabel(s.bank, s.account))}</span>` : ''}`,
      `<b>${money(L.monthly(s))}</b><small>per month</small>`);
    const sortBox = `<div class="card fields" style="margin-bottom:16px"><label>Sort by<select data-set="sort">${opts({ next: 'Next payment', cost: 'Monthly cost', name: 'Name', account: 'Payment method' }, settings.sort)}</select></label></div>`;
    if (settings.sort !== 'account') {
      subs.sort(by[settings.sort] || by.next);
      return `${sortBox}<div class="card">${subs.map(s => item(s, true)).join('')}</div>`;
    }
    // Payment method: one section per bank + name, A to Z, each by next payment; ones without a method go last.
    const groups = new Map();
    for (const s of subs.sort(by.next)) {
      const key = L.BANKS[s.bank] ? `${s.bank}|${s.account || ''}` : '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    const label = k => k ? bankLabel(...k.split('|')) : '';
    const keys = [...groups.keys()].sort((a, b) => !a ? 1 : !b ? -1 : label(a).localeCompare(label(b)));
    return sortBox + keys.map(k => {
      const list = groups.get(k), total = L.totalMonthly(list);
      return `<h3 class="group-head">${k ? cardHTML(k.split('|')[0]) : '<span class="bank-card none"></span>'}<span class="g-name">${k ? esc(label(k)) : 'No payment method'}</span><span class="g-total">${money(total)}<small>/month</small></span></h3>
        <div class="card">${list.map(s => item(s, false)).join('')}</div>`;
    }).join('');
  },
  settings() {
    return `<div class="card fields">
        <label>Appearance<select data-set="theme">${opts({ auto: 'Automatic', light: 'Light', dark: 'Dark' }, settings.theme)}</select></label>
        <label>Glass tint<input type="range" min="0" max="100" value="${+settings.clear}" data-set="clear" aria-label="Glass tint, from clear to tinted"></label>
        <label>Currency<select data-set="currency">${opts({ GBP: 'Pounds (£)', EUR: 'Euros (€)', USD: 'US dollars ($)' }, settings.currency)}</select></label></div>
      <h3>Move to another device</h3>
      <div class="card"><button class="row-btn" data-do="send">Show transfer code</button><button class="row-btn" data-do="receive">Scan or paste a code</button></div>
      <p class="note">Codes are locked with a one-time password, shown with the code. They hold everything except photos you added.</p>
      <div class="card"><button class="row-btn" data-do="backup">Save a backup file</button><button class="row-btn" data-do="restore">Restore from a file</button></div>
      <p class="note">Your data is only on this device. Deleting the app deletes it, so save a backup now and then. To find logos, the app sends company and bank web addresses to Google and DuckDuckGo.</p>`;
  }
};
const opts = (o, sel) => Object.entries(o).map(([v, t]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${t}</option>`).join('');
const TITLES = { overview: 'Overview', list: 'Subscriptions', settings: 'Settings' };

function render() {
  swipeOpen = null;
  $('#main').innerHTML = `<h1>${TITLES[tab]}</h1>${screens[tab]()}`;
  $('#barTitle').textContent = TITLES[tab];
  $('#add').hidden = tab === 'settings';
  [...document.querySelectorAll('[data-tab]')].forEach((b, i) => {
    if (b.dataset.tab === tab) { b.setAttribute('aria-current', 'page'); $('#tabs').style.setProperty('--i', i); } else b.removeAttribute('aria-current');
  });
  loadLogos($('#main'));
  selectSlice(chartSel);
}
function applyTheme() {
  const r = document.documentElement;
  if (settings.theme === 'auto') delete r.dataset.theme; else r.dataset.theme = settings.theme;
  r.style.setProperty('--clear', +settings.clear);
  $('meta[name=theme-color]').content = getComputedStyle(r).backgroundColor;
}
let toastTimer;
function toast(t, action) {
  const el = $('#toast'); (document.querySelector('dialog[open]') || document.body).append(el);
  el.textContent = t;
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-act'; b.textContent = action.label;
    b.onclick = () => { el.classList.remove('on'); action.run(); };
    el.append(b);
  }
  el.classList.toggle('has-act', !!action);
  el.offsetWidth; el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), action ? 5000 : 2800);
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
let bankSel = '';
function syncBank() {
  const val = $('#bankVal'); if (!val) return;                 // older cached page without the section
  val.innerHTML = L.BANKS[bankSel] ? `${cardHTML(bankSel)}<span>${esc(L.BANKS[bankSel].name)}</span>` : '<span class="dim">None</span>';
  $('#acctRow').hidden = !L.BANKS[bankSel];
  loadLogos(val);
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
    F.date.value = L.nextPayment(s, L.today()); F.hasTerm.checked = !!s.termEnd; F.termEnd.value = s.termEnd; if (F.excluded) F.excluded.checked = !!s.excluded;
    editing.shownDate = F.date.value;
  }
  bankSel = L.BANKS[s?.bank] ? s.bank : ''; if (F.account) F.account.value = bankSel ? s.account || '' : '';
  if (F.notes) F.notes.value = s?.notes || '';
  syncForm(); drawLogo(); syncBank(); $('#editor').showModal(); $('#editor').scrollTop = 0;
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
    amount, ...c, date, termEnd: F.hasTerm.checked ? F.termEnd.value : '', excluded: F.excluded ? F.excluded.checked : !!editing?.excluded,
    bank: $('#bankVal') ? bankSel : editing?.bank || '', account: $('#bankVal') ? (bankSel && F.account.value.trim().slice(0, 30)) || '' : editing?.account || '',
    notes: F.notes ? F.notes.value.trim().slice(0, 500) : editing?.notes || '' };
  if (await save([s])) { $('#editor').close(); toast(editing ? 'Changes saved' : `${name} added`); navigator.storage?.persist?.(); }
});
$('#delete').addEventListener('click', async () => {
  if (!confirm(`Delete ${editing.name}? This does not cancel it with the company.`)) return;
  if (await save([{ id: editing.id, updatedAt: Date.now(), deleted: true }])) { $('#editor').close(); toast('Deleted'); }
});

// ---------- Bank picker, like a payment-method list ----------
// "Used before" offers each bank + name already on another subscription; below it, every bank, searchable.
function bankItem(key, account, current) {
  return `<button type="button" class="row bank-row" data-bank="${esc(key)}" data-account="${esc(account || '')}"${current ? ' aria-current="true"' : ''}>
    ${key ? cardHTML(key) : '<span class="bank-card none"></span>'}<span class="mid"><b>${key ? esc(L.BANKS[key].name) : 'None'}</b>${account ? `<small>${esc(account)}</small>` : ''}</span>
    ${current ? '<svg class="tick"><use href="#i-check"/></svg>' : ''}</button>`;
}
function drawBanks() {
  const q = $('#bankSearch').value.trim().toLowerCase(), acct = F.account ? F.account.value.trim() : '';
  const used = new Map();
  live().forEach(s => { if (L.BANKS[s.bank] && s.id !== editing?.id) used.set(`${s.bank}|${s.account || ''}`, [s.bank, s.account || '']); });
  const match = k => !q || L.BANKS[k].name.toLowerCase().includes(q) || k.includes(q.replace(/[^a-z0-9]/g, ''));
  const usedList = [...used.values()].filter(([k, a]) => match(k) || a.toLowerCase().includes(q));
  const all = Object.keys(L.BANKS).filter(k => k !== 'other' && match(k)).sort((a, b) => L.BANKS[a].name.localeCompare(L.BANKS[b].name));
  if (!q || 'other'.includes(q)) all.push('other');
  $('#bankList').innerHTML =
    (q ? '' : `<div class="card">${bankItem('', '', !bankSel)}</div>`) +
    (usedList.length ? `<h3>Used before</h3><div class="card">${usedList.map(([k, a]) => bankItem(k, a, k === bankSel && a === acct)).join('')}</div>` : '') +
    (all.length ? `<h3>All banks and cards</h3><div class="card">${all.map(k => bankItem(k, '', k === bankSel && !usedList.some(([uk, ua]) => uk === k && ua === acct))).join('')}</div>`
      : `<p class="note">No bank called "${esc(q)}". Choose Other and give it a name.</p>`);
  loadLogos($('#bankList'));
}
$('#pickBank')?.addEventListener('click', () => {
  $('#bankSearch').value = ''; drawBanks(); $('#banks').showModal(); $('#banks').scrollTop = 0;
});
$('#bankSearch')?.addEventListener('input', drawBanks);
$('#bankList')?.addEventListener('click', e => {
  const b = e.target.closest('[data-bank]'); if (!b) return;
  bankSel = b.dataset.bank;
  if (b.dataset.account || !bankSel) F.account.value = b.dataset.account;     // a saved pair brings its name
  syncBank(); $('#banks').close();
  if (bankSel === 'other' && !F.account.value) F.account.focus({ preventScroll: true });
});

// ---------- Transfer ----------
let stopCamera = () => {};
const QR_LIMIT = 1500; // longer codes get too dense to scan from a phone screen
function openTransfer(title, html) { $('#transferTitle').textContent = title; $('#transferBody').innerHTML = html; $('#transfer').showModal(); }

// Asks for a password inside the transfer sheet, then hands it to onUnlock. Wrong passwords stay on the sheet.
function askPassword({ title, intro, secret, onUnlock }) {
  openTransfer(title, `<form id="pwForm" novalidate><p class="note">${intro}</p>
    <div class="card fields"><label>Password<input id="pw" ${secret
      ? 'type="password" autocomplete="current-password"'
      : 'type="text" placeholder="ABCD-EFGH" maxlength="12" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go"'}></label></div>
    <div class="btns"><button class="btn" id="unlock">Unlock</button></div></form>`);
  const input = $('#pw'), btn = $('#unlock');
  setTimeout(() => input.focus(), 350);
  $('#pwForm').onsubmit = async e => {
    e.preventDefault();
    const pw = secret ? input.value : L.cleanPassword(input.value);
    if (!pw) return input.focus();
    btn.disabled = true; btn.textContent = 'Unlocking…';
    try { await onUnlock(pw); }
    catch (err) {
      if (!$('#pw')) return;                                   // sheet already closed
      btn.disabled = false; btn.textContent = 'Unlock';
      if (err.code === 'password') { toast('Wrong password'); input.select(); }
      else toast(secret ? 'That backup could not be read' : 'That is not a complete transfer code');
    }
  };
}

const actions = {
  async send() {
    if (!live().length) return toast('Add a subscription first');
    const password = L.makePassword();
    const code = await L.encode(records, password);
    let picture = '<p class="note">Your list is too long for a QR code. Copy the text code instead.</p>';
    if (code.length <= QR_LIMIT) {
      const q = qrcode(0, 'L'); q.addData(code, 'Byte'); q.make();
      picture = `<div class="qr">${q.createSvgTag({ cellSize: 4, margin: 8, scalable: true })}</div><p class="note">On the other device, open this app, then Settings, then Scan or paste a code. The normal Camera app will not work.</p>`;
    }
    openTransfer('Transfer code', `${picture}
      <div class="card pw-card"><small>Password</small><b>${esc(password)}</b></div>
      <p class="note">Type this on the other device to unlock the code. It is new every time. If you send the code in a message, send the password some other way.</p>
      <textarea readonly aria-label="Text code">${esc(code)}</textarea><div class="btns"><button class="btn" id="copy">Copy text code</button></div>`);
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
  backup() {
    openTransfer('Save a backup', `<form id="bkForm" novalidate>
      <div class="card fields">
        <label>Password<input id="bk1" type="password" autocomplete="new-password" placeholder="Optional"></label>
        <label>Again<input id="bk2" type="password" autocomplete="new-password" placeholder="Optional"></label></div>
      <p class="note">With a password, the file can only be opened by this app with that password. If you forget it, the backup cannot be recovered. Leave both empty to save without one.</p>
      <div class="btns"><button class="btn" id="bkGo">Make backup</button></div></form>`);
    $('#bkForm').onsubmit = async e => {
      e.preventDefault();
      const pw = $('#bk1').value, btn = $('#bkGo');
      if (pw !== $('#bk2').value) return toast('The passwords do not match');
      if (pw && pw.length < 8) return toast('Use at least 8 characters');
      btn.disabled = true; btn.textContent = pw ? 'Encrypting…' : 'Preparing…';
      const data = await L.makeBackup(records, pw || null);
      const file = new File([JSON.stringify(data, null, 1)], `subscriptions-${L.today()}${pw ? '-locked' : ''}.json`, { type: 'application/json' });
      // Sharing needs a fresh tap, and encrypting can take a moment, so offer the file on its own button.
      $('#transferBody').innerHTML = `<p class="note">${pw ? 'Your encrypted backup is ready.' : 'Your backup is ready. It is not encrypted, so anyone who opens the file can read it.'}</p>
        <div class="btns"><button class="btn" id="bkSave">Save file</button></div>`;
      $('#bkSave').onclick = () => saveFile(file);
    };
  },
  restore() { $('#restore').click(); }
};
async function saveFile(file) {
  if (/iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); $('#transfer').close(); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('#transfer').close();
}
async function bringIn(incoming) {
  const m = L.merge(records, incoming);
  if (m.save.length && !(await save(m.save))) return;
  if ($('#transfer').open) $('#transfer').close();
  const bits = [m.added && `${m.added} added`, m.updated && `${m.updated} updated`, m.removed && `${m.removed} removed`].filter(Boolean);
  toast(bits.join(', ') || 'Already up to date');
}
async function receiveCode(text) {
  if (L.isLocked(text)) {
    stopCamera();
    askPassword({ title: 'Unlock code', intro: 'Type the password shown under the code on the other device.',
      onUnlock: async pw => bringIn(await L.decode(text, pw)) });
    return true;
  }
  let list; try { list = await L.decode(text); } catch { toast('That is not a complete transfer code'); return false; }
  await bringIn(list); return true;
}
$('#restore').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let d; try { d = JSON.parse(await f.text()); if (d.app !== 'subscriptions' || !(Array.isArray(d.records) || L.backupLocked(d))) throw 0; }
  catch { return toast('That is not a backup from this app'); }
  if (L.backupLocked(d)) return askPassword({ title: 'Unlock backup', intro: 'This backup is encrypted. Type the password you chose when you saved it.', secret: true,
    onUnlock: async pw => bringIn(await L.readBackup(d, pw)) });
  await bringIn(await L.readBackup(d));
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

// ---------- Swipe to delete (All list), like iOS ----------
// Short swipe left: uncover Delete and stay open. Long swipe (past 60%): delete straight away.
// Tapping anywhere closes an open row. Every delete can be undone from the message that follows.
const OPEN = 88;
let swipeOpen = null, drag = null, swallowUntil = 0;
function setX(el, x, animate) {
  const r = el.querySelector('.row'), d = el.querySelector('.swipe-del');
  r.style.transition = d.style.transition = animate ? '' : 'none';
  r.style.transform = x ? `translateX(${x}px)` : '';
  d.style.width = x < 0 ? `${Math.max(OPEN, -x)}px` : '0';            // hidden at rest so no red shows at the rounded corners
  el.classList.toggle('full', -x > el.offsetWidth * .6);
  el.dataset.x = x;
}
function closeSwipe() { if (swipeOpen) { setX(swipeOpen, 0, true); swipeOpen = null; } }
async function removeSub(id) {
  const before = records.find(r => r.id === id && !r.deleted); if (!before) return;
  if (await save([{ id, updatedAt: Date.now(), deleted: true }]))
    toast(`${before.name} deleted`, { label: 'Undo', run: async () => { if (await save([{ ...before, updatedAt: Date.now() }])) toast(`${before.name} is back`); } });
}
function swipeDelete(el) {
  swipeOpen = null;
  setX(el, -el.offsetWidth, true);
  el.style.height = `${el.offsetHeight}px`;
  setTimeout(() => el.classList.add('gone'), 180);
  setTimeout(() => removeSub(el.dataset.id), 420);
}
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('#main .swipe');
  if (swipeOpen && swipeOpen !== el) { closeSwipe(); swallowUntil = Date.now() + 500; }
  if (!el || e.button || e.target.closest('.swipe-del')) return;
  drag = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, base: el === swipeOpen ? -OPEN : 0, on: false };
});
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }   // it's a scroll
    if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return;
    drag.on = true; drag.el.setPointerCapture(drag.id);
  }
  let x = drag.base + dx;
  if (x > 0) x = x / 4;                                                             // a little give to the right
  setX(drag.el, Math.min(x, 0), false);
});
function endDrag(e, cancelled) {
  if (!drag || e.pointerId !== drag.id) return;
  const { el, on, base } = drag; drag = null;
  if (!on) return;
  swallowUntil = Date.now() + 500;
  const x = cancelled ? base : +el.dataset.x;
  if (-x > el.offsetWidth * .6) swipeDelete(el);
  else if (-x > OPEN / 2) { setX(el, -OPEN, true); swipeOpen = el; }
  else { setX(el, 0, true); if (swipeOpen === el) swipeOpen = null; }
}
document.addEventListener('pointerup', e => endDrag(e, false));
document.addEventListener('pointercancel', e => endDrag(e, true));
// Runs before the normal click handler: a swipe or a tap that closes a row should not open the editor.
document.addEventListener('click', e => {
  const del = e.target.closest('#main .swipe-del');
  if (del) { e.stopPropagation(); swipeDelete(del.closest('.swipe')); return; }
  const inOpen = swipeOpen && e.target.closest('.swipe') === swipeOpen;
  if ((Date.now() < swallowUntil && e.target.closest('#main')) || inOpen) { e.stopPropagation(); e.preventDefault(); if (inOpen) closeSwipe(); swallowUntil = 0; }
}, true);
addEventListener('scroll', () => { if (swipeOpen && !drag) closeSwipe(); }, { passive: true });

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
// The breakdown list under the donut opens and closes; remember which, since render() rebuilds the screen.
$('#main').addEventListener('toggle', e => {
  if (!e.target.matches?.('.legend-wrap')) return;
  legendOpen = e.target.open;
  e.target.querySelector('summary span').textContent = `${legendOpen ? 'Hide' : 'Show'} all ${e.target.querySelectorAll('.legend button').length}`;
}, true);
// Tap a slice or legend row to see its share; tap again to clear. Mouse hover previews it.
$('#main').addEventListener('click', e => {
  const el = e.target.closest('[data-slice]'); if (el) selectSlice(el.dataset.slice === chartSel ? null : el.dataset.slice);
});
$('#main').addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest('.donut [data-slice]'); if (el) selectSlice(el.dataset.slice);
});
$('#main').addEventListener('pointerout', e => {
  if (e.pointerType === 'mouse' && e.target.closest('.donut [data-slice]') && !e.relatedTarget?.closest?.('.donut [data-slice]')) selectSlice(null);
});
addEventListener('scroll', () => $('#bar').classList.toggle('stuck', scrollY > 30), { passive: true });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
// Refresh "Today" and "In 3 days" when you come back to the app.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('dialog[open]')) render(); });

applyTheme();
db.all().then(r => { records = r; render(); }).catch(() => { render(); toast('Storage is not available. Private browsing may be on.'); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
