// Supabase Edge Function "tanken": Tankstellen mit Preisen in der Nähe.
// Eingabe: { address } oder { lat, lng }, dazu { rad } in km.
// Länder: Deutschland (Tankerkönig, Schlüssel nötig), Frankreich, Spanien, Italien (amtliche offene Daten).
// Der Tankerkönig-Schlüssel liegt nur hier auf dem Server (Secret TANKERKOENIG_KEY), nie in der App.
const KEY = Deno.env.get('TANKERKOENIG_KEY');
const UA = { 'User-Agent': 'Urlaubskasse/1.0 (Tankpreise)', 'Accept-Language': 'de' };
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Station = {
  name: string; brand: string; street: string; place: string;
  lat: number; lng: number; dist: number; isOpen: boolean | null;
  e5: number | null; e10: number | null; diesel: number | null;
};

const get = (url: string, headers: Record<string, string> = {}, ms = 12000) =>
  fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(ms) });

function km(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const nearest = (list: Station[], rad: number) =>
  list.filter((s) => s.dist <= rad).sort((a, b) => a.dist - b.dist).slice(0, 60);

// Große Länder-Dateien eine Stunde im Speicher halten
const cache: Record<string, { t: number; d: Station[] }> = {};
async function cached(key: string, load: () => Promise<Station[]>) {
  const c = cache[key];
  if (c && Date.now() - c.t < 3600e3) return c.d;
  const d = await load();
  cache[key] = { t: Date.now(), d };
  return d;
}

// ---------- Deutschland: Tankerkönig ----------
async function de(lat: number, lng: number, rad: number): Promise<Station[]> {
  if (!KEY) throw new Error('nokey');
  const r = await get(`https://creativecommons.tankerkoenig.de/json/list.php?lat=${lat}&lng=${lng}&rad=${Math.min(25, rad)}&sort=dist&type=all&apikey=${KEY}`);
  const j = await r.json();
  if (!j.ok) throw new Error('source');
  return (j.stations || []).map((s: Record<string, unknown>) => ({
    name: String(s.name || ''), brand: String(s.brand || ''),
    street: [s.street, s.houseNumber].filter(Boolean).join(' '),
    place: [s.postCode, s.place].filter(Boolean).join(' '),
    lat: Number(s.lat), lng: Number(s.lng), dist: Number(s.dist), isOpen: s.isOpen === true,
    e5: num(s.e5), e10: num(s.e10), diesel: num(s.diesel),
  }));
}

// ---------- Frankreich: data.economie.gouv.fr (Flux instantané v2) ----------
async function fr(lat: number, lng: number, rad: number): Promise<Station[]> {
  const where = `within_distance(geom, geom'POINT(${lng} ${lat})', ${rad}km)`;
  const r = await get('https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records?limit=100&where=' + encodeURIComponent(where));
  if (!r.ok) throw new Error('source');
  const j = await r.json();
  return nearest((j.results || []).map((s: Record<string, any>) => {
    const la = Number(s.geom?.lat), lo = Number(s.geom?.lon);
    return {
      name: 'Tankstelle', brand: '', street: String(s.adresse || ''), place: [s.cp, s.ville].filter(Boolean).join(' '),
      lat: la, lng: lo, dist: km(lat, lng, la, lo), isOpen: null,
      e5: num(s.sp95_prix), e10: num(s.e10_prix), diesel: num(s.gazole_prix),
    };
  }).filter((s: Station) => Number.isFinite(s.lat) && Number.isFinite(s.lng)), rad);
}

// ---------- Spanien: Ministerio (EstacionesTerrestres), ganzes Land, im Speicher gehalten ----------
async function es(lat: number, lng: number, rad: number): Promise<Station[]> {
  const all = await cached('es', async () => {
    const r = await get('https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/', { Accept: 'application/json' });
    if (!r.ok) throw new Error('source');
    const j = await r.json();
    return (j.ListaEESSPrecio || []).map((s: Record<string, string>) => ({
      name: s['Rótulo'] || 'Gasolinera', brand: s['Rótulo'] || '', street: s['Dirección'] || '',
      place: [s['C.P.'], s['Localidad']].filter(Boolean).join(' '),
      lat: num(s['Latitud']) ?? NaN, lng: parseFloat(String(s['Longitud (WGS84)'] || '').replace(',', '.')), dist: 0, isOpen: null,
      e5: num(s['Precio Gasolina 95 E5']), e10: num(s['Precio Gasolina 95 E10']), diesel: num(s['Precio Gasoleo A']),
    })).filter((s: Station) => Number.isFinite(s.lat) && Number.isFinite(s.lng));
  });
  return nearest(all.map((s) => ({ ...s, dist: km(lat, lng, s.lat, s.lng) })), rad);
}

// ---------- Italien: MIMIT (Anagrafica + Prezzi alle 8), ganzes Land, im Speicher gehalten ----------
function rows(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  // erste Zeile ist "Estrazione del ...", danach Kopfzeile; Trennzeichen seit 2026 "|", früher ";"
  const hi = lines.findIndex((l) => /idImpianto/i.test(l));
  const sep = lines[hi].includes('|') ? '|' : ';';
  const head = lines[hi].split(sep).map((h) => h.trim());
  return { head, data: lines.slice(hi + 1).map((l) => l.split(sep)) };
}
async function it(lat: number, lng: number, rad: number): Promise<Station[]> {
  const all = await cached('it', async () => {
    const base = 'https://www.mimit.gov.it/images/exportCSV/';
    const [ra, rp] = await Promise.all([get(base + 'anagrafica_impianti_attivi.csv'), get(base + 'prezzo_alle_8.csv')]);
    if (!ra.ok || !rp.ok) throw new Error('source');
    const a = rows(await ra.text()), p = rows(await rp.text());
    const ai = (n: string) => a.head.findIndex((h) => h.toLowerCase() === n.toLowerCase());
    const pi = (n: string) => p.head.findIndex((h) => h.toLowerCase() === n.toLowerCase());
    const [pId, pDesc, pPrice, pSelf] = [pi('idImpianto'), pi('descCarburante'), pi('prezzo'), pi('isSelf')];
    // Selbstbedienungs-Preis bevorzugen (ist an der Säule der übliche), sonst Bedienpreis
    type P = { e5: number | null; diesel: number | null; e5Self: boolean; dieselSelf: boolean };
    const prices = new Map<string, P>();
    for (const r of p.data) {
      const d = (r[pDesc] || '').trim().toLowerCase(), v = num(r[pPrice]);
      const k = d === 'benzina' ? 'e5' : d === 'gasolio' ? 'diesel' : null;
      if (!v || !k) continue;
      const self = (r[pSelf] || '').trim() === '1';
      const cur = prices.get(r[pId]) || { e5: null, diesel: null, e5Self: false, dieselSelf: false };
      const sk = k === 'e5' ? 'e5Self' : 'dieselSelf';
      if (cur[k] === null || (self && !cur[sk]) || (self === cur[sk] && v < (cur[k] as number))) { cur[k] = v; cur[sk] = self; }
      prices.set(r[pId], cur);
    }
    const [aId, aBrand, aName, aAddr, aTown, aProv, aLat, aLng] =
      [ai('idImpianto'), ai('Bandiera'), ai('Nome Impianto'), ai('Indirizzo'), ai('Comune'), ai('Provincia'), ai('Latitudine'), ai('Longitudine')];
    const out: Station[] = [];
    for (const r of a.data) {
      const pr = prices.get(r[aId]);
      const la = parseFloat(r[aLat]), lo = parseFloat(r[aLng]);
      if (!pr || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
      out.push({
        name: r[aName] || 'Distributore', brand: r[aBrand] || '', street: r[aAddr] || '',
        place: [r[aTown], r[aProv]].filter(Boolean).join(' '),
        lat: la, lng: lo, dist: 0, isOpen: null, e5: pr.e5, e10: null, diesel: pr.diesel,
      });
    }
    return out;
  });
  return nearest(all.map((s) => ({ ...s, dist: km(lat, lng, s.lat, s.lng) })), rad);
}

// ---------- Adresse <-> Koordinaten: Photon (OpenStreetMap-Daten), sonst Nominatim ----------
type Geo = { lat: number; lng: number; place: string; country: string };
const photonPlace = (p: Record<string, string>) =>
  [p.street ? [p.street, p.housenumber].filter(Boolean).join(' ') : p.name, p.city || p.town || p.village, p.country]
    .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
async function search(q: string): Promise<Geo | null> {
  try {
    const r = await get('https://photon.komoot.io/api/?limit=1&lang=de&q=' + encodeURIComponent(q), {}, 8000);
    const f = r.ok ? (await r.json()).features?.[0] : null;
    if (f) return { lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], place: photonPlace(f.properties || {}), country: String(f.properties?.countrycode || '').toLowerCase() };
  } catch { /* weiter mit Nominatim */ }
  try {
    const r = await get('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&q=' + encodeURIComponent(q), {}, 8000);
    const g = r.ok ? await r.json() : [];
    if (g.length) return { lat: Number(g[0].lat), lng: Number(g[0].lon), place: g[0].display_name || '', country: g[0].address?.country_code || '' };
  } catch { /* nichts gefunden */ }
  return null;
}
async function reverse(lat: number, lng: number): Promise<Geo> {
  try {
    const r = await get(`https://photon.komoot.io/reverse?lang=de&lat=${lat}&lon=${lng}`, {}, 8000);
    const f = r.ok ? (await r.json()).features?.[0] : null;
    if (f?.properties?.countrycode) return { lat, lng, place: photonPlace(f.properties), country: String(f.properties.countrycode).toLowerCase() };
  } catch { /* weiter mit Nominatim */ }
  try {
    const r = await get(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&addressdetails=1&lat=${lat}&lon=${lng}`, {}, 8000);
    const g = r.ok ? await r.json() : {};
    return { lat, lng, place: g.display_name || '', country: g.address?.country_code || '' };
  } catch { return { lat, lng, place: '', country: '' }; }
}

const SOURCES: Record<string, (lat: number, lng: number, rad: number) => Promise<Station[]>> = { de, fr, es, it };

export async function handle(req: Request) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    const rad = Math.min(25, Math.max(1, Number(body.rad) || 5));
    let lat: number, lng: number, place = '', country = '';
    if (Number.isFinite(Number(body.lat)) && Number.isFinite(Number(body.lng)) && body.lat !== null && body.lat !== undefined) {
      lat = Number(body.lat); lng = Number(body.lng);
      const g = await reverse(lat, lng);
      place = g.place; country = g.country;
    } else {
      const q = String(body.address || '').trim().slice(0, 200);
      if (!q) return json({ error: 'noaddress' }, 400);
      const g = await search(q);
      if (!g) return json({ error: 'notfound' }, 404);
      ({ lat, lng, place, country } = g);
    }
    const src = SOURCES[country];
    if (!src) return json({ error: 'country', country, place }, 200);
    let stations: Station[];
    try { stations = await src(lat, lng, rad); } catch (e) {
      return json({ error: (e as Error).message === 'nokey' ? 'nokey' : 'source', country }, 502);
    }
    return json({ place, country, stations });
  } catch (_e) {
    return json({ error: 'fail' }, 500);
  }
}

Deno.serve(handle);
