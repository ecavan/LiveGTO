/**
 * Settings: appearance, offline download, data reset.
 */
import { fx } from './fx.js';
import { settings, saveSettings } from '../store.js';
import { icon, levelSwitch, wireLevel } from './kit.js';
import { themePref, setTheme } from '../theme.js';

const LIB_CACHE = 'puzzle-library';
/** Every store the app keeps (settings, both ratings, progress, hands, sessions): all of it goes in a backup. */
export const BACKUP_KEYS = ['livegto.settings.v1', 'livegto.play.v2', 'livegto.learn.v1', 'livegto.drills.v1', 'livegto.puzzles.v1', 'livegto.hands.v1', 'livegto.sessions.v1'];

async function offlineStatus() {
  try {
    const idx = await (await fetch('/library/index.json')).json();
    const files = ['index.json', 'playbook.json', ...new Set(idx.records.map(s => s.file))];
    if (!('caches' in window)) return { files, have: 0 };
    const c = await caches.open(LIB_CACHE);
    let have = 0;
    for (const f of files) if (await c.match(`/library/${f}`)) have++;
    return { files, have };
  } catch {
    return null;
  }
}

let downloading = null; // one download at a time, even if you leave the page and come back

const RESETS = {
  puzzles: { label: 'Reset puzzle rating', what: 'your puzzle ratings at both levels and your history (your review queue, streak and range-builder bests stay)' },
  drills: { label: 'Reset drill stats', what: 'streaks and scores in the table-maths drills, the preflop trainer and the Buckets drill' },
  play: { label: 'Reset Play sessions', what: 'your Play rating, sessions, and what the bots remember about you' },
  learn: { label: 'Reset lesson progress', what: 'which course steps you have done' },
  hands: { label: 'Clear hand history', what: 'every stored hand (game review, leaks, your logged live hands)' },
  sessions: { label: 'Clear live sessions', what: 'every casino session in Play → Sessions (export a CSV first if you want to keep them)' },
};

function reset(kind) {
  try {
    if (kind === 'puzzles') {
      const st = JSON.parse(localStorage.getItem('livegto.puzzles.v1') || '{}');
      Object.assign(st, { rating: 1000, played: 0, solved: 0, history: [], seen: [], levels: {} });
      delete st.buckets; // the bucket question's score on puzzles
      localStorage.setItem('livegto.puzzles.v1', JSON.stringify(st));
    } else {
      localStorage.removeItem({ drills: 'livegto.drills.v1', play: 'livegto.play.v2', learn: 'livegto.learn.v1', hands: 'livegto.hands.v1', sessions: 'livegto.sessions.v1' }[kind]);
    }
  } catch { /* ignore */ }
}

export async function render(container) {
  container.innerHTML = `<div class="page max-w-2xl space-y-5 fade-up">
    <div><div class="h-sec">Settings</div><h1 class="h-title">LiveGTO</h1></div>
    <div class="panel panel-pad flex items-center justify-between gap-3 flex-wrap">
      <div><div class="font-semibold text-white">Appearance</div><p class="text-sm text-ink-300">Auto follows your device's light or dark setting.</p></div>
      <div class="seg" id="theme-seg">${[['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button data-theme-pick="${k}" class="${themePref() === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    </div>
    <div class="panel panel-pad space-y-3">
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div><div class="font-semibold text-white">Sounds</div><p class="text-sm text-ink-300">Chips, cards and a chime for the verdict. Vibration too, on devices that have it.</p></div>
        <div class="seg" id="sound-seg">${[[true, 'On'], [false, 'Off']].map(([k, l]) => `<button data-sound="${k}" class="${(settings().sound !== false) === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div><div class="font-semibold text-white">Rated puzzles</div><p class="text-sm text-ink-300">One tap: just the decision. Or name the kind of hand first (nuts, value, bluff-catcher…), then decide.</p></div>
        <div class="seg" id="bk-seg">${[[false, 'Decision only'], [true, 'Hand first']].map(([k, l]) => `<button data-bkstep="${k}" class="${(settings().bucketStep === true) === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>
    </div>
    <div class="panel panel-pad space-y-2">
      <div class="font-semibold text-white">Level</div>
      <p class="text-sm text-ink-300">What the coach grades you against, in Puzzles and Play. Each level has its own ratings, and the coach always shows the other level's answer too.</p>
      ${levelSwitch()}
    </div>
    <div class="panel panel-pad space-y-3">
      <div class="flex items-center gap-3">${icon('download', 'w-6 h-6 text-emerald-300')}<div class="font-semibold text-white">Offline</div></div>
      <p class="text-sm text-ink-300">Add LiveGTO to your home screen (Share → Add to Home Screen). From the home screen it downloads the puzzle library by itself in the background; the button does it now. After that everything works with no connection: Learn, Puzzles and Play.</p>
      <div id="off-status" class="text-sm text-ink-300">Checking…</div>
      <div class="h-2 rounded-full bg-ink-700 overflow-hidden"><div id="off-bar" class="h-full bg-emerald-400" style="width:0%"></div></div>
      <button id="off-go" class="btn btn-primary" ${downloading ? 'disabled' : ''}>${icon('download', 'w-4 h-4')} Download puzzle library (~36 MB)</button>
    </div>
    <div class="panel panel-pad space-y-3">
      <div class="font-semibold text-white">Your data</div>
      <p class="text-sm text-ink-300">Ratings, lesson progress, hand history and sessions are stored on this device only. Export a backup to move them to another device, or to keep them safe.</p>
      <div class="flex gap-2 flex-wrap">
        <button class="btn btn-primary" id="bk-export">${icon('download', 'w-4 h-4')} Export backup</button>
        <label class="btn cursor-pointer">Restore backup<input type="file" id="bk-import" accept="application/json" class="hidden"></label>
      </div>
      <div id="bk-msg" class="text-sm text-ink-300"></div>
      <div class="flex gap-2 flex-wrap pt-2">
        ${Object.entries(RESETS).map(([k, r]) => `<button class="btn" data-reset="${k}">${r.label}</button>`).join('')}
      </div>
    </div>
  </div>`;
  // live elements: a download started on an earlier visit keeps reporting to the page on screen
  const $ = (id) => document.getElementById(id);
  const show = (st) => {
    const status = $('off-status'), bar = $('off-bar');
    if (!status) return;
    if (!st) { status.textContent = 'Could not read the library (are you offline?).'; return; }
    status.textContent = st.have >= st.files.length ? `Downloaded: all ${st.files.length} files are available offline.` : `${st.have} of ${st.files.length} files available offline.`;
    bar.style.width = `${(100 * st.have) / st.files.length}%`;
  };
  wireLevel(container, () => render(container));
  $('bk-export').addEventListener('click', () => {
    const data = {};
    for (const k of BACKUP_KEYS) { const v = localStorage.getItem(k); if (v != null) { try { data[k] = JSON.parse(v); } catch { data[k] = v; } } }
    const blob = new Blob([JSON.stringify({ app: 'livegto', at: new Date().toISOString(), data })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `livegto-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    $('bk-msg').textContent = `Backup of ${Object.keys(data).length} stores written.`;
  });
  $('bk-import').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const data = j.app === 'livegto' && j.data ? j.data : j;
      const keys = Object.keys(data).filter(k => BACKUP_KEYS.includes(k));
      if (!keys.length) throw new Error('not a LiveGTO backup');
      if (!window.confirm(`Restore ${keys.length} stores from this backup? What is on this device now is replaced.`)) return;
      for (const k of keys) localStorage.setItem(k, typeof data[k] === 'string' ? data[k] : JSON.stringify(data[k]));
      location.reload();
    } catch { $('bk-msg').textContent = 'That file is not a backup from this app.'; }
  });
  container.querySelectorAll('[data-sound]').forEach(b => b.addEventListener('click', () => {
    saveSettings({ ...settings(), sound: b.dataset.sound === 'true' });
    container.querySelectorAll('[data-sound]').forEach(x => x.classList.toggle('on', x === b));
    fx('chip');
  }));
  container.querySelectorAll('[data-bkstep]').forEach(b => b.addEventListener('click', () => {
    saveSettings({ ...settings(), bucketStep: b.dataset.bkstep === 'true' });
    container.querySelectorAll('[data-bkstep]').forEach(x => x.classList.toggle('on', x === b));
  }));
  container.querySelectorAll('[data-theme-pick]').forEach(b => b.addEventListener('click', () => {
    setTheme(b.dataset.themePick);
    container.querySelectorAll('[data-theme-pick]').forEach(x => x.classList.toggle('on', x === b));
  }));
  container.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', () => {
    const r = RESETS[b.dataset.reset];
    if (!window.confirm(`${r.label}? This clears ${r.what} on this device.`)) return;
    reset(b.dataset.reset);
    location.reload(); // every page starts clean
  }));
  container.querySelector('#off-go').addEventListener('click', () => {
    if (downloading) return;
    $('off-go').disabled = true;
    downloading = (async () => {
      const st = await offlineStatus();
      if (!st || !('caches' in window)) return;
      const c = await caches.open(LIB_CACHE);
      let have = 0;
      for (const f of st.files) {
        const url = `/library/${f}`;
        if (!(await c.match(url))) {
          try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok) await c.put(url, r.clone()); } catch { /* keep going */ }
        }
        have++;
        const status = $('off-status'), bar = $('off-bar');
        if (status) { status.textContent = `Downloading… ${have} / ${st.files.length}`; bar.style.width = `${(100 * have) / st.files.length}%`; }
      }
    })().finally(async () => { downloading = null; show(await offlineStatus()); const b = $('off-go'); if (b) b.disabled = false; });
  });
  if (!downloading) show(await offlineStatus());
}
