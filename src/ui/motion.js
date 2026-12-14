/**
 * Chips that move. The table is redrawn as HTML on every action; this runs right after each redraw,
 * compares it with the one before, and animates the difference:
 *   a new or bigger bet slides out from its player,
 *   bets that have gone (the street ended) slide into the pot, which pulses,
 *   at the end of the hand the pot slides to the winner.
 * Nothing here changes the page: the animations are transient, and off under reduced motion.
 */
import { fx } from './fx.js';

let prev = null; // { bets: Map(seat → { amt, x, y }), paid: bool }
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export function resetMotion() { prev = null; }

function chip(tbl, from, to, { delay = 0, dur = 420 } = {}) {
  const c = document.createElement('span');
  c.className = 'chipstack fly-chip';
  c.style.cssText = `position:absolute;left:${from.x - 9}px;top:${from.y - 9}px;z-index:2;pointer-events:none`;
  tbl.appendChild(c);
  // fades as it lands, so it never sits on the pot label or the board (QA Dec 14)
  const end = `translate(${to.x - from.x}px,${to.y - from.y}px)`;
  const a = c.animate([{ transform: 'translate(0,0)', opacity: 1 }, { transform: end, opacity: 0.9, offset: 0.8 }, { transform: end, opacity: 0 }],
    { duration: dur, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
  a.onfinish = a.oncancel = () => c.remove();
}

export function tableMotion(root) {
  const tbl = root?.querySelector?.('.tbl, .rtable');
  if (!tbl || reduced() || !tbl.animate) { prev = null; return; }
  const tr = tbl.getBoundingClientRect();
  const mid = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2 - tr.left, y: r.top + r.height / 2 - tr.top }; };
  const seatEl = (k) => tbl.querySelector(`[data-seat="${k}"] .pod-plate`);
  const potEl = tbl.querySelector('.tbl-pot');
  const bets = new Map();
  for (const el of tbl.querySelectorAll('[data-bet]')) bets.set(el.dataset.bet, { amt: el.textContent.trim(), el, ...mid(el) });
  const was = prev;
  const won = tbl.querySelector('[data-won]');
  prev = { bets: new Map([...bets].map(([k, b]) => [k, { amt: b.amt, x: b.x, y: b.y }])), paid: !!won && (was?.paid || false) };
  if (!was) { if (won) prev.paid = true; return; } // first paint of this hand (or a page opened mid-hand): nothing to compare
  // 1. a new or bigger bet slides out from its player
  for (const [k, b] of bets) {
    const old = was.bets.get(k);
    if (old && old.amt === b.amt) continue;
    const plate = seatEl(k); if (!plate) continue;
    const p = mid(plate);
    for (const part of b.el.children) part.animate([{ transform: `translate(${p.x - b.x}px,${p.y - b.y}px) scale(.6)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  // 2. bets that are gone went into the pot
  const gone = [...was.bets].filter(([k]) => !bets.has(k));
  // they land just left of the pot label, not on its text
  const potSide = () => { const r = potEl.getBoundingClientRect(); return { x: r.left - tr.left - 12, y: r.top + r.height / 2 - tr.top }; };
  if (gone.length && potEl) {
    const to = potSide();
    gone.forEach(([, b], i) => chip(tbl, b, to, { delay: i * 40, dur: 340 }));
    potEl.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14)', offset: 0.6 }, { transform: 'scale(1)' }], { duration: 420, delay: 200 });
  }
  // 3. the pot goes to the winner, once
  if (won && !was.paid) {
    prev.paid = true;
    const plate = won.querySelector('.pod-plate') || won;
    if (potEl) {
      const from = potSide(), to = mid(plate), d = gone.length ? 380 : 120;
      for (let i = 0; i < 5; i++) chip(tbl, { x: from.x + (i - 2) * 7, y: from.y }, to, { delay: d + i * 55, dur: 520 });
      plate.animate([{ boxShadow: '0 0 0 0 rgba(250,204,21,0)' }, { boxShadow: '0 0 0 6px rgba(250,204,21,.55)', offset: 0.5 }, { boxShadow: '0 0 0 0 rgba(250,204,21,0)' }], { duration: 900, delay: d + 300 });
      setTimeout(() => fx(won.dataset.won === 'hero' ? 'win' : 'chips'), d + 250);
    }
  }
}
