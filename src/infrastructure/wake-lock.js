/**
 * Optional Screen Wake Lock (SPECIFICATION §14). Only requested after a user
 * action; re-requested on visibilitychange; all errors are tolerated.
 */
export function createWakeLock({ nav = globalThis.navigator, doc = globalThis.document, onChange = () => {} } = {}) {
  let sentinel = null;
  let wanted = false;
  const supported = Boolean(nav?.wakeLock?.request);

  async function acquire() {
    if (!supported || !wanted || sentinel || doc.visibilityState !== 'visible') return;
    try {
      sentinel = await nav.wakeLock.request('screen');
      sentinel.addEventListener?.('release', () => {
        sentinel = null;
        onChange({ active: false, wanted });
      });
      onChange({ active: true, wanted });
    } catch (err) {
      sentinel = null;
      onChange({ active: false, wanted, error: err?.message ?? String(err) });
    }
  }

  doc?.addEventListener?.('visibilitychange', () => {
    if (doc.visibilityState === 'visible') acquire();
  });

  return {
    supported,
    get active() {
      return sentinel !== null;
    },
    get wanted() {
      return wanted;
    },
    async enable() {
      wanted = true;
      if (!supported) {
        onChange({ active: false, wanted, error: 'Wake Lock wird von diesem Browser nicht unterstützt.' });
        return;
      }
      await acquire();
    },
    async disable() {
      wanted = false;
      const s = sentinel;
      sentinel = null;
      try {
        await s?.release();
      } catch {
        /* tolerated */
      }
      onChange({ active: false, wanted });
    },
  };
}
