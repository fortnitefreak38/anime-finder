// Baut site/data/catalog.json aus legalen, öffentlichen Quellen.
// Keine Abhängigkeiten, Node >= 20. Aufruf: npm run build-data
//
// Quellen
//  - Joyn (joyn.de): öffentliche Anime-Rubrik + Serienseiten. Aus den serverseitig
//    mitgelieferten Seitendaten lesen wir: Titel, deutsche Beschreibung, Lizenztyp (AVOD = gratis mit Werbung),
//    welche Folgen gratis sind, Sender-Marke (für die Synchro-Erkennung) und Deep-Links zu den Folgen.
//  - Pluto TV (pluto.tv/gsa): kuratierte Titelliste, beim Build wird jede Seite geprüft (HTTP 200 + Titel).
//  - YouTube: kuratierte Playlists des offiziellen TOGGO-Kanals; RSS-Feed (kein API-Key) liefert die neuesten Folgen,
//    oEmbed prüft, ob das Video einbettbar ist.
//  - AniList GraphQL: Cover, Titel-Synonyme, Genres, Jahr (englische Beschreibung nur als Fallback).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = JSON.parse(await readFile(path.join(ROOT, 'scripts/sources.json'), 'utf8'));
const UA = 'AnimeFinderPrototype/0.1 (privates Projekt; liest nur oeffentliche Seiten, wenige Requests)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = new Date();
const excluded = [];
const log = (...a) => console.log(...a);

async function get(url, opts = {}) {
  const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'de-DE,de;q=0.9', ...(opts.headers || {}) }, redirect: 'follow', ...opts });
  const text = await res.text();
  return { status: res.status, url: res.url, text };
}
const decodeEntities = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const stripHtml = (s) => decodeEntities((s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trim();

// ---------- AniList ----------
async function anilist(query, variables) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA }, body: JSON.stringify({ query, variables }) });
    if (r.status === 429) { await sleep(8000); continue; }
    const j = await r.json();
    if (j.errors) throw new Error(JSON.stringify(j.errors));
    return j.data;
  }
  throw new Error('AniList rate limit');
}
const MEDIA_FIELDS = `id idMal title{romaji english native} synonyms format status seasonYear episodes genres averageScore coverImage{extraLarge large color} bannerImage description(asHtml:false) siteUrl`;
const alCache = new Map();
async function alById(id) {
  if (alCache.has(id)) return alCache.get(id);
  const d = await anilist(`query($id:Int){Media(id:$id,type:ANIME){${MEDIA_FIELDS}}}`, { id });
  alCache.set(id, d.Media);
  await sleep(700);
  return d.Media;
}
async function alSearch(search) {
  const d = await anilist(`query($s:String){Media(search:$s,type:ANIME,sort:SEARCH_MATCH){${MEDIA_FIELDS}}}`, { s: search }).catch(() => null);
  await sleep(700);
  return d?.Media || null;
}

// ---------- Katalog-Struktur ----------
const entries = new Map(); // key: anilist id | 'x:<name>'
function entryFor(media, fallbackTitle) {
  const key = media ? `al:${media.id}` : `x:${fallbackTitle.toLowerCase()}`;
  if (!entries.has(key)) {
    entries.set(key, {
      id: key,
      anilistId: media?.id ?? null,
      title: media?.title.english || media?.title.romaji || fallbackTitle,
      titles: media ? [media.title.english, media.title.romaji, media.title.native, ...(media.synonyms || [])].filter(Boolean) : [fallbackTitle],
      cover: media?.coverImage.extraLarge || media?.coverImage.large || null,
      color: media?.coverImage.color || null,
      year: media?.seasonYear || null,
      genres: media?.genres || [],
      score: media?.averageScore || null,
      descriptionEn: media ? stripHtml(media.description).replace(/\(Source:[^)]*\)/gi, '').trim() : '',
      descriptionDe: '',
      anilistUrl: media?.siteUrl || null,
      sources: [],
    });
  }
  return entries.get(key);
}
const addTitleAlias = (e, t) => { if (t && !e.titles.includes(t)) e.titles.push(t); };

// ---------- Joyn ----------
function extractJoyn(html, slug) {
  const u = html.replace(/\\"/g, '"');
  const ld = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].map((m) => { try { return JSON.parse(m[1]); } catch { return null; } }).find((x) => x && (x['@type'] === 'TVSeries' || x['@type'] === 'Movie'));
  if (!ld) return null;
  const i = u.indexOf(`"path":"/serien/${slug}"`);
  const j = i >= 0 ? u.indexOf('"freeSeasons":[', i) : -1;
  let seasons = [];
  if (j >= 0) {
    const k = j + '"freeSeasons":'.length; let d = 0, p = k;
    for (; p < u.length; p++) { if (u[p] === '[') d++; else if (u[p] === ']') { d--; if (d === 0) break; } }
    try { seasons = JSON.parse(u.slice(k, p + 1)); } catch { seasons = []; }
  }
  const episodes = seasons.flatMap((s) => (s.episodes || []).map((e) => ({ season: s.number, number: e.number, title: e.title, path: e.path, lic: e.licenseTypes || [], marks: e.markings || [], brands: (e.brands || []).map((b) => b.title) })));
  const free = episodes.filter((e) => e.lic.includes('AVOD') && !e.marks.some((m) => ['PLUS', 'PREMIUM'].includes(m)));
  return { name: ld.name, text: ld.text, description: ld.description || '', genre: ld.genre || '', free, seasons };
}

async function collectJoyn() {
  const J = SRC.joyn;
  const hub = await get(J.hub);
  const slugs = new Set(J.extraSlugs || []);
  if (hub.status === 200) for (const m of hub.text.matchAll(/href="\/serien\/([a-z0-9-]+)"/g)) slugs.add(m[1]);
  else log('! Joyn-Hub nicht erreichbar:', hub.status);
  log(`Joyn: ${slugs.size} Kandidaten`);
  for (const slug of slugs) {
    await sleep(500);
    const url = `https://www.joyn.de/serien/${slug}`;
    const r = await get(url);
    if (r.status !== 200) { excluded.push({ provider: 'joyn', slug, reason: `HTTP ${r.status}` }); continue; }
    const info = extractJoyn(r.text, slug);
    if (!info) { excluded.push({ provider: 'joyn', slug, reason: 'keine Seitendaten' }); continue; }
    if (!/anime/i.test(info.genre)) { excluded.push({ provider: 'joyn', slug, title: info.name, reason: 'kein Anime-Genre' }); continue; }
    if (J.knownOmU.includes(slug)) { excluded.push({ provider: 'joyn', slug, title: info.name, reason: 'OmU (laut Joyn-Redaktion)' }); continue; }
    if (!info.free.length) { excluded.push({ provider: 'joyn', slug, title: info.name, reason: 'aktuell keine gratis Folgen (nur Joyn+)' }); continue; }
    const brands = [...new Set(info.free.flatMap((e) => e.brands))];
    const tv = brands.some((b) => J.tvBrands.includes(b));
    const dub = tv
      ? { level: 'confirmed', basis: `Lief als deutsche Fassung im Free-TV (${brands.filter((b) => J.tvBrands.includes(b)).join(', ')}); Joyn zeigt die Folgen aus dem Sender-Programm.` }
      : { level: 'likely', basis: `Joyn-Katalog (Marke: ${brands.join(', ') || 'unbekannt'}), deutsche Seite ohne OmU-Kennzeichnung. Tonspur bitte im Player prüfen.` };
    const al = J.anilist[slug] ? await alById(J.anilist[slug]) : await alSearch(info.name);
    if (!al) { excluded.push({ provider: 'joyn', slug, title: info.name, reason: 'kein AniList-Treffer' }); continue; }
    const e = entryFor(al, info.name);
    addTitleAlias(e, info.name);
    e.descriptionDe ||= (info.text || info.description).replace(/\s+/g, ' ').trim();
    const sorted = [...info.free].sort((a, b) => a.season - b.season || a.number - b.number);
    const seasonsTxt = Object.entries(info.free.reduce((m, x) => { (m[x.season] ||= []).push(x.number); return m; }, {}))
      .map(([s, ns]) => `Staffel ${s}: Folge ${Math.min(...ns)}${ns.length > 1 ? `–${Math.max(...ns)}` : ''} (${ns.length} gratis)`).join(' · ');
    const first = sorted[0], last = sorted[sorted.length - 1];
    e.sources.push({
      provider: 'joyn', kind: 'stream', providerName: 'Joyn', access: 'Gratis mit Werbung', url,
      episodes: [
        { label: `Erste gratis Folge: S${first.season}E${first.number} – ${first.title}`, url: `https://www.joyn.de${first.path}` },
        ...(last !== first ? [{ label: `Neueste gratis Folge: S${last.season}E${last.number} – ${last.title}`, url: `https://www.joyn.de${last.path}` }] : []),
      ],
      coverage: seasonsTxt, dub, checked: now.toISOString(),
      note: 'Die Joyn-Gratis-Auswahl wechselt mit den Lizenzen; einzelne Folgen können Joyn+ erfordern.',
    });
    log(`  ✓ Joyn ${info.name} → ${al.title.romaji} [${dub.level}] ${info.free.length} gratis Folgen`);
  }
}

// ---------- Pluto TV ----------
async function collectPluto() {
  for (const it of SRC.pluto.items) {
    await sleep(500);
    const url = `https://pluto.tv/gsa/shows/${it.slug}/`;
    const r = await get(url);
    const title = (r.text.match(/<title>([^<]*)/) || [])[1] || '';
    if (r.status !== 200 || !/gratis|pluto/i.test(title)) { excluded.push({ provider: 'pluto', slug: it.slug, reason: `HTTP ${r.status} / ${title}` }); continue; }
    const desc = decodeEntities((r.text.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '');
    const al = await alById(it.anilist);
    const e = entryFor(al, it.title);
    if (!e.descriptionDe && desc && !/^.{0,40}(gratis online|kostenlos)/i.test(desc)) e.descriptionDe = desc;
    e.sources.push({
      provider: 'pluto', kind: 'stream', providerName: 'Pluto TV', access: 'Gratis mit Werbung (ohne Konto)', url,
      episodes: [], coverage: it.coverage,
      dub: { level: 'reported', basis: `Deutsche Synchro laut Anime2You-Bericht vom ${it.reported.split('-').reverse().join('.')} ("Sprache: Deutsch"). Pluto selbst weist die Tonspur nicht in den Seitendaten aus.`, reference: it.source },
      checked: now.toISOString(),
      note: 'Pluto TV verändert sein On-Demand-Angebot laufend; Folgenzahl kann abweichen.',
    });
    log(`  ✓ Pluto ${it.title}`);
  }
}

// ---------- YouTube (TOGGO) ----------
async function collectYouTube() {
  for (const pl of SRC.youtube.playlists) {
    await sleep(400);
    const r = await get(`https://www.youtube.com/feeds/videos.xml?playlist_id=${pl.id}`);
    if (r.status !== 200) { excluded.push({ provider: 'youtube', playlist: pl.id, reason: `RSS HTTP ${r.status}` }); continue; }
    const feedTitle = decodeEntities((r.text.match(/<title>(.*?)<\/title>/) || [])[1] || pl.title);
    const videos = [...r.text.matchAll(/<entry>(.*?)<\/entry>/gs)].map((m) => ({
      id: m[1].match(/<yt:videoId>(.*?)</)[1],
      title: decodeEntities(m[1].match(/<title>(.*?)<\/title>/)[1]),
      published: m[1].match(/<published>(.*?)</)[1].slice(0, 10),
    }));
    if (!videos.length) { excluded.push({ provider: 'youtube', playlist: pl.id, reason: 'Feed leer' }); continue; }
    const oe = await get(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + videos[0].id)}&format=json`);
    if (oe.status !== 200) { excluded.push({ provider: 'youtube', playlist: pl.id, reason: `nicht einbettbar (oEmbed ${oe.status})` }); continue; }
    const author = JSON.parse(oe.text).author_name;
    const german = videos.filter((v) => /deutsch/i.test(v.title)).length;
    const full = videos.filter((v) => /ganze folge/i.test(v.title)).length;
    const al = await alById(pl.anilist);
    const e = entryFor(al, pl.title);
    e.sources.push({
      provider: 'youtube', kind: 'youtube', providerName: `YouTube · ${author} (offizieller Kanal)`, access: 'Gratis (YouTube, evtl. Werbung)',
      url: `https://www.youtube.com/playlist?list=${pl.id}`, playlist: pl.id, playlistTitle: feedTitle, videos,
      coverage: `Playlist „${feedTitle}“ – hier die ${videos.length} neuesten Folgen, die komplette Liste im Player`,
      dub: (german >= videos.length / 2 || /deutsch/i.test(feedTitle)) && full
        ? { level: 'confirmed', basis: `Offizieller Sender-Kanal ${author}: Playlist „${feedTitle}“, ${german} von ${videos.length} Videotiteln mit „Deutsch“, ${full} mit „Ganze Folge“.` }
        : { level: 'likely', basis: `Offizieller Kanal ${author}; deutsche Titel/Playlist, Tonspur im Player prüfen.` },
      checked: now.toISOString(),
    });
    log(`  ✓ YouTube ${feedTitle} (${videos.length} Videos, ${german} „Deutsch“)`);
  }
}

await collectJoyn();
await collectPluto();
await collectYouTube();

const rank = { confirmed: 3, reported: 2, likely: 1 };
const list = [...entries.values()].filter((e) => e.sources.length).map((e) => {
  e.sources.sort((a, b) => (rank[b.dub.level] || 0) - (rank[a.dub.level] || 0));
  e.bestDub = e.sources[0].dub.level;
  return e;
}).sort((a, b) => a.title.localeCompare(b.title, 'de'));

const out = {
  generatedAt: now.toISOString(),
  note: 'Nur legale UND kostenlose offizielle Quellen mit (belegter oder berichteter) deutscher Synchro. Siehe README für Grenzen.',
  providers: { joyn: 'Joyn (gratis mit Werbung)', pluto: 'Pluto TV (gratis mit Werbung)', youtube: 'Offizielle YouTube-Kanäle' },
  count: list.length,
  anime: list,
};
await mkdir(path.join(ROOT, 'site/data'), { recursive: true });
await writeFile(path.join(ROOT, 'site/data/catalog.json'), JSON.stringify(out, null, 1));
await writeFile(path.join(ROOT, 'site/data/excluded.json'), JSON.stringify({ generatedAt: now.toISOString(), excluded }, null, 1));
log(`\nFertig: ${list.length} Anime im Katalog, ${excluded.length} Kandidaten ausgeschlossen (site/data/excluded.json)`);
