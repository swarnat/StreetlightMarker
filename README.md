# StreetLight Mapper

Mobile Web-App (PWA) zur Inventarisierung von Straßenlaternen per GPS – für den Beifahrer während der Fahrt oder zu Fuß. Ein Tastendruck erfasst eine Laterne links oder rechts der Fahrtrichtung. Alle Daten bleiben auf dem Gerät (LocalStorage); Sicherung und Wiederherstellung erfolgen über GeoJSON. Kein Backend, keine Konten, keine Telemetrie.

Grundlage: [`SPECIFICATION.md`](SPECIFICATION.md).

---

## Schnellstart

Voraussetzung: Node.js ≥ 20.19 (nur für Entwicklung und Build).

```bash
npm ci                 # Abhängigkeiten exakt nach package-lock.json
npm run dev            # Entwicklungsserver (http://localhost:5173, GPS funktioniert auf localhost)
npm test               # Unit-Tests (Vitest)
npm run build          # Produktionsbuild nach dist/
npm run preview        # Build lokal ausliefern (http://localhost:4173)
npm run test:e2e       # Build + Browser-Integrationstests (Playwright)
```

Einmalig für die E2E-Tests: `npx playwright install chromium`.
WebKit zusätzlich (benötigt Systembibliotheken, ggf. `sudo`): `npx playwright install --with-deps webkit`, dann `PW_WEBKIT=1 npm run test:e2e`.

Icons neu erzeugen (optional, ohne Zusatzabhängigkeiten): `npm run icons`.

## Deployment

`dist/` ist ein rein statischer Build inklusive lokal gebündeltem Leaflet – kein Node.js und kein CDN zur Laufzeit.

1. `npm ci && npm run build`
2. Inhalt von `dist/` auf einen **HTTPS**-Webserver kopieren. Unterverzeichnisse funktionieren (alle Pfade sind relativ, `base: './'`).
3. Empfohlene Header:
   - `service-worker.js` und `index.html`: `Cache-Control: no-cache` (damit Updates erkannt werden).
   - `assets/*` (Dateinamen mit Hash): lange Cache-Dauer möglich.
   - `manifest.webmanifest` mit MIME `application/manifest+json`.

### Release per Git-Tag

Ein Tag im Format `vX.Y.Z` startet `.github/workflows/release.yml`: `npm ci`, Unit-Tests, Build, dann wird der Inhalt von `dist/` als `streetlight-mapper-vX.Y.Z.zip` an ein automatisch erstelltes GitHub-Release gehängt (Release Notes aus den Commits generiert). Das ZIP enthält die Dateien direkt im Wurzelverzeichnis – einfach im Ziel-Webverzeichnis entpacken.

```bash
make release VERSION=1.2.3
```

Das Target prüft (sauberer Working Tree, auf `master`, synchron mit `origin`, Tag noch nicht vorhanden), führt die Unit-Tests aus, setzt die Version in `package.json`, committet, legt den Tag `v1.2.3` an und pusht Commit und Tag. Manuell geht es auch mit `git tag v1.2.3 && git push origin v1.2.3`.

Der Service Worker precacht beim Build die **tatsächlich erzeugten** Dateien: Ein Vite-Plugin (`vite.config.js`) schreibt die Dateiliste und einen Inhalts-Hash in `dist/service-worker.js`. Ein neuer Build ergibt eine neue Cache-Version; alte App-Shell-Caches werden beim Aktivieren entfernt. Inventardaten im LocalStorage werden von Updates nie angefasst.

GPS erfordert einen sicheren Kontext: HTTPS oder `localhost`. Im LAN über `http://192.168…` funktioniert GPS auf dem iPhone **nicht**.

## Bedienung auf dem iPhone

1. Seite in **Safari** öffnen (HTTPS).
2. Optional installieren: Teilen-Symbol → „Zum Home-Bildschirm“. Die App startet dann im Vollbild und nach dem ersten Aufruf auch offline.
3. **„GPS starten“** tippen und die Standortfreigabe erlauben. Wurde sie verweigert: iOS-Einstellungen → Datenschutz → Ortungsdienste → Safari-Websites (bzw. die Web-App) → „Beim Verwenden“ und „Genauer Standort“ aktivieren.
4. Losfahren. Sobald Genauigkeit und Fahrtrichtung ausreichen, werden die Erfassungsbuttons aktiv. Sind sie gesperrt, steht der Grund direkt darunter (z. B. „GPS zu ungenau“, „Keine zuverlässige Fahrtrichtung“, „GPS-Position veraltet“).
5. Auf Höhe einer Laterne **← LINKS** oder **RECHTS →** tippen. Kurze Rückmeldung:
   - grün „Neue Laterne“,
   - grün „Bestehender Laterne zugeordnet“ mit *Rückgängig* / *Trotzdem neu*,
   - gelb „Zur Prüfung gespeichert“ (offene Erfassung, siehe Deduplizierung).
6. Unten: **Rückgängig** (letzte Aktionen, auch Merge/Typänderung/Löschen), **Prüfen** (offene Erfassungen, Duplikatsuche), **Statistik** (inkl. Kartenfilter), **Export** (Punkt = ungesicherte Änderungen).
7. Marker antippen → Details: Typ ändern, Notiz, Position verschieben (Bearbeitungsmodus: Marker ziehen → Speichern/Abbrechen), Löschen.

Kopfzeile: GPS-Status (Tippen = Start/Stopp), Genauigkeit, Richtung mit Quelle (**GPS** = nativ, **abgeleitet** = aus Positionen berechnet, **gehalten** = letzte Richtung, max. 10 s), Geschwindigkeit, Anzahl eindeutiger Laternen und offener Erfassungen.

Karte: folgt der Position (Zoom bleibt erhalten). Verschieben der Karte beendet das Folgen; **◎** zentriert wieder. Norden ist immer oben.

**Bildschirm aktiv halten** (Wake Lock) lässt sich in den Einstellungen einschalten, sofern das Gerät es unterstützt. iOS liefert **keine** GPS-Positionen im Hintergrund oder bei gesperrtem Bildschirm – die App verspricht das nicht.

Der Fahrer bedient die App nicht während der Fahrt.

## Einstellungen

| Einstellung | Standard | Bereich | Wirkung |
|---|---|---|---|
| Abstand links | 7 m | 0–50 m | seitlicher Versatz für LINKS (Richtung = Fahrtrichtung + 270°) |
| Abstand rechts | 3 m | 0–50 m | seitlicher Versatz für RECHTS (Fahrtrichtung + 90°) |
| Längskorrektur | 0 m | −50…+50 m | zuerst entlang der Fahrtrichtung; negativ = zurück (gleicht Reaktionszeit aus) |
| Zeitliche Extrapolation | aus | – | max. 1 s, nur mit verlässlicher Geschwindigkeit und nicht gehaltener Richtung; Originaldaten bleiben gespeichert |
| Max. GPS-Ungenauigkeit | 15 m | 1–100 m | darüber Erfassung gesperrt |
| Max. Positionsalter | 3 s | 0,5–60 s | darüber Erfassung gesperrt (auch zwischen GPS-Ereignissen per Timer geprüft) |
| Max. Alter gehaltene Richtung | 10 s | 0–60 s | danach keine Richtung → gesperrt |
| Nahbereich | 3 m | 0–30 m | automatische Zuordnung möglich |
| Prüfbereich | 8 m | 0–30 m, ≥ Nahbereich | Kandidaten werden zur Prüfung vorgelegt |

Alle Werte sind Startwerte und sollten nach einer Testfahrt kalibriert werden (z. B. Abstände an typische Straßenbreite anpassen, Längskorrektur an Reaktionszeit × Geschwindigkeit).

### Laternentypen

Typisierung ist anfangs **an** (Abweichung von der Spezifikation, auf Wunsch: 2 Typen → 4 Buttons); vorkonfiguriert sind „Normale Straßenlaterne“ (gelb, Glühbirne) und „Laterne mit Weihnachtsstern“ (rot, Stern). In den Einstellungen: Typisierung aktivieren, Standardtyp wählen, Typen anlegen, umbenennen, sortieren, färben, Symbol aus lokaler Liste wählen, deaktivieren (= archivieren). IDs sind unveränderlich. Benutzte Typen (auch nur in historischen Messungen) können nicht gelöscht, nur archiviert werden.

Buttons: ohne Typisierung 2 Buttons; ein aktiver Typ → 2 beschriftete Buttons; zwei Typen → 2×2-Raster; mehr → Typauswahl + 2 Richtungsbuttons. Beim Deaktivieren der Typisierung bleibt die Konfiguration erhalten und neue Erfassungen sind typfrei; vorhandene Typinformationen bleiben unverändert.

Der Weihnachtsstern ist eine zeitlich veränderliche Klassifizierung derselben physischen Laterne – nie ein zweites Objekt.

## Deduplizierung

Ein Tastendruck erzeugt eine **Messung**. Verglichen wird die berechnete Laternenposition mit **allen** Laternen (unabhängig von Kartenfilter, Typ, Seite und Fahrtrichtung) – daher wird dieselbe Laterne auch bei Gegenfahrt von der anderen Straßenseite wiedererkannt.

- Kein Kandidat im Prüfbereich → neue Laterne.
- Genau ein Kandidat, im Nahbereich, kein weiterer Kandidat im Prüfbereich, Genauigkeit ≤ 5 m (neue und mindestens eine bisherige Messung), kein Typkonflikt → **automatische Zuordnung** (mit *Rückgängig* / *Trotzdem neu*).
- Sonst (Kandidat nur im Prüfbereich, mehrere Kandidaten, unzureichende Genauigkeit, Typkonflikt, andere offene Erfassung in der Nähe) → **offene Erfassung**: wird dauerhaft gespeichert, auf der Karte als gelbe Raute mit „?“ und im Zähler angezeigt. Erfassen geht ohne Unterbrechung weiter.
- Unter **Prüfen → Offene Erfassungen**: einer Laterne zuordnen (bei Typkonflikt: bisherigen Typ behalten oder neuen übernehmen), neue Laterne anlegen oder verwerfen. Kandidaten werden beim Öffnen gegen den aktuellen Bestand neu berechnet. „Neue Laterne“ trotz Nähe speichert das konkrete Paar als *verschieden* – das gilt nur für die nachträgliche Duplikatsuche, nicht für künftige Messungen.
- Typregeln: gleicher Typ → zuordnen; Messung ohne Typ überschreibt nichts; Laterne ohne Typ übernimmt den Typ; unterschiedliche Typen → Nutzer entscheidet. Historische Messungen bleiben unverändert.
- Position: zugeordnete Messungen bleiben erhalten; die Position ergibt sich als gewichtetes Mittel (Gewicht `1 / max(Genauigkeit, 3)²`, in lokalen metrischen Koordinaten). Würde sich eine Laterne dadurch um mehr als 3 m verschieben, wird sie **nicht** verschoben, sondern mit „!“ markiert (Detailansicht: „Schätzung übernehmen“). Manuell positionierte Laternen werden nie automatisch verschoben.
- **Prüfen → Duplikate suchen**: alle Paare im Prüfbereich (ohne als verschieden markierte), mit Abstand, Typ, Messanzahl, Genauigkeit. Pro Paar: *Verschieden* oder *Zusammenführen* (ID, Typ, Position wählbar; Messungen und Notizen werden vereinigt; rückgängig machbar). Keine transitive Zusammenführung.
- Schutz gegen Doppeltap: 300 ms Sperre je Button, eindeutige Mess-IDs, synchroner Commit.

## Sicherung und Wiederherstellung

**LocalStorage ist kein Backup** – iOS kann Website-Daten löschen (z. B. bei Speichermangel oder längerer Nichtnutzung), ebenso der Nutzer. Regelmäßig exportieren!

- **Export → Vollständige Sicherung**: GeoJSON-FeatureCollection (RFC 7946, `[Längengrad, Breitengrad]`, ein Point-Feature pro Laterne, `Feature.id` = stabile ID, alle Messungen in `properties.measurements`) plus Fremdmitglied `streetlight_mapper` mit Schema-Version, Einstellungen, verschiedenen Paaren und offenen Erfassungen. Offene Erfassungen sind **keine** Features.
- **Gefilterter Export**: nur gewählte Typen (inkl. „Ohne Typ“); gilt nicht als vollständige Sicherung.
- Dateiname `streetlights_YYYY-MM-DD_HHmmss.geojson` (Ortszeit des Geräts), MIME `application/geo+json`. Auf dem iPhone öffnet sich das Teilen-Menü („In Dateien sichern“, AirDrop, Mail …), sonst ein Download. Ein gestarteter Download oder abgeschlossenes Teilen beweist nicht, dass die Datei dauerhaft gespeichert wurde – bitte prüfen. Abbrechen des Teilens wird nicht als Sicherung gewertet.
- „Ungesicherte Änderungen“ wird anhand der Revision der letzten vollständigen Sicherung angezeigt.
- **Wiederherstellen**: Einstellungen → „Sicherung wiederherstellen“ → Datei wählen → Vorschau (Anzahl Laternen/Messungen/offen) → optional vorher aktuellen Bestand exportieren → ausdrücklich „Bestand ersetzen“ bestätigen. App-eigene Sicherungen werden verlustfrei wiederhergestellt. Generische Point-FeatureCollections werden ebenfalls akzeptiert (ersetzen nur die Laternen; unbekannte Typen werden **nicht** erfunden, sondern typfrei übernommen).
- Beschädigte gespeicherte Daten werden nie überschrieben: Die App zeigt den Fehler und bietet Rohdatenexport, Wiederherstellung aus Sicherung oder – nach Bestätigung – Neubeginn.
- Speicher voll (`QuotaExceededError`): Die Änderung wird nicht übernommen, nichts wird gelöscht, Export wird angeboten. Ab ca. 3,5 MB warnt die App.
- Mehrere Tabs: Änderungen aus einem anderen Tab werden erkannt; die App blockiert dann Schreibzugriffe und fordert zum Neuladen auf (keine tabübergreifende Transaktionsgarantie).

## Datenschutz

Keine Übertragung von GPS- oder Inventardaten. Dateien werden nur lokal erzeugt bzw. gelesen. Kartenkacheln kommen von OpenStreetMap; der Kartenanbieter sieht dabei IP-Adresse und betrachteten Kartenausschnitt. Es werden keine Kacheln vorab geladen oder in eigenen Caches gespeichert (OSM-Nutzungsbedingungen, normales HTTP-Caching). Ohne Kacheln zeigt die App eine neutrale Fläche mit Markern und Hinweis – Erfassen funktioniert weiter.

Kartenanbieter austauschen: `MAP_PROVIDER` in `src/config/defaults.js` (URL, Attribution, Zoomstufen).

## Architektur

```text
index.html                    App-Shell (Grid-Layout, 100dvh + Safe Areas)
vite.config.js                Build, relativer Base-Pfad, Precache-Manifest-Plugin
public/manifest.webmanifest   PWA-Manifest      public/service-worker.js   App-Shell-Cache
public/icons/                 192/512/maskable/Apple-Touch/SVG
src/
  app.js                      Einstieg: verdrahtet Adapter, Anwendungsschicht und UI
  application.js              Anwendungsschicht – alle Aktionen (Erfassen, Prüfen, Undo, Bearbeiten,
                              Merge, Einstellungen, Import/Export); DOM-frei, testbar
  config/defaults.js          Konstanten, Standardwerte, Kartenanbieter, Icon-Whitelist
  domain/                     reine Funktionen ohne DOM/Storage/GPS
    geometry.js               Zielpunkt, Haversine, Peilung, Normalisierung, lokale Meter
    heading.js                Fix-Validierung, Ringpuffer, Richtungsschätzung, zirkuläre Glättung
    measurements.js           Erfassungsbereitschaft, unveränderliche Mess-Snapshots
    deduplication.js          Kandidaten, Entscheidung, Paarsuche (Breitengrad-Sweep)
    streetlights.js           Laternen, Positionsschätzung, Merge, Store-Operationen
    types.js                  Datenvertrag (JSDoc), Typlogik, Button-Layout
    settings.js               Validierung der Einstellungen
  infrastructure/             Browser-Adapter
    storage.js                Repository: ein Schlüssel, ein setItem, Migration, Konflikte, Quota
    geojson.js                Export/Import, Share/Download
    gps.js                    Geolocation-Adapter + Simulationsadapter (injizierbar)
    wake-lock.js              optionale Screen Wake Lock
  ui/                         map, capture, editor, review, settings, statistics, data (Export/Import),
                              sheet (Bottom Sheet), dom (sichere DOM-Helfer), icons (SVG aus Whitelist)
  styles/app.css
tests/unit/ tests/e2e/ tests/fixtures/
```

Regeln: Die UI ruft ausschließlich Aktionen der Anwendungsschicht auf; nur `storage.js` schreibt in den LocalStorage. Jede Änderung wird als neuer Gesamtzustand mit **einem** `setItem` unter `streetlight-mapper.state.v1` geschrieben; erst danach werden Zustand und Marker übernommen. Benutzereingaben werden nur als Text gerendert. Ein späterer Wechsel zu IndexedDB betrifft nur das Repository.

GPS-Simulation (Tests/Demo): Wird vor dem Laden `window.__SLM_SIMULATE_GPS__ = true` gesetzt, nutzt die App den Simulationsadapter und stellt `window.__slm.gps.push({latitude, longitude, accuracy, heading, speed, timestamp})` bereit.

## Tests

- **Unit (Vitest, 108 Tests)**: Geometrie (N/S/O/W, Seiten, Abstände, Längskorrektur, 0 m, Normalisierung, Symmetrie), Richtung (0° gültig, null/NaN ungültig, 359/1°, Wende, Stillstand, Sprünge, veraltete Daten, Ringpuffer), Deduplizierung (erneute Erfassung, Gegenfahrt, Typkonflikt, gegenüberliegende Laternen, mehrere Kandidaten, schlechte Genauigkeit, Grenzen 3/8 m, erzwungene Neuanlage, distinctPairs, keine Transitivität), Messungen/Mittelung, Storage (Laden, Migration, Reload, kaputtes JSON, Quota, veraltete Revision, Undo nach Merge und Typänderung, offene Erfassungen), GeoJSON (Reihenfolge, Validität, IDs, Filter, null-Typen, Roundtrip, keine offenen Messungen, ungültige Dateien), Typkonfiguration, GPS-Adapter, Wake Lock.
- **Browser (Playwright, 18 Szenarien × 2 iPhone-Viewports)**: Layout auf vier Viewports (keine verdeckten Buttons, kein horizontales Scrollen, Mindestgrößen), 2/4/Typauswahl-Layouts, simulierte Fahrt mit Richtungswechsel und abgeleiteter Richtung, Erfassung + Reload + Undo + Markerbearbeitung (Typ, Notiz, Drag, Löschen), Duplikatwarnung mit weiterer Erfassung und Auflösung, Gegenfahrt, veraltetes GPS, Storage-Fehler ohne Zähler-/Markeränderung, Export/Leeren/Import, ungültiger Import, beschädigte Daten, verweigerte Berechtigung, echter Geolocation-Adapter, fehlende Kacheln, Offline-Start der App-Shell.

Standardmäßig laufen die Browsertests in Chromium mit iPhone-Viewport/Touch-Emulation. WebKit ist vorbereitet (`PW_WEBKIT=1`), benötigt aber Systembibliotheken.

### Manuelle Abnahme auf echtem iPhone (nicht automatisierbar)

Playwright (auch WebKit) ersetzt diese Prüfung nicht. Checkliste:

- [ ] Safari und Home-Screen-PWA: Start, Standortfreigabe (erlauben/verweigern), Safe Areas (Notch, Home-Indikator)
- [ ] Kartenfolgen, Recenter, Zoom bleibt beim Folgen
- [ ] Teilen-Menü/„In Dateien sichern“ beim Export, Abbruch des Teilens
- [ ] Wake Lock während der Fahrt
- [ ] Offline-Neustart der installierten App (Flugmodus) – GPS liefert weiter Positionen, Karte neutral
- [ ] Wiederherstellung aus einer exportierten Datei
- [ ] Echte Testfahrt in **beiden** Richtungen derselben Straße; danach Abstände/Längskorrektur kalibrieren und Duplikate prüfen

## Bekannte Grenzen und Abweichungen

- Positionen sind **Schätzungen** (Reaktionszeit, GPS-Latenz, Straßenbreite, Empfang) – keine Vermessung. GPS-Accuracy ist nicht die Abweichung der Laternenposition.
- Rein räumliche Deduplizierung kann Identität nicht garantieren; daher Prüfzustand und manuelle Ausnahmen.
- iOS: kein GPS im Hintergrund/bei gesperrtem Display; `navigator.vibrate` wird von iOS nicht unterstützt (haptische Rückmeldung entfällt dort, optische bleibt); Wake Lock erst ab iOS 16.4 / je nach Modus.
- LocalStorage ist auf ca. 5 MB begrenzt (Warnung ab ca. 3,5 MB). Sehr große Bestände → regelmäßig exportieren.
- Mehrtab-Bearbeitung wird nicht unterstützt (Erkennung + Aufforderung zum Neuladen).
- Undo-Historie (20 Schritte) liegt nur im Arbeitsspeicher; Einstellungsänderungen sind nicht Teil des Undo (sie sind direkt editierbar).
- Offline-Karten sind nicht Teil des MVP.

Implementierungsentscheidungen, die über die Spezifikation hinausgehen oder sie präzisieren:

- Zusätzliche Module: `src/application.js` (zentrale Anwendungsaktionen), `domain/settings.js`, `ui/data.js`, `ui/sheet.js`, `ui/dom.js`, `ui/icons.js`.
- Der Datenvertrag wurde **nicht** erweitert. Die Markierung „Position prüfen“ wird bei Bedarf aus den Messungen berechnet statt gespeichert.
- „Archivieren“ eines Typs = Deaktivieren (`enabled: false`); Löschen nur für vollständig unbenutzte Typen. Wird der Standardtyp archiviert, wird automatisch der nächste aktive Typ Standard.
- Bekannte Geschwindigkeit < 1,5 m/s gilt als Stillstand: keine neue Richtung (auch keine abgeleitete), die letzte Richtung wird max. 10 s gehalten. Abgeleitete Peilung benötigt ≥ 1 s und ≥ max(5 m, mittlere Genauigkeit beider Punkte); Sprünge > 70 m/s werden verworfen (nach drei aufeinanderfolgenden wird der Puffer neu gestartet). Richtungsänderung > 60° setzt die Glättung (Fenster 3 s) zurück.
- Liegt eine andere offene Erfassung im Prüfbereich, wird auch eine Messung ohne Laternenkandidaten zur Prüfung vorgelegt (vermeidet doppelte Neuanlagen).
- Eine Laterne ohne Messungen mit ≤ 5 m Genauigkeit (z. B. aus generischem Import) wird nie automatisch zugeordnet.
- Import ersetzt den Bestand (kein zusammenführender Import – optional laut Spezifikation). Generischer Import behält die Einstellungen.
- Dateiname des Exports in Ortszeit; alle Zeitstempel in den Daten in UTC (ISO 8601).
- Der Service Worker cached nur Same-Origin-Assets (Navigation: Netzwerk zuerst mit 4 s Timeout, sonst gecachte Shell; Assets: Cache zuerst).
