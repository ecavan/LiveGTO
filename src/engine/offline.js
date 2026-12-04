/**
 * Once LiveGTO is on the home screen, fetch the puzzle library in the background so every puzzle
 * works with no connection. One file at a time, a little after launch, never on a data-saver
 * connection. Settings still has the button (and the progress) for doing it by hand.
 */
const LIB_CACHE = 'puzzle-library';
let running = false;

export function autoDownloadLibrary() {
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (!installed || running || !('caches' in window) || !navigator.onLine || navigator.connection?.saveData) return;
  running = true;
  setTimeout(async () => {
    try {
      const idx = await (await fetch('/library/index.json')).json();
      const files = ['index.json', 'playbook.json', ...new Set(idx.records.map(s => s.file))];
      const c = await caches.open(LIB_CACHE);
      for (const f of files) {
        const url = `/library/${f}`;
        if (await c.match(url)) continue;
        if (!navigator.onLine || document.hidden) break; // carry on next launch
        try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok) await c.put(url, r.clone()); } catch { break; }
        await new Promise(res => setTimeout(res, 400));
      }
    } catch { /* offline or no library: nothing to do */ }
    running = false;
  }, 6000);
}
