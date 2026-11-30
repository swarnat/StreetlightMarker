/**
 * Capture buttons (SPECIFICATION §4.2): layout depends on type configuration.
 *  - untyped: ← LINKS | RECHTS →
 *  - one active type: two buttons labelled with the type
 *  - two active types: 2×2 grid
 *  - more: compact type selector + two direction buttons
 */
import { captureLayout } from '../domain/types.js';
import { clear, h } from './dom.js';
import { svgIcon } from './icons.js';

export function createCaptureView(root, { onCapture }) {
  let selectedTypeId = null;
  let layoutKey = '';
  let enabled = false;
  const buttons = [];
  const reasonEl = h('p', { class: 'capture-reason', role: 'status', 'aria-live': 'polite', 'data-testid': 'capture-reason' });

  function makeButton(side, type) {
    const arrowL = side === 'left' ? '← ' : '';
    const arrowR = side === 'right' ? ' →' : '';
    const label = type ? type.name : side === 'left' ? 'LINKS' : 'RECHTS';
    const btn = h(
      'button',
      {
        type: 'button',
        class: `capture-btn capture-${side}`,
        dataset: { side, type: type?.id ?? '' },
        'data-testid': `capture-${side}${type ? `-${type.id}` : ''}`,
        'aria-label': `Laterne ${side === 'left' ? 'links' : 'rechts'}${type ? ` – ${type.name}` : ''} erfassen`,
        style: type ? { '--type-color': type.color } : undefined,
        onclick: () => {
          const typeId = btn.dataset.type || selectedTypeId || null;
          onCapture(side, typeId, btn);
        },
      },
      h('span', { class: 'capture-label' }, arrowL, type ? svgIcon(type.icon, { color: type.color, size: 22 }) : null, h('span', { class: 'capture-text' }, label), arrowR),
    );
    buttons.push(btn);
    return btn;
  }

  /** Re-renders only when the layout actually changes. */
  function render(settings) {
    const layout = captureLayout(settings);
    const key = JSON.stringify([layout.mode, layout.types.map((t) => [t.id, t.name, t.color, t.icon])]);
    if (key === layoutKey) return;
    layoutKey = key;
    buttons.length = 0;
    clear(root);
    root.dataset.mode = layout.mode;
    if (!layout.types.some((t) => t.id === selectedTypeId)) {
      const def = layout.types.find((t) => t.id === settings.typeClassification.defaultTypeId) ?? layout.types[0];
      selectedTypeId = def?.id ?? null;
    }
    const grid = h('div', { class: 'capture-grid' });
    if (layout.mode === 'untyped') {
      grid.append(makeButton('left', null), makeButton('right', null));
    } else if (layout.mode === 'single') {
      grid.append(makeButton('left', layout.types[0]), makeButton('right', layout.types[0]));
    } else if (layout.mode === 'grid') {
      for (const t of layout.types) grid.append(makeButton('left', t), makeButton('right', t));
    } else {
      const select = h(
        'div',
        { class: 'type-select', role: 'radiogroup', 'aria-label': 'Laternentyp' },
        layout.types.map((t) =>
          h(
            'button',
            {
              type: 'button',
              role: 'radio',
              class: 'type-chip',
              'aria-checked': String(t.id === selectedTypeId),
              'data-testid': `type-chip-${t.id}`,
              style: { '--type-color': t.color },
              onclick: (e) => {
                selectedTypeId = t.id;
                select.querySelectorAll('.type-chip').forEach((c) => c.setAttribute('aria-checked', String(c === e.currentTarget)));
              },
            },
            svgIcon(t.icon, { color: t.color, size: 18 }),
            h('span', {}, t.name),
          ),
        ),
      );
      root.append(select);
      grid.append(makeButton('left', null), makeButton('right', null));
    }
    root.append(grid, reasonEl);
    setEnabled(enabled, []);
  }

  function setEnabled(ok, reasons) {
    enabled = ok;
    for (const b of buttons) b.disabled = !ok;
    reasonEl.textContent = ok ? '' : reasons.length ? `Gesperrt: ${reasons.join(' · ')}` : '';
    root.classList.toggle('is-disabled', !ok);
  }

  function flash(btn, kind) {
    btn.classList.remove('flash-ok', 'flash-review', 'flash-error');
    void btn.offsetWidth; // restart animation
    btn.classList.add(`flash-${kind}`);
    setTimeout(() => btn.classList.remove(`flash-${kind}`), 700);
  }

  return { render, setEnabled, flash };
}
