/**
 * Light detail / editing sheet (SPECIFICATION §12).
 */
import { bestAccuracy } from '../domain/measurements.js';
import { positionReviewNeeded } from '../domain/streetlights.js';
import { sortTypes, typeDisplay } from '../domain/types.js';
import { fmtCoord, fmtDateTime, fmtDistance, h, headingSourceLabel, shortId, sideLabel } from './dom.js';
import { svgIcon } from './icons.js';
import { closeSheet, confirmSheet, openSheet } from './sheet.js';

/**
 * @param {object} ctx
 * @param {import('../application.js').Application} ctx.app
 * @param {(fn: () => void, okMsg?: string) => boolean} ctx.run  executes an action with error handling
 * @param {(id: string) => void} ctx.startMove
 */
export function openEditor(lightId, { app, run, startMove }) {
  const light = app.store.lights.find((l) => l.id === lightId);
  if (!light) return;
  const settings = app.settings;
  const d = typeDisplay(settings, light.typeId);
  const best = bestAccuracy(light.measurements);
  const review = positionReviewNeeded(light);

  const typeSelect = h(
    'select',
    { id: 'edit-type', 'data-testid': 'edit-type' },
    h('option', { value: '' }, 'Ohne Typ'),
    sortTypes(settings.typeClassification.types).map((t) =>
      h('option', { value: t.id, selected: t.id === light.typeId }, t.enabled ? t.name : `${t.name} (archiviert)`),
    ),
    light.typeId && !settings.typeClassification.types.some((t) => t.id === light.typeId)
      ? h('option', { value: light.typeId, selected: true }, d.name)
      : null,
  );
  typeSelect.addEventListener('change', () => {
    run(() => app.setLightType(lightId, typeSelect.value || null), 'Typ geändert');
    openEditor(lightId, { app, run, startMove });
  });

  const note = h('textarea', { id: 'edit-note', rows: 3, maxlength: 1000, 'data-testid': 'edit-note' });
  note.value = light.note;

  const measurementsList = h(
    'ul',
    { class: 'measure-list' },
    [...light.measurements].reverse().map((m) =>
      h(
        'li',
        {},
        `${fmtDateTime(m.capturedAt)} · ${sideLabel(m.side)} · ±${m.source.accuracy.toFixed(1)} m · ${Math.round(m.source.heading)}° (${headingSourceLabel(m.source.headingSource)})`,
        m.observedTypeId ? ` · ${typeDisplay(settings, m.observedTypeId).name}` : '',
      ),
    ),
  );

  const content = h(
    'div',
    { class: 'stack' },
    h(
      'div',
      { class: 'detail-head' },
      h('span', { class: 'type-badge', style: { '--c': d.color } }, svgIcon(d.icon, { color: '#fff', size: 18 })),
      h('div', {}, h('strong', {}, d.name), h('div', { class: 'muted' }, `ID ${shortId(light.id)}`)),
    ),
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, 'Position'),
      h('dd', {}, fmtCoord(light.position), light.manuallyAdjusted ? ' (manuell)' : ''),
      h('dt', {}, 'Erfasst'),
      h('dd', {}, fmtDateTime(light.createdAt)),
      h('dt', {}, 'Geändert'),
      h('dd', {}, fmtDateTime(light.updatedAt)),
      h('dt', {}, 'Messungen'),
      h('dd', { 'data-testid': 'edit-measurement-count' }, String(light.measurements.length)),
      h('dt', {}, 'Beste GPS-Genauigkeit'),
      h('dd', {}, best === null ? '–' : `±${best.toFixed(1)} m`),
    ),
    review
      ? h(
          'div',
          { class: 'notice warn' },
          'Neue Messungen weichen um mehr als 3 m ab – Position wurde nicht automatisch verschoben.',
          h('button', { class: 'btn', type: 'button', onclick: () => run(() => app.applyEstimate(lightId), 'Schätzung übernommen') && openEditor(lightId, { app, run, startMove }) }, 'Schätzung übernehmen'),
        )
      : null,
    h('label', { for: 'edit-type' }, 'Typ'),
    typeSelect,
    h('label', { for: 'edit-note' }, 'Notiz'),
    note,
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn btn-primary', type: 'button', 'data-testid': 'edit-save-note', onclick: () => run(() => app.setLightNote(lightId, note.value), 'Notiz gespeichert') }, 'Notiz speichern'),
      h('button', { class: 'btn', type: 'button', 'data-testid': 'edit-move', onclick: () => { closeSheet(); startMove(lightId); } }, 'Position verschieben'),
    ),
    h('details', {}, h('summary', {}, `Messungen (${light.measurements.length})`), measurementsList),
    h(
      'button',
      {
        class: 'btn btn-danger',
        type: 'button',
        'data-testid': 'edit-delete',
        onclick: async () => {
          const ok = await confirmSheet({ title: 'Laterne löschen?', message: `Laterne ${shortId(light.id)} mit ${light.measurements.length} Messung(en) löschen? (Rückgängig möglich)`, confirmLabel: 'Löschen', danger: true });
          if (ok) run(() => app.deleteLight(lightId), 'Laterne gelöscht');
        },
      },
      'Laterne löschen',
    ),
  );
  openSheet({ title: 'Laterne', id: 'editor-sheet', content });
}

/** Shown after a manual move when other lights are within the review radius. */
export function describeNeighbours(cands) {
  return cands.map((c) => `${shortId(c.light.id)} (${fmtDistance(c.distance)})`).join(', ');
}
