// Supabase Edge Function "tanken": Adresse -> Koordinaten (OpenStreetMap/Nominatim) -> Tankstellen mit Preisen (Tankerkönig).
// Der Tankerkönig-Schlüssel liegt nur hier auf dem Server (Secret TANKERKOENIG_KEY), nie in der App.
const KEY = Deno.env.get('TANKERKOENIG_KEY');
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    if (!KEY) return json({ error: 'nokey' }, 500);
    const body = await req.json().catch(() => ({}));
    const q = String(body.address || '').trim().slice(0, 200);
    if (!q) return json({ error: 'noaddress' }, 400);
    const rad = Math.min(25, Math.max(1, Number(body.rad) || 5));

    const g = await fetch(
      'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=de&q=' + encodeURIComponent(q),
      { headers: { 'User-Agent': 'Urlaubskasse/1.0 (Tankpreise)', 'Accept-Language': 'de' } },
    );
    const gj = g.ok ? await g.json() : [];
    if (!gj.length) return json({ error: 'notfound' }, 404);
    const lat = Number(gj[0].lat), lng = Number(gj[0].lon);

    const t = await fetch(
      `https://creativecommons.tankerkoenig.de/json/list.php?lat=${lat}&lng=${lng}&rad=${rad}&sort=dist&type=all&apikey=${KEY}`,
    );
    const tj = await t.json();
    if (!tj.ok) return json({ error: 'tk', message: tj.message || '' }, 502);

    return json({
      place: gj[0].display_name,
      stations: (tj.stations || []).map((s: Record<string, unknown>) => ({
        name: s.name, brand: s.brand,
        street: [s.street, s.houseNumber].filter(Boolean).join(' '),
        place: [s.postCode, s.place].filter(Boolean).join(' '),
        lat: s.lat, lng: s.lng, dist: s.dist, isOpen: s.isOpen,
        e5: s.e5, e10: s.e10, diesel: s.diesel,
      })),
    });
  } catch (_e) {
    return json({ error: 'fail' }, 500);
  }
});
