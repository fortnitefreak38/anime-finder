# AnimeFinder DE

Findet Anime **mit deutscher Synchro**, die du **offiziell UND kostenlos** streamen kannst.
Keine Piraterie-Seiten, keine Bezahl-Abos (Netflix, Prime, Disney+, Crunchyroll, ADN … werden bewusst nicht gelistet).

* Deutsche Oberfläche, responsiv (Handy + PC), Dark-Design.
* **Suche**: Titel eingeben → Cover, Beschreibung, Gratis-Quellen mit Direktlink (Serie + konkrete Folgen).
  YouTube-Folgen (offizieller TOGGO-Kanal) werden eingebettet. Bei 0 Treffern: ehrliche „kein Gratis-Stream bekannt“-Karte (Metadaten von AniList).
* **Stöbern**: Katalog filtern nach Anbieter / Genre / Sortierung. Unsichere Synchro-Treffer sind standardmäßig ausgeblendet.

## Starten (lokal)

```bash
cd /workspace/anime-finder
npm run build-data      # Katalog neu erzeugen (dauert ~30 s, kein API-Key nötig)
npm start               # http://localhost:8080   (anderer Port: node server.mjs 8077)
npm run shots           # Screenshots nach /workspace/anime-finder-shots/ (Playwright, Seite muss laufen)
```
Node ≥ 20, keine npm-Abhängigkeiten. Die Seite ist **rein statisch** (`site/`): HTML + JS + `data/catalog.json`.

## Datenquellen & wie die deutsche Synchro erkannt wird

| Quelle | Wofür | Wie |
|---|---|---|
| **Joyn** (joyn.de, gratis mit Werbung) | Serien, gratis Folgen, deutsche Beschreibung, Deep-Links | Öffentliche Anime-Rubrik + Serienseiten; aus den mitgelieferten Seitendaten: `licenseTypes=AVOD` und ohne `PLUS/PREMIUM`-Markierung = gratis. Die Seiten-Robots erlauben `/serien/…`. |
| **Pluto TV** (gratis mit Werbung) | Serien On-Demand | Kuratierte Liste (`scripts/sources.json`), beim Build wird jede Seite auf HTTP 200 + Titel geprüft. |
| **YouTube** (TOGGO, offizieller Sender-Kanal) | ganze Folgen auf Deutsch, eingebettet | Kuratierte Playlist-IDs; RSS-Feed (ohne Key) für die neuesten Folgen, oEmbed prüft Einbettbarkeit. |
| **AniList** GraphQL | Cover, Genres, Jahr, Titel-Synonyme | Öffentlich, kein Key, CORS offen. |

**Synchro-Stufen** (ehrlich, denn keine Quelle liefert „deutsche Tonspur“ verlässlich als Datenfeld):
1. `bestätigt` – Joyn-Folgen mit Sender-Marke ProSieben MAXX (o. ä.): lief als deutsche Fassung im deutschen Free-TV; bzw. YouTube-Playlist mit „Deutsch“ im Titel auf dem offiziellen Sender-Kanal.
2. `laut Bericht` – Pluto TV: Anime2You berichtet „Sprache: Deutsch“ (Quelle + Datum steht an der Karte). Pluto weist die Tonspur nicht selbst aus.
3. `wahrscheinlich` – Joyn-Titel der Marke „aniverse TV“ u. ä.: deutscher Katalog, aber kein Beleg → standardmäßig ausgeblendet.

OmU-Titel (z. B. Fruits Basket auf Pluto/Joyn) sind ausgeschlossen. Ausgeschlossene Kandidaten + Grund: `site/data/excluded.json`.

### Bewusst nicht enthalten
* **Crunchyroll**: Gratis-Tier in Deutschland seit 31.12.2025 eingestellt (nur noch Abo), außerdem keine öffentliche API.
* **ADN**: Der öffentliche Katalog weist `vde` (deutsche Synchro) pro Titel aus, aber geprüft: **keine** gratis Folgen mit deutscher Synchro (nur Promo-Videos in OmU) → ADN ist Bezahl-Abo.
* **Netflix / Prime / Disney+ / RTL+ / TMDB-Watch-Provider**: Abo-Dienste (TMDB bräuchte außerdem einen Key und liefert keine Synchro-Info).
* **Inoffizielle Streaming-Seiten**: nie.

## Grenzen
* Der legale Gratis-Katalog mit deutscher Synchro ist **klein** (derzeit ~21 Titel) und wechselt mit den Lizenzen (Joyn/Pluto tauschen laufend aus). Beliebte Titel wie Demon Slayer, Spy x Family, Jujutsu Kaisen, Naruto Shippuden sind aktuell nirgends offiziell gratis auf Deutsch – die Suche sagt das ehrlich.
* Die Pluto-TV-Liste ist handkuratiert (Pluto hat keine öffentliche Anime-Liste/API); neue Titel müssen in `scripts/sources.json` ergänzt werden. Joyn-Hub wird automatisch gelesen (+ `extraSlugs`).
* Joyn: „gratis“ heißt gratis mit Werbung; einzelne Folgen können Joyn+ erfordern; Verfügbarkeit gilt für Deutschland.
* YouTube-RSS liefert nur die 15 neuesten Videos pro Playlist; der eingebettete Player zeigt die komplette Playlist. Mit optionalem `YOUTUBE_API_KEY` (nicht implementiert) ließe sich die volle Liste laden.
* Pluto TV und Joyn-Seiten erlauben kein Einbetten → dort Direktlink zur Serie bzw. Folge.
* Joyn-Seitendaten und Pluto-HTML sind keine dokumentierte API – wenn Joyn sein Seitenformat ändert, meldet `build-data` Kandidaten als ausgeschlossen statt falsche Daten anzuzeigen.

## Hosting (GitHub Pages, `fortnitefreak38.github.io`)
Machbar, weil alles statisch ist und AniList im Browser (CORS) angefragt wird. **Kein API-Key nötig.**
1. Neues Repo (z. B. `anime-finder`) mit diesem Ordner pushen, Pages-Quelle „GitHub Actions“ wählen.
2. `.github/workflows/pages.yml` baut den Katalog täglich neu (Joyn/Pluto/YouTube ändern sich) und deployt `site/`.
   → Seite unter `https://fortnitefreak38.github.io/anime-finder/` (alle Pfade sind relativ).
Alternative: jeder statische Host (Netlify, Cloudflare Pages) oder `node server.mjs` auf einem VPS.
