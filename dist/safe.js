const ROUTES = ['home', 'dashboard', 'training', 'history', 'plan', 'guide', 'result'];

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

export function clip(value, max = 240) {
  const text = String(value ?? '');
  const limit = Number.isInteger(max) && max > 0 ? max : 240;
  return text.length > limit ? text.slice(0, limit) : text;
}

function numeric(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
    value = Number(trimmed);
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e12) return null;
  return Object.is(value, -0) ? 0 : value;
}

export function displayNumber(value) {
  const number = numeric(value);
  if (number === null) return '—';
  return Number.isInteger(number) ? String(number) : String(Math.round(number * 1000) / 1000);
}

export function displayFixed(value, digits = 2) {
  const number = numeric(value);
  if (number === null) return '—';
  return number.toFixed(digits);
}

export function safeFilename(value, fallback = 'record') {
  const cleaned = String(value ?? '')
    .replace(/\.\.+/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^\.+/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

export function normalizeRoute(value) {
  const route = String(value ?? '').split(/[?#&\s]/)[0];
  if (!route) return 'home';
  return ROUTES.includes(route) ? route : 'dashboard';
}
