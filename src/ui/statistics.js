/**
 * Statistics (physical objects, not measurements) and display filter (§9, §5).
 * The filter only affects the map display – never deduplication.
 */
import { sortTypes, typeDisplay } from '../domain/types.js';
import { NO_TYPE } from '../infrastructure/geojson.js';
import { fmtBytes, h } from './dom.js';
import { svgIcon } from './icons.js';
import { openSheet } from './sheet.js';

/**
 * @param {object} ctx
 * @param {import('../application.js').Application} ctx.app
 * @param {Set<string>|null} ctx.filter
 * @param {(f: Set<string>|null) => void} ctx.setFilter
 */
export function openStatistics({ app, filter, setFilter }) {
  const stats = app.statistics();
  const settings = app.settings;
  const keys = new Set([...settings.typeClassification.types.map((t) => t.id), ...stats.byType.keys()].map((k) => k ?? NO_TYPE));
  const ordered = [...sortTypes(settings.typeClassification.types).map((t) => t.id), ...[...keys].filter((k) => k !== NO_TYPE && !settings.typeClassification.types.some((t) => t.id === k)), NO_TYPE];
  const current = filter ? new Set(filter) : new Set(ordered);

  const rows = ordered.map((key) => {
    const typeId = key === NO_TYPE ? null : key;
    const d = typeDisplay(settings, typeId);
    const count = stats.byType.get(typeId) ?? 0;
    const cb = h('input', { type: 'checkbox', checked: current.has(key), 'data-testid': `filter-${key}` });
    cb.addEventListener('change', () => {
      if (cb.checked) current.add(key);
      else current.delete(key);
      setFilter(current.size === ordered.length ? null : new Set(current));
    });
    return h(
      'tr',
      {},
      h('td', {}, h('label', { class: 'check' }, cb, svgIcon(d.icon, { color: d.color, size: 18 }), ' ', d.name, d.enabled ? '' : ' (archiviert)')),
      h('td', { class: 'num', 'data-testid': `stat-${key}` }, String(count)),
    );
  });

  openSheet({
    title: 'Statistik & Filter',
    id: 'stats-sheet',
    content: h(
      'div',
      { class: 'stack' },
      h(
        'dl',
        { class: 'facts' },
        h('dt', {}, 'Eindeutige Laternen'),
        h('dd', { 'data-testid': 'stat-total' }, String(stats.lights)),
        h('dt', {}, 'Messungen gesamt'),
        h('dd', {}, String(stats.measurements)),
        h('dt', {}, 'Offene Erfassungen'),
        h('dd', {}, String(stats.pending)),
        h('dt', {}, 'Speicherbedarf'),
        h('dd', {}, fmtBytes(app.repo.sizeBytes()), app.repo.sizeWarning ? ' ⚠ groß – bitte exportieren' : ''),
      ),
      h('h3', {}, 'Laternen pro Typ'),
      h('p', { class: 'muted' }, 'Häkchen steuern nur die Kartenanzeige. Die Duplikatprüfung berücksichtigt immer alle Laternen.'),
      h('table', { class: 'stats' }, h('tbody', {}, rows)),
    ),
  });
}
