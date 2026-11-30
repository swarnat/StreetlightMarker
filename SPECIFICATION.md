# StreetLight Mapper – Implementierungsspezifikation

## 1. Auftrag an das Coding Harness

Implementiere eine vollständig funktionsfähige, mobile Webanwendung zur Inventarisierung von Straßenlaternen. Diese Spezifikation ist die verbindliche Grundlage. Implementiere alle MVP-Anforderungen einschließlich Tests und Dokumentation; liefere keine bloßen Mockups oder Platzhalter. Dokumentiere Abweichungen und technische Einschränkungen. Halte die Architektur schlank und modular. Die Anwendung benötigt kein Backend.

## 2. Ziele und Rahmenbedingungen

- Primäre Zielplattform: iPhone, Safari und installierte Progressive Web App (PWA), Hochformat.
- Erfassung von Straßenlaternen durch einen Beifahrer während der Fahrt oder zu Fuß.
- Eine Karte zeigt die aktuelle Position, Bewegungsrichtung und alle erfassten Laternen in Echtzeit, soweit das Betriebssystem GPS-Messungen liefert.
- Ein Tastendruck erfasst eine Laterne links oder rechts der Bewegungsrichtung.
- Optional konfigurierbare Typen, insbesondere normale Laternen und Laternen mit Weihnachtsstern.
- Vermeidung doppelter geografischer Objekte auch bei wiederholter Befahrung in Gegenrichtung.
- Sämtliche Inventardaten und Einstellungen verbleiben im LocalStorage; kein Upload an einen Server.
- Export und Wiederherstellung über GeoJSON; keine Benutzerkonten, keine Datenbank, kein API-Backend.
- Keine Bedienung durch den Fahrer während der Fahrt.

## 3. Technologiestack

HTML5, CSS3, modernes Vanilla JavaScript mit ES Modules, Leaflet als Kartenrenderer, OpenStreetMap als initiale Kartenquelle, Geolocation API, LocalStorage, Web App Manifest und Service Worker. Nutze npm für reproduzierbare Abhängigkeiten und Vite als schlankes Entwicklungs- und Build-Werkzeug; Node.js dient ausschließlich Entwicklung und Build. Nutze Vitest für Unit-Tests und Playwright für Browser-Integrationstests. Produktionsartefakte müssen ohne Node.js auf einem statischen HTTPS-Webserver lauffähig sein. Bundle Leaflet lokal; keine CDN-Abhängigkeiten. Keine UI-Frameworks, keine kommerziellen Karten-API-Schlüssel. Kartenprovider über Konfiguration austauschbar halten; Attribution immer sichtbar.

## 4. Benutzeroberfläche

### 4.1 Hauptansicht

- Vollbildorientiertes Layout ohne vertikales Scrollen der Hauptansicht; CSS `100dvh` mit Fallback und `env(safe-area-inset-*)` berücksichtigen.
- Kopfzeile: GPS-Status, Genauigkeit, optional Geschwindigkeit und Richtung, Anzahl eindeutiger Laternen, Einstellungen.
- Oben flexible Karte, darunter fest sichtbare Erfassungsschaltflächen.
- Unten kompakte Aktionen: Rückgängig, Export, ggf. Statistik/Filter.
- Große kontrastreiche Touch-Ziele (Erfassungsbuttons mindestens 80 CSS-px hoch, übrige mindestens 44 CSS-px). Keine ausschließlich farbliche Unterscheidung; Texte und Symbole nutzen.
- In kleinem Viewport Bedienelemente kompakt halten, Karte nicht verdrängen; Einstellungen als separate scrollbare Ansicht oder Bottom Sheet.
- Keine Bestätigungsdialoge bei einer gewöhnlichen erfolgreichen Erfassung. Kurze optische Rückmeldung; optionale haptische Rückmeldung nur bei unterstützter API.
- GPS-Fehler, fehlende Richtung, Speicherfehler und Duplikatwarnungen deutlich anzeigen.

### 4.2 Erfassungsmodi

Typisierung deaktiviert:

```text
┌─────────────────────────────┐
│ GPS ±4 m        12 Laternen │
│                             │
│          LIVE-KARTE         │
│                             │
├──────────────┬──────────────┤
│    ← LINKS   │   RECHTS →   │
├──────────────┴──────────────┤
│ Rückgängig          Export  │
└─────────────────────────────┘
```

Typisierung mit zwei aktiven Typen:

```text
┌─────────────────────────────┐
│          LIVE-KARTE         │
├──────────────┬──────────────┤
│ ← Normal     │ Normal →     │
├──────────────┼──────────────┤
│ ← Stern      │ Stern →      │
├──────────────┴──────────────┤
│ Rückgängig          Export  │
└─────────────────────────────┘
```

Bei einem aktiven Typ zwei direkt beschriftete Richtungsbuttons; bei mehr als zwei aktiven Typen eine kompakte Typauswahl plus zwei Richtungsbuttons. Der Standardtyp initialisiert die Auswahl. Bei deaktivierter Typisierung wird eine neue Laterne ohne Typ erfasst; bestehende Typinformationen bleiben erhalten. Bei aktivierter Typisierung muss mindestens ein aktiver Typ vorhanden sein.

## 5. Karte

- Leaflet-Karte mit OSM-Hintergrund und sichtbarer Attribution.
- GPS-Position als blauer Marker mit Richtungspfeil (nur bei gültiger Richtung) und Genauigkeitskreis.
- Laternen als Marker mit konfiguriertem Symbol und Farbe; typfreie Laternen neutral darstellen.
- Zuletzt erfasste bzw. zugeordnete Laterne hervorheben.
- Automatisches Folgen der GPS-Position initial aktiv. Manuelle Karteninteraktion deaktiviert Follow-Modus; Recenter-Button reaktiviert ihn. Zoom beim Folgen erhalten.
- Standardmäßig Norden oben. Kartenrotation nicht Teil des MVP.
- Optional zuschaltbarer kurzer Fahrtverlauf nur im Arbeitsspeicher; keine dauerhafte Speicherung kompletter GPS-Tracks.
- Filter nach Laternentyp beeinflussen nur die Darstellung und explizit gefilterte Exporte, niemals die Duplikatprüfung.
- Marker durch stabile IDs aktualisieren, nicht bei jedem GPS-Update neu erzeugen. Karten- und Tile-Fehler dürfen die Erfassung nicht verhindern.

## 6. GPS und Bewegungsrichtung

### 6.1 GPS-Tracking

Starte `navigator.geolocation.watchPosition` nach expliziter Benutzeraktion, mit `enableHighAccuracy: true`, `maximumAge: 0`, `timeout: 10000`. Stelle Start/Stop bereit; vermeide mehrere parallele Watcher. Behandle fehlende Berechtigung, Timeout und Positionsunverfügbarkeit getrennt. GPS erfordert HTTPS (localhost für Entwicklung).

Verarbeite Latitude, Longitude, Accuracy, Heading, Speed und Messzeitstempel. Validierung: endliche Werte, gültige Koordinaten, positive bzw. nichtnegative Genauigkeit, plausible Zeitstempel. Heading 0 ist gültig; null/NaN ist ungültig. Speed ist m/s oder null. Zeige den GPS-Status unabhängig von Kartenverfügbarkeit. Halte einen kurzen Ringpuffer (z. B. letzte 15 Sekunden, maximal 60 Messungen) im RAM.

### 6.2 Bewegungsrichtung

Priorität:

1. Native GPS-Richtung, wenn gültig und Bewegung plausibel ist (initial mindestens 1.5 m/s, sofern Speed verfügbar; andernfalls Bewegung aus Positionsdaten belegen).
2. Initialpeilung zwischen geeigneten GPS-Messpunkten mit ausreichender zeitlicher und räumlicher Trennung; nutze z. B. mindestens 5 m und eine zur Messgenauigkeit passende Distanz. Verwirf unplausible Sprünge.
3. Letzte verlässliche Richtung für maximal 10 Sekunden beibehalten, insbesondere bei kurzem Stillstand. Kennzeichne sie als gehaltene Richtung.
4. Ohne zuverlässige Richtung beide Erfassungsseiten deaktivieren.

Glätte Winkel zirkulär mittels Sinus/Cosinus, nicht über arithmetischen Winkelmittelwert. Erkenne deutliche Richtungswechsel, damit keine alte Fahrtrichtung fortgeschrieben wird. Nutze keine Geräteorientierung als Ersatz für die Bewegungsrichtung. Alle Winkel beziehen sich auf geografisch Nord, im Uhrzeigersinn, normalisiert auf [0,360).

### 6.3 Erfassungsqualität

Standardwerte: maximale GPS-Ungenauigkeit 15 m, maximales Alter der Position 3 s, maximales Alter einer gehaltenen Richtung 10 s. Bei Überschreitung Buttons sperren und Grund anzeigen. Prüfe Bedingungen nochmals unmittelbar beim Tastendruck. Aktualisiere den Zustand auch zwischen GPS-Ereignissen mittels Timer, damit alte Messungen nicht gültig bleiben. Ein Tastendruck erzeugt einen unveränderlichen Snapshot einschließlich Zeitstempel, Position, Richtung, Geschwindigkeit und verwendeter Einstellungen.

## 7. Geografische Positionsberechnung

Die erfasste Position ist eine Schätzung, keine vermessungstechnische Messung. Rechne in WGS84-Koordinaten mit sphärischer Zielpunktberechnung (Erdradius 6371000 m); für diese kurzen Distanzen ausreichend.

- Links: `(heading + 270) % 360`.
- Rechts: `(heading + 90) % 360`.
- Optional zuerst Längskorrektur entlang der Fahrtrichtung anwenden (negativer Wert entgegen Fahrtrichtung), anschließend seitlichen Versatz.
- Default links 7 m, rechts 3 m, Längskorrektur 0 m. Alle Werte konfigurierbar.
- Distanz zwischen Punkten mit Haversine; Argumente numerisch begrenzen, Längengrad auf [-180,180) normalisieren.

Zielpunktformeln (Winkel intern in Radiant):

```text
δ = distance / R
φ2 = asin(sin(φ1)*cos(δ) + cos(φ1)*sin(δ)*cos(θ))
λ2 = λ1 + atan2(sin(θ)*sin(δ)*cos(φ1), cos(δ)-sin(φ1)*sin(φ2))
```

Optional begrenzte zeitliche Extrapolation zum Zeitpunkt des Tastendrucks, standardmäßig deaktiviert. Wenn aktiviert: nur bei verlässlicher Geschwindigkeit und Richtung, maximal 1 s Extrapolation; ursprüngliche GPS-Daten und angewandte Korrektur behalten. Keine Scheingenauigkeit behaupten.

## 8. Datenmodell

Die folgenden TypeScript-Interfaces sind ein verbindlicher Datenvertrag; Implementierung in JavaScript mit JSDoc möglich.

```typescript
type Side = 'left' | 'right';
type Coordinate = { latitude: number; longitude: number };
interface LampType {
  id: string;
  name: string;
  color: string;
  icon: string;
  enabled: boolean;
  sortOrder: number;
}
interface Measurement {
  id: string;
  capturedAt: string; // UTC ISO-8601
  position: Coordinate; // berechnete Laternenposition
  side: Side;
  observedTypeId: string | null;
  source: Coordinate & {
    accuracy: number;
    timestamp: number; // Unix ms
    heading: number;
    headingSource: 'native' | 'derived' | 'held';
    speed: number | null;
  };
  offsetMeters: number;
  longitudinalOffsetMeters: number;
  extrapolationMeters: number;
}
interface StreetLight {
  id: string;
  position: Coordinate;
  typeId: string | null;
  typeUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  measurements: Measurement[];
  manuallyAdjusted: boolean;
  note: string;
}
interface Settings {
  offsetLeftMeters: number;
  offsetRightMeters: number;
  longitudinalOffsetMeters: number;
  maxAccuracyMeters: number;
  maxPositionAgeMs: number;
  maxHeldHeadingAgeMs: number;
  extrapolationEnabled: boolean;
  dedup: { nearMeters: number; reviewMeters: number };
  typeClassification: { enabled: boolean; defaultTypeId: string; types: LampType[] };
}
interface Store {
  schemaVersion: number;
  revision: number;
  lights: StreetLight[];
  settings: Settings;
  distinctPairs: [string, string][];
  pendingCaptures: Measurement[];
  lastFullExportRevision: number | null;
  lastFullExportAt: string | null;
}
```

IDs mit `crypto.randomUUID()` erzeugen. Stabile Objekt-ID unabhängig von Koordinaten und Typ. Alle Zeitangaben UTC. Ursprüngliche Messungen sind unveränderlich. Typänderungen ändern nicht die historischen Beobachtungen. Manuelle Koordinatenkorrekturen bleiben bei weiteren Messungen bestehen.

## 9. Konfigurierbare Laternentypen

Typisierung initial deaktiviert, folgende Typen jedoch vorkonfiguriert:

| ID | Name | Farbe | Symbol |
|---|---|---|---|
| standard | Normale Straßenlaterne | #EAB308 | lightbulb |
| christmas_star | Laterne mit Weihnachtsstern | #DC2626 | star |

Typen können ohne Codeänderungen angelegt, umbenannt, sortiert, eingefärbt und deaktiviert werden. IDs unveränderlich. Symbol aus lokaler, sicherer Icon-Auswahl; kein frei injiziertes HTML. Benutzereingaben als Text rendern. Standardtyp konfigurierbar und bei aktiver Typisierung gültig. Benutzte Typen archivieren statt löschen; Löschung erst nach expliziter Neuzuordnung aller Referenzen einschließlich historischer Messungen oder alternativ gar nicht zulassen. Typkonfiguration bleibt beim Deaktivieren vollständig erhalten.

Markerbearbeitung erlaubt Typänderung, Statistik zeigt Anzahl eindeutiger Laternen pro Typ einschließlich ohne Typ. Export kann nach Typ filtern. Weihnachtsstern ist eine zeitlich veränderliche Klassifizierung, keine zweite physische Laterne. Mehrfach-Tags sind nicht Bestandteil des MVP.

## 10. Deduplizierung – verbindliche Kernfunktion

### 10.1 Grundregeln

Ein Tastendruck erzeugt zunächst eine Messung, nicht zwingend eine neue Laterne. Suche über den gesamten Inventarbestand, unabhängig von Kartenfiltern, Typen und Erfassungsseite. Vergleiche berechnete Laternenpositionen, nicht Fahrzeugpositionen. Die ursprüngliche Richtung und Seite dürfen keine harten Ausschlusskriterien sein, weil die gleiche Laterne bei Gegenfahrt anders erfasst wird.

Standardwerte (konfigurierbar): Nahbereich 3 m, Prüfbereich 8 m. `0 <= nearMeters <= reviewMeters`, begrenze Eingaben auf sinnvolle Werte (z. B. maximal 30 m). Die Genauigkeit beeinflusst die Vertrauenswürdigkeit einer Zuordnung, darf aber den Suchradius nicht unbegrenzt vergrößern. Auch in 3 m Abstand können zwei reale Laternen existieren.

### 10.2 Entscheidung

1. Suche alle Kandidaten innerhalb des Prüfradius, sortiert nach Distanz.
2. Kein Kandidat: neue Laterne mit stabiler ID anlegen.
3. Genau ein Kandidat im Nahbereich, keine weiteren plausiblen Kandidaten, gute GPS-Qualität (initial Accuracy <= 5 m bei neuer und mindestens einer bisherigen Messung), kein Typkonflikt: Messung automatisch zuordnen. Rückgängig/Trotzdem neu anlegen anbieten.
4. Kandidat im Prüfbereich, mehrere plausible Kandidaten, unzureichende GPS-Qualität oder Typkonflikt: keine automatische Zusammenführung. Messung als offene Erfassung persistieren und nichtblockierende Warnung anzeigen.
5. Nutzer kann vorhandenes Objekt auswählen, Typkonflikt auflösen, trotzdem ein neues Objekt anlegen oder Messung verwerfen. Weitere Erfassungen müssen während offener Prüfungen möglich bleiben. Offene Messungen in Kartenansicht und Zähler kenntlich machen; gegen andere offene Messungen ebenfalls Kandidaten anzeigen, spätestens bei Auflösung erneut den aktuellen Bestand prüfen.
6. Bei bestätigter Neuanlage trotz Nähe das konkrete Objektpaar als verschieden speichern. Diese Ausnahme gilt nur für die nachträgliche Prüfung des konkreten Paars, nicht pauschal für zukünftige Messungen.

Verhindere technische Mehrfachverarbeitung derselben Aktion: eindeutige Measurement-ID, synchroner Commit und kurze Sperre gegen versehentlichen Doppeltap derselben Schaltfläche (initial 300 ms). Unterschiedliche Seiten/Typen nicht global blockieren.

### 10.3 Typkonflikte

- Gleicher Typ: zuordnen.
- Neue Messung ohne Typ: bestehenden Typ nicht überschreiben.
- Bestehendes Objekt ohne Typ, neue typisierte Messung: Typ bei bestätigter bzw. sicherer Zuordnung ergänzen.
- Unterschiedliche bekannte Typen: Nutzer entscheidet, ob bisheriger Typ erhalten oder neuer übernommen wird. Messung bleibt historisch erhalten; nie allein aufgrund des Typs eine weitere Laterne erstellen.

### 10.4 Positionsverbesserung

Zugeordnete Messungen bleiben erhalten. Für nicht manuell korrigierte Objekte kann eine gewichtete Positionsschätzung aus plausiblen Messungen berechnet werden. Verwende lokale metrische Koordinaten oder sphärische Vektoren und Gewicht `1 / max(accuracy, 3)^2`; keine unbeschränkte Dominanz einzelner Messungen. Automatische Verschiebung bei auffälligem Positionssprung (z. B. > 3 m pro Zuordnung) nicht anwenden, sondern zur manuellen Prüfung markieren. Keine Behauptung, dass GPS-Accuracy die tatsächliche Laternenabweichung angibt. Standardmäßig ist eine automatische Mittelwertbildung zulässig, solange diese Schutzbedingungen eingehalten werden. Manuell positionierte Objekte niemals automatisch verschieben.

### 10.5 Nachträgliche Deduplizierung

Separate Ansicht „Duplikate suchen“: Kandidatenpaare innerhalb Prüfradius mit Karte, Abstand, Typen, Messanzahl und GPS-Qualität. Bereits als unterschiedlich markierte Paare auslassen. Keine automatische transitive Cluster-Zusammenführung (A nahe B und B nahe C bedeutet nicht A = C). Nutzer entscheidet pro Paar. Bei Zusammenführung eine bestehende ID behalten, Messungen anhand IDs vereinigen, Typkonflikte und manuelle Position explizit auflösen, Notizen erhalten, Referenzen in distinctPairs konsistent aktualisieren. Zusammenführung ist rückgängig machbar. Eine einfache lineare Distanzprüfung ist für einzelne Erfassungen im MVP ausreichend; bei nachträglicher Paarprüfung Arbeit in kleine Abschnitte aufteilen oder räumlichen Index verwenden, falls die UI sonst blockiert.

## 11. LocalStorage und Transaktionen

Verwende einen versionierten JSON-Gesamtzustand unter `streetlight-mapper.state.v1`. Ein einzelner synchroner `setItem` pro Änderung verhindert inkonsistente Teilzustände zwischen mehreren Schlüsseln. Erst nach erfolgreichem Schreiben den In-Memory-Zustand und Marker übernehmen. Alle Mutationen laufen über eine zentrale Storage-/Repository-Schicht. Validierung und Schema-Migration beim Laden; bei kaputtem JSON Original nicht überschreiben, Fehler und Rohdatenexport/Wiederherstellung anbieten. Bei QuotaExceededError keine vorhandenen Daten löschen, sondern Fehler anzeigen und Export ermöglichen. Speicherbedarf anzeigen bzw. bei großen Beständen warnen. LocalStorage ist kein Backup und kann durch iOS oder Benutzer gelöscht werden.

Änderungen aus anderen Tabs per storage-Event erkennen, veraltete Revisionen nicht überschreiben; Mehrtab-Schreibzugriff nicht unterstützen und Nutzer bei Konflikt zum Neuladen auffordern. Keine Garantie atomarer tabübergreifender Transaktionen behaupten. Rückgängig-Stack für letzte Aktionen (z. B. 20) im RAM; mindestens die letzte erfolgreiche Inventaränderung inklusive Merge, Typänderung, Löschung und automatischer Zuordnung wiederherstellbar. Undo als neue persistierte Revision behandeln, keine Revision zurücksetzen. Undo-Historie muss nicht über Neustarts bestehen.

Alle Einstellungen validieren: Abstände >= 0 (z. B. bis 50 m), Längskorrektur -50 bis +50 m, positive Alters-/Genauigkeitsgrenzen, gültige Typreferenzen, gültige Deduplizierungsradien. Offene Erfassungen über Neustarts erhalten. Nur Inventar-/Konfigurationsänderungen erhöhen Revision; Exportmetadaten separat logisch behandeln. Ungesicherte Änderungen anhand letzter vollständig exportierter Revision anzeigen.

## 12. Bearbeitung und Verwaltung

Marker antippen: Detailansicht mit Position, Typ, Erfassungsdatum, Messanzahl, GPS-Qualität, Notiz. Position im expliziten Bearbeitungsmodus per Drag-and-drop verschieben und speichern/abbrechen. Typ ändern, Notiz bearbeiten, Laterne löschen (Bestätigung). Alle Änderungen persistieren und Deduplizierungskandidaten bei verschobenen Markern neu berechnen. Statistik zählt physische Objekte, nicht Messungen. Gesamtdaten löschen nur nach ausdrücklicher Bestätigung und Exportangebot.

## 13. GeoJSON-Export und Wiederherstellung

Export als RFC-7946-konforme FeatureCollection, pro eindeutiger Laterne genau ein Point-Feature, `coordinates: [longitude, latitude]`, kein eigenes CRS. Stabile ID als Feature.id. Beispiel:

```json
{
  "type": "FeatureCollection",
  "features": [{
    "type": "Feature",
    "id": "example-id",
    "geometry": {"type": "Point", "coordinates": [12.675231, 50.744812]},
    "properties": {
      "type": "street_lamp",
      "lamp_type": "christmas_star",
      "lamp_type_name": "Laterne mit Weihnachtsstern",
      "marker-color": "#DC2626",
      "marker-symbol": "star",
      "created_at": "2026-11-30T14:32:18Z",
      "updated_at": "2026-11-30T14:32:18Z",
      "measurement_count": 1,
      "gps_accuracy_best": 4.2,
      "manually_adjusted": false,
      "note": "",
      "measurements": []
    }
  }]
}
```

Das Beispiel illustriert die Struktur; reale Exporte enthalten die tatsächlichen Messungen und konsistente Zähler. Typfreie Objekte erhalten null für Typfelder; Styling-Hinweise optional. Standardexport umfasst alle bestätigten Laternen, wahlweise nach Typ gefiltert. Offene Erfassungen nicht als bestätigte Laternen exportieren; vor Export auf offene Fälle hinweisen und Auflösung anbieten. Vollständiger Sicherungsexport ergänzt die FeatureCollection durch ein zulässiges anwendungsspezifisches Fremdmitglied `streetlight_mapper` mit schemaVersion, Einstellungen, distinctPairs und pendingCaptures; jedes Feature enthält alle für Wiederherstellung notwendigen Felder und Messungen. Gefilterter Export gilt nicht als vollständige Sicherung.

Erzeuge Blob/File clientseitig mit MIME `application/geo+json` und Dateiname `streetlights_YYYY-MM-DD_HHmmss.geojson`. Auf iOS bevorzugt native Share API nach `navigator.canShare({files:[file]})`, ansonsten Download via Object URL. Export muss aus direkter Nutzerinteraktion erfolgen. Bei Abbruch der Share API nicht als erfolgreich markieren; Downloadstart oder erfolgreich abgeschlossener Share-Aufruf beweist keine tatsächliche dauerhafte Sicherung. UI entsprechend formulieren. Object URLs nach Benutzung freigeben.

Import für Wiederherstellung: lokale Dateiauswahl, Format und Version validieren, Vorschau mit Anzahl, explizite Bestätigung vor Ersetzen des Bestandes. Vor Ersetzung Export des bisherigen Bestands anbieten. Für app-eigenen Sicherungsexport verlustfreie Wiederherstellung. Generische Point-FeatureCollections können optional importiert werden, aber nicht stillschweigend unbekannte Typen erfinden oder bestehende Objekte überschreiben. Zusammenführender Import ist optional und muss dieselben Deduplizierungsregeln verwenden. Keine Netzwerkübertragung von Dateien.

## 14. PWA und Offline-Fähigkeit

Manifest mit Name, Short Name, Start URL, Scope, Standalone-Display, Theme-/Background-Color und geeigneten Icons (mindestens 192 und 512 px plus Apple Touch Icon). Service Worker versioniert App-Shell und lokale Assets; sichere Aktualisierung ohne Verlust gespeicherter Inventardaten. Nach erstem erfolgreichen Online-Aufruf muss App-Shell offline starten können. Live-GPS kann unabhängig von Karteninternet funktionieren, sofern iOS Positionen liefert. Offline-Kartenmaterial ist nicht Bestandteil des MVP. Keine Tile-Prefetches, Massendownloads oder eigene Offline-Caches der öffentlichen OSM-Tiles; Provider-Nutzungsbedingungen und HTTP-Caching respektieren. Bei fehlenden Tiles neutrale Karte mit Markern und Hinweis darstellen.

Screen Wake Lock optional über Nutzeraktion aktivieren, bei visibilitychange ggf. erneut anfordern, Fehler tolerieren. iOS garantiert keine GPS-Erfassung im Hintergrund oder bei gesperrtem Display; keine solche Funktion versprechen. Dokumentiere HTTPS, Standortberechtigung und Installation über Safari. Keine GPS-Daten oder Inventardaten an Dritte senden; Karten-Tile-Anfragen können dem Kartenanbieter dennoch IP und betrachteten Kartenausschnitt offenbaren.

## 15. Architektur und Repository

```text
streetlight-mapper/
  index.html
  package.json
  package-lock.json
  vite.config.js
  public/
    manifest.webmanifest
    service-worker.js
    icons/
  src/
    app.js
    styles/app.css
    config/defaults.js
    domain/geometry.js
    domain/heading.js
    domain/measurements.js
    domain/deduplication.js
    domain/streetlights.js
    domain/types.js
    infrastructure/gps.js
    infrastructure/storage.js
    infrastructure/geojson.js
    infrastructure/wake-lock.js
    ui/map.js
    ui/capture.js
    ui/settings.js
    ui/review.js
    ui/editor.js
    ui/statistics.js
  tests/
    unit/
    e2e/
    fixtures/
  README.md
  SPECIFICATION.md
```

Domänenlogik als reine testbare Funktionen ohne DOM, LocalStorage oder Browser-GPS. Browseradapter kapseln Plattform-APIs. UI nutzt zentrale Anwendungsaktionen; keine direkten Storage-Schreibzugriffe aus UI-Modulen. Injizierbarer GPS-Adapter für Simulation und Tests. Service Worker muss Produktions-Build-Assets tatsächlich precachen (z. B. generiertes Manifest), keine falschen hartcodierten Hash-Dateinamen. Relative Asset-Pfade bzw. konfigurierbarer Base-Pfad für statisches Hosting in Unterverzeichnissen. Keine unnötigen Abhängigkeiten. Keine Telemetrie. Keine Zugangsdaten im Repository.

## 16. Ablauf einer Erfassung

```mermaid
flowchart TD
  A[GPS Update] --> B[Validieren und Richtung bestimmen]
  B --> C[Karte und GPS Status aktualisieren]
  C --> D[Links oder Rechts mit optionalem Typ]
  D --> E[Snapshot validieren und Zielpunkt berechnen]
  E --> F[Duplikatkandidaten suchen]
  F -->|Kein Kandidat| G[Neues Objekt]
  F -->|Sichere Zuordnung| H[Messung zuordnen]
  F -->|Unklar| I[Offene Erfassung speichern]
  I --> J[Manuelle Entscheidung]
  J --> G
  J --> H
  G --> K[LocalStorage Commit]
  H --> K
  K --> L[Marker und Statistik aktualisieren]
```

Auch Änderungen an offenen Erfassungen sind transaktional zu persistieren. Bei Speicherfehler keine Erfolgsanzeige und keine nur scheinbar gespeicherten Marker. Export liest ausschließlich den bestätigten persistierten Zustand.

## 17. Tests und Abnahmekriterien

### Unit-Tests

- Geometrie: Nord/Süd/Ost/West, linke/rechte Seite, unterschiedliche Abstände, Längskorrektur, 0 m, Längengradnormalisierung, Distanzsymmetrie.
- Heading: 0 Grad gültig, null/NaN ungültig, 359/1 Grad korrekt geglättet, Richtungswechsel, Stillstand, GPS-Sprünge, veraltete Daten.
- Deduplizierung: gleiche Laterne erneut, Gegenfahrt, Typkonflikt, zwei gegenüberliegende Laternen, mehrere Kandidaten, schlechte Genauigkeit, Grenzwerte 3/8 m, erzwungene Neuanlage, distinctPairs, keine transitive automatische Zusammenführung.
- Messungen: eindeutige IDs, keine doppelte Verarbeitung, Mittelwertbildung, manuell korrigierte Position unverändert.
- Storage: Laden, Migration, Reload, beschädigtes JSON, Quota-Fehler, veraltete Revision, Undo nach Merge und Typänderung, offene Erfassungen bleiben erhalten.
- GeoJSON: Koordinatenreihenfolge, valide FeatureCollection, eine Feature-ID pro Laterne, Typfilter, null-Typen, vollständiger Export/Import-Roundtrip, keine offenen Messungen als bestätigte Features, ungültige Dateien werden abgelehnt.
- Typkonfiguration: Aktivierung, Deaktivierung, Standardtyp, Archivierung, Erhalt vorhandener Typen und Beobachtungen.

### Browser-Integrationstests

- Mobile Viewports, keine überdeckten Erfassungsbuttons, kein horizontales Scrollen.
- Simulierte Fahrt mit wechselnder Richtung, Marker und GPS-Status aktualisieren sich.
- Zwei Buttons ohne Typisierung, vier mit zwei Typen, Typauswahl mit mehr als zwei.
- Erfassung, Reload, Undo, Markerbearbeitung, Duplikatwarnung, weitere Erfassung während offener Prüfung, Export und Import.
- GPS-Berechtigung verweigert, GPS veraltet, Offline-Kartenfehler, offline App-Shell nach Erstaufruf.
- Fehler beim Storage-Commit darf weder Zähler noch bestätigte Marker ändern.

### Manuelle Abnahme auf echtem iPhone

Safari und Home-Screen-PWA testen; Standortfreigabe, Safe Areas, Kartenfollow, Share-/Download-Verhalten, Wake Lock, Offline-Neustart, Wiederherstellung und echte Testfahrt in beiden Richtungen. Playwright-WebKit ersetzt diese Geräteprüfung nicht. Richtungs- und Distanzparameter nach Testfahrt kalibrieren. Die Anwendung ist zur Inventarisierung, nicht als Submeter-Vermessung vorgesehen.

## 18. Implementierungsreihenfolge

1. Repository, Build, Test-Setup, responsive App-Shell und Karte.
2. GPS-Adapter, Simulation, Richtungslogik, Geometrie und Qualitätsprüfung.
3. Datenmodell, transaktionale Persistenz und Erfassung.
4. Deduplizierung, offene Prüfungen, Mehrfachmessungen, Undo.
5. Typkonfiguration, dynamische Buttons, Marker, Filter und Statistik.
6. Bearbeitung, Duplikatverwaltung, GeoJSON-Export und Wiederherstellung.
7. PWA, Offline-App-Shell, Wake Lock, iOS-spezifische Anpassungen.
8. Tests, Dokumentation, Produktionsbuild und abschließende Prüfung aller Abnahmekriterien.

Alle Phasen gehören zum MVP. Optionale Folgefeatures: Offline-Karten mit geeignetem Provider, mehrere Inventarprojekte, Kartenrotation, Satellitenkarten, straßenachsenbasierte Positionskorrektur, weitere Infrastrukturarten, synchronisierter Mehrbenutzerbetrieb. Nicht ohne Auftrag implementieren.

## 19. Definition of Done

- `npm ci`, `npm run dev`, `npm run build`, `npm test` und dokumentierter E2E-Testbefehl funktionieren.
- Statischer Produktionsbuild inklusive lokaler Abhängigkeiten ist deploybar.
- Alle verbindlichen Funktionen sind implementiert; keine TODO-Platzhalter für Kernfunktionen.
- Unit- und Browser-Tests erfolgreich, verbleibende nicht ausführbare Geräteprüfungen ausdrücklich dokumentiert.
- README beschreibt Installation, Deployment, iPhone-Bedienung, Einstellungen, Deduplizierung, Sicherung und Wiederherstellung sowie bekannte Grenzen.
- Keine automatische Löschung vorhandener Daten bei Fehlern oder Updates.
- Keine doppelten Objekte allein aufgrund wechselnder Fahrtrichtung oder Typen; räumlich uneindeutige Fälle werden zur Prüfung vorgelegt.
- Ausgabe des Harness: Zusammenfassung implementierter Funktionen, Testergebnisse, Build-Status, offene Einschränkungen und Anleitung zum Starten.

## 20. Annahmen und Grenzen

Die numerischen Grenzwerte sind vorgeschlagene Startwerte, keine validierten Feldmessungen. Reaktionszeit des Beifahrers, GPS-Latenz, Straßenbreite und Satellitenempfang beeinflussen die Position. Rein räumliche Deduplizierung kann die Identität einer Laterne nicht garantieren; deshalb sind Prüfzustand und manuelle Ausnahme erforderlich. LocalStorage ist kapazitätsbegrenzt; für den MVP beibehalten, einen späteren Wechsel zu IndexedDB durch die Storage-Abstraktion ermöglichen. Die Build-Werkzeuge, der vollständige Sicherungsimport, persistierte offene Prüfungen und die konkreten UI-/Qualitätsgrenzen sind ergänzende Implementierungsentscheidungen dieser Spezifikation.
