/**
 * Bottom sheet / full-height scrollable panel used for settings, review,
 * editor, statistics and data dialogs. Only one sheet is open at a time.
 */
import { clear, h } from './dom.js';

let current = null;

export function openSheet({ title, content, onClose, id = 'sheet', modal = false }) {
  closeSheet();
  const root = document.getElementById('sheet-root');
  const body = h('div', { class: 'sheet-body' }, content);
  const closeBtn = modal ? null : h('button', { class: 'btn btn-ghost sheet-close', type: 'button', 'aria-label': 'Schließen', onclick: () => closeSheet() }, '✕');
  const panel = h(
    'section',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, id },
    h('header', { class: 'sheet-head' }, h('h2', {}, title), closeBtn),
    body,
  );
  const backdrop = h('div', { class: 'sheet-backdrop', onclick: () => !modal && closeSheet() });
  clear(root).append(backdrop, panel);
  root.hidden = false;
  current = { onClose, panel, body };
  panel.querySelector('button, input, select, textarea')?.focus({ preventScroll: true });
  return { panel, body, setContent: (c) => clear(body).append(c) };
}

export function closeSheet() {
  if (!current) return;
  const { onClose } = current;
  current = null;
  const root = document.getElementById('sheet-root');
  clear(root);
  root.hidden = true;
  onClose?.();
}

export function isSheetOpen(id) {
  return Boolean(current && (!id || current.panel.id === id));
}

/** Simple confirm dialog inside a sheet; resolves true/false. */
export function confirmSheet({ title, message, confirmLabel = 'OK', danger = false, extra = null }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      closeSheet();
      resolve(v);
    };
    openSheet({
      title,
      id: 'confirm-sheet',
      onClose: () => finish(false),
      content: h(
        'div',
        { class: 'stack' },
        h('p', {}, message),
        extra,
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: () => finish(false) }, 'Abbrechen'),
          h('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, type: 'button', 'data-testid': 'confirm-ok', onclick: () => finish(true) }, confirmLabel),
        ),
      ),
    });
  });
}
