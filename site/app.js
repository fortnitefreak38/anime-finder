// AnimeFinder DE – komplett statisch. Katalog: data/catalog.json (per `npm run build-data` erzeugt).
// Suche im Katalog läuft lokal; nur bei 0 Treffern fragt der Browser AniList (CORS offen) für eine ehrliche „kein Gratis-Stream“-Karte.
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(k));
  return n;
};
const norm = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[×x]/g, 'x').replace(/[^a-z0-9]+/g, ' ').trim();

const DUB = {
  confirmed: ['ok', 'Deutsche Synchro bestätigt'],
  reported: ['rep', 'Synchro laut Bericht'],
  likely: ['warn', 'Synchro wahrscheinlich – Tonspur prüfen'],
};
let CAT = null;

async function init() {
  CAT = await (await fetch('data/catalog.json', { cache: 'no-cache' })).json();
  for (const a of CAT.anime) a._n = [...new Set(a.titles.map(norm))].filter(Boolean);
  const d = new Date(CAT.generatedAt);
  $('#stand').textContent = `Stand: ${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })} · ${CAT.count} Titel im Gratis-Katalog`;
  // Genres
  const genres = [...new Set(CAT.anime.flatMap((a) => a.genres))].sort((a, b) => a.localeCompare(b, 'de'));
  $('#bgenre').append(...genres.map((g) => el('option', { value: g, text: g })));
  // Quick chips
  const quick = ['One Piece', 'Black Clover', 'Beyblade X', 'Dragon Ball', 'My Hero Academia', 'Demon Slayer', 'Spy x Family'];
  $('#quick').append(...quick.map((t) => el('button', { class: 'chip', type: 'button', onclick: () => { $('#q').value = t; go('search'); runSearch(t); } }, t)));
  bind();
  route();
}

function bind() {
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
  $('#searchForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#q').value.trim(); history.replaceState(null, '', q ? `#q=${encodeURIComponent(q)}` : '#'); runSearch(q); });
  ['bq', 'bprov', 'bgenre', 'bsort', 'bunsure'].forEach((id) => $('#' + id).addEventListener('input', renderBrowse));
  window.addEventListener('hashchange', route);
}

function go(view) {
  document.querySelectorAll('.tab').forEach((b) => { const on = b.dataset.view === view; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
  for (const v of ['search', 'browse', 'about']) $('#view-' + v).hidden = v !== view;
  $('#hero').hidden = view !== 'search';
  if (view === 'browse') { history.replaceState(null, '', '#browse'); renderBrowse(); }
  if (view === 'about') history.replaceState(null, '', '#info');
}

function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === 'browse') return go('browse');
  if (h === 'info') return go('about');
  go('search');
  const m = h.match(/^q=(.*)$/);
  if (m) { $('#q').value = m[1]; runSearch(m[1]); }
}

// ---------- Suche ----------
function score(a, q) {
  const nq = norm(q); if (!nq) return 0;
  const toks = nq.split(' ');
  let best = 0;
  for (const t of a._n) {
    if (t === nq) best = Math.max(best, 100);
    else if (t.startsWith(nq)) best = Math.max(best, 80);
    else if (t.includes(nq)) best = Math.max(best, 60);
    else if (toks.every((k) => t.includes(k))) best = Math.max(best, 40);
  }
  return best;
}

async function runSearch(q) {
  const res = $('#searchResults'), st = $('#searchStatus');
  res.replaceChildren();
  if (!q) { st.textContent = 'Gib einen Anime-Titel ein oder wähle einen Vorschlag.'; return; }
  const unsure = false;
  const hits = CAT.anime.map((a) => [a, score(a, q)]).filter(([, s]) => s > 0).sort((x, y) => y[1] - x[1]).map(([a]) => a);
  if (hits.length) {
    st.textContent = `${hits.length} Treffer für „${q}“ mit kostenlosem, legalem Stream.`;
    res.append(...hits.map((a) => card(a)));
    return;
  }
  st.textContent = `Suche nach „${q}“ …`;
  const alt = await anilistLookup(q);
  st.textContent = `Kein kostenloser, legaler Stream mit deutscher Synchro für „${q}“ im Katalog.`;
  res.append(el('div', { class: 'empty' },
    el('h3', { text: 'Aktuell nichts Gratis-Legales gefunden' }),
    el('p', { text: 'Dieser Titel läuft (falls mit deutscher Synchro verfügbar) vermutlich nur in Bezahl-Abos oder ist bei uns noch nicht erfasst. Bezahldienste listet diese App bewusst nicht auf. Probiere eine andere Schreibweise oder schau unter „Stöbern“, was es gratis gibt.' })));
  for (const m of alt) res.append(nores(m));
}

async function anilistLookup(q) {
  try {
    const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: `query($s:String){Page(perPage:3){media(search:$s,type:ANIME,sort:POPULARITY_DESC){id title{romaji english} seasonYear genres coverImage{large} siteUrl}}}`, variables: { s: q } }) });
    return (await r.json()).data.Page.media;
  } catch { return []; }
}
function nores(m) {
  return el('article', { class: 'card nores' },
    el('img', { class: 'cover', src: m.coverImage.large, alt: '', loading: 'lazy' }),
    el('div', {},
      el('h3', { text: m.title.english || m.title.romaji }),
      el('div', { class: 'meta', text: [m.seasonYear, m.title.romaji !== m.title.english ? m.title.romaji : null].filter(Boolean).join(' · ') }),
      el('div', { class: 'genres' }, m.genres.slice(0, 4).map((g) => el('span', { text: g }))),
      el('span', { class: 'badge warn', text: 'Kein Gratis-Stream mit deutscher Synchro bekannt' }),
      el('p', { class: 'note', text: 'Metadaten von AniList. Hier wird nichts zu Bezahldiensten oder inoffiziellen Seiten verlinkt.' })));
}

// ---------- Karten ----------
function badge(level) { const [c, t] = DUB[level]; return el('span', { class: `badge ${c}`, text: t }); }

function source(a, s) {
  const box = el('div', { class: 'src' });
  box.append(el('div', { class: 'src-head' }, el('span', { class: 'pname', text: s.providerName }), el('span', { class: 'free', text: s.access }), badge(s.dub.level)));
  box.append(el('div', { class: 'cov', text: s.coverage }));
  box.append(el('div', { class: 'basis', text: 'Synchro-Beleg: ' + s.dub.basis }));
  const btns = el('div', { class: 'btns' });
  if (s.kind === 'youtube') {
    const player = el('div', { class: 'player', hidden: true });
    const list = el('ul', { class: 'eps', hidden: true });
    const load = (src, btn) => { player.replaceChildren(el('iframe', { src, title: 'YouTube-Player', allow: 'accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true, loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin' })); player.hidden = false; list.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === btn)); };
    for (const v of s.videos) list.append(el('li', {}, el('button', { type: 'button', onclick: (e) => load(`https://www.youtube-nocookie.com/embed/${v.id}?list=${s.playlist}&rel=0`, e.currentTarget) }, `${v.title.replace(/\s*\|\s*TOGGO( Serien)?$/, '')} · ${v.published.split('-').reverse().join('.')}`)));
    btns.append(
      el('button', { class: 'btn pri', type: 'button', onclick: () => { if (player.hidden) { load(`https://www.youtube-nocookie.com/embed/videoseries?list=${s.playlist}&rel=0`); list.hidden = false; } else { player.hidden = true; player.replaceChildren(); list.hidden = true; } } }, '▶ Hier ansehen (eingebettet)'),
      el('a', { class: 'btn', href: s.url, target: '_blank', rel: 'noopener' }, 'Playlist auf YouTube ↗'));
    box.append(btns, player, list);
  } else {
    btns.append(el('a', { class: 'btn pri', href: s.url, target: '_blank', rel: 'noopener' }, `Bei ${s.providerName} ansehen ↗`));
    for (const ep of s.episodes || []) btns.append(el('a', { class: 'btn', href: ep.url, target: '_blank', rel: 'noopener' }, ep.label + ' ↗'));
    box.append(btns);
  }
  if (s.note) box.append(el('div', { class: 'note', text: s.note }));
  return box;
}

function card(a) {
  const desc = a.descriptionDe || a.descriptionEn || 'Keine Beschreibung verfügbar.';
  const d = el('p', { class: 'desc', text: desc });
  const more = desc.length > 260 ? el('button', { class: 'more', type: 'button', onclick: (e) => { d.classList.toggle('open'); e.currentTarget.textContent = d.classList.contains('open') ? 'weniger' : 'mehr lesen'; } }, 'mehr lesen') : null;
  return el('article', { class: 'card' },
    a.cover ? el('img', { class: 'cover', src: a.cover, alt: `Cover: ${a.title}`, loading: 'lazy' }) : el('div', { class: 'cover' }),
    el('div', {},
      el('h2', { text: a.title }),
      el('div', { class: 'meta', text: [a.year, a.score ? `★ ${(a.score / 10).toFixed(1)} (AniList)` : null].filter(Boolean).join(' · ') }),
      el('div', { class: 'genres' }, a.genres.slice(0, 5).map((g) => el('span', { text: g }))),
      d, more,
      el('div', { class: 'desc-lang', text: a.descriptionDe ? 'Beschreibung: deutscher Anbietertext' : 'Beschreibung: englisch (AniList) – kein deutscher Text verfügbar' }),
      ...a.sources.map((s) => source(a, s))));
}

// ---------- Stöbern ----------
function renderBrowse() {
  const q = norm($('#bq').value), prov = $('#bprov').value, genre = $('#bgenre').value, sort = $('#bsort').value, unsure = $('#bunsure').checked;
  let list = CAT.anime.filter((a) => {
    if (!unsure && a.bestDub === 'likely') return false;
    if (q && !a._n.some((t) => t.includes(q))) return false;
    if (genre && !a.genres.includes(genre)) return false;
    if (prov && !a.sources.some((s) => s.provider === prov && (unsure || s.dub.level !== 'likely'))) return false;
    return true;
  });
  const cmp = { title: (x, y) => x.title.localeCompare(y.title, 'de'), year: (x, y) => (y.year || 0) - (x.year || 0), score: (x, y) => (y.score || 0) - (x.score || 0) }[sort];
  list.sort(cmp);
  const hidden = CAT.anime.filter((a) => a.bestDub === 'likely').length;
  $('#browseStatus').textContent = `${list.length} Anime mit deutscher Synchro (gratis & legal)` + (!unsure && hidden ? ` · ${hidden} weitere mit unsicherer Synchro ausgeblendet` : '');
  $('#browseResults').replaceChildren(...list.map(tile));
}

function tile(a) {
  const provs = [...new Set(a.sources.map((s) => s.provider))].map((p) => CAT.providers[p].replace(/ \(.*\)/, ''));
  return el('button', { class: 'tile', type: 'button', onclick: () => openDlg(a) },
    a.cover ? el('img', { src: a.cover, alt: `Cover: ${a.title}`, loading: 'lazy' }) : el('div'),
    el('div', { class: 'tb' }, el('div', { class: 'tt', text: a.title }),
      el('div', { class: 'tp' }, provs.map((p) => el('span', { class: 'pill', text: p })), badge(a.bestDub))));
}
function openDlg(a) {
  let dlg = $('#dlg');
  if (!dlg) { dlg = el('dialog', { id: 'dlg' }); document.body.append(dlg); dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); }
  dlg.replaceChildren(el('div', { class: 'dlg-in' }, el('button', { class: 'dlg-x', type: 'button', 'aria-label': 'Schließen', onclick: () => dlg.close() }, '✕'), card(a)));
  dlg.showModal();
}

init().catch((e) => { $('#searchStatus').textContent = 'Katalog konnte nicht geladen werden: ' + e.message; });
