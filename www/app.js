// Urlaubskasse: Geld im Urlaub fair aufteilen.
{
const C = window.APP_CONFIG;
const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});

// ---------- kleine Helfer ----------
const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const fmt = (cents, cur) => { try { return new Intl.NumberFormat('de-DE', { style:'currency', currency:cur }).format(cents/100); } catch { return (cents/100).toFixed(2).replace('.', ',') + ' ' + cur; } };
const fmtNum = (n, d=2) => Number(n).toLocaleString('de-DE', { minimumFractionDigits:d, maximumFractionDigits:d });
const parseNum = s => { s = String(s).trim().replace(/\s/g,''); if (s.includes(',')) s = s.replace(/\./g,'').replace(',', '.'); const n = Number(s); return isFinite(n) ? n : NaN; };
const fmtDate = d => new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day:'numeric', month:'short' });
const initials = n => esc((n || '?').trim().slice(0, 2).toUpperCase());
const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const dot = (name, id) => `<span class="dot" style="background:hsl(${hue(id||name)} 55% 45%)">${initials(name)}</span>`;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};

const CATS = [['essen','Essen & Trinken','🍽'],['unterkunft','Unterkunft','🏠'],['transport','Transport','🚗'],['einkauf','Einkauf','🛒'],['aktivitaet','Aktivitäten','🎟'],['sonst','Sonstiges','•']];
const catName = k => (CATS.find(c => c[0] === k) || CATS[5])[1];
const LAND = {EUR:'Europa',USD:'USA',GBP:'Großbritannien',CHF:'Schweiz',TRY:'Türkei',THB:'Thailand',PLN:'Polen',CZK:'Tschechien',HUF:'Ungarn',SEK:'Schweden',NOK:'Norwegen',DKK:'Dänemark',JPY:'Japan',AUD:'Australien',CAD:'Kanada',MXN:'Mexiko',BRL:'Brasilien',ZAR:'Südafrika',IDR:'Indonesien',INR:'Indien',CNY:'China',KRW:'Südkorea',SGD:'Singapur',NZD:'Neuseeland',ILS:'Israel',RON:'Rumänien',ISK:'Island',PHP:'Philippinen',MYR:'Malaysia',HKD:'Hongkong'};
const curOpt = (c, sel) => `<option value="${c}"${sel ? ' selected' : ''}>${c}${LAND[c] ? ' · ' + LAND[c] : ''}</option>`;
Object.assign(LAND, {ALL:'Albanien',AMD:'Armenien',AZN:'Aserbaidschan',BAM:'Bosnien-Herzegowina',BYN:'Belarus',GEL:'Georgien',MDL:'Moldau',MKD:'Nordmazedonien',RSD:'Serbien',RUB:'Russland',UAH:'Ukraine',AED:'Emirate',EGP:'Ägypten',MAD:'Marokko',TND:'Tunesien',VND:'Vietnam'});
// Europa zuerst (nach Land sortiert), dann der Rest
const EUROPA = ['EUR','ALL','AMD','AZN','BAM','BYN','DKK','GEL','GBP','ISK','MDL','MKD','NOK','PLN','RON','RUB','SEK','CHF','RSD','CZK','TRY','UAH','HUF'];
const CURS = [...EUROPA, ...['USD','CAD','MXN','BRL','AUD','NZD','JPY','CNY','HKD','KRW','THB','VND','IDR','MYR','SGD','PHP','INR','AED','ILS','EGP','MAD','TND','ZAR'].sort((a, b) => LAND[a].localeCompare(LAND[b], 'de'))];

let toastTimer;
function toast(msg, actionLabel, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (actionLabel ? `<button>${esc(actionLabel)}</button>` : '');
  t.hidden = false;
  if (actionLabel) t.querySelector('button').onclick = () => { t.hidden = true; action(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, actionLabel ? 6000 : 3000);
}
function errText(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  if (/Invalid login/i.test(m)) return 'E-Mail oder Passwort stimmt nicht.';
  if (/already registered/i.test(m)) return 'Für diese E-Mail gibt es schon ein Konto. Melde dich an.';
  if (/Password should be/i.test(m)) return 'Das Passwort muss mindestens 6 Zeichen haben.';
  if (/Email not confirmed/i.test(m)) return 'Bitte bestätige zuerst deine E-Mail (Link im Postfach).';
  if (/code not found/i.test(m)) return 'Diesen Code gibt es nicht.';
  if (/person taken/i.test(m)) return 'Diese Person ist schon vergeben.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Keine Verbindung. Bitte Internet prüfen.';
  return m;
}

// ---------- Sheet (Dialog von unten) ----------
const sheet = $('#sheet');
function openSheet(html) {
  sheet.querySelector('.sheet-card').innerHTML = '<button class="sheet-x" type="button" aria-label="Schließen">×</button>' + html;
  sheet.hidden = false;
  sheet.querySelector('.sheet-x').onclick = closeSheet;
  return sheet.querySelector('.sheet-card');
}
function closeSheet() { sheet.hidden = true; sheet.querySelector('.sheet-card').innerHTML = ''; }
sheet.querySelector('.sheet-bg').onclick = closeSheet;

// ---------- Zustand ----------
const S = { user: null, tab: 'trips', trip: null, people: [], exps: [], tripTab: 'list', channel: null, q: '' };

// ---------- Kopf und Navigation ----------
function header(title, back) {
  $('#title').textContent = title;
  $('#back').hidden = !back;
  $('#back').onclick = back || null;
  $('#menu').hidden = !S.user;
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; leaveTrip(); route(); });
$('#menu').onclick = () => { S.tab = 'more'; leaveTrip(); route(); };

function saveNav() { store.set('nav', { tab: S.tab, trip: S.trip?.id || null, tripTab: S.tripTab }); }
function route() {
  saveNav();
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  $('#tabs').hidden = !S.user;
  document.querySelector('.fab')?.remove();
  if (!S.user) return renderAuth();
  if (S.trip) return renderTrip();
  if (S.tab === 'fx') return renderFx();
  if (S.tab === 'more') return renderMore();
  if (S.tab === 'fuel') return renderFuel();
  return renderTrips();
}

// ---------- Start ohne Konto: nur ein Name ----------
function renderAuth() {
  header('Urlaubskasse');
  view.innerHTML = `
    <div class="hero"><div class="big">Urlaubskasse</div><p class="muted">Ausgaben eintragen, fair aufteilen, am Ende mit möglichst wenig Überweisungen abrechnen.</p></div>
    <form id="authForm" class="card">
      <label for="aName" style="margin-top:0">Wie heißt du?</label><input id="aName" autocomplete="nickname" required maxlength="40" placeholder="Dein Vorname">
      <p class="muted small">Kein Konto, keine E-Mail, kein Passwort. Dein Name ist nur für deine Freunde sichtbar.</p>
      <div id="aErr" class="err"></div>
      <button class="btn block" style="margin-top:8px">Los geht's</button>
    </form>
    <p class="muted small center" style="margin-top:28px">von <b>POW Studios</b></p>`;
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('.btn'); btn.disabled = true; $('#aErr').textContent = '';
    const { error } = await sb.auth.signInAnonymously({ options: { data: { name: $('#aName').value.trim() } } });
    if (error) { $('#aErr').textContent = /anonymous/i.test(error.message) ? 'Die Anmeldung ohne Konto ist auf dem Server noch nicht eingeschaltet.' : errText(error); btn.disabled = false; }
  };
}
const myName = () => S.user?.user_metadata?.name || (S.user?.email || '').split('@')[0] || 'Ich';

// ---------- Reisen-Liste ----------
async function renderTrips() {
  header('Meine Reisen');
  view.innerHTML = `<p class="muted center pad">Lädt …</p>`;
  const { data, error } = await sb.from('trips').select('id,name,currency,created_at').order('created_at', { ascending: false });
  if (S.trip || S.tab !== 'trips') return;
  if (error) { view.innerHTML = `<div class="card"><p class="err">${esc(errText(error))}</p><button class="btn alt" id="retry">Nochmal versuchen</button></div>`; $('#retry').onclick = route; return; }
  view.innerHTML = `
    <div class="grid2" style="margin-bottom:14px">
      <button class="btn" id="newTrip">Neue Reise</button>
      <button class="btn alt" id="joinTrip">Code eingeben</button>
    </div>
    ${data.length ? `<div class="card list">${data.map(t => `
      <div class="item" data-id="${esc(t.id)}">${dot(t.name, t.id)}<div class="grow"><b>${esc(t.name)}</b><div class="muted small">${esc(t.currency)}</div></div><span class="muted">›</span></div>`).join('')}</div>`
    : `<div class="card center pad"><p><b>Noch keine Reise.</b></p><p class="muted">Leg eine neue Reise an oder tritt mit dem Code bei, den dir jemand geschickt hat.</p></div>`}`;
  view.querySelectorAll('.item').forEach(el => el.onclick = () => openTrip(el.dataset.id));
  $('#newTrip').onclick = newTripSheet;
  $('#joinTrip').onclick = () => joinSheet();
}

function newTripSheet() {
  const card = openSheet(`
    <h3>Neue Reise</h3>
    <form id="ntForm">
      <label for="ntName">Name der Reise</label><input id="ntName" required maxlength="80" placeholder="z. B. Kroatien 2027">
      <label for="ntCur">Währung, in der abgerechnet wird</label>
      <select id="ntCur">${CURS.map(c => curOpt(c, c === 'EUR')).join('')}</select>
      <label for="ntMe">Dein Name in dieser Reise</label><input id="ntMe" required maxlength="40" value="${esc(myName())}">
      <label for="ntOthers">Wer kommt noch mit? (ein Name pro Zeile)</label>
      <textarea id="ntOthers" rows="4" placeholder="Ali&#10;Sara&#10;Jonas"></textarea>
      <p class="muted small">Die anderen brauchen die App nicht sofort. Sie können später mit dem Code beitreten und sich ihrem Namen zuordnen.</p>
      <div id="ntErr" class="err"></div>
      <button class="btn block" style="margin-top:10px">Reise anlegen</button>
    </form>`);
  card.querySelector('#ntName').focus();
  card.querySelector('#ntForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('.btn'); btn.disabled = true;
    const others = card.querySelector('#ntOthers').value.split(/\n|,/).map(s => s.trim()).filter(Boolean);
    const { data, error } = await sb.rpc('create_trip', { p_name: card.querySelector('#ntName').value, p_currency: card.querySelector('#ntCur').value, p_my_name: card.querySelector('#ntMe').value, p_others: others });
    if (error) { card.querySelector('#ntErr').textContent = errText(error); btn.disabled = false; return; }
    closeSheet(); openTrip(data);
  };
}

function joinSheet(code = '') {
  const card = openSheet(`
    <h3>Reise beitreten</h3>
    <form id="jForm"><label for="jCode">Einladungscode</label><input id="jCode" required maxlength="6" autocapitalize="characters" autocomplete="off" value="${esc(code)}" style="text-transform:uppercase;letter-spacing:3px;font-weight:700">
    <div id="jErr" class="err"></div><button class="btn block" style="margin-top:14px">Weiter</button></form>
    <div id="jPick"></div>`);
  card.querySelector('#jCode').focus();
  card.querySelector('#jForm').onsubmit = async e => {
    e.preventDefault();
    const c = card.querySelector('#jCode').value.trim().toUpperCase();
    const { data, error } = await sb.rpc('trip_preview', { p_code: c });
    if (error || !data) { card.querySelector('#jErr').textContent = error ? errText(error) : 'Diesen Code gibt es nicht.'; return; }
    card.querySelector('#jForm').hidden = true;
    const free = data.people.filter(p => !p.taken);
    card.querySelector('#jPick').innerHTML = `
      <p><b>${esc(data.name)}</b></p><p class="muted">Wer bist du in dieser Reise?</p>
      <div class="list">${free.map(p => `<div class="item" data-p="${esc(p.id)}">${dot(p.name, p.id)}<b class="grow">${esc(p.name)}</b><span class="muted">›</span></div>`).join('')}</div>
      <label for="jNew">Oder neu dazukommen als</label><input id="jNew" maxlength="40" value="${esc(myName())}">
      <div id="jErr2" class="err"></div>
      <button class="btn block alt" id="jNewBtn" style="margin-top:10px">Neu dazukommen</button>`;
    const join = async (person, name) => {
      const r = await sb.rpc('join_trip', { p_code: c, p_person: person, p_name: name });
      if (r.error) { card.querySelector('#jErr2').textContent = errText(r.error); return; }
      closeSheet(); openTrip(r.data);
    };
    card.querySelectorAll('[data-p]').forEach(el => el.onclick = () => join(el.dataset.p, null));
    card.querySelector('#jNewBtn').onclick = () => { const n = card.querySelector('#jNew').value.trim(); if (n) join(null, n); };
  };
}

// ---------- Eine Reise ----------
async function openTrip(id, tab) {
  leaveTrip();
  S.trip = { id }; S.tripTab = ['list', 'settle', 'people'].includes(tab) ? tab : 'list'; S.q = '';
  view.innerHTML = `<p class="muted center pad">Lädt …</p>`;
  header('…', () => { leaveTrip(); route(); });
  await loadTrip();
  if (!S.trip) return;
  S.channel = sb.channel('trip-' + id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter: 'trip_id=eq.' + id }, () => reloadSoon())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_people', filter: 'trip_id=eq.' + id }, () => reloadSoon())
    .subscribe();
  route();
}
let reloadTimer;
function reloadSoon() { clearTimeout(reloadTimer); reloadTimer = setTimeout(async () => { if (!S.trip) return; await loadTrip(); if (S.trip && sheet.hidden) renderTrip(); }, 300); }
function leaveTrip() { if (S.channel) sb.removeChannel(S.channel); S.channel = null; S.trip = null; }

async function loadTrip() {
  const id = S.trip.id;
  const [t, p, e] = await Promise.all([
    sb.from('trips').select('*').eq('id', id).single(),
    sb.from('trip_people').select('*').eq('trip_id', id).order('created_at'),
    sb.from('expenses').select('*').eq('trip_id', id).order('spent_on', { ascending: false }).order('created_at', { ascending: false })
  ]);
  if (!S.trip || S.trip.id !== id) return;
  if (t.error) { toast(errText(t.error)); leaveTrip(); route(); return; }
  S.trip = t.data; S.people = p.data || []; S.exps = e.data || [];
}
const person = id => S.people.find(p => p.id === id) || { name: '?', id };
const me = () => S.people.find(p => p.user_id === S.user.id);

// Salden in Cent der Reisewaehrung
function balances() {
  const bal = Object.fromEntries(S.people.map(p => [p.id, 0]));
  const spent = Object.fromEntries(S.people.map(p => [p.id, 0]));
  for (const x of S.exps) {
    const c = Number(x.base_cents);
    if (x.kind === 'pay') { bal[x.payer] = (bal[x.payer] || 0) + c; bal[x.to_person] = (bal[x.to_person] || 0) - c; continue; }
    bal[x.payer] = (bal[x.payer] || 0) + c;
    for (const [pid, share] of split(c, x.shares)) { bal[pid] = (bal[pid] || 0) - share; spent[pid] = (spent[pid] || 0) + share; }
  }
  return { bal, spent };
}
function split(cents, shares) {
  const ent = Object.entries(shares || {}).filter(([k, n]) => k[0] !== '_' && n > 0).sort(([a], [b]) => a < b ? -1 : 1);
  const total = ent.reduce((s, [, n]) => s + Number(n), 0);
  if (!total) return [];
  let rest = cents;
  const out = ent.map(([pid, n]) => { const v = Math.floor(cents * n / total); rest -= v; return [pid, v]; });
  for (let i = 0; rest > 0; i = (i + 1) % out.length, rest--) out[i][1]++;
  return out;
}
// Direkte Schulden zwischen je zwei Personen (keine Verrechnung ueber Dritte)
function pairDebts() {
  const m = {}; // m["A|B"] = was B an A schuldet (Cent), A < B sortiert
  const add = (creditor, debtor, c) => {
    if (creditor === debtor || !c) return;
    const [a, b] = creditor < debtor ? [creditor, debtor] : [debtor, creditor];
    const k = a + '|' + b; m[k] = (m[k] || 0) + (creditor === a ? c : -c);
  };
  for (const x of S.exps) {
    const c = Number(x.base_cents);
    if (x.kind === 'pay') { add(x.payer, x.to_person, c); continue; }
    for (const [pid, sh] of split(c, x.shares)) add(x.payer, pid, sh);
  }
  const out = [];
  for (const [k, v] of Object.entries(m)) { if (!v) continue; const [a, b] = k.split('|'); out.push(v > 0 ? { from: b, to: a, cents: v } : { from: a, to: b, cents: -v }); }
  return out.sort((x, y) => y.cents - x.cents);
}

function renderTrip() {
  const t = S.trip, cur = t.currency;
  header(t.name, () => { leaveTrip(); route(); });
  const { bal, spent } = balances();
  const total = S.exps.filter(x => x.kind === 'exp').reduce((s, x) => s + Number(x.base_cents), 0);
  const mine = me(); const myBal = mine ? bal[mine.id] || 0 : 0;
  const debts = pairDebts();
  const myIn = mine ? debts.filter(d => d.to === mine.id).reduce((s2, d) => s2 + d.cents, 0) : 0;
  const myOut = mine ? debts.filter(d => d.from === mine.id).reduce((s2, d) => s2 + d.cents, 0) : 0;
  const forWhom = x => { const ids = Object.keys(x.shares || {}).filter(k => k[0] !== '_' && Number(x.shares[k]) > 0); if (ids.length >= S.people.length) return 'für alle'; if (ids.length === 1 && mine && ids[0] === mine.id) return 'nur für dich'; return 'für ' + ids.map(k => mine && k === mine.id ? 'dich' : esc(person(k).name)).join(', '); };
  const status = !mine ? '' : (!myIn && !myOut) ? 'Du bist mit allen quitt' : [myIn ? `Du bekommst <b>${fmt(myIn, cur)}</b>` : '', myOut ? `Du schuldest <b>${fmt(myOut, cur)}</b>` : ''].filter(Boolean).join(' · ');
  let body = '';
  if (S.tripTab === 'list') {
    const q = S.q.toLowerCase();
    const onlyMine = !!mine && store.get('listMine', true);
    const base = onlyMine ? S.exps.filter(x => x.payer === mine.id) : S.exps;
    const rows = base.filter(x => !q || (x.title || '').toLowerCase().includes(q) || person(x.payer).name.toLowerCase().includes(q));
    const myPaid = mine ? S.exps.filter(x => x.kind === 'exp' && x.payer === mine.id).reduce((s2, x) => s2 + Number(x.base_cents), 0) : 0;
    body = `
      ${mine ? `<div class="row" style="margin:0 2px 10px"><span class="muted small grow">${onlyMine ? `Du hast <b>${fmt(myPaid, cur)}</b> bezahlt` : `${S.exps.length} Einträge von allen`}</span><div class="seg mini" id="lf"><button data-f="1" class="${onlyMine ? 'on' : ''}">Meine</button><button data-f="0" class="${onlyMine ? '' : 'on'}">Alle</button></div></div>` : ''}
      ${S.exps.length > 6 ? `<input id="q" type="search" placeholder="Suchen" value="${esc(S.q)}" style="margin-bottom:12px">` : ''}
      ${rows.length ? `<div class="card list">${rows.map(x => x.kind === 'pay' ? `
        <div class="item" data-e="${esc(x.id)}"><span class="dot" style="background:var(--ok)">⇄</span><div class="grow"><b>${esc(person(x.payer).name)} → ${esc(person(x.to_person).name)}</b><div class="muted small">Ausgleich · ${fmtDate(x.spent_on)}</div></div><span class="amt">${fmt(x.base_cents, cur)}</span></div>` : `
        <div class="item" data-e="${esc(x.id)}">${dot(person(x.payer).name, x.payer)}<div class="grow"><b>${esc(x.title || catName(x.category))}${x.receipt ? ' <span title="Beleg" aria-label="mit Beleg">📎</span>' : ''}</b><div class="muted small">${onlyMine ? forWhom(x) : mine && x.payer === mine.id ? 'Du hast bezahlt' : `${esc(person(x.payer).name)} hat bezahlt`} · ${fmtDate(x.spent_on)}${x.shares && x.shares._m === 'x' ? ' · einzeln' : ''}${x.currency !== cur ? ` · ${fmtNum(x.amount)} ${esc(x.currency)}` : ''}</div></div><span class="amt">${fmt(x.base_cents, cur)}</span></div>`).join('')}</div>`
      : `<div class="card center pad"><p><b>${q ? 'Nichts gefunden.' : onlyMine && S.exps.length ? 'Du hast noch nichts bezahlt.' : 'Noch keine Ausgaben.'}</b></p>${q ? '' : '<p class="muted">Tipp unten rechts auf das Plus, um etwas einzutragen.</p>'}</div>`}`;
  } else if (S.tripTab === 'settle') {
    const tr = debts;
    const isMe = id => mine && id === mine.id;
    const row = (x, i, text) => `
        <div class="transfer"><div class="grow" data-pair="${esc(x.from)}|${esc(x.to)}" style="cursor:pointer">${text}<div class="big-amount" style="font-size:22px">${fmt(x.cents, cur)} <span class="muted" style="font-size:16px">›</span></div></div>
        <button class="btn sm" data-paid="${i}">Erledigt</button></div>`;
    const minePart = mine ? tr.map((x, i) => [x, i]).filter(([x]) => isMe(x.from) || isMe(x.to)) : [];
    const rest = tr.map((x, i) => [x, i]).filter(([x]) => !(mine && (isMe(x.from) || isMe(x.to))));
    body = `
      ${mine ? `<h2>Deine Rechnung</h2>
      <div class="card">${minePart.length ? minePart.map(([x, i]) => row(x, i, isMe(x.from) ? `Du schuldest <b>${esc(person(x.to).name)}</b>` : `<b>${esc(person(x.from).name)}</b> schuldet dir`)).join('') : '<p class="center muted">Du bist mit allen quitt.</p>'}</div>` : ''}
      ${!mine && rest.length ? `<h2>Wer schuldet wem</h2><div class="card">${rest.map(([x, i]) => row(x, i, `<b>${esc(person(x.from).name)}</b> <span class="muted">schuldet</span> <b>${esc(person(x.to).name)}</b>`)).join('')}</div>` : ''}
      <p class="muted small">Tipp auf einen Betrag, um zu sehen, woraus er besteht. „Erledigt“ tippen, wenn das Geld geflossen ist.</p>
      <details class="more card"><summary>Wer hat wie viel verbraucht</summary><div style="margin-top:8px">${S.people.map(p => `<div class="row" style="padding:6px 0"><span class="grow">${esc(p.name)}</span><span class="amt">${fmt(spent[p.id] || 0, cur)}</span></div>`).join('')}
      <div class="row" style="padding:10px 0 0;border-top:1px solid var(--line);margin-top:6px"><b class="grow">Gesamt</b><b class="amt">${fmt(total, cur)}</b></div></div></details>
      <button class="btn alt block" id="copySum">Abrechnung als Text kopieren</button>`;
    view._transfers = tr;
  } else {
    body = `
      <h2>Einladen</h2>
      <div class="card center"><p class="muted">Schick deinen Freunden diesen Code. In der App tippen sie auf „Code eingeben“.</p>
      <div class="code" style="margin:10px 0 14px">${esc(t.invite_code)}</div>
      <button class="btn" id="share">Code teilen</button></div>
      <h2>Leute in dieser Reise</h2>
      <div class="card list">${S.people.map(p => `<div class="item" data-pp="${esc(p.id)}">${dot(p.name, p.id)}<div class="grow"><b>${esc(p.name)}</b><div class="muted small">${p.user_id ? (p.user_id === S.user.id ? 'Das bist du' : 'Hat die App') : 'Noch nicht beigetreten'}</div></div><span class="muted">›</span></div>`).join('')}</div>
      <form id="addP" class="row"><input id="newP" placeholder="Name hinzufügen" maxlength="40" class="grow"><button class="btn">Dazu</button></form>
      <h2>Reise</h2>
      <div class="card"><div class="row"><span class="grow">Abrechnungswährung</span><b>${esc(cur)}</b></div></div>
      <button class="btn danger block" id="leave">Reise verlassen</button>`;
  }
  view.innerHTML = `
    <div class="hero">${mine ? ((!myIn && !myOut) ? `<div class="big" style="font-size:26px">Du bist mit allen quitt ✓</div>` : `<div class="hero-row">${myIn ? `<div><div class="muted small">Du bekommst</div><div class="big">${fmt(myIn, cur)}</div></div>` : ''}${myOut ? `<div><div class="muted small">Du schuldest</div><div class="big">${fmt(myOut, cur)}</div></div>` : ''}</div>`) + `<div class="muted small" style="margin-top:8px">Reise gesamt: ${fmt(total, cur)}</div>` : `<div class="muted small">Gesamtkosten</div><div class="big">${fmt(total, cur)}</div>`}</div>
    <div class="seg"><button data-t="list" class="${S.tripTab==='list'?'on':''}">Ausgaben</button><button data-t="settle" class="${S.tripTab==='settle'?'on':''}">Abrechnen</button><button data-t="people" class="${S.tripTab==='people'?'on':''}">Leute</button></div>
    ${body}`;
  view.querySelectorAll('.seg [data-t]').forEach(b => b.onclick = () => { S.tripTab = b.dataset.t; saveNav(); renderTrip(); });
  view.querySelectorAll('#lf [data-f]').forEach(b => b.onclick = () => { store.set('listMine', b.dataset.f === '1'); renderTrip(); });
  view.querySelectorAll('[data-e]').forEach(el => el.onclick = () => expenseSheet(S.exps.find(x => x.id === el.dataset.e)));
  const q = $('#q'); if (q) q.oninput = () => { S.q = q.value; const pos = q.selectionStart; renderTrip(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); };
  view.querySelectorAll('[data-paid]').forEach(b => b.onclick = () => markPaid(view._transfers[b.dataset.paid]));
  $('#copySum') && ($('#copySum').onclick = () => copyText(summaryText()));
  $('#share') && ($('#share').onclick = () => shareCode());
  view.querySelectorAll('[data-pp]').forEach(el => el.onclick = () => personSheet(el.dataset.pp));
  view.querySelectorAll('[data-who]').forEach(el => el.onclick = () => personSheet(el.dataset.who));
  view.querySelectorAll('[data-pair]').forEach(el => el.onclick = () => { const [a, b] = el.dataset.pair.split('|'); personSheet(a, 'pair', b); });
  $('#addP') && ($('#addP').onsubmit = async e => { e.preventDefault(); const n = $('#newP').value.trim(); if (!n) return; const { error } = await sb.from('trip_people').insert({ trip_id: t.id, name: n }); if (error) return toast(errText(error)); await loadTrip(); renderTrip(); });
  $('#leave') && ($('#leave').onclick = leaveSheet);
  document.querySelector('.fab')?.remove();
  if (S.tripTab === 'list') {
    const fab = document.createElement('button'); fab.className = 'fab'; fab.textContent = '+'; fab.setAttribute('aria-label', 'Ausgabe hinzufügen');
    fab.onclick = () => expenseSheet(null); document.body.append(fab);
  }
}

function summaryText() {
  const cur = S.trip.currency, tr = pairDebts();
  const total = S.exps.filter(x => x.kind === 'exp').reduce((s, x) => s + Number(x.base_cents), 0);
  return `${S.trip.name}: Abrechnung\nGesamtkosten: ${fmt(total, cur)}\n\n` +
    (tr.length ? tr.map(x => `${person(x.from).name} schuldet ${person(x.to).name} ${fmt(x.cents, cur)}`).join('\n') : 'Alle sind quitt.');
}
async function copyText(s) { try { await navigator.clipboard.writeText(s); toast('Kopiert'); } catch { toast('Kopieren ging nicht'); } }
async function shareCode() {
  const s = `Komm in unsere Reise „${S.trip.name}“ in der Urlaubskasse. Code: ${S.trip.invite_code}`;
  if (navigator.share) { try { await navigator.share({ text: s }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyText(s);
}

async function markPaid(x) {
  const { error } = await sb.from('expenses').insert({ trip_id: S.trip.id, kind: 'pay', title: 'Ausgleich', amount: x.cents / 100, currency: S.trip.currency, rate: 1, base_cents: x.cents, payer: x.from, to_person: x.to, shares: {}, category: 'sonst', spent_on: today() });
  if (error) return toast(errText(error));
  await loadTrip(); renderTrip(); toast('Als bezahlt eingetragen');
}

// ---------- Einzelheiten zu einer Person: alles nachvollziehbar ----------
function shareOf(x, pid) { const hit = split(Number(x.base_cents), x.shares).find(([id]) => id === pid); return hit ? hit[1] : 0; }
function personSheet(pid, view0, otherId) {
  const cur = S.trip.currency, p = person(pid), mine = me();
  const others = S.people.filter(o => o.id !== pid);
  let other = otherId || (mine && mine.id !== pid ? mine.id : others[0]?.id);
  let mode = view0 || 'over';
  const nm = id => (mine && id === mine.id) ? 'du' : person(id).name;
  const Nm = id => { const n = nm(id); return n === 'du' ? 'Du' : n; };
  const sign = v => `<span class="amt ${v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted'}">${v > 0 ? '+' : ''}${fmt(v, cur)}</span>`;
  const rows = list => list.length ? `<div class="card list" style="padding:4px 12px">${list.map(r => `
      <div class="item" style="cursor:default;align-items:flex-start"><div class="grow"><b>${esc(r.title)}</b><div class="muted small">${fmtDate(r.date)} · ${r.text}</div></div>${sign(r.v)}</div>`).join('')}</div>`
    : '<p class="muted center pad">Hier gibt es noch nichts.</p>';
  const draw = () => {
    let body = '';
    if (mode === 'over') {
      const d = pairDebts().filter(x => x.from === pid || x.to === pid);
      body = d.length ? `<div class="card list" style="padding:4px 12px">${d.map(x => { const o = x.from === pid ? x.to : x.from, owes = x.from === pid; return `
        <div class="item" data-o="${esc(o)}">${dot(person(o).name, o)}<div class="grow"><b>${owes ? `${esc(Nm(pid))} ${nm(pid) === 'du' ? 'schuldest' : 'schuldet'} ${esc(nm(o) === 'du' ? 'dir' : person(o).name)}` : `${esc(Nm(o))} ${nm(o) === 'du' ? 'schuldest' : 'schuldet'} ${esc(nm(pid) === 'du' ? 'dir' : p.name)}`}</b><div class="muted small">Tippen für die einzelnen Posten</div></div><span class="amt ${owes ? 'neg' : 'pos'}">${fmt(x.cents, cur)}</span></div>`; }).join('')}</div>`
        : `<p class="muted center pad">${esc(p.name)} ist mit allen quitt.</p>`;
    } else if (mode === 'all') {
      let sum = 0;
      const list = [];
      for (const x of [...S.exps].reverse()) {
        const c = Number(x.base_cents);
        if (x.kind === 'pay') {
          if (x.payer === pid) list.push({ title: 'Ausgleich an ' + person(x.to_person).name, date: x.spent_on, text: `${esc(Nm(pid) === 'Du' ? 'Du hast' : p.name + ' hat')} ${fmt(c, cur)} überwiesen`, v: c });
          else if (x.to_person === pid) list.push({ title: 'Ausgleich von ' + person(x.payer).name, date: x.spent_on, text: `${fmt(c, cur)} bekommen`, v: -c });
          continue;
        }
        const paid = x.payer === pid ? c : 0, sh = shareOf(x, pid);
        if (!paid && !sh) continue;
        const parts = [];
        if (paid) parts.push(`bezahlt ${fmt(paid, cur)}`);
        parts.push(sh ? `Anteil ${fmt(sh, cur)}` : 'nicht dabei');
        list.push({ title: x.title || catName(x.category), date: x.spent_on, text: parts.join(' · '), v: paid - sh });
      }
      list.forEach(r => sum += r.v);
      list.reverse();
      body = rows(list) + `<div class="card row"><b class="grow">${sum > 0 ? esc(p.name) + ' bekommt' : sum < 0 ? esc(p.name) + ' schuldet' : 'Ausgeglichen'}</b><b class="amt ${sum > 0 ? 'pos' : sum < 0 ? 'neg' : ''}">${fmt(Math.abs(sum), cur)}</b></div>
`;
    } else {
      // Immer aus deiner Sicht, wenn du beteiligt bist: positiv = B schuldet A
      const A = mine && other === mine.id ? other : pid, B = A === pid ? other : pid;
      const isMe = id => mine && id === mine.id;
      const name = id => isMe(id) ? 'du' : person(id).name, Name = id => isMe(id) ? 'Du' : person(id).name;
      const hat = id => isMe(id) ? 'hast' : 'hat', anteil = id => isMe(id) ? 'dein Anteil' : 'Anteil von ' + person(id).name;
      const dat = id => isMe(id) ? 'dir' : person(id).name;
      let sum = 0;
      const list = [];
      for (const x of S.exps) {
        const c = Number(x.base_cents);
        if (x.kind === 'pay') {
          if (x.payer === B && x.to_person === A) list.push({ g: 'P', title: 'Ausgleich', date: x.spent_on, text: `${esc(Name(B))} ${hat(B)} ${fmt(c, cur)} an ${esc(dat(A))} gezahlt`, v: -c });
          else if (x.payer === A && x.to_person === B) list.push({ g: 'P', title: 'Ausgleich', date: x.spent_on, text: `${esc(Name(A))} ${hat(A)} ${fmt(c, cur)} an ${esc(dat(B))} gezahlt`, v: c });
          continue;
        }
        if (x.payer === A) { const sh = shareOf(x, B); if (sh) list.push({ g: 'A', title: x.title || catName(x.category), date: x.spent_on, text: `${esc(anteil(B))}: ${fmt(sh, cur)}`, v: sh }); }
        else if (x.payer === B) { const sh = shareOf(x, A); if (sh) list.push({ g: 'B', title: x.title || catName(x.category), date: x.spent_on, text: `${esc(anteil(A))}: ${fmt(sh, cur)}`, v: -sh }); }
      }
      list.forEach(r => sum += r.v);
      const owe = id => isMe(id) ? 'schuldest' : 'schuldet';
      const who = sum > 0 ? `${esc(Name(B))} ${owe(B)} ${esc(dat(A))}` : sum < 0 ? `${esc(Name(A))} ${owe(A)} ${esc(dat(B))}` : 'Zwischen euch ist alles ausgeglichen';
      body = `<label for="psOther" style="margin-top:0">Zwischen ${esc(isMe(pid) ? 'dir' : p.name)} und</label>
        <select id="psOther">${others.map(o => `<option value="${esc(o.id)}"${o.id === other ? ' selected' : ''}>${esc(isMe(o.id) ? 'dir' : o.name)}</option>`).join('')}</select>
        <div style="height:10px"></div>` + (list.length ? [['A', `${esc(Name(A))} ${hat(A)} bezahlt`], ['B', `${esc(Name(B))} ${hat(B)} bezahlt`], ['P', 'Schon ausgeglichen']].map(([g, h]) => { const l = list.filter(r => r.g === g); if (!l.length) return ''; const t = l.reduce((s2, r) => s2 + r.v, 0); return `<div class="row" style="margin:12px 2px 6px"><b class="grow">${h}</b><span class="muted small">${g === 'A' ? `${esc(name(B) === 'du' ? 'du' : person(B).name)} ${owe(B)} ${esc(dat(A))}` : g === 'B' ? `${esc(name(A) === 'du' ? 'du' : person(A).name)} ${owe(A)} ${esc(dat(B))}` : 'zusammen'} <b>${fmt(Math.abs(t), cur)}</b></span></div>` + rows(l); }).join('') : rows(list)) +
        `<div class="card row"><b class="grow">${who}</b><b class="amt ${sum > 0 ? 'pos' : sum < 0 ? 'neg' : ''}">${sum ? fmt(Math.abs(sum), cur) : ''}</b></div>
`;
    }
    const card = openSheet(`<h3>${esc(p.name)}</h3>
      ${others.length ? `<div class="seg"><button data-v="over" class="${mode === 'over' ? 'on' : ''}">Übersicht</button><button data-v="pair" class="${mode === 'pair' ? 'on' : ''}">${mine && pid !== mine.id ? 'Du &amp; ' + esc(p.name) : 'Mit einer Person'}</button><button data-v="all" class="${mode === 'all' ? 'on' : ''}">Alle Posten</button></div>` : ''}
      ${body}
      <button class="btn alt block" id="psEdit" style="margin-top:6px">Namen bearbeiten</button>`);
    card.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { mode = b.dataset.v; draw(); });
    card.querySelectorAll('[data-o]').forEach(el => el.onclick = () => { other = el.dataset.o; mode = 'pair'; draw(); });
    const sel = card.querySelector('#psOther'); if (sel) sel.onchange = () => { other = sel.value; draw(); };
    card.querySelector('#psEdit').onclick = () => renamePerson(p);
  };
  draw();
}

function renamePerson(p) {
  const card = openSheet(`<h3>Person bearbeiten</h3><form id="rp"><label for="rpN">Name</label><input id="rpN" maxlength="40" value="${esc(p.name)}" required>
    <div id="rpE" class="err"></div><button class="btn block" style="margin-top:14px">Speichern</button></form>
    ${p.user_id && p.user_id !== S.user.id ? '<p class="muted small" style="margin-top:14px">Hat jemand die App gelöscht oder ein neues Handy? Gib den Namen frei, dann kann er sich mit dem Code wieder zuordnen.</p><button class="btn alt block" id="rpFree">Namen freigeben</button>' : ''}
    ${!p.user_id ? '<button class="btn danger block" id="rpDel" style="margin-top:10px">Person entfernen</button>' : ''}`);
  const free = card.querySelector('#rpFree');
  if (free) free.onclick = async () => {
    const { error } = await sb.rpc('release_person', { p_person: p.id });
    if (error) { card.querySelector('#rpE').textContent = errText(error); return; }
    closeSheet(); await loadTrip(); renderTrip(); toast('Name freigegeben');
  };
  card.querySelector('#rp').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.from('trip_people').update({ name: card.querySelector('#rpN').value.trim() }).eq('id', p.id);
    if (error) { card.querySelector('#rpE').textContent = errText(error); return; }
    closeSheet(); await loadTrip(); renderTrip();
  };
  const del = card.querySelector('#rpDel');
  if (del) del.onclick = async () => {
    const used = S.exps.some(x => x.payer === p.id || x.to_person === p.id || (x.shares && x.shares[p.id] > 0));
    if (used) { card.querySelector('#rpE').textContent = 'Diese Person kommt in Ausgaben vor. Nimm sie dort zuerst raus.'; return; }
    const { error } = await sb.from('trip_people').delete().eq('id', p.id);
    if (error) { card.querySelector('#rpE').textContent = errText(error); return; }
    closeSheet(); await loadTrip(); renderTrip();
  };
}

function leaveSheet() {
  const card = openSheet(`<h3>Reise verlassen?</h3><p class="muted">Du siehst die Reise dann nicht mehr. Deine Ausgaben bleiben für die anderen in der Abrechnung erhalten. Mit dem Code kannst du jederzeit wieder beitreten.</p>
    <div class="grid2"><button class="btn alt" id="lNo">Abbrechen</button><button class="btn sun" id="lYes">Verlassen</button></div>`);
  card.querySelector('#lNo').onclick = closeSheet;
  card.querySelector('#lYes').onclick = async () => {
    const { error } = await sb.rpc('leave_trip', { p_trip: S.trip.id });
    if (error) return toast(errText(error));
    closeSheet(); leaveTrip(); route();
  };
}

// ---------- Ausgabe eintragen / bearbeiten ----------
function expenseSheet(x) {
  const t = S.trip, cur = t.currency, mine = me();
  if (x && x.kind === 'pay') return paymentSheet(x);
  if (x && !isOwn(x)) return viewSheet(x);
  const st = {
    payer: x ? x.payer : (mine ? mine.id : S.people[0]?.id),
    shares: x ? { ...x.shares } : Object.fromEntries(S.people.map(p => [p.id, 1])),
    currency: x ? x.currency : (store.get('lastCur:' + t.id, cur)),
    rate: x ? Number(x.rate) : 1, rateTouched: !!x,
    mode: x && x.shares && x.shares._m === 'x' ? 'exact' : 'equal', ex: {}
  };
  if (st.mode === 'exact') { for (const [k, v] of Object.entries(x.shares)) if (k[0] !== '_' && v > 0) st.ex[k] = fmtNum(v / 100); st.shares = Object.fromEntries(S.people.map(p => [p.id, 1])); }
  const card = openSheet(`
    <h3>${x ? 'Ausgabe bearbeiten' : 'Neue Ausgabe'}</h3>
    <form id="ef">
      <label for="eAmt">Betrag</label>
      <div class="row"><input id="eAmt" inputmode="decimal" class="grow big-amount" required placeholder="0,00" value="${x ? fmtNum(x.amount) : ''}">
      <select id="eCur" style="width:96px">${[...new Set([cur, ...CURS])].map(c => `<option${c === st.currency ? ' selected' : ''}>${c}</option>`).join('')}</select></div>
      <div id="eRateBox" hidden><label for="eRate">Kurs: 1 ${esc(cur)} = … <span id="eCurName"></span></label><input id="eRate" inputmode="decimal"><div class="muted small" id="eConv"></div></div>
      <label for="eTitle">Wofür?</label><input id="eTitle" maxlength="120" placeholder="z. B. Abendessen" value="${esc(x ? x.title : '')}">
      <label>Wer hat bezahlt?</label><div class="chips" id="ePayer"></div>
      <label>Für wen?</label>
      <div class="seg" id="eMode" style="margin-bottom:10px"><button type="button" data-m="equal">Gleich aufteilen</button><button type="button" data-m="exact">Einzelne Beträge</button></div>
      <div id="eEqual">
        <p class="muted small" style="margin:0 0 8px">Wer nicht dabei war: Namen antippen.</p>
        <div class="chips" id="eShares"></div>
        <div class="row" style="margin-top:8px"><button type="button" class="btn sm alt" id="eAll">Alle</button><button type="button" class="btn sm alt" id="eNone">Keiner</button><span class="muted small grow" id="ePer"></span></div>
      </div>
      <div id="eExact" hidden>
        <p class="muted small" style="margin:0 0 8px">Was hatte jeder?</p>
        <div id="eExList"></div>
        <div class="card" style="margin:10px 0 0;padding:10px 12px"><div class="row"><span class="grow" id="eRest"></span><button type="button" class="btn sm alt" id="eSpread">Rest gleich verteilen</button></div></div>
      </div>
      <details class="more" id="eMore"${x && (x.receipt || x.spent_on !== today() || x.category !== 'essen') ? ' open' : ''}><summary>Mehr Angaben <span class="muted small">Datum, Kategorie, Beleg</span></summary>
      <div class="grid2"><div><label for="eCat">Kategorie</label><select id="eCat">${CATS.map(c => `<option value="${c[0]}"${(x ? x.category : 'essen') === c[0] ? ' selected' : ''}>${c[1]}</option>`).join('')}</select></div>
      <div><label for="eDate">Datum</label><input id="eDate" type="date" value="${x ? x.spent_on : today()}"></div></div>
      <label>Beleg</label>
      <div id="eRcpt"></div>
      <input id="eFile" type="file" accept="image/*" hidden>
      </details>
      <div id="eErr" class="err"></div>
      <button class="btn block" style="margin-top:16px">${x ? 'Speichern' : 'Eintragen'}</button>
    </form>
    ${x ? '<button class="btn danger block" id="eDel" style="margin-top:10px">Löschen</button>' : ''}`);
  const q = s => card.querySelector(s);
  // Als Zahler: nur du selbst oder Leute, die die App (noch) nicht haben
  const drawPayer = () => q('#ePayer').innerHTML = S.people.filter(p => !p.user_id || p.user_id === S.user.id || p.id === st.payer).map(p => `<span class="chip ${st.payer === p.id ? 'on' : ''}"><button type="button" data-pay="${esc(p.id)}">${esc(p.name)}</button></span>`).join('');
  const weighted = Object.entries(st.shares).some(([k, n]) => k[0] !== '_' && n > 1);
  const drawShares = () => {
    q('#eShares').innerHTML = S.people.map(p => { const n = st.shares[p.id] || 0; return `<span class="chip ${n ? 'on' : ''}"><button type="button" data-tog="${esc(p.id)}">${esc(p.name)}${n > 1 ? ` <span class="n">×${n}</span>` : ''}</button>${n && weighted ? `<button type="button" class="pm" data-inc="${esc(p.id)}" aria-label="Anteil von ${esc(p.name)} erhöhen">+</button>` : ''}</span>`; }).join('');
    updatePer();
  };
  const baseCents = () => { const a = parseNum(q('#eAmt').value); if (!(a > 0)) return 0; return Math.round(a / (st.currency === cur ? 1 : st.rate) * 100); };
  const updatePer = () => {
    const c = baseCents(), tot = Object.values(st.shares).reduce((s, n) => s + n, 0);
    q('#ePer').textContent = c && tot ? `${fmt(Math.round(c / tot), cur)} pro ${weighted ? 'Anteil' : 'Person'}` : '';
    q('#eConv').textContent = c && st.currency !== cur ? `= ${fmt(c, cur)}` : '';
  };
  const exCents = () => Object.fromEntries(Object.entries(st.ex).map(([k, v]) => [k, Math.round((parseNum(v) || 0) * 100)]).filter(([, c]) => c > 0));
  const restCents = () => { const a = parseNum(q('#eAmt').value); const tot = Math.round((a > 0 ? a : 0) * 100); return tot - Object.values(exCents()).reduce((s, c) => s + c, 0); };
  const updateRest = () => {
    const r = restCents(), el = q('#eRest');
    el.className = 'grow ' + (r === 0 ? 'pos' : 'neg');
    el.textContent = r === 0 ? 'Passt genau' : r > 0 ? `Noch offen: ${fmtNum(r / 100)} ${st.currency}` : `${fmtNum(-r / 100)} ${st.currency} zu viel`;
    q('#eSpread').hidden = r <= 0;
    if (r === 0) q('#eErr').textContent = '';
  };
  const drawExact = () => {
    q('#eExList').innerHTML = S.people.map(p => `<div class="row" style="padding:4px 0"><span class="grow"><b>${esc(p.name)}</b></span><input data-ex="${esc(p.id)}" inputmode="decimal" placeholder="0,00" value="${esc(st.ex[p.id] || '')}" style="width:120px;text-align:right"><span class="muted small" style="width:36px">${esc(st.currency)}</span></div>`).join('');
    updateRest();
  };
  const setMode = m => {
    st.mode = m;
    q('#eMode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    q('#eEqual').hidden = m !== 'equal'; q('#eExact').hidden = m !== 'exact';
    if (m === 'exact') drawExact();
  };
  const showRate = async (fetchIt) => {
    q('#eRateBox').hidden = st.currency === cur;
    q('#eCurName').textContent = st.currency;
    if (st.currency !== cur && fetchIt && !st.rateTouched) {
      const r = await getRate(cur, st.currency, q('#eDate').value);
      if (r) st.rate = r;
    }
    q('#eRate').value = st.currency === cur ? '' : fmtNum(st.rate, 4);
    updatePer();
  };
  drawPayer(); drawShares(); setMode(st.mode); showRate(!x);
  q('#eMode').onclick = e => { const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m); };
  q('#eExList').oninput = e => { const i = e.target.closest('[data-ex]'); if (i) { st.ex[i.dataset.ex] = i.value; updateRest(); } };
  q('#eSpread').onclick = () => {
    const r = restCents(); if (r <= 0) return;
    let ids = Object.keys(exCents()); if (!ids.length) ids = S.people.map(p => p.id);
    const cur0 = exCents(), each = Math.floor(r / ids.length); let extra = r - each * ids.length;
    ids.forEach(id => { const v = (cur0[id] || 0) + each + (extra-- > 0 ? 1 : 0); st.ex[id] = fmtNum(v / 100); });
    drawExact();
  };
  q('#ePayer').onclick = e => { const b = e.target.closest('[data-pay]'); if (b) { st.payer = b.dataset.pay; drawPayer(); } };
  q('#eShares').onclick = e => {
    const tog = e.target.closest('[data-tog]'), inc = e.target.closest('[data-inc]');
    if (tog) { const id = tog.dataset.tog; st.shares[id] = st.shares[id] ? 0 : 1; }
    if (inc) { const id = inc.dataset.inc; st.shares[id] = (st.shares[id] || 0) >= 9 ? 1 : (st.shares[id] || 0) + 1; }
    drawShares();
  };
  q('#eAll').onclick = () => { S.people.forEach(p => st.shares[p.id] = st.shares[p.id] || 1); drawShares(); };
  q('#eNone').onclick = () => { st.shares = {}; drawShares(); };
  q('#eAmt').oninput = () => { updatePer(); if (st.mode === 'exact') updateRest(); };
  q('#eCur').onchange = () => { st.currency = q('#eCur').value; st.rateTouched = false; showRate(true); if (st.mode === 'exact') drawExact(); };
  q('#eRate').oninput = () => { const r = parseNum(q('#eRate').value); if (r > 0) { st.rate = r; st.rateTouched = true; } updatePer(); };
  q('#eDate').onchange = () => { if (st.currency !== cur && !st.rateTouched) showRate(true); };
  st.receipt = x ? x.receipt || null : null; st.receiptChanged = false; st.newFile = null;
  const drawRcpt = async () => {
    const box = q('#eRcpt');
    if (st.newFile) {
      box.innerHTML = `<div class="row"><img id="eThumb" alt="Beleg" style="width:64px;height:64px;object-fit:cover;border-radius:10px"><span class="grow small">Neues Foto, wird beim Speichern hochgeladen</span><button type="button" class="btn sm alt" id="eRm">Entfernen</button></div>`;
      q('#eThumb').src = URL.createObjectURL(st.newFile);
    } else if (st.receipt) {
      box.innerHTML = `<div class="row"><button type="button" class="btn sm alt grow" id="eView">Beleg ansehen</button><button type="button" class="btn sm alt" id="eRm">Entfernen</button></div>`;
      q('#eView').onclick = () => showReceipt(st.receipt);
    } else {
      box.innerHTML = `<button type="button" class="btn alt block" id="ePick">📷 Foto machen oder auswählen</button>`;
      q('#ePick').onclick = () => q('#eFile').click();
    }
    const rm = q('#eRm'); if (rm) rm.onclick = () => { st.newFile = null; if (st.receipt) { st.receipt = null; st.receiptChanged = true; } drawRcpt(); };
  };
  q('#eFile').onchange = async () => {
    const f = q('#eFile').files[0]; q('#eFile').value = '';
    if (!f) return;
    q('#eRcpt').innerHTML = '<p class="muted small">Foto wird vorbereitet …</p>';
    try { st.newFile = await shrinkImage(f); } catch { st.newFile = null; q('#eErr').textContent = 'Dieses Bild konnte nicht gelesen werden.'; }
    drawRcpt();
  };
  drawRcpt();
  if (!x) q('#eAmt').focus();
  q('#ef').onsubmit = async e => {
    e.preventDefault();
    const amount = parseNum(q('#eAmt').value), c = baseCents();
    const exact = st.mode === 'exact';
    const shares = exact ? { _m: 'x', ...exCents() } : Object.fromEntries(Object.entries(st.shares).filter(([, n]) => n > 0));
    const count = Object.keys(shares).filter(k => k[0] !== '_').length, rest = exact ? restCents() : 0;
    const err = !(amount > 0) ? 'Bitte einen Betrag eingeben.' : !st.payer ? 'Wer hat bezahlt?' : !count ? (exact ? 'Trag bei mindestens einer Person einen Betrag ein.' : 'Für wen war es? Wähl mindestens eine Person.') : rest > 0 ? `Es sind noch ${fmtNum(rest / 100)} ${st.currency} offen. Tipp auf „Rest gleich verteilen“ oder trag sie ein.` : rest < 0 ? `Die Beträge sind ${fmtNum(-rest / 100)} ${st.currency} mehr als die Rechnung.` : !c ? 'Kurs prüfen.' : '';
    if (err) { q('#eErr').textContent = err; return; }
    const btn = e.target.querySelector('.btn[class="btn block"]') || e.target.querySelector('button:last-child'); btn.disabled = true;
    const row = { trip_id: t.id, kind: 'exp', title: q('#eTitle').value.trim(), amount: Math.round(amount * 100) / 100, currency: st.currency, rate: st.currency === cur ? 1 : st.rate, base_cents: c, payer: st.payer, to_person: null, shares, category: q('#eCat').value, spent_on: q('#eDate').value || today(), updated_at: new Date().toISOString() };
    if (st.newFile) {
      const path = `${t.id}/${crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)}.jpg`;
      const up = await sb.storage.from('belege').upload(path, st.newFile, { contentType: 'image/jpeg' });
      if (up.error) { q('#eErr').textContent = 'Beleg konnte nicht hochgeladen werden: ' + errText(up.error); btn.disabled = false; return; }
      if (x && x.receipt) sb.storage.from('belege').remove([x.receipt]);
      st.receipt = path; st.receiptChanged = true;
    } else if (st.receiptChanged && x && x.receipt) sb.storage.from('belege').remove([x.receipt]);
    if (st.receiptChanged) row.receipt = st.receipt;
    const r = x ? await sb.from('expenses').update(row).eq('id', x.id) : await sb.from('expenses').insert(row);
    if (r.error) { q('#eErr').textContent = errText(r.error); btn.disabled = false; return; }
    store.set('lastCur:' + t.id, st.currency);
    closeSheet(); await loadTrip(); renderTrip(); toast(x ? 'Gespeichert' : 'Eingetragen');
  };
  if (x) q('#eDel').onclick = () => deleteExpense(x);
}

// Foto verkleinern (laengste Seite 1600 px, JPEG), damit der Speicher lange reicht
function shrinkImage(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const m = 1600, k = Math.min(1, m / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/jpeg', 0.72);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image')); };
    img.src = url;
  });
}
async function showReceipt(path) {
  const { data, error } = await sb.storage.from('belege').createSignedUrl(path, 600);
  if (error) return toast('Beleg konnte nicht geladen werden');
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:40;background:#000;display:flex;flex-direction:column';
  ov.innerHTML = `<div style="padding:calc(env(safe-area-inset-top) + 10px) 12px 10px;display:flex;justify-content:flex-end"><button class="icon" aria-label="Schließen">×</button></div><div style="flex:1;overflow:auto;display:grid;place-items:center"><img alt="Beleg" style="max-width:100%;height:auto"></div>`;
  ov.querySelector('img').src = data.signedUrl;
  ov.querySelector('button').onclick = () => ov.remove();
  document.body.append(ov);
}

// Nur wer etwas eingetragen hat, darf es ändern oder löschen (gilt auch in der Datenbank)
const isOwn = x => !!(x && S.user && x.created_by === S.user.id);
const authorName = x => { const p = S.people.find(o => o.user_id && o.user_id === x.created_by); return p ? p.name : 'jemand anderes'; };

function paymentSheet(x) {
  const cur = S.trip.currency;
  const card = openSheet(`<h3>Ausgleich</h3><p><b>${esc(person(x.payer).name)}</b> hat <b>${fmt(x.base_cents, cur)}</b> an <b>${esc(person(x.to_person).name)}</b> gezahlt (${fmtDate(x.spent_on)}).</p>
    ${isOwn(x) ? '<button class="btn danger block" id="pDel">Ausgleich löschen</button>' : `<p class="muted small">Eingetragen von ${esc(authorName(x))}. Nur ${esc(authorName(x))} kann das löschen.</p>`}`);
  card.querySelector('#pDel') && (card.querySelector('#pDel').onclick = () => deleteExpense(x));
}

function viewSheet(x) {
  const cur = S.trip.currency, mine = me();
  const ids = S.people.filter(p => shareOf(x, p.id) > 0);
  const card = openSheet(`<h3>${esc(x.title || catName(x.category))}</h3>
    <div class="big-amount" style="font-size:30px">${fmt(x.base_cents, cur)}</div>
    ${x.currency !== cur ? `<div class="muted small">${fmtNum(x.amount)} ${esc(x.currency)} · Kurs 1 ${esc(cur)} = ${fmtNum(Number(x.rate), 4)} ${esc(x.currency)}</div>` : ''}
    <p style="margin:10px 0 4px"><b>${esc(person(x.payer).name)}</b> hat bezahlt · ${fmtDate(x.spent_on)} · ${esc(catName(x.category))}</p>
    <h2 style="margin-top:14px">Aufteilung</h2>
    <div class="card list" style="padding:4px 12px">${ids.map(p => `<div class="row" style="padding:8px 0"><span class="grow">${mine && p.id === mine.id ? '<b>Du</b>' : esc(p.name)}</span><span class="amt">${fmt(shareOf(x, p.id), cur)}</span></div>`).join('')}</div>
    ${x.receipt ? '<button class="btn alt block" id="vR">Beleg ansehen</button>' : ''}
    <p class="muted small center" style="margin-top:12px">Eingetragen von ${esc(authorName(x))}. Nur ${esc(authorName(x))} kann diese Ausgabe ändern.</p>`);
  card.querySelector('#vR') && (card.querySelector('#vR').onclick = () => showReceipt(x.receipt));
}

async function deleteExpense(x) {
  const { error } = await sb.from('expenses').delete().eq('id', x.id);
  if (error) return toast(errText(error));
  closeSheet(); await loadTrip(); renderTrip();
  toast('Gelöscht', 'Rückgängig', async () => {
    const { error: e2 } = await sb.from('expenses').insert(x);
    if (e2) return toast(errText(e2));
    await loadTrip(); renderTrip();
  });
}

// ---------- Wechselkurse (EZB-Referenzkurse ueber Frankfurter, offline zwischengespeichert) ----------
// Kursquellen der Reihe nach: EZB-Referenzkurse (Frankfurter), dann eine freie Ersatzquelle
const RATE_SOURCES = [
  async (base, d) => {
    const r = await fetch(`https://api.frankfurter.dev/v1/${d || 'latest'}?base=${base}`);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json(); if (!j.rates) throw new Error('rates');
    return { date: j.date, rates: j.rates };
  },
  async (base, d) => {
    const b = base.toLowerCase(), tag = d || 'latest';
    let r = await fetch(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${tag}/v1/currencies/${b}.min.json`).catch(() => null);
    if (!r || !r.ok) r = await fetch(`https://${tag}.currency-api.pages.dev/v1/currencies/${b}.min.json`);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json(); const raw = j[b]; if (!raw) throw new Error('rates');
    const rates = {}; for (const c of CURS) if (raw[c.toLowerCase()]) rates[c] = raw[c.toLowerCase()];
    return { date: j.date, rates };
  }
];
async function getRates(base, date) {
  const d = date && date < today() ? date : null;
  const key = `rates2:${base}:${d || 'latest'}`;
  const cached = store.get(key, null);
  if (cached && (d || Date.now() - cached.t < 3 * 3600e3)) return cached;
  // EZB-Kurse zuerst; Währungen, die dort fehlen (z. B. ALL, BAM), aus der zweiten Quelle ergänzen
  let v = null;
  for (const src of RATE_SOURCES) {
    try {
      const j = await src(base, d);
      v = v ? { ...v, rates: { ...j.rates, ...v.rates } } : { t: Date.now(), date: j.date, rates: { ...j.rates, [base]: 1 } };
      if (CURS.every(c => v.rates[c])) break;
    } catch {}
  }
  if (v) { store.set(key, v); return v; }
  return cached || store.get(`rates2:${base}:latest`, null);
}
async function getRate(base, to, date) { const r = await getRates(base, date); return r?.rates?.[to] || null; }

// ---------- Waehrungsrechner ----------
async function renderFx() {
  header('Währungsrechner');
  const st = store.get('fx', { amt: '100', from: 'EUR', to: 'USD' });
  view.innerHTML = `
    <div class="card">
      <label for="fxAmt">Betrag</label><input id="fxAmt" class="big-amount" inputmode="decimal" value="${esc(st.amt)}">
      <label for="fxFrom">Von</label>
      <div class="row">
        <select id="fxFrom" class="grow">${CURS.map(c => curOpt(c, c === st.from)).join('')}</select>
        <button class="btn alt sm" id="fxSwap" aria-label="Tauschen">⇅</button></div>
      <label for="fxTo">Nach</label>
      <div class="row">
        <select id="fxTo" class="grow">${CURS.map(c => curOpt(c, c === st.to)).join('')}</select>
      </div>
    </div>
    <div class="hero center"><div class="big" id="fxOut">…</div><div class="muted small" id="fxInfo"></div></div>
    <h2>Schnell-Tabelle</h2><div class="card" id="fxTable"></div>
    <p class="muted small">Kurse der Europäischen Zentralbank, werktags aktualisiert, ergänzt um eine freie Kursquelle für Währungen, die die EZB nicht führt. Die zuletzt geladenen Kurse funktionieren auch ohne Internet. Wechselstuben und Banken rechnen mit Aufschlag.</p>`;
  const calc = async () => {
    const s = { amt: $('#fxAmt').value, from: $('#fxFrom').value, to: $('#fxTo').value };
    store.set('fx', s);
    const r = await getRates(s.from);
    if (S.tab !== 'fx' || S.trip) return;
    const rate = r?.rates?.[s.to], a = parseNum(s.amt);
    if (!rate) { $('#fxOut').textContent = 'Kein Kurs'; $('#fxInfo').textContent = 'Für diese Währung gibt es gerade keinen Kurs, oder du bist offline.'; $('#fxTable').innerHTML = ''; return; }
    $('#fxOut').textContent = a >= 0 ? `${fmtNum(a * rate)} ${s.to}` : '…';
    $('#fxInfo').textContent = `1 ${s.from} = ${fmtNum(rate, 4)} ${s.to} · Stand ${new Date(r.date + 'T12:00:00').toLocaleDateString('de-DE')}`;
    $('#fxTable').innerHTML = [1, 5, 10, 20, 50, 100, 500].map(v => `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><span class="grow">${fmtNum(v, 0)} ${esc(s.from)}</span><b>${fmtNum(v * rate)} ${esc(s.to)}</b></div>`).join('');
  };
  $('#fxAmt').oninput = calc; $('#fxFrom').onchange = calc; $('#fxTo').onchange = calc;
  $('#fxSwap').onclick = () => { const f = $('#fxFrom').value; $('#fxFrom').value = $('#fxTo').value; $('#fxTo').value = f; calc(); };
  calc();
}

// ---------- Mehr / Konto ----------
// ---------- Tankpreise (nur Deutschland): Adresse statt GPS ----------
const FUELS = [['e5', 'Super E5'], ['e10', 'E10'], ['diesel', 'Diesel']];
const fmtPrice = v => { const t = Number(v).toFixed(3).replace('.', ','); return `${t.slice(0, -1)}<sup>${t.slice(-1)}</sup> €`; };
async function renderFuel() {
  header('Tankpreise');
  const st = store.get('fuel', { addr: '', type: 'e5', rad: 5 });
  if (!st.how) st.how = 'gps';
  view.innerHTML = `
    <div class="seg" id="fuH"><button data-h="gps">Mein Standort</button><button data-h="addr">Adresse eingeben</button></div>
    <form id="fuF" class="card">
      <div id="fuAddr"><label for="fuA" style="margin-top:0">Adresse oder Ort</label>
      <input id="fuA" placeholder="z. B. Hauptstraße 1, Essen" maxlength="200" value="${esc(st.addr)}" autocomplete="street-address"></div>
      <p id="fuGpsTxt" class="muted small" style="margin:0 0 4px">Die App fragt einmal, ob sie deinen Standort benutzen darf. Er wird nur für die Suche benutzt und nirgends dauerhaft gespeichert.</p>
      <div class="row" style="margin-top:10px"><select id="fuR" style="width:120px">${[2, 5, 10, 15, 25].map(r => `<option value="${r}"${r === st.rad ? ' selected' : ''}>${r} km</option>`).join('')}</select>
      <button class="btn grow" id="fuGo">Suchen</button></div>
    </form>
    <div class="seg" id="fuT">${FUELS.map(([k, n]) => `<button data-k="${k}" class="${st.type === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div id="fuOut"></div>
    <p class="muted small" id="fuSrc">Tankpreise für Deutschland, Frankreich, Spanien und Italien. Adresssuche: © OpenStreetMap-Mitwirkende.</p>`;
  const SRC = { de: 'Preise: Tankerkönig (Markttransparenzstelle für Kraftstoffe), CC BY 4.0.', fr: 'Preise: Ministère de l’Économie (data.economie.gouv.fr), Licence Ouverte.', es: 'Preise: Ministerio para la Transición Ecológica (Geoportal Gasolineras).', it: 'Preise: Ministero delle Imprese e del Made in Italy (MIMIT), Open Data. Preisstand täglich 8 Uhr.' };
  const LANDNAME = { de: 'Deutschland', fr: 'Frankreich', es: 'Spanien', it: 'Italien', at: 'Österreich', hr: 'Kroatien', ch: 'Schweiz', nl: 'die Niederlande', pl: 'Polen', cz: 'Tschechien', pt: 'Portugal', gr: 'Griechenland', tr: 'die Türkei', al: 'Albanien', ba: 'Bosnien-Herzegowina', si: 'Slowenien', me: 'Montenegro', rs: 'Serbien', dk: 'Dänemark', be: 'Belgien', hu: 'Ungarn' };
  let data = null;
  const msg = t => { $('#fuOut').innerHTML = `<p class="muted center pad">${t}</p>`; };
  const setHow = h => {
    st.how = h; store.set('fuel', st);
    $('#fuH').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.h === h));
    $('#fuAddr').hidden = h !== 'addr'; $('#fuGpsTxt').hidden = h !== 'gps';
    $('#fuGo').textContent = h === 'gps' ? 'In der Nähe suchen' : 'Suchen';
  };
  const draw = () => {
    const out = $('#fuOut'); if (!out || !data) return;
    const k = st.type;
    $('#fuSrc').textContent = (SRC[data.country] || '') + ' Adresssuche: © OpenStreetMap-Mitwirkende.';
    const list = data.stations.filter(x => x[k] > 0).sort((a, b) => ((a.isOpen === false) - (b.isOpen === false)) || (a[k] - b[k]) || (a.dist - b.dist));
    const best = list.find(x => x.isOpen !== false);
    const ios = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
    out.innerHTML = `<p class="muted small" style="margin:0 2px 8px">In der Nähe von ${esc(data.place.split(',').slice(0, 3).join(','))}</p>` + (list.length ? `<div class="card list">${list.map(x => `
      <a class="item" style="color:inherit;text-decoration:none${x.isOpen === false ? ';opacity:.5' : ''}" target="_blank" rel="noopener" href="${ios ? `https://maps.apple.com/?daddr=${x.lat},${x.lng}` : `https://www.google.com/maps/dir/?api=1&destination=${x.lat},${x.lng}`}">
        <div class="grow"><b>${esc(x.brand || x.name)}</b>${x === best ? ' <span class="pos small">am günstigsten</span>' : ''}<div class="muted small">${esc(x.street)}${x.place ? ', ' + esc(x.place) : ''} · ${fmtNum(x.dist, 1)} km${x.isOpen === false ? ' · geschlossen' : ''}</div></div>
        <span class="amt" style="font-size:18px">${fmtPrice(x[k])}</span></a>`).join('')}</div>`
      : `<p class="muted center pad">${k === 'e10' && data.country === 'it' ? 'In Italien gibt es kein E10 an der Säule. Nimm Super E5.' : 'Keine Tankstelle mit diesem Kraftstoff gefunden. Versuch einen größeren Umkreis.'}</p>`);
  };
  const ask = async (body, key) => {
    const c = store.get(key, null);
    if (c && Date.now() - c.t < 5 * 60e3) { data = c.d; return draw(); }
    msg('Suche Tankstellen …');
    const res = await Promise.race([sb.functions.invoke('tanken', { body }), new Promise(r => setTimeout(() => r({ data: { error: 'timeout' } }), 30000))]);
    const { data: d, error } = res;
    if (S.tab !== 'fuel' || S.trip) return;
    let r = d; if (error) { try { r = await error.context.json(); } catch { r = null; } }
    if (!r || r.error) {
      const e = r?.error;
      return msg(e === 'notfound' ? 'Diese Adresse habe ich nicht gefunden. Schreib Straße und Ort dazu.'
        : e === 'country' ? `Für ${esc(LANDNAME[r.country] || 'dieses Land')} gibt es noch keine Tankpreise. Bisher gehen Deutschland, Frankreich, Spanien und Italien.`
        : e === 'nokey' ? 'Die Tankpreise für Deutschland sind noch nicht eingerichtet.'
        : e === 'source' ? 'Der Preisdienst dieses Landes antwortet gerade nicht. Versuch es gleich nochmal.'
        : e === 'timeout' ? 'Die Suche dauert zu lange. Versuch es gleich nochmal.'
        : 'Gerade keine Preise. Bist du online? Versuch es gleich nochmal.');
    }
    data = r; store.set(key, { t: Date.now(), d: r }); draw();
  };
  const search = () => {
    st.rad = Number($('#fuR').value); store.set('fuel', st);
    if (st.how === 'addr') {
      const addr = $('#fuA').value.trim(); st.addr = addr; store.set('fuel', st);
      if (!addr) return msg('Gib eine Adresse oder einen Ort ein.');
      return ask({ address: addr, rad: st.rad }, `fuel:${addr.toLowerCase()}:${st.rad}`);
    }
    if (!navigator.geolocation) return msg('Dein Handy gibt keinen Standort her. Gib stattdessen eine Adresse ein.');
    msg('Standort wird bestimmt …');
    navigator.geolocation.getCurrentPosition(
      pos => { const la = +pos.coords.latitude.toFixed(3), lo = +pos.coords.longitude.toFixed(3); ask({ lat: la, lng: lo, rad: st.rad }, `fuel:gps:${la}:${lo}:${st.rad}`); },
      err => msg(err.code === 1 ? 'Du hast den Standort nicht freigegeben. Du kannst das in den Einstellungen deines Handys ändern oder oben „Adresse eingeben“ wählen.' : 'Der Standort konnte nicht bestimmt werden. Versuch es nochmal oder gib eine Adresse ein.'),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 120000 });
  };
  $('#fuH').onclick = e => { const b = e.target.closest('[data-h]'); if (b) { setHow(b.dataset.h); data = null; $('#fuOut').innerHTML = ''; } };
  $('#fuF').onsubmit = e => { e.preventDefault(); $('#fuA').blur(); search(); };
  $('#fuT').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; st.type = b.dataset.k; store.set('fuel', st); $('#fuT').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); draw(); };
  setHow(st.how);
  if (st.how === 'addr' && st.addr) search();
}

function renderMore() {
  header('Mehr');
  view.innerHTML = `
    <div class="card"><div class="row">${dot(myName(), S.user.id)}<div class="grow"><b>${esc(myName())}</b><div class="muted small">${S.user.email ? esc(S.user.email) : 'Auf diesem Handy angemeldet'}</div></div></div></div>
    <form id="nameF" class="card"><label for="nm" style="margin-top:0">Dein Anzeigename</label><div class="row"><input id="nm" class="grow" maxlength="40" value="${esc(myName())}"><button class="btn">Speichern</button></div></form>
    <h2>Bald dabei</h2>
    <div class="card"><p style="margin-top:0"><b>Finanzen</b></p><p class="muted" style="margin-bottom:0">Watchlist mit Aktienkursen und eigene Investmentideen, privat für dich. Kommt in einer der nächsten Versionen.</p></div>
    <button class="btn alt block" id="logout">Abmelden</button>
    <p class="muted small center" style="margin-top:20px">Urlaubskasse · Version 0.7<br>eine App von <b>POW Studios</b></p>`;
  $('#nameF').onsubmit = async e => {
    e.preventDefault();
    const { data, error } = await sb.auth.updateUser({ data: { name: $('#nm').value.trim() } });
    if (error) return toast(errText(error));
    S.user = data.user; toast('Gespeichert'); renderMore();
  };
  $('#logout').onclick = () => {
    const card = openSheet(`<h3>Wirklich abmelden?</h3><p class="muted">Du hast kein Konto mit Passwort. Nach dem Abmelden kommst du nur zurück in deine Reisen, indem du mit dem Code neu beitrittst und jemand deinen Namen unter „Leute“ freigibt.</p>
      <div class="grid2"><button class="btn alt" id="loNo">Abbrechen</button><button class="btn sun" id="loYes">Abmelden</button></div>`);
    card.querySelector('#loNo').onclick = closeSheet;
    card.querySelector('#loYes').onclick = async () => { closeSheet(); await sb.auth.signOut(); };
  };
}

// ---------- Start ----------
// Beim Neuladen (z. B. Runterziehen) dort weitermachen, wo man war
let started = false;
function start(user) {
  if (started) return; started = true;
  S.user = user;
  const nav = store.get('nav', {});
  if (user && ['trips', 'fx', 'fuel', 'more'].includes(nav.tab)) S.tab = nav.tab;
  if (user && nav.trip) { openTrip(nav.trip, nav.tripTab); return; }
  route();
}
sb.auth.onAuthStateChange((ev, session) => {
  const u = session?.user || null;
  if (!started) { setTimeout(() => start(u)); return; }
  const changed = (u?.id || null) !== (S.user?.id || null);
  S.user = u;
  if (changed) { leaveTrip(); S.tab = 'trips'; setTimeout(route); }
});
sb.auth.getSession().then(({ data }) => start(data.session?.user || null));

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
