/**
 * Settings sheet (separate scrollable view). All changes go through
 * application actions, which validate before persisting.
 */
import { ICONS, LIMITS } from '../config/defaults.js';
import { countTypeReferences, sortTypes } from '../domain/types.js';
import { fmtBytes, fmtDateTime, h } from './dom.js';
import { svgIcon } from './icons.js';
import { confirmSheet, openSheet } from './sheet.js';

const numField = (id, label, value, { min, max, step = 0.5, unit = 'm', help } = {}) =>
  h(
    'div',
    { class: 'field' },
    h('label', { for: id }, label),
    h('div', { class: 'input-unit' }, h('input', { id, name: id, type: 'number', inputmode: 'decimal', value: String(value), min: String(min), max: String(max), step: String(step), required: true }), h('span', {}, unit)),
    help ? h('small', { class: 'muted' }, help) : null,
  );

/**
 * @param {object} ctx
 * @param {import('../application.js').Application} ctx.app
 * @param {(fn: () => any, okMsg?: string) => boolean} ctx.run
 * @param {object} ctx.view  {trackEnabled, wakeLock, setTrack, setWakeLock}
 * @param {object} ctx.data  {exportFull, openExport, pickImport, clearAll}
 */
export function openSettings(ctx) {
  const { app, run, view, data } = ctx;
  const s = app.settings;
  const reopen = () => openSettings(ctx);

  // ---- capture & quality ----
  const form = h(
    'form',
    { class: 'stack', 'data-testid': 'settings-form', novalidate: true },
    h('h3', {}, 'Erfassung'),
    numField('offsetLeftMeters', 'Abstand links', s.offsetLeftMeters, { min: LIMITS.offsetMin, max: LIMITS.offsetMax }),
    numField('offsetRightMeters', 'Abstand rechts', s.offsetRightMeters, { min: LIMITS.offsetMin, max: LIMITS.offsetMax }),
    numField('longitudinalOffsetMeters', 'Längskorrektur', s.longitudinalOffsetMeters, { min: LIMITS.longitudinalMin, max: LIMITS.longitudinalMax, help: 'Negativ = entgegen der Fahrtrichtung (Reaktionszeit ausgleichen).' }),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'extrapolationEnabled', checked: s.extrapolationEnabled }), ' Zeitliche Extrapolation (max. 1 s, nur bei verlässlicher Geschwindigkeit)'),
    h('h3', {}, 'GPS-Qualität'),
    numField('maxAccuracyMeters', 'Max. Ungenauigkeit', s.maxAccuracyMeters, { min: LIMITS.accuracyMin, max: LIMITS.accuracyMax, step: 1 }),
    numField('maxPositionAgeS', 'Max. Positionsalter', s.maxPositionAgeMs / 1000, { min: LIMITS.positionAgeMinMs / 1000, max: LIMITS.positionAgeMaxMs / 1000, step: 0.5, unit: 's' }),
    numField('maxHeldHeadingAgeS', 'Max. Alter gehaltene Richtung', s.maxHeldHeadingAgeMs / 1000, { min: 0, max: LIMITS.heldHeadingMaxMs / 1000, step: 1, unit: 's' }),
    h('h3', {}, 'Deduplizierung'),
    numField('nearMeters', 'Nahbereich (automatische Zuordnung)', s.dedup.nearMeters, { min: 0, max: LIMITS.dedupMax }),
    numField('reviewMeters', 'Prüfbereich', s.dedup.reviewMeters, { min: 0, max: LIMITS.dedupMax, help: 'Kandidaten im Prüfbereich werden zur manuellen Prüfung vorgelegt.' }),
    h('button', { class: 'btn btn-primary btn-block', type: 'submit', 'data-testid': 'settings-save' }, 'Einstellungen speichern'),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const n = (k) => (fd.get(k) === '' ? NaN : Number(fd.get(k)));
    run(
      () =>
        app.updateSettings({
          offsetLeftMeters: n('offsetLeftMeters'),
          offsetRightMeters: n('offsetRightMeters'),
          longitudinalOffsetMeters: n('longitudinalOffsetMeters'),
          extrapolationEnabled: fd.get('extrapolationEnabled') === 'on',
          maxAccuracyMeters: n('maxAccuracyMeters'),
          maxPositionAgeMs: Math.round(n('maxPositionAgeS') * 1000),
          maxHeldHeadingAgeMs: Math.round(n('maxHeldHeadingAgeS') * 1000),
          dedup: { nearMeters: n('nearMeters'), reviewMeters: n('reviewMeters') },
        }),
      'Einstellungen gespeichert',
    );
  });

  // ---- types ----
  const tc = s.typeClassification;
  const types = sortTypes(tc.types);
  const enabledToggle = h('input', { type: 'checkbox', checked: tc.enabled, 'data-testid': 'types-enabled' });
  enabledToggle.addEventListener('change', () => {
    run(() => app.updateTypeClassification({ enabled: enabledToggle.checked }), enabledToggle.checked ? 'Typisierung aktiviert' : 'Typisierung deaktiviert');
    reopen();
  });
  const defaultSelect = h(
    'select',
    { id: 'default-type', 'data-testid': 'default-type' },
    types.filter((t) => t.enabled).map((t) => h('option', { value: t.id, selected: t.id === tc.defaultTypeId }, t.name)),
  );
  defaultSelect.addEventListener('change', () => run(() => app.updateTypeClassification({ defaultTypeId: defaultSelect.value }), 'Standardtyp gesetzt'));

  const typeRows = types.map((t, i) => {
    const refs = countTypeReferences(app.store, t.id);
    const name = h('input', { type: 'text', value: t.name, maxlength: LIMITS.typeNameMax, 'aria-label': 'Name', 'data-testid': `type-name-${t.id}` });
    const color = h('input', { type: 'color', value: t.color.toLowerCase(), 'aria-label': 'Farbe' });
    const icon = h('select', { 'aria-label': 'Symbol' }, Object.entries(ICONS).map(([k, v]) => h('option', { value: k, selected: k === t.icon }, v.label)));
    const enabled = h('input', { type: 'checkbox', checked: t.enabled, 'data-testid': `type-enabled-${t.id}` });
    const save = () => run(() => app.updateType(t.id, { name: name.value, color: color.value.toUpperCase(), icon: icon.value, enabled: enabled.checked }), 'Typ gespeichert');
    name.addEventListener('change', save);
    color.addEventListener('change', save);
    icon.addEventListener('change', () => {
      save();
      reopen();
    });
    enabled.addEventListener('change', () => {
      if (!save()) enabled.checked = !enabled.checked;
      reopen();
    });
    return h(
      'li',
      { class: 'type-row' },
      h('div', { class: 'row' }, svgIcon(t.icon, { color: t.color, size: 22 }), name),
      h(
        'div',
        { class: 'row wrap' },
        color,
        icon,
        h('label', { class: 'check' }, enabled, ' aktiv'),
        h('button', { class: 'btn btn-small', type: 'button', disabled: i === 0, 'aria-label': 'Nach oben', onclick: () => run(() => app.moveType(t.id, -1)) && reopen() }, '↑'),
        h('button', { class: 'btn btn-small', type: 'button', disabled: i === types.length - 1, 'aria-label': 'Nach unten', onclick: () => run(() => app.moveType(t.id, 1)) && reopen() }, '↓'),
        refs.total === 0
          ? h(
              'button',
              {
                class: 'btn btn-small btn-danger',
                type: 'button',
                onclick: async () => {
                  if (await confirmSheet({ title: 'Typ löschen?', message: `„${t.name}“ wird nirgends verwendet und kann gelöscht werden.`, confirmLabel: 'Löschen', danger: true })) run(() => app.deleteType(t.id), 'Typ gelöscht');
                  reopen();
                },
              },
              'Löschen',
            )
          : h('small', { class: 'muted' }, `${refs.lights} Laternen, ${refs.measurements} Messungen – nur archivierbar (deaktivieren)`),
      ),
      h('small', { class: 'muted' }, `ID: ${t.id}`),
    );
  });

  const newName = h('input', { type: 'text', placeholder: 'Neuer Typ', maxlength: LIMITS.typeNameMax, 'data-testid': 'new-type-name' });
  const newColor = h('input', { type: 'color', value: '#2563eb', 'aria-label': 'Farbe' });
  const newIcon = h('select', { 'aria-label': 'Symbol' }, Object.entries(ICONS).map(([k, v]) => h('option', { value: k }, v.label)));
  const addBtn = h('button', { class: 'btn', type: 'button', 'data-testid': 'add-type', onclick: () => run(() => app.addType({ name: newName.value, color: newColor.value.toUpperCase(), icon: newIcon.value }), 'Typ angelegt') && reopen() }, 'Typ hinzufügen');

  const typesSection = h(
    'section',
    { class: 'stack' },
    h('h3', {}, 'Laternentypen'),
    h('label', { class: 'check' }, enabledToggle, ' Typisierung aktiv'),
    h('p', { class: 'muted' }, 'Deaktivieren behält alle Typen und vorhandenen Typinformationen. Neue Erfassungen sind dann typfrei.'),
    tc.enabled ? h('div', { class: 'field' }, h('label', { for: 'default-type' }, 'Standardtyp'), defaultSelect) : null,
    h('ul', { class: 'type-list' }, typeRows),
    h('div', { class: 'row wrap' }, newName, newColor, newIcon, addBtn),
  );

  // ---- view & device ----
  const trackCb = h('input', { type: 'checkbox', checked: view.trackEnabled(), 'data-testid': 'track-toggle' });
  trackCb.addEventListener('change', () => view.setTrack(trackCb.checked));
  const wakeCb = h('input', { type: 'checkbox', checked: view.wakeLock.wanted, disabled: !view.wakeLock.supported });
  wakeCb.addEventListener('change', () => view.setWakeLock(wakeCb.checked));

  const st = app.store;
  const dataSection = h(
    'section',
    { class: 'stack' },
    h('h3', {}, 'Anzeige & Gerät'),
    h('label', { class: 'check' }, trackCb, ' Kurzen Fahrtverlauf anzeigen (nur im Arbeitsspeicher)'),
    h('label', { class: 'check' }, wakeCb, view.wakeLock.supported ? ' Bildschirm aktiv halten (Wake Lock)' : ' Bildschirm aktiv halten – nicht unterstützt'),
    h('h3', {}, 'Daten'),
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, 'Speicherbedarf'),
      h('dd', {}, fmtBytes(app.repo.sizeBytes()), app.repo.sizeWarning ? ' ⚠ Bitte exportieren – LocalStorage ist begrenzt' : ''),
      h('dt', {}, 'Revision'),
      h('dd', {}, String(st.revision)),
      h('dt', {}, 'Letzte Sicherung'),
      h('dd', {}, st.lastFullExportAt ? `${fmtDateTime(st.lastFullExportAt)} (Rev. ${st.lastFullExportRevision})` : '–'),
    ),
    h('button', { class: 'btn btn-block', type: 'button', onclick: () => data.openExport() }, 'Exportieren …'),
    h('button', { class: 'btn btn-block', type: 'button', 'data-testid': 'import-open', onclick: () => data.pickImport() }, 'Sicherung wiederherstellen (Import) …'),
    h('button', { class: 'btn btn-danger btn-block', type: 'button', 'data-testid': 'clear-all', onclick: () => data.clearAll() }, 'Alle Laternen löschen …'),
    h('h3', {}, 'Datenschutz & Hinweise'),
    h(
      'p',
      { class: 'muted' },
      'Alle Daten bleiben auf diesem Gerät (LocalStorage). Es werden keine GPS- oder Inventardaten übertragen. Kartenkacheln werden vom Kartenanbieter (OpenStreetMap) geladen – dieser sieht dabei Ihre IP-Adresse und den Kartenausschnitt. iOS erfasst kein GPS im Hintergrund oder bei gesperrtem Bildschirm. Positionen sind Schätzungen, keine Vermessung.',
    ),
  );

  openSheet({ title: 'Einstellungen', id: 'settings-sheet', content: h('div', { class: 'stack' }, form, typesSection, dataSection) });
}
