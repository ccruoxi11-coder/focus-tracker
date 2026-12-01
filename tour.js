import { driver } from './vendor/driver.js';

const SEEN = 'focus-lab.tour';
let active;

export function tourSeen() {
  try { return localStorage.getItem(SEEN) === 'seen'; }
  catch { return false; }
}

function markSeen() {
  try { localStorage.setItem(SEEN, 'seen'); } catch { /* skipping still works this visit */ }
}

export function startTour({ force = false } = {}) {
  if (!force && tourSeen()) return;
  active?.destroy();
  if (!document.querySelector('#training-mode')) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  active = driver({
    animate: !reduce,
    smoothScroll: !reduce,
    allowClose: true,
    showProgress: true,
    overlayOpacity: 0.55,
    stagePadding: 8,
    stageRadius: 12,
    disableActiveInteraction: true,
    nextBtnText: 'Next',
    prevBtnText: 'Back',
    doneBtnText: 'Done',
    progressText: '{{current}} / {{total}}',
    onDestroyed: markSeen,
    steps: [
      { element: '#training-mode', popover: { title: 'Two modes', description: 'Practice lets you choose targets and length. A full 20-round practice counts toward the 90-day plan. A controlled session locks the setup, and its estimate can stay empty.' } },
      { element: '#targets', popover: { title: 'Targets and rounds', description: 'Practice can use 2, 3, or 4 targets, for 5 or 20 rounds. A controlled session stays at 4 targets.' } },
      { element: '#arena', popover: { title: 'Three phases', description: 'Remember the lit balls, follow them after the color returns, then select with a click, a number button, or keys 1–8, and confirm.' } },
      { element: '.selection-row', popover: { title: 'How to answer', description: 'Selected numbers highlight. Confirm stays unavailable until the full set is selected.' } },
      { element: '#open-calibration', popover: { title: 'Display calibration', description: 'Match the outline to a card edge or 53.98 mm, then enter your viewing distance. A controlled session still requires calibration and the distance check. This guide cannot skip that.' } },
      { element: '#session-preview', popover: { title: 'Check before you start', description: 'This shows the current setup and a time estimate. The phase preview is not saved to scores, history, or the plan.' } }
    ]
  });
  try { active.drive(); } catch { active = null; }
}

export function destroyTour() {
  active?.destroy();
  active = null;
}
