import { driver } from './vendor/driver.js';
import { t, getLocale } from './i18n.js?v=1';

const SEEN = 'focus-lab.tour';
let active;

function text(zh, en) {
  return getLocale() === 'en' ? en : zh;
}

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
    nextBtnText: text('下一步', 'Next'),
    prevBtnText: text('上一步', 'Back'),
    doneBtnText: text('完成', 'Done'),
    progressText: text('{{current}} / {{total}}', '{{current}} / {{total}}'),
    onDestroyed: markSeen,
    steps: [
      { element: '#training-mode', popover: { title: text('两种训练', 'Two modes'), description: text('日常练习可以调整目标和轮数，完整的 20 轮计入 90 天计划。受控测评锁定条件，估计可能留空。', 'Practice lets you choose targets and length. A full 20-round practice counts toward the 90-day plan. A controlled session locks the setup, and its estimate can stay empty.') } },
      { element: '#targets', popover: { title: text('目标和轮数', 'Targets and rounds'), description: text('日常练习可选 2、3 或 4 个目标，以及 5 轮或 20 轮。受控测评固定 4 个目标。', 'Practice can use 2, 3, or 4 targets, for 5 or 20 rounds. A controlled session stays at 4 targets.') } },
      { element: '#arena', popover: { title: text('三个阶段', 'Three phases'), description: text('先记住亮起的球，颜色收回后跟随，停下后用点击、编号或数字键 1–8 选择，再确认。', 'Remember the lit balls, follow them after the color returns, then select with a click, a number button, or keys 1–8, and confirm.') } },
      { element: '.selection-row', popover: { title: text('怎么选', 'How to answer'), description: text('选中的编号会高亮。必须选满目标数量，确认按钮才会可用。', 'Selected numbers highlight. Confirm stays unavailable until the full set is selected.') } },
      { element: '#open-calibration', popover: { title: text('显示校准', 'Display calibration'), description: text('用卡片短边或 53.98 毫米对齐轮廓，并手填观看距离。受控测评必须完成校准并勾选距离确认。这一步不能被引导跳过。', 'Match the outline to a card edge or 53.98 mm, then enter your viewing distance. A controlled session still requires calibration and the distance check. This guide cannot skip that.') } },
      { element: '#session-preview', popover: { title: text('开始前看一眼', 'Check before you start'), description: text('这里显示本次配置和预计耗时。演示不会写入成绩、历史或计划。', 'This shows the current setup and a time estimate. The phase preview is not saved to scores, history, or the plan.') } }
    ]
  });
  try { active.drive(); } catch { active = null; }
}

export function destroyTour() {
  active?.destroy();
  active = null;
}
