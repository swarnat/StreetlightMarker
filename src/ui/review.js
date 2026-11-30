/**
 * Review of open captures (§10.2) and retrospective duplicate search (§10.5).
 */
import { bestAccuracy } from '../domain/measurements.js';
import { typeDisplay } from '../domain/types.js';
import { clear, fmtDateTime, fmtDistance, h, shortId, sideLabel } from './dom.js';
import { svgIcon } from './icons.js';
import { openSheet } from './sheet.js';

const typeTag = (settings, typeId) => {
  const d = typeDisplay(settings, typeId);
  return h('span', { class: 'type-tag', style: { '--c': d.color } }, svgIcon(d.icon, { color: d.color, size: 14 }), d.name);
};

/**
 * @param {object} ctx
 * @param {import('../application.js').Application} ctx.app
 * @param {(fn: () => any, okMsg?: string) => any} ctx.run
 * @param {(positions: object[]) => void} ctx.focus
 * @param {'pending'|'duplicates'} [tab]
 * @param {string} [focusId] pending measurement to show first
 */
export function openReview({ app, run, focus }, tab = 'pending', focusId = null) {
  const body = h('div', { class: 'stack' });
  const tabs = h(
    'div',
    { class: 'tabs', role: 'tablist' },
    h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(tab === 'pending'), 'data-testid': 'tab-pending', onclick: () => openReview({ app, run, focus }, 'pending') }, `Offene Erfassungen (${app.store.pendingCaptures.length})`),
    h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(tab === 'duplicates'), 'data-testid': 'tab-duplicates', onclick: () => openReview({ app, run, focus }, 'duplicates') }, 'Duplikate suchen'),
  );
  const rerender = () => openReview({ app, run, focus }, tab);
  if (tab === 'pending') renderPending(body, { app, run, focus, rerender }, focusId);
  else renderDuplicates(body, { app, run, focus, rerender });
  openSheet({ title: 'Prüfen', id: 'review-sheet', content: h('div', { class: 'stack' }, tabs, body) });
}

function renderPending(body, { app, run, focus, rerender }, focusId) {
  const settings = app.settings;
  let pending = [...app.store.pendingCaptures];
  if (focusId) pending.sort((a, b) => (a.id === focusId ? -1 : b.id === focusId ? 1 : 0));
  if (!pending.length) {
    body.append(h('p', { class: 'muted' }, 'Keine offenen Erfassungen.'));
    return;
  }
  for (const m of pending) {
    const info = app.pendingCandidates(m.id);
    const card = h('article', { class: 'card', 'data-testid': 'pending-card' });
    const reasons = info.decision.action === 'review' ? info.decision.reasons : info.decision.action === 'create' ? ['Keine Laterne mehr in der Nähe'] : ['Eindeutige Zuordnung jetzt möglich'];
    card.append(
      h('header', { class: 'card-head' }, h('strong', {}, `Erfassung ${fmtDateTime(m.capturedAt)}`), h('button', { class: 'btn btn-small', type: 'button', onclick: () => focus([m.position, ...info.lights.map((c) => c.light.position)]) }, 'Karte')),
      h('p', { class: 'muted' }, `${sideLabel(m.side)} · ±${m.source.accuracy.toFixed(1)} m · `, typeTag(settings, m.observedTypeId)),
      h('p', { class: 'reasons' }, reasons.join(' · ')),
    );
    const list = h('ul', { class: 'cand-list' });
    for (const c of info.lights) {
      const l = c.light;
      const li = h(
        'li',
        {},
        h('div', {}, h('strong', {}, `${shortId(l.id)} · ${fmtDistance(c.distance)}`), ' ', typeTag(settings, l.typeId), h('span', { class: 'muted' }, ` · ${l.measurements.length} Messung(en) · best ±${bestAccuracy(l.measurements)?.toFixed(1) ?? '–'} m`)),
      );
      const actions = h('div', { class: 'row wrap' });
      if (c.typeRelation === 'conflict') {
        actions.append(
          h('button', { class: 'btn btn-small', type: 'button', 'data-testid': 'assign-keep-type', onclick: () => run(() => app.resolvePending(m.id, { action: 'assign', lightId: l.id, typeResolution: 'keep' }), 'Zugeordnet, bisheriger Typ behalten') && rerender() }, `Zuordnen, „${typeDisplay(settings, l.typeId).name}“ behalten`),
          h('button', { class: 'btn btn-small', type: 'button', 'data-testid': 'assign-adopt-type', onclick: () => run(() => app.resolvePending(m.id, { action: 'assign', lightId: l.id, typeResolution: 'adopt' }), 'Zugeordnet, neuer Typ übernommen') && rerender() }, `Zuordnen, „${typeDisplay(settings, m.observedTypeId).name}“ übernehmen`),
        );
      } else {
        actions.append(h('button', { class: 'btn btn-small btn-primary', type: 'button', 'data-testid': 'assign', onclick: () => run(() => app.resolvePending(m.id, { action: 'assign', lightId: l.id }), 'Messung zugeordnet') && rerender() }, 'Dieser Laterne zuordnen'));
      }
      li.append(actions);
      list.append(li);
    }
    if (info.pending.length) {
      list.append(h('li', { class: 'muted' }, `Weitere offene Erfassungen in der Nähe: ${info.pending.map((p) => fmtDistance(p.distance)).join(', ')}`));
    }
    card.append(
      list,
      h(
        'div',
        { class: 'row wrap' },
        h('button', { class: 'btn', type: 'button', 'data-testid': 'pending-create', onclick: () => run(() => app.resolvePending(m.id, { action: 'create' }), 'Neue Laterne angelegt') && rerender() }, 'Neue Laterne anlegen'),
        h('button', { class: 'btn btn-danger', type: 'button', 'data-testid': 'pending-discard', onclick: () => run(() => app.resolvePending(m.id, { action: 'discard' }), 'Erfassung verworfen') && rerender() }, 'Verwerfen'),
      ),
    );
    body.append(card);
  }
}

function renderDuplicates(body, { app, run, focus, rerender }) {
  const settings = app.settings;
  const status = h('p', { class: 'muted' }, 'Suche …');
  body.append(status);
  // Run after paint so the sheet appears immediately (sweep is O(n log n)).
  setTimeout(() => {
    const pairs = app.duplicatePairs();
    const byId = new Map(app.store.lights.map((l) => [l.id, l]));
    status.textContent = pairs.length
      ? `${pairs.length} Kandidatenpaar(e) innerhalb ${app.settings.dedup.reviewMeters} m. Jedes Paar einzeln entscheiden.`
      : 'Keine Kandidatenpaare gefunden.';
    for (const p of pairs.slice(0, 200)) {
      const a = byId.get(p.a);
      const b = byId.get(p.b);
      const card = h('article', { class: 'card', 'data-testid': 'dup-card' });
      const row = (l) =>
        h('li', {}, h('strong', {}, shortId(l.id)), ' ', typeTag(settings, l.typeId), h('span', { class: 'muted' }, ` · ${l.measurements.length} Messung(en) · best ±${bestAccuracy(l.measurements)?.toFixed(1) ?? '–'} m${l.manuallyAdjusted ? ' · manuell positioniert' : ''}${l.note ? ` · „${l.note}“` : ''}`));
      const mergeArea = h('div');
      card.append(
        h('header', { class: 'card-head' }, h('strong', {}, `Abstand ${fmtDistance(p.distance)}`), h('button', { class: 'btn btn-small', type: 'button', onclick: () => focus([a.position, b.position]) }, 'Karte')),
        h('ul', { class: 'cand-list' }, row(a), row(b)),
        h(
          'div',
          { class: 'row wrap' },
          h('button', { class: 'btn', type: 'button', 'data-testid': 'dup-distinct', onclick: () => run(() => app.markDistinct(a.id, b.id), 'Als verschieden markiert') && rerender() }, 'Verschieden'),
          h('button', { class: 'btn btn-primary', type: 'button', 'data-testid': 'dup-merge', onclick: () => renderMergeForm(mergeArea, a, b, { app, run, rerender }) }, 'Zusammenführen …'),
        ),
        mergeArea,
      );
      body.append(card);
    }
  }, 0);
}

function renderMergeForm(area, a, b, { app, run, rerender }) {
  const settings = app.settings;
  clear(area);
  // default: keep the light with more measurements (older on tie)
  const [keep, other] = b.measurements.length > a.measurements.length || (b.measurements.length === a.measurements.length && b.createdAt < a.createdAt) ? [b, a] : [a, b];
  const radio = (name, value, label, checked) => h('label', { class: 'radio' }, h('input', { type: 'radio', name, value, checked }), ' ', label);
  const typeConflict = keep.typeId !== other.typeId && keep.typeId !== null && other.typeId !== null;
  const defaultType = keep.typeId ?? other.typeId;
  const anyManual = keep.manuallyAdjusted || other.manuallyAdjusted;
  const form = h(
    'form',
    { class: 'stack merge-form', 'data-testid': 'merge-form' },
    h('fieldset', {}, h('legend', {}, 'Behaltene ID'), radio('keep', keep.id, `${shortId(keep.id)} (${keep.measurements.length} Messungen)`, true), radio('keep', other.id, `${shortId(other.id)} (${other.measurements.length} Messungen)`, false)),
    typeConflict
      ? h('fieldset', {}, h('legend', {}, 'Typkonflikt auflösen'), radio('type', keep.typeId, typeDisplay(settings, keep.typeId).name, true), radio('type', other.typeId, typeDisplay(settings, other.typeId).name, false))
      : null,
    h(
      'fieldset',
      {},
      h('legend', {}, 'Position'),
      radio('pos', 'estimate', 'Gewichtete Schätzung aus allen Messungen', !anyManual),
      radio('pos', 'a', `Position von ${shortId(keep.id)}${keep.manuallyAdjusted ? ' (manuell)' : ''}`, anyManual && keep.manuallyAdjusted),
      radio('pos', 'b', `Position von ${shortId(other.id)}${other.manuallyAdjusted ? ' (manuell)' : ''}`, anyManual && !keep.manuallyAdjusted),
    ),
    h('p', { class: 'muted' }, 'Messungen werden vereinigt, Notizen bleiben erhalten. Rückgängig möglich.'),
    h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'merge-confirm' }, 'Zusammenführen'),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const keepId = fd.get('keep');
    const removeId = keepId === keep.id ? other.id : keep.id;
    const typeId = typeConflict ? fd.get('type') : defaultType;
    const pos = fd.get('pos');
    const posLight = pos === 'a' ? keep.id : pos === 'b' ? other.id : null;
    const position = pos === 'estimate' ? 'estimate' : posLight === keepId ? 'keep' : 'other';
    if (run(() => app.mergeLights({ keepId, removeId, typeId, position }), 'Zusammengeführt')) rerender();
  });
  area.append(form);
}
