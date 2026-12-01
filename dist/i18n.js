const en = {
  startPractice: 'Start practice',
  quick: '5-round trial',
  assess: 'Controlled session',
  enter: 'Open training',
  lead: 'Remember the lit targets among eight balls, follow them, then pick them again.',
  practiceBody: 'Choose 2, 3, or 4 targets, for 5 or 20 rounds. A full 20-round practice counts toward the 90-day plan.',
  assessBody: 'Four targets, fixed. Calibration and a distance check are required first. The estimate stays empty when conditions are not met.',
  stepRememberBody: 'Memorize the targets while they are lit.',
  stepTrackBody: 'Once all eight look alike, follow the targets by motion alone.',
  stepPickBody: 'When they stop, tap the spheres or use keys 1–8 to select your targets, then confirm.',
  navMethod: 'How it works',
  navModes: 'Two modes',
  navScore: 'Scoring',
  navUse: 'Applications',
  navRecords: 'Your records',
  stepRemember: 'Identify',
  stepTrack: 'Track',
  stepPick: 'Select',
  tour: 'Show guide',
  demo: 'Preview the 3 phases',
  previewPractice: 'Practice is stored on this browser.',
  previewAssess: 'A controlled session requires calibration and a distance check. The guide cannot skip that.',
  nextIdle: 'Next: confirm this setup, then start.',
  nextIdentify: 'Next: remember the lit targets.',
  nextTrack: 'Next: follow them by motion alone.',
  nextRecall: 'Next: select the full set, then confirm.',
  nextFeedback: 'Next: read the feedback, then wait for the next round.',
  saved: 'This round is stored in the current browser.',
  unsaved: 'Progress is not saved yet.',
  resultNow: 'This result',
  resultWhy: 'What it means',
  resultNext: 'Next',
  practiceIndex: 'Practice speed index',
  threshold: 'Candidate threshold',
  validRounds: 'Valid rounds',
  excludedRounds: 'Excluded rounds',
  accuracy: 'All-correct rate',
  savedOk: 'Saved in this browser.',
  savedNo: 'Not saved yet.',
  notEnough: 'Fewer than two matching records, so no comparison yet.',
  emptyEstimate: 'Estimate conditions were not met. The value stays empty.',
  weekDone: 'Done this week',
  nextSession: 'Next',
  routeHome: 'Home',
  routeDashboard: 'Overview',
  routeTraining: 'Training',
  routeHistory: 'Records',
  routePlan: '90-day plan',
  routeGuide: 'Guide',
  routeResult: 'Result'
};

export function t(key) {
  return en[key] ?? key;
}

export function applyStatic() {
  document.querySelectorAll('[data-i18n]').forEach(element => {
    element.textContent = t(element.dataset.i18n);
  });
}
