/**
 * Export / import / recovery dialogs (§11, §13). Export always reads the
 * persisted, confirmed state. Exports must be started by a user gesture.
 */
import { sortTypes, typeDisplay } from '../domain/types.js';
import { NO_TYPE, deliverFile, parseImport } from '../infrastructure/geojson.js';
import { fmtDateTime, h } from './dom.js';
import { closeSheet, confirmSheet, openSheet } from './sheet.js';

const outcomeText = {
  shared: 'Datei an das Teilen-Menü übergeben. Bitte prüfen, ob sie wirklich gespeichert wurde.',
  downloaded: 'Download gestartet. Bitte prüfen, ob die Datei gespeichert wurde.',
  cancelled: 'Export abgebrochen – nichts gesichert.',
};

/** Full backup export, bound directly to a click. */
export async function exportFull({ app, toast }) {
  const exp = app.buildExport({ full: true });
  try {
    const outcome = await deliverFile(exp.text, exp.filename);
    if (outcome !== 'cancelled') {
      try {
        app.markFullExport();
      } catch {
        /* metadata only */
      }
    }
    toast(outcomeText[outcome], outcome === 'cancelled' ? 'warn' : 'ok');
    return outcome;
  } catch (err) {
    toast(`Export fehlgeschlagen: ${err.message}`, 'error');
    return 'error';
  }
}

export function openExport({ app, toast, openReview }) {
  const s = app.store;
  const settings = app.settings;
  const typeKeys = [...sortTypes(settings.typeClassification.types).map((t) => t.id), NO_TYPE];
  const checks = typeKeys.map((k) => {
    const d = typeDisplay(settings, k === NO_TYPE ? null : k);
    const cb = h('input', { type: 'checkbox', value: k, checked: true });
    return { k, cb, el: h('label', { class: 'check' }, cb, ' ', d.name) };
  });
  const lastExport = s.lastFullExportAt ? `Letzte vollständige Sicherung: ${fmtDateTime(s.lastFullExportAt)}` : 'Noch keine vollständige Sicherung exportiert.';
  openSheet({
    title: 'Export',
    id: 'export-sheet',
    content: h(
      'div',
      { class: 'stack' },
      s.pendingCaptures.length
        ? h(
            'div',
            { class: 'notice warn', 'data-testid': 'export-pending-warning' },
            `${s.pendingCaptures.length} offene Erfassung(en) werden nicht als Laternen exportiert (in der Sicherung bleiben sie als offen erhalten).`,
            h('button', { class: 'btn btn-small', type: 'button', onclick: () => openReview() }, 'Jetzt prüfen'),
          )
        : null,
      h('p', { class: app.repo.hasUnexportedChanges ? 'notice warn' : 'muted', 'data-testid': 'export-status' }, app.repo.hasUnexportedChanges ? `Ungesicherte Änderungen. ${lastExport}` : lastExport),
      h('p', { class: 'muted' }, 'LocalStorage ist kein Backup – iOS oder Nutzer können ihn löschen. Exportieren Sie regelmäßig.'),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-testid': 'export-full', onclick: () => exportFull({ app, toast }).then(() => closeSheet()) }, `Vollständige Sicherung (${s.lights.length} Laternen)`),
      h('h3', {}, 'Gefilterter Export'),
      h('p', { class: 'muted' }, 'Nur ausgewählte Typen. Gilt nicht als vollständige Sicherung.'),
      h('div', { class: 'stack-tight' }, checks.map((c) => c.el)),
      h(
        'button',
        {
          class: 'btn btn-block',
          type: 'button',
          'data-testid': 'export-filtered',
          onclick: async () => {
            const typeIds = checks.filter((c) => c.cb.checked).map((c) => c.k);
            const exp = app.buildExport({ full: false, typeIds });
            try {
              const outcome = await deliverFile(exp.text, exp.filename);
              toast(`${exp.count} Laternen: ${outcomeText[outcome]}`, outcome === 'cancelled' ? 'warn' : 'ok');
            } catch (err) {
              toast(`Export fehlgeschlagen: ${err.message}`, 'error');
            }
          },
        },
        'Gefiltert exportieren',
      ),
    ),
  });
}

/** Opens the file picker; shows a preview and asks for explicit confirmation. */
export function pickImport({ app, toast, onDone }) {
  const input = h('input', { type: 'file', accept: '.geojson,.json,application/geo+json,application/json', style: { display: 'none' }, 'data-testid': 'import-input' });
  document.body.append(input);
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    const text = await file.text();
    previewImport(text, file.name, { app, toast, onDone });
  });
  input.click();
  return input;
}

export function previewImport(text, name, { app, toast, onDone }) {
  const parsed = parseImport(text, { knownTypeIds: app.settings.typeClassification.types.map((t) => t.id) });
  if (!parsed.ok) {
    openSheet({ title: 'Import nicht möglich', id: 'import-sheet', content: h('div', { class: 'stack' }, h('p', {}, `„${name}“ wurde abgelehnt:`), h('ul', { class: 'errors', 'data-testid': 'import-errors' }, parsed.errors.map((e) => h('li', {}, e)))) });
    return;
  }
  const sum = parsed.summary;
  const cur = app.store;
  openSheet({
    title: 'Import-Vorschau',
    id: 'import-sheet',
    content: h(
      'div',
      { class: 'stack' },
      h('p', { 'data-testid': 'import-summary' }, parsed.kind === 'backup' ? 'Vollständige StreetLight-Mapper-Sicherung' : 'Generische GeoJSON-Punktsammlung', ` – ${sum.lights} Laternen, ${sum.measurements} Messungen, ${sum.pending} offene Erfassungen.`),
      sum.exportedAt ? h('p', { class: 'muted' }, `Exportiert: ${fmtDateTime(sum.exportedAt)}`) : null,
      sum.unknownTypes ? h('p', { class: 'notice warn' }, `${sum.unknownTypes} Punkt(e) mit unbekanntem Typ werden ohne Typ übernommen.`) : null,
      parsed.kind === 'generic' ? h('p', { class: 'muted' }, 'Einstellungen bleiben unverändert. Ohne Messungen werden spätere Zuordnungen immer zur Prüfung vorgelegt.') : null,
      h('p', { class: 'notice warn' }, `Der aktuelle Bestand (${cur.lights.length} Laternen, ${cur.pendingCaptures.length} offen) wird vollständig ERSETZT.`),
      h('button', { class: 'btn btn-block', type: 'button', 'data-testid': 'import-backup-first', onclick: () => exportFull({ app, toast }) }, 'Vorher aktuellen Bestand exportieren'),
      h(
        'button',
        {
          class: 'btn btn-danger btn-block',
          type: 'button',
          'data-testid': 'import-confirm',
          onclick: async () => {
            const ok = await confirmSheet({ title: 'Bestand ersetzen?', message: `Wirklich ${cur.lights.length} vorhandene Laternen durch ${sum.lights} importierte ersetzen?`, confirmLabel: 'Ersetzen', danger: true });
            if (!ok) return;
            try {
              if (parsed.kind === 'backup') app.importBackup(parsed.store);
              else app.importGeneric(parsed.lights);
              toast(`${sum.lights} Laternen wiederhergestellt`, 'ok');
              onDone?.();
            } catch (err) {
              toast(`Import fehlgeschlagen: ${err.message}`, 'error');
            }
          },
        },
        'Bestand ersetzen',
      ),
    ),
  });
}

/** Raw rescue download of unreadable stored data. */
export function downloadRaw(raw) {
  const blob = new Blob([raw ?? ''], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `streetlights_rohdaten_${Date.now()}.json`, style: { display: 'none' } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
