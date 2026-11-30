import { describe, expect, it } from 'vitest';
import { STORAGE_KEY, createEmptyStore } from '../../src/config/defaults.js';
import { Repository, StorageError, migrateStore } from '../../src/infrastructure/storage.js';
import { MemoryStorage, light, measurement, quotaError } from './helpers.js';

const repoWith = (init) => {
  const storage = new MemoryStorage(init);
  const repo = new Repository({ storage });
  return { storage, repo, status: repo.load() };
};

describe('Repository', () => {
  it('starts empty without writing anything', () => {
    const { storage, status, repo } = repoWith();
    expect(status.status).toBe('new');
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    expect(repo.state.lights).toEqual([]);
  });

  it('commits with one setItem, bumps revision and survives a reload', () => {
    const { storage, repo } = repoWith();
    const L = light();
    repo.commit((s) => ({ ...s, lights: [L] }));
    expect(repo.state.revision).toBe(1);
    const again = new Repository({ storage });
    expect(again.load().status).toBe('ok');
    expect(again.state.lights[0].id).toBe(L.id);
    expect(again.state.revision).toBe(1);
  });

  it('keeps pending captures across reloads', () => {
    const { storage, repo } = repoWith();
    const m = measurement();
    repo.commit((s) => ({ ...s, pendingCaptures: [m] }));
    const again = new Repository({ storage });
    again.load();
    expect(again.state.pendingCaptures).toEqual([m]);
  });

  it('migrates an unversioned (v0) state', () => {
    const L = light();
    const { repo, status } = repoWith({ [STORAGE_KEY]: JSON.stringify({ lights: [L] }) });
    expect(status.status).toBe('migrated');
    expect(repo.state.schemaVersion).toBe(1);
    expect(repo.state.lights[0].id).toBe(L.id);
    expect(repo.state.settings.dedup).toEqual({ nearMeters: 3, reviewMeters: 8 });
  });

  it('never overwrites corrupt JSON and blocks commits', () => {
    const { storage, repo, status } = repoWith({ [STORAGE_KEY]: '{"lights": [' });
    expect(status.status).toBe('corrupt');
    expect(() => repo.commit((s) => ({ ...s, lights: [light()] }))).toThrow(StorageError);
    expect(storage.getItem(STORAGE_KEY)).toBe('{"lights": [');
    expect(repo.readRaw()).toBe('{"lights": [');
  });

  it('rejects data from a newer schema without overwriting', () => {
    const raw = JSON.stringify({ ...createEmptyStore(), schemaVersion: 99 });
    const { repo, status, storage } = repoWith({ [STORAGE_KEY]: raw });
    expect(status.status).toBe('newer');
    expect(() => repo.commit((s) => s === s && { ...s })).toThrow();
    expect(storage.getItem(STORAGE_KEY)).toBe(raw);
  });

  it('on QuotaExceededError keeps the previous state and existing data', () => {
    const { storage, repo } = repoWith();
    repo.commit((s) => ({ ...s, lights: [light()] }));
    const before = storage.getItem(STORAGE_KEY);
    const stateBefore = repo.state;
    storage.failNext = quotaError();
    let err;
    try {
      repo.commit((s) => ({ ...s, lights: [...s.lights, light()] }));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(StorageError);
    expect(err.kind).toBe('quota');
    expect(repo.state).toBe(stateBefore);
    expect(storage.getItem(STORAGE_KEY)).toBe(before);
  });

  it('does not overwrite a newer revision written by another tab', () => {
    const { storage, repo } = repoWith();
    repo.commit((s) => ({ ...s, lights: [light()] }));
    const other = new Repository({ storage });
    other.load();
    other.commit((s) => ({ ...s, lights: [] }));
    const otherRaw = storage.getItem(STORAGE_KEY);
    expect(() => repo.commit((s) => ({ ...s, lights: [...s.lights, light()] }))).toThrow(/anderen Tab/);
    expect(storage.getItem(STORAGE_KEY)).toBe(otherRaw);
    expect(repo.blocked.reason).toBe('conflict');
  });

  it('detects foreign writes via storage event', () => {
    const { repo } = repoWith();
    repo.commit((s) => ({ ...s, lights: [light()] }));
    let conflict = false;
    repo.subscribe((e) => (conflict ||= e.type === 'conflict'));
    expect(repo.handleStorageEvent({ key: 'other-key', newValue: 'x' })).toBe(false);
    expect(repo.handleStorageEvent({ key: STORAGE_KEY, newValue: '{}' })).toBe(true);
    expect(conflict).toBe(true);
  });

  it('export metadata does not bump the revision; unexported changes are tracked', () => {
    const { repo } = repoWith();
    repo.commit((s) => ({ ...s, lights: [light()] }));
    expect(repo.hasUnexportedChanges).toBe(true);
    repo.markFullExport('2026-11-30T14:00:00.000Z');
    expect(repo.state.revision).toBe(1);
    expect(repo.hasUnexportedChanges).toBe(false);
    repo.commit((s) => ({ ...s, lights: [] }));
    expect(repo.hasUnexportedChanges).toBe(true);
  });

  it('migrateStore rejects non-objects', () => {
    expect(migrateStore(null).ok).toBe(false);
    expect(migrateStore([]).ok).toBe(false);
  });
});
