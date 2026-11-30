import { beforeEach, describe, expect, it } from 'vitest';
import { Application } from '../../src/application.js';
import { destinationPoint } from '../../src/domain/geometry.js';
import { createSimulatedGpsAdapter } from '../../src/infrastructure/gps.js';
import { Repository } from '../../src/infrastructure/storage.js';
import { MemoryStorage, ORIGIN, T0, quotaError } from './helpers.js';

function setup() {
  const storage = new MemoryStorage();
  const repo = new Repository({ storage });
  repo.load();
  const gps = createSimulatedGpsAdapter();
  const clock = { t: T0 };
  let n = 0;
  const app = new Application({ repository: repo, gps, now: () => clock.t, idGen: () => `uuid-${++n}`, setInterval: null, clearInterval: null });
  app.startGps();
  /** Drive north with native heading at 10 m/s, `seconds` fixes. Returns final position. */
  const drive = (start = ORIGIN, seconds = 2, bearing = 0, accuracy = 4) => {
    let p = start;
    for (let i = 0; i < seconds; i += 1) {
      clock.t += 1000;
      gps.push({ ...p, accuracy, heading: bearing, speed: 10, timestamp: clock.t });
      p = destinationPoint(p, bearing, 10);
    }
    return p;
  };
  return { storage, repo, gps, clock, app, drive };
}

describe('Application capture flow', () => {
  let ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it('blocks capture without a GPS fix and gives a reason', () => {
    const r = ctx.app.capture('left');
    expect(r.status).toBe('blocked');
    expect(r.reasons).toContain('Noch keine GPS-Position');
  });

  it('creates a light, then reload keeps it', () => {
    ctx.drive();
    const r = ctx.app.capture('right');
    expect(r.status).toBe('created');
    const again = new Repository({ storage: ctx.storage });
    again.load();
    expect(again.state.lights).toHaveLength(1);
    expect(again.state.lights[0].measurements[0].side).toBe('right');
  });

  it('double tap on the same button within 300 ms is ignored, other side is not blocked', () => {
    ctx.drive();
    expect(ctx.app.capture('right').status).toBe('created');
    expect(ctx.app.capture('right').status).toBe('locked');
    expect(ctx.app.capture('left').status).toBe('created');
    ctx.clock.t += 20000; // drive on: 200 m in 20 s
    ctx.drive(destinationPoint(ORIGIN, 0, 200), 1);
    expect(ctx.app.capture('right').status).toBe('created');
    const ids = ctx.repo.state.lights.flatMap((l) => l.measurements.map((m) => m.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('re-checks readiness on press: stale position blocks', () => {
    ctx.drive();
    ctx.clock.t += 3500;
    expect(ctx.app.capture('left').reasons[0]).toMatch(/veraltet/);
  });

  it('auto-assigns a repeated capture and can undo it as a new revision', () => {
    const p = ctx.drive(ORIGIN, 1);
    ctx.app.capture('right');
    ctx.clock.t += 400;
    ctx.gps.push({ ...ORIGIN, latitude: ORIGIN.latitude + 0.000005, accuracy: 4, heading: 0, speed: 10, timestamp: ctx.clock.t });
    const r = ctx.app.capture('right');
    expect(r.status).toBe('assigned');
    expect(ctx.repo.state.lights).toHaveLength(1);
    expect(ctx.repo.state.lights[0].measurements).toHaveLength(2);
    const rev = ctx.repo.state.revision;
    ctx.app.undo();
    expect(ctx.repo.state.revision).toBe(rev + 1);
    expect(ctx.repo.state.lights[0].measurements).toHaveLength(1);
    expect(p).toBeTruthy();
  });

  it('"trotzdem neu anlegen" after auto-assignment restores the light and stores a distinct pair', () => {
    ctx.drive(ORIGIN, 1);
    ctx.app.capture('right');
    ctx.clock.t += 400;
    ctx.gps.push({ ...ORIGIN, accuracy: 4, heading: 0, speed: 10, timestamp: ctx.clock.t });
    const r = ctx.app.capture('right');
    const newId = ctx.app.detachAsNew(r.lightId, r.measurementId);
    expect(ctx.repo.state.lights).toHaveLength(2);
    expect(ctx.repo.state.lights.find((l) => l.id === r.lightId).measurements).toHaveLength(1);
    expect(ctx.repo.state.distinctPairs).toHaveLength(1);
    expect(ctx.repo.state.distinctPairs[0]).toContain(newId);
  });

  it('ambiguous capture becomes an open capture; further captures stay possible; resolution works', () => {
    ctx.drive(ORIGIN, 1);
    ctx.app.capture('right');
    ctx.clock.t += 400;
    // 5 m further → inside review radius but outside near radius
    ctx.gps.push({ ...destinationPoint(ORIGIN, 0, 5), accuracy: 4, heading: 0, speed: 10, timestamp: ctx.clock.t });
    const r = ctx.app.capture('right');
    expect(r.status).toBe('review');
    expect(ctx.repo.state.pendingCaptures).toHaveLength(1);
    // further capture elsewhere works while the review is open
    ctx.clock.t += 10000;
    ctx.gps.push({ ...destinationPoint(ORIGIN, 0, 100), accuracy: 4, heading: 0, speed: 10, timestamp: ctx.clock.t });
    expect(ctx.app.capture('left').status).toBe('created');
    // resolve: create anyway → distinct pair against the nearby light
    const info = ctx.app.pendingCandidates(r.measurementId);
    expect(info.lights).toHaveLength(1);
    const newId = ctx.app.resolvePending(r.measurementId, { action: 'create' });
    expect(ctx.repo.state.pendingCaptures).toHaveLength(0);
    expect(ctx.repo.state.distinctPairs).toEqual([[info.lights[0].light.id, newId].sort()]);
  });

  it('a failing storage commit changes neither counter nor confirmed lights', () => {
    ctx.drive();
    ctx.storage.failNext = quotaError();
    const r = ctx.app.capture('right');
    expect(r.status).toBe('error');
    expect(r.error.kind).toBe('quota');
    expect(ctx.repo.state.lights).toHaveLength(0);
    expect(ctx.app.statistics().lights).toBe(0);
    expect(ctx.app.canUndo).toBe(false);
  });

  it('undo after type change and after merge', () => {
    ctx.drive(ORIGIN, 1);
    const a = ctx.app.capture('right').lightId;
    ctx.clock.t += 3000;
    ctx.gps.push({ ...destinationPoint(ORIGIN, 0, 30), accuracy: 4, heading: 0, speed: 10, timestamp: ctx.clock.t });
    const b = ctx.app.capture('right').lightId;
    ctx.app.updateTypeClassification({ enabled: true });
    ctx.app.setLightType(a, 'christmas_star');
    expect(ctx.repo.state.lights.find((l) => l.id === a).typeId).toBe('christmas_star');
    ctx.app.undo();
    expect(ctx.repo.state.lights.find((l) => l.id === a).typeId).toBe('standard');
    ctx.app.mergeLights({ keepId: a, removeId: b, typeId: 'standard', position: 'keep' });
    expect(ctx.repo.state.lights).toHaveLength(1);
    expect(ctx.repo.state.lights[0].measurements).toHaveLength(2);
    ctx.app.undo();
    expect(ctx.repo.state.lights).toHaveLength(2);
  });

  it('type conflict on resolution needs an explicit decision and keeps history', () => {
    ctx.app.updateTypeClassification({ enabled: true });
    ctx.drive(ORIGIN, 1);
    const a = ctx.app.capture('right', 'standard').lightId;
    ctx.clock.t += 400;
    ctx.gps.push({ ...ORIGIN, accuracy: 4, heading: 0, speed: 10, timestamp: ctx.clock.t });
    const r = ctx.app.capture('right', 'christmas_star');
    expect(r.status).toBe('review');
    expect(r.reasons).toContain('Typkonflikt');
    expect(() => ctx.app.resolvePending(r.measurementId, { action: 'assign', lightId: a })).toThrow(/Typkonflikt/);
    ctx.app.resolvePending(r.measurementId, { action: 'assign', lightId: a, typeResolution: 'adopt' });
    const L = ctx.repo.state.lights[0];
    expect(ctx.repo.state.lights).toHaveLength(1);
    expect(L.typeId).toBe('christmas_star');
    expect(L.measurements.map((m) => m.observedTypeId)).toEqual(['standard', 'christmas_star']);
  });

  it('disabling typing captures untyped and keeps existing types', () => {
    ctx.app.updateTypeClassification({ enabled: true });
    ctx.drive(ORIGIN, 1);
    ctx.app.capture('right', 'christmas_star');
    ctx.app.updateTypeClassification({ enabled: false });
    ctx.clock.t += 5000;
    ctx.gps.push({ ...destinationPoint(ORIGIN, 0, 50), accuracy: 4, heading: 0, speed: 10, timestamp: ctx.clock.t });
    ctx.app.capture('right', 'christmas_star');
    expect(ctx.repo.state.lights.map((l) => l.typeId)).toEqual(['christmas_star', null]);
    expect(ctx.repo.state.settings.typeClassification.types).toHaveLength(2);
  });

  it('used types cannot be deleted, unused can; settings validation rejects invalid values', () => {
    ctx.app.updateTypeClassification({ enabled: true });
    ctx.drive(ORIGIN, 1);
    ctx.app.capture('right', 'christmas_star');
    expect(() => ctx.app.deleteType('christmas_star')).toThrow(/archiviert/);
    const id = ctx.app.addType({ name: 'LED', color: '#2563EB', icon: 'bolt' });
    ctx.app.deleteType(id);
    expect(ctx.repo.state.settings.typeClassification.types.map((t) => t.id)).not.toContain(id);
    expect(() => ctx.app.updateSettings({ offsetLeftMeters: -3 })).toThrow();
  });

  it('import of a backup replaces the inventory and is marked as exported', () => {
    ctx.drive(ORIGIN, 1);
    ctx.app.capture('right');
    const exp = ctx.app.buildExport({ full: true });
    ctx.app.clearInventory();
    expect(ctx.repo.state.lights).toHaveLength(0);
    return import('../../src/infrastructure/geojson.js').then(({ parseImport }) => {
      const parsed = parseImport(exp.text);
      ctx.app.importBackup(parsed.store);
      expect(ctx.repo.state.lights).toHaveLength(1);
      expect(ctx.repo.hasUnexportedChanges).toBe(false);
    });
  });

  it('archiving (disabling) the default type keeps a valid default and keeps the type config', () => {
    ctx.app.updateTypeClassification({ enabled: true });
    ctx.app.updateType('standard', { enabled: false });
    const tc = ctx.repo.state.settings.typeClassification;
    expect(tc.defaultTypeId).toBe('christmas_star');
    expect(tc.types.find((t) => t.id === 'standard')).toMatchObject({ enabled: false, name: 'Normale Straßenlaterne' });
    expect(() => ctx.app.updateType('christmas_star', { enabled: false })).toThrow(/mindestens ein Typ/);
  });

  it('type ids are immutable on rename', () => {
    ctx.app.updateType('standard', { id: 'hacked', name: 'Umbenannt' });
    expect(ctx.repo.state.settings.typeClassification.types[0]).toMatchObject({ id: 'standard', name: 'Umbenannt' });
  });
});

