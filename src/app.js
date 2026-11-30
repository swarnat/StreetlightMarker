/**
 * Entry point: wires browser adapters, application layer and UI modules.
 */
import './styles/app.css';
import { Application } from './application.js';
import { headingSourceLabel, h, clear } from './ui/dom.js';
import { createCaptureView } from './ui/capture.js';
import { createMapView } from './ui/map.js';
import { openEditor, describeNeighbours } from './ui/editor.js';
import { openReview } from './ui/review.js';
import { openSettings } from './ui/settings.js';
import { openStatistics } from './ui/statistics.js';
import { closeSheet, confirmSheet, openSheet } from './ui/sheet.js';
import { downloadRaw, exportFull, openExport, pickImport } from './ui/data.js';
import { createGeolocationAdapter, createSimulatedGpsAdapter } from './infrastructure/gps.js';
import { Repository, StorageError } from './infrastructure/storage.js';
import { createWakeLock } from './infrastructure/wake-lock.js';
import { positionReviewNeeded } from './domain/streetlights.js';

/* ---------- bootstrapping ---------- */

let storage = null;
try {
  storage = window.localStorage;
} catch {
  storage = null;
}
const repository = new Repository({ storage });
const loadResult = repository.load();

// Injectable GPS: a simulation adapter can be requested by tests/demos before load.
const simulate = window.__SLM_SIMULATE_GPS__ === true;
const gps = simulate ? createSimulatedGpsAdapter() : createGeolocationAdapter();
const app = new Application({ repository, gps });
if (simulate) window.__slm = { app, gps, repository };

/* ---------- DOM references ---------- */

const $ = (id) => document.getElementById(id);
const els = {
  gpsBtn: $('gps-btn'),
  gpsText: $('gps-text'),
  heading: $('heading-text'),
  speed: $('speed-text'),
  count: $('count-text'),
  pendingBadge: $('pending-badge'),
  banners: $('banners'),
  toast: $('toast'),
  undo: $('undo-btn'),
  review: $('review-btn'),
  stats: $('stats-btn'),
  export: $('export-btn'),
  settings: $('settings-btn'),
  recenter: $('recenter-btn'),
  mapNotice: $('map-notice'),
  editBar: $('edit-bar'),
  gpsStart: $('gps-start'),
};

/* ---------- feedback ---------- */

let toastTimer = null;
function toast(message, kind = 'ok', actions = [], ms = 3500) {
  clearTimeout(toastTimer);
  clear(els.toast).append(
    h('span', { class: 'toast-msg' }, message),
    ...actions.map((a) => h('button', { class: 'btn btn-small', type: 'button', onclick: () => { a.onClick(); hideToast(); } }, a.label)),
  );
  els.toast.className = `toast show ${kind}`;
  els.toast.hidden = false;
  toastTimer = setTimeout(hideToast, actions.length ? Math.max(ms, 6000) : ms);
}
function hideToast() {
  els.toast.classList.remove('show');
  els.toast.hidden = true;
}

function describeError(err) {
  if (err instanceof StorageError) return err.message;
  return err?.message ?? String(err);
}

/** Runs an action; on error shows it and returns false. Never shows success on failure. */
function run(fn, okMsg) {
  try {
    fn();
    if (okMsg) toast(okMsg, 'ok');
    render();
    return true;
  } catch (err) {
    toast(describeError(err), 'error', [], 6000);
    render();
    return false;
  }
}

/* ---------- views ---------- */

let displayFilter = null; // Set of type keys or null (all) – display only

const mapView = createMapView($('map'), {
  onLightClick: (id) => openEditor(id, editorCtx),
  onPendingClick: (id) => openReview(reviewCtx, 'pending', id),
  onFollowChange: (f) => els.recenter.classList.toggle('active', !f),
  onTileStatus: (s) => {
    els.mapNotice.textContent = s.message;
    els.mapNotice.hidden = s.ok;
  },
});

const captureView = createCaptureView($('capture'), {
  onCapture: (side, typeId, btn) => {
    const r = app.capture(side, typeId, `${side}:${btn.dataset.type}`);
    switch (r.status) {
      case 'locked':
        return;
      case 'blocked':
        captureView.flash(btn, 'error');
        toast(`Nicht erfasst: ${r.reasons.join(' · ')}`, 'error');
        break;
      case 'error':
        captureView.flash(btn, 'error');
        toast(`NICHT gespeichert: ${describeError(r.error)}`, 'error', [{ label: 'Exportieren', onClick: () => exportFull({ app, toast }) }], 8000);
        break;
      case 'created':
        captureView.flash(btn, 'ok');
        vibrate(30);
        toast(`✓ Neue Laterne ${side === 'left' ? 'links' : 'rechts'} (${app.store.lights.length})`, 'ok');
        break;
      case 'assigned':
        captureView.flash(btn, 'ok');
        vibrate([20, 40, 20]);
        toast(`✓ Bestehender Laterne zugeordnet (${r.distance.toFixed(1)} m)${r.positionReview ? ' – Position prüfen' : ''}`, 'ok', [
          { label: 'Rückgängig', onClick: () => run(() => app.undo(), 'Rückgängig gemacht') },
          { label: 'Trotzdem neu', onClick: () => run(() => app.detachAsNew(r.lightId, r.measurementId), 'Als neue Laterne angelegt') },
        ]);
        break;
      case 'review':
        captureView.flash(btn, 'review');
        vibrate([60, 60, 60]);
        toast(`⚠ Zur Prüfung gespeichert: ${r.reasons.join(' · ')}`, 'warn', [{ label: 'Prüfen', onClick: () => openReview(reviewCtx, 'pending', r.measurementId) }], 6000);
        break;
      default:
    }
    render();
  },
});

function vibrate(pattern) {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch {
    /* optional */
  }
}

const reviewCtx = {
  app,
  run,
  focus: (positions) => {
    closeSheet();
    mapView.focus(positions);
  },
};

const editorCtx = { app, run, startMove };

let movingId = null;
function startMove(id) {
  if (!mapView.startEdit(id)) {
    toast('Karte nicht verfügbar – Verschieben nicht möglich', 'error');
    return;
  }
  movingId = id;
  els.editBar.hidden = false;
}
function endMove(save) {
  const pos = mapView.endEdit(save);
  const id = movingId;
  movingId = null;
  els.editBar.hidden = true;
  if (save && pos && id) {
    let near = [];
    if (run(() => (near = app.moveLight(id, pos)), 'Position gespeichert') && near.length) {
      toast(`Andere Laternen im Prüfbereich: ${describeNeighbours(near)}`, 'warn', [{ label: 'Duplikate', onClick: () => openReview(reviewCtx, 'duplicates') }], 7000);
    }
  }
  render();
}
$('edit-save').addEventListener('click', () => endMove(true));
$('edit-cancel').addEventListener('click', () => endMove(false));

const wakeLock = createWakeLock({ onChange: (s) => s.error && toast(`Wake Lock: ${s.error}`, 'warn') });

const settingsCtx = {
  app,
  run,
  view: {
    trackEnabled: () => app.trackEnabled,
    setTrack: (on) => {
      app.setTrackEnabled(on);
      render();
    },
    wakeLock,
    setWakeLock: (on) => (on ? wakeLock.enable() : wakeLock.disable()),
  },
  data: {
    openExport: () => openExport({ app, toast, openReview: () => openReview(reviewCtx, 'pending') }),
    pickImport: () => pickImport({ app, toast, onDone: () => { closeSheet(); render(); } }),
    clearAll: async () => {
      const n = app.store.lights.length;
      const exportBtn = h('button', { class: 'btn btn-block', type: 'button', onclick: () => exportFull({ app, toast }) }, 'Vorher vollständig exportieren');
      const ok = await confirmSheet({ title: 'Alle Laternen löschen?', message: `${n} Laternen und alle offenen Erfassungen werden gelöscht. Einstellungen bleiben erhalten.`, confirmLabel: 'Endgültig löschen', danger: true, extra: exportBtn });
      if (ok) run(() => app.clearInventory(), 'Alle Laternen gelöscht');
    },
  },
};

/* ---------- toolbar ---------- */

els.gpsBtn.addEventListener('click', () => toggleGps());
els.gpsStart.addEventListener('click', () => toggleGps(true));
function toggleGps(forceStart = false) {
  if (app.gpsActive && !forceStart) app.stopGps();
  else app.startGps();
  render();
}
els.undo.addEventListener('click', () => {
  const label = app.undoLabel;
  run(() => app.undo(), `Rückgängig: ${label}`);
});
els.review.addEventListener('click', () => openReview(reviewCtx, 'pending'));
els.stats.addEventListener('click', () =>
  openStatistics({
    app,
    filter: displayFilter,
    setFilter: (f) => {
      displayFilter = f;
      render();
    },
  }),
);
els.export.addEventListener('click', () => settingsCtx.data.openExport());
els.settings.addEventListener('click', () => openSettings(settingsCtx));
els.recenter.addEventListener('click', () => mapView.recenter(app.fix));

/* ---------- rendering ---------- */

function renderBanners(readiness) {
  const list = [];
  if (repository.blocked) {
    const b = repository.blocked;
    list.push({
      kind: 'error',
      text: b.message,
      action: b.reason === 'conflict' ? { label: 'Neu laden', onClick: () => location.reload() } : { label: 'Optionen', onClick: () => showStorageProblem() },
    });
  }
  if (app.gpsError) list.push({ kind: 'error', text: `GPS: ${app.gpsError.message}`, testid: `gps-error-${app.gpsError.kind}` });
  if (app.lastRejected) list.push({ kind: 'warn', text: `GPS-Messung verworfen: ${app.lastRejected}` });
  if (app.gpsActive && app.fix && !readiness.ok) list.push({ kind: 'warn', text: readiness.reasons.join(' · '), testid: 'readiness-warning' });
  if (repository.sizeWarning) list.push({ kind: 'warn', text: 'Speicher fast voll – bitte exportieren.', action: { label: 'Export', onClick: () => settingsCtx.data.openExport() } });
  const pend = app.store.pendingCaptures.length;
  if (pend) list.push({ kind: 'info', text: `${pend} offene Erfassung(en) zur Prüfung`, action: { label: 'Prüfen', onClick: () => openReview(reviewCtx, 'pending') }, testid: 'pending-banner' });

  const key = JSON.stringify(list.map((b) => [b.kind, b.text]));
  if (key === els.banners.dataset.key) return;
  els.banners.dataset.key = key;
  clear(els.banners).append(
    ...list.map((b) =>
      h(
        'div',
        { class: `banner ${b.kind}`, role: b.kind === 'error' ? 'alert' : 'status', 'data-testid': b.testid },
        h('span', {}, b.text),
        b.action ? h('button', { class: 'btn btn-small', type: 'button', onclick: b.action.onClick }, b.action.label) : null,
      ),
    ),
  );
}

function setCaptureState(readiness) {
  // When GPS is off the "GPS starten" button covers the capture area – no reason text needed.
  const reasons = repository.blocked ? [repository.blocked.message] : app.gpsActive ? readiness.reasons : [];
  captureView.setEnabled(readiness.ok && !repository.blocked, reasons);
}

function render() {
  const s = app.store;
  const fix = app.fix;
  const heading = app.heading();
  const readiness = app.readiness();

  // header
  els.gpsBtn.setAttribute('aria-pressed', String(app.gpsActive));
  els.gpsBtn.dataset.state = !app.gpsActive ? 'off' : app.gpsError ? 'error' : !fix ? 'waiting' : readiness.ok ? 'ok' : 'warn';
  els.gpsText.textContent = !app.gpsActive ? 'GPS aus' : fix ? `GPS ±${Math.round(fix.accuracy)} m` : 'GPS …';
  els.heading.textContent = heading ? `${Math.round(heading.heading)}° ${headingSourceLabel(heading.source)}` : 'Richtung –';
  els.heading.dataset.source = heading?.source ?? 'none';
  els.speed.textContent = fix && fix.speed !== null ? `${Math.round(fix.speed * 3.6)} km/h` : '';
  els.count.textContent = `${s.lights.length} ${s.lights.length === 1 ? 'Laterne' : 'Laternen'}`;
  els.pendingBadge.textContent = s.pendingCaptures.length ? `${s.pendingCaptures.length} offen` : '';
  els.pendingBadge.hidden = !s.pendingCaptures.length;
  els.gpsStart.hidden = app.gpsActive;

  // capture
  captureView.render(s.settings);
  setCaptureState(readiness);

  // actions
  els.undo.disabled = !app.canUndo;
  els.undo.title = app.undoLabel ? `Rückgängig: ${app.undoLabel}` : 'Nichts rückgängig zu machen';
  els.review.querySelector('.count').textContent = s.pendingCaptures.length ? String(s.pendingCaptures.length) : '';
  els.export.classList.toggle('attention', repository.hasUnexportedChanges);

  // map
  const flagged = new Set(s.lights.filter((l) => positionReviewNeeded(l)).map((l) => l.id));
  mapView.setLights(s.lights, { settings: s.settings, highlightId: app.highlightId, filter: displayFilter, flagged });
  mapView.setPending(s.pendingCaptures);
  mapView.setPosition(fix, heading, Boolean(fix) && readiness.positionAgeMs > s.settings.maxPositionAgeMs);
  mapView.setTrack(app.trackEnabled ? app.track : []);

  renderBanners(readiness);
}

app.subscribe((change) => {
  if (change.type === 'tick') {
    // lightweight periodic re-evaluation so stale fixes do not stay valid
    const readiness = app.readiness();
    setCaptureState(readiness);
    renderBanners(readiness);
    const heading = app.heading();
    els.heading.textContent = heading ? `${Math.round(heading.heading)}° ${headingSourceLabel(heading.source)}` : 'Richtung –';
    els.heading.dataset.source = heading?.source ?? 'none';
    els.gpsBtn.dataset.state = !app.gpsActive ? 'off' : app.gpsError ? 'error' : !app.fix ? 'waiting' : readiness.ok ? 'ok' : 'warn';
    return;
  }
  render();
});

window.addEventListener('storage', (e) => {
  if (repository.handleStorageEvent(e)) render();
});

/* ---------- storage problems on load ---------- */

function showStorageProblem() {
  const raw = repository.readRaw();
  const b = repository.blocked;
  openSheet({
    title: 'Gespeicherte Daten',
    id: 'storage-problem',
    content: h(
      'div',
      { class: 'stack' },
      h('p', { class: 'notice error' }, b?.message ?? 'Problem mit gespeicherten Daten'),
      loadResult.errors?.length ? h('details', {}, h('summary', {}, 'Details'), h('ul', { class: 'errors' }, loadResult.errors.slice(0, 20).map((e) => h('li', {}, e)))) : null,
      h('p', {}, 'Die Originaldaten wurden NICHT verändert. Sichern Sie zuerst die Rohdaten.'),
      raw !== null ? h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-testid': 'raw-export', onclick: () => downloadRaw(raw) }, 'Rohdaten exportieren') : null,
      h('button', { class: 'btn btn-block', type: 'button', onclick: () => pickImport({ app, toast, onDone: () => { closeSheet(); render(); } }) }, 'Aus Sicherung wiederherstellen …'),
      b?.reason !== 'unavailable'
        ? h(
            'button',
            {
              class: 'btn btn-danger btn-block',
              type: 'button',
              onclick: async () => {
                if (await confirmSheet({ title: 'Daten verwerfen?', message: 'Die beschädigten Daten werden überschrieben. Haben Sie die Rohdaten exportiert?', confirmLabel: 'Verwerfen und neu beginnen', danger: true })) {
                  run(() => app.resetCorruptStorage(), 'Neu begonnen');
                }
              },
            },
            'Verwerfen und neu beginnen',
          )
        : null,
    ),
  });
}

/* ---------- PWA ---------- */

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}service-worker.js`)
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          w?.addEventListener('statechange', () => {
            if (w.state === 'installed' && navigator.serviceWorker.controller) {
              toast('Neue App-Version verfügbar. Daten bleiben erhalten.', 'info', [{ label: 'Neu laden', onClick: () => location.reload() }], 15000);
            }
          });
        });
      })
      .catch(() => {
        /* offline support unavailable – app still works online */
      });
  });
}

/* ---------- start ---------- */

render();
if (['corrupt', 'invalid', 'newer', 'unavailable'].includes(loadResult.status)) showStorageProblem();
else if (loadResult.status === 'migrated') toast('Gespeicherte Daten wurden auf das aktuelle Format aktualisiert.', 'info');

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') render();
});
window.addEventListener('resize', () => mapView.invalidate());
