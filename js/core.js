'use strict';

/* Poglyad · Ядро: константы, утилиты, тема, тосты, подтверждения, PWA */

/* ===== Константы ===== */
const DAY = 86400000;
const MINUTE = 60000;
const STORE_KEY = 'cards-v2';
const LEGACY_KEY = 'cards-v1';
const META_KEY = 'cards-meta-v1';
const LEGACY_INTERVALS = [0, 1, 3, 7, 14, 30];
const DEFAULT_META = { lastBackupAt: 0, backupSnoozeUntil: 0, theme: 'auto', autoSpeak: false, trainingMode: 'normal' };
const RATING_LABELS = { again: 'Снова', hard: 'Трудно', good: 'Хорошо', easy: 'Легко' };
const SPEECH_RATE = 0.95;
const ACTIVITY_DB = 'vocab-cards-activity';
const ACTIVITY_STORE = 'activity';
const ACTIVITY_DB_VERSION = 1;
const MEDIA_DB = 'vocab-cards-media';
const MEDIA_STORE = 'audio';
const MEDIA_DB_VERSION = 1;
const SPORT_KEY = 'cards-sport-v1';
const SPORT_VERSION = 1;
const HEALTH_KEY = 'cards-health-v1';
const HEALTH_VERSION = 1;
const EXAMS_DB = 'vocab-cards-exams';
const EXAMS_DB_VERSION = 1;
const EXAMS_KEY = 'cards-exams-v1';
const EXAMS_DECK_FORMAT = 'poglyad-exam-deck';
const EXAMS_DECK_VERSION = 1;
const BACKUP_APP = 'poglyad';
const WEIGHT_CHECKPOINT_MODES = ['daily', 'every_3_days', 'weekly'];
const WEIGHT_MODE_LABELS = {
  daily: 'Каждый день',
  every_3_days: 'Раз в 3 дня',
  weekly: 'Раз в неделю'
};
const WEIGHT_PERIOD_DAYS = { '2w': 14, month: 30, '3m': 90 };
const WEIGHT_PERIOD_LABELS = { '2w': '2 недели', month: 'месяц', '3m': '3 месяца', all: 'всё время' };
const DEFAULT_HEALTH_SETTINGS = { weightCheckpointMode: 'weekly', checkpointDayOfWeek: 1, targetWeight: null };
const WEIGHT_MIN = 20;
const WEIGHT_MAX = 400;
const MEASUREMENT_MIN = 0;
const MEASUREMENT_MAX = 300;
const WEIGHT_NOTE_MAX = 200;
const WEIGHT_SOURCE_NOTE_MAX = 500;
const WEIGHT_LOG_PREVIEW = 10;
const MEASUREMENT_FIELDS = [
  { key: 'waist', label: 'Талия' },
  { key: 'chest', label: 'Грудь' },
  { key: 'hips', label: 'Бёдра' },
  { key: 'neck', label: 'Шея' }
];
const WEIGHT_MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const AUDIO_MAX_SECONDS = 15;
const AUDIO_MAX_BYTES = 2 * 1024 * 1024;
const AUDIO_MIN_TRIM = 0.2;
const AUDIO_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus'
];
const PLANK_SECONDS = 60;
const DEFAULT_PLANK_TIME = '08:00';
const DEFAULT_WORKOUT_TIME = '18:00';
const SPORT_HISTORY_BASELINE = '1970-01-01';
const SPORT_WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const SPORT_WEEKDAYS_LONG = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const ICS_WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const SPORT_DEFAULT_SCHEDULE = [
  { kind: 'workout', title: 'Спина, плечи и осанка', time: DEFAULT_WORKOUT_TIME },
  { kind: 'rest', title: 'Отдых', time: DEFAULT_WORKOUT_TIME },
  { kind: 'workout', title: 'Грудь, трицепс, плечи, пресс', time: DEFAULT_WORKOUT_TIME },
  { kind: 'rest', title: 'Отдых', time: DEFAULT_WORKOUT_TIME },
  { kind: 'workout', title: 'Ноги и ягодицы', time: DEFAULT_WORKOUT_TIME },
  { kind: 'workout', title: 'Растяжка / йога', time: DEFAULT_WORKOUT_TIME },
  { kind: 'rest', title: 'Отдых', time: DEFAULT_WORKOUT_TIME }
];
const HARD_INTERVAL_CAP = 7;
const DIFFICULT_EF = 2.1;
const LEARNED_MIN_INTERVAL = 7;
const LEARNED_MIN_REPETITION = 2;
const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

const speechSupported = (() => {
  try {
    return typeof window !== 'undefined'
      && 'speechSynthesis' in window
      && typeof window.SpeechSynthesisUtterance === 'function';
  } catch {
    return false;
  }
})();

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/* ===== Контракт модулей ===== */
const PG = window.PG = window.PG || {};
if (!(PG.modules instanceof Map)) PG.modules = new Map();
if (typeof PG.registerModule !== 'function') {
  PG.registerModule = function registerModule(def) {
    if (!def || !def.id) return def;
    PG.modules.set(def.id, def);
    return def;
  };
}
if (typeof PG.getModule !== 'function') {
  PG.getModule = function getModule(id) {
    return PG.modules.get(id) || null;
  };
}
if (typeof PG.listModules !== 'function') {
  PG.listModules = function listModules() {
    return Array.from(PG.modules.values());
  };
}

/* ===== Утилиты ===== */
function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
function parseJSON(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch { return fallback; }
}
function asNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }
function firstText(...values) {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return '';
}
function plural(n, one, few, many) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}
function wordCount(n) { return `${n} ${plural(n, 'слово', 'слова', 'слов')}`; }
function cardCount(n) { return `${n} ${plural(n, 'карточка', 'карточки', 'карточек')}`; }
function dayCount(n) { return `${n} ${plural(n, 'день', 'дня', 'дней')}`; }
function formatDate(ts) {
  return new Date(ts).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function localDateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function dateKeyToLocalDate(key) {
  const [year, month, day] = String(key).split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}
function shiftDateKey(key, delta) {
  const date = dateKeyToLocalDate(key);
  date.setDate(date.getDate() + delta);
  return localDateStamp(date);
}
function isValidDateKey(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key))) return false;
  const [year, month, day] = String(key).split('-').map(Number);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}
function endOfToday() {
  const date = new Date();
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}
function isDueToday(card) { return card.nextReviewDate <= endOfToday(); }
function isLearned(card) {
  return (card.repetition || 0) >= LEARNED_MIN_REPETITION
    && (card.interval || 0) >= LEARNED_MIN_INTERVAL;
}
function monthKey(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
function daysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}
function capitalize(text) {
  const value = String(text || '');
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}
function formatLongDateKey(key) {
  return dateKeyToLocalDate(key).toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}
function uid() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* ignore */ }
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
function intervalLabel(days) {
  if (!days || days <= 0) return 'сейчас';
  return dayCount(days);
}

/* ===== Скачивание файлов ===== */
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/* ===== Тема ===== */
function resolvedTheme() {
  if (meta.theme === 'light' || meta.theme === 'dark') return meta.theme;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function applyTheme() {
  const resolved = resolvedTheme();
  document.documentElement.dataset.theme = resolved;
  const themeColor = $('#themeColorMeta');
  if (themeColor) themeColor.setAttribute('content', resolved === 'dark' ? '#0e1621' : '#eef2f7');
  $$('#themeChoices [data-theme-choice]').forEach(button => {
    const active = button.dataset.themeChoice === meta.theme;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

/* ===== Тосты ===== */
function toast(message, type = 'info', duration = 2800) {
  const host = $('#toastHost');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  host.appendChild(el);
  while (host.children.length > 3) host.firstElementChild.remove();
  requestAnimationFrame(() => el.classList.add('show'));
  window.setTimeout(() => {
    el.classList.remove('show');
    window.setTimeout(() => el.remove(), 250);
  }, duration);
}

/* ===== Подтверждение ===== */
function openConfirm(title, message, confirmLabel, action, danger = false) {
  const dialog = $('#confirmDialog');
  if (!dialog) return;
  stopPlayback();
  $('#confirmTitle').textContent = title;
  $('#confirmMessage').textContent = message;
  const ok = $('#confirmOk');
  ok.textContent = confirmLabel || 'Подтвердить';
  ok.classList.toggle('danger', !!danger);
  ok.classList.toggle('primary', !danger);
  confirmAction = action;
  if (dialog.open) dialog.close();
  dialog.showModal();
}
function closeConfirm(runAction) {
  const dialog = $('#confirmDialog');
  const action = confirmAction;
  confirmAction = null;
  if (dialog && dialog.open) dialog.close();
  if (runAction && action) action();
}

/* ===== PWA ===== */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const register = () => {
    const options = { updateViaCache: 'none' };
    navigator.serviceWorker.register('./sw.js', options).then(registration => {
      registration.update().catch(() => {});
    }).catch(error => {
      console.warn('Не удалось зарегистрировать service worker:', error);
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
