const KEY = 'focus-lab.locale';
const listeners = new Set();

const zh = {
  langButton: 'EN',
  menu: '菜单',
  skip: '跳到主要内容',
  heroTitle: '把该看住的，看住。',
  startPractice: '开始练习',
  quick: '5 轮快速体验',
  assess: '受控测评',
  enter: '进入训练',
  tour: '查看引导',
  lead: '八个球里记住亮起的目标，跟着走，停下后再选出来。',
  practiceBody: '可选 2、3 或 4 个目标，做 5 轮或 20 轮。完整的 20 轮计入 90 天计划。',
  assessBody: '固定 4 个目标。开始前必须校准并确认观看距离。条件不够时估计留空。',
  stepRememberBody: '开场几秒，要看住的球会亮起来。',
  stepTrackBody: '颜色消失后，只靠运动继续跟着。',
  stepPickBody: '停下后，用点击、编号或数字键 1–8 选出目标，再确认。',
  navMethod: '怎么练',
  navModes: '两种训练',
  navScore: '评分依据',
  navUse: '适合怎么用',
  navRecords: '留下什么',
  stepRemember: '识别目标',
  stepTrack: '持续追踪',
  stepPick: '停下再选',
  tour: '查看引导',
  demo: '演示三个阶段',
  previewPractice: '日常练习会计入本机记录。',
  previewAssess: '受控测评须先校准并确认观看距离。引导不能代替这一步。',
  nextIdle: '下一步：确认本次设置，然后开始。',
  nextIdentify: '下一步：记住亮起的目标。',
  nextTrack: '下一步：只靠运动继续跟随。',
  nextRecall: '下一步：选满目标后确认。',
  nextFeedback: '下一步：看完反馈，等待下一轮。',
  saved: '本轮已写入当前浏览器。',
  unsaved: '进度尚未保存。',
  resultNow: '本次结果',
  resultWhy: '结果解释',
  resultNext: '下一步',
  practiceIndex: '练习速度指数',
  threshold: '候选阈值',
  validRounds: '有效轮',
  excludedRounds: '排除轮',
  accuracy: '全对率',
  savedOk: '已保存在当前浏览器。',
  savedNo: '尚未保存。',
  notEnough: '同条件记录不足两次，先不比较变化。',
  emptyEstimate: '估计条件不足，结果留空。',
  weekDone: '本周已完成',
  nextSession: '下一次',
  routeHome: '产品介绍',
  routeDashboard: '训练总览',
  routeTraining: '追踪训练',
  routeHistory: '成绩记录',
  routePlan: '90 天计划',
  routeGuide: '训练指南',
  routeResult: '本次成绩'
};

const en = {
  langButton: '中文',
  menu: 'Menu',
  skip: 'Skip to content',
  heroTitle: 'Keep the targets in sight.',
  startPractice: 'Start practice',
  quick: '5-round trial',
  assess: 'Controlled session',
  enter: 'Open training',
  tour: 'Show guide',
  lead: 'Remember the lit targets among eight balls, follow them, then pick them again.',
  practiceBody: 'Choose 2, 3, or 4 targets, for 5 or 20 rounds. A full 20-round practice counts toward the 90-day plan.',
  assessBody: 'Four targets, fixed. Calibration and a distance check are required first. The estimate stays empty when conditions are not met.',
  stepRememberBody: 'For the opening seconds, the targets light up.',
  stepTrackBody: 'After the color returns, follow them by motion alone.',
  stepPickBody: 'When they stop, select with a click, a number, or keys 1–8, then confirm.',
  navMethod: 'How',
  navModes: 'Two modes',
  navScore: 'Scoring',
  navUse: 'Use',
  navRecords: 'Records',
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

export function getLocale() {
  try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'zh'; }
  catch { return 'zh'; }
}

export function t(key) {
  const pack = getLocale() === 'en' ? en : zh;
  return pack[key] ?? zh[key] ?? key;
}

export function setLocale(locale) {
  const next = locale === 'en' ? 'en' : 'zh';
  try { localStorage.setItem(KEY, next); } catch { /* keep the in-memory choice */ }
  document.documentElement.lang = next === 'en' ? 'en' : 'zh-CN';
  applyStatic();
  listeners.forEach(listener => listener(next));
}

export function onLocale(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function applyStatic() {
  document.documentElement.lang = getLocale() === 'en' ? 'en' : 'zh-CN';
  document.querySelectorAll('[data-i18n]').forEach(element => {
    element.textContent = t(element.dataset.i18n);
  });
}
