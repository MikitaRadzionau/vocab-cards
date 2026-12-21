'use strict';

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

/* ===== Состояние ===== */
let cards = [];
let meta = { ...DEFAULT_META };
let queue = [];
let current = null;
let isFlipped = false;
let sessionRated = 0;
let speechVoices = [];
let preferredVoice = null;
let speechUnlocked = false;
let autoSpokenForCard = false;
let listeningChecked = false;
let listeningCorrect = false;
let editingId = null;
let pendingImport = null;
let confirmAction = null;
let activeFilter = 'all';
let deferredInstallPrompt = null;
let activity = new Map();
let activityDb = null;
let activityDbPromise = null;
let activityWriteErrorShown = false;
let studyMode = 'due';
const todayDate = new Date();
let knownToday = localDateStamp(todayDate);
let calendarYear = todayDate.getFullYear();
let calendarMonth = todayDate.getMonth();
let selectedDate = localDateStamp(todayDate);
let statsPeriod = 'day';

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

/* ===== Нормализация и миграция данных ===== */
function normalizeCard(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const front = firstText(raw.front, raw.word, raw.term, raw.english);
  const back = firstText(raw.back, raw.translation, raw.meaning, raw.russian, raw.value);
  if (!front || !back) return null;

  const now = Date.now();
  const legacyBox = (raw.box !== undefined && raw.interval === undefined)
    ? Math.floor(clamp(asNumber(raw.box), 0, LEGACY_INTERVALS.length - 1))
    : null;

  let interval = Math.max(0, Math.round(asNumber(raw.interval)));
  let repetition = Math.max(0, Math.round(asNumber(raw.repetition)));
  if (legacyBox !== null) {
    interval = LEGACY_INTERVALS[legacyBox] || 0;
    repetition = legacyBox;
  }

  const easeFactor = clamp(asNumber(raw.easeFactor) || asNumber(raw.ease) || 2.5, 1.3, 2.8);
  const numericId = (typeof raw.id === 'number' && Number.isFinite(raw.id)) ? raw.id : 0;
  const createdAt = asNumber(raw.createdAt) || (numericId > 1e11 ? numericId : 0) || now;
  let lastReviewedAt = asNumber(raw.lastReviewedAt);
  if (!lastReviewedAt && (repetition > 0 || (legacyBox !== null && legacyBox > 0))) {
    lastReviewedAt = asNumber(raw.updatedAt) || createdAt;
  }
  const firstReviewedAt = asNumber(raw.firstReviewedAt) || lastReviewedAt || 0;
  const lapses = Math.max(0, Math.round(asNumber(raw.lapses)));
  const lastRating = RATING_LABELS[raw.lastRating] ? raw.lastRating : '';
  const updatedAt = asNumber(raw.updatedAt) || createdAt;

  const card = {
    id: raw.id !== undefined && raw.id !== null && String(raw.id) !== '' ? String(raw.id) : uid(),
    front,
    back,
    transcription: firstText(raw.transcription, raw.transcript, raw.phonetic, raw.ipa),
    example: firstText(raw.example, raw.exampleSentence, raw.sentence),
    interval,
    repetition,
    easeFactor,
    nextReviewDate: asNumber(raw.nextReviewDate) || asNumber(raw.due),
    createdAt,
    updatedAt,
    lastReviewedAt,
    firstReviewedAt,
    lapses,
    lastRating,
    learnedAt: 0
  };

  if (isLearned(card)) {
    card.learnedAt = asNumber(raw.learnedAt) || lastReviewedAt || updatedAt || createdAt;
  }
  return card;
}

function normalizeCards(list) {
  const out = [];
  const indexById = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const card = normalizeCard(raw);
    if (!card) continue;
    if (indexById.has(card.id)) {
      const index = indexById.get(card.id);
      const prev = out[index];
      const winner = card.updatedAt >= prev.updatedAt ? card : prev;
      const loser = winner === card ? prev : card;
      if (!winner.transcription) winner.transcription = loser.transcription;
      if (!winner.example) winner.example = loser.example;
      if (!winner.firstReviewedAt) winner.firstReviewedAt = loser.firstReviewedAt;
      if (!winner.lastRating) winner.lastRating = loser.lastRating;
      if (isLearned(winner)) winner.learnedAt = winner.learnedAt || loser.learnedAt || 0;
      winner.lapses = Math.max(asNumber(winner.lapses), asNumber(loser.lapses));
      out[index] = winner;
    } else {
      indexById.set(card.id, out.length);
      out.push(card);
    }
  }
  return out;
}

function loadData() {
  const savedMeta = parseJSON(storageGet(META_KEY), null);
  if (savedMeta && typeof savedMeta === 'object' && !Array.isArray(savedMeta)) {
    meta = { ...DEFAULT_META, ...savedMeta };
  }
  if (!['auto', 'light', 'dark'].includes(meta.theme)) meta.theme = 'auto';
  meta.autoSpeak = meta.autoSpeak === true;
  meta.trainingMode = (meta.trainingMode === 'listening' && speechSupported) ? 'listening' : 'normal';

  const raw = storageGet(STORE_KEY);
  if (raw !== null) {
    cards = normalizeCards(parseJSON(raw, []));
    return;
  }

  const legacy = parseJSON(storageGet(LEGACY_KEY), []);
  if (Array.isArray(legacy) && legacy.length) {
    cards = normalizeCards(legacy);
    saveCards();
  }
}

function saveCards() {
  const ok = storageSet(STORE_KEY, JSON.stringify(cards));
  if (!ok) toast('Не удалось сохранить данные на устройстве', 'error', 4000);
}
function saveMeta() { storageSet(META_KEY, JSON.stringify(meta)); }

/* ===== Озвучивание (Web Speech API) ===== */
function pickEnglishVoice(voices) {
  let best = null;
  let bestScore = -Infinity;
  for (const voice of Array.isArray(voices) ? voices : []) {
    if (!voice) continue;
    const lang = String(voice.lang || '').replace('_', '-').toLowerCase();
    if (!lang.startsWith('en')) continue;
    const name = String(voice.name || '');
    let score = 0;
    if (lang === 'en-us' || lang === 'en-gb') score += 30;
    else score += 10;
    if (voice.localService) score += 12;
    if (voice.default) score += 4;
    if (/google (us|uk) english/i.test(name)) score += 18;
    if (/(samantha|daniel|karen|moira|tessa|alex|serena)/i.test(name)) score += 16;
    if (/microsoft/i.test(name) && /(aria|jenny|guy|zira|david|mark|hazel|sarah|natural)/i.test(name)) score += 14;
    if (/enhanced|premium|natural/i.test(name)) score += 8;
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  return best;
}

function refreshSpeechVoices() {
  if (!speechSupported) return;
  try {
    speechVoices = window.speechSynthesis.getVoices() || [];
  } catch {
    speechVoices = [];
  }
  preferredVoice = pickEnglishVoice(speechVoices);
}

function stopSpeaking() {
  if (!speechSupported) return;
  try {
    window.speechSynthesis.cancel();
  } catch { /* ignore */ }
}

function speakWord(text) {
  const value = String(text == null ? '' : text).trim();
  if (!value || !speechSupported) return false;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (!preferredVoice) refreshSpeechVoices();
    if (synth.paused) synth.resume();
    const utterance = new SpeechSynthesisUtterance(value);
    if (preferredVoice) {
      utterance.voice = preferredVoice;
      utterance.lang = preferredVoice.lang || 'en-US';
    } else {
      utterance.lang = 'en-US';
    }
    utterance.rate = SPEECH_RATE;
    utterance.pitch = 1;
    utterance.volume = 1;
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

function isListeningMode() {
  return speechSupported && meta.trainingMode === 'listening';
}

function handleSpeechUnlock(event) {
  if (speechUnlocked) return;
  speechUnlocked = true;
  if (!speechSupported) return;
  refreshSpeechVoices();

  const target = event && event.target instanceof Element ? event.target : null;
  const onControl = target ? !!target.closest('button, a, .tabbar') : false;
  const inCard = target ? !!target.closest('#card') : false;
  if (!onControl && current && !autoSpokenForCard) {
    if (isListeningMode() && !listeningChecked) {
      autoSpokenForCard = true;
      speakWord(current.front);
      return;
    }
    if (!isListeningMode() && meta.autoSpeak && !isFlipped && !inCard) {
      autoSpokenForCard = true;
      speakWord(current.front);
      return;
    }
  }

  // На iOS Safari и Android Chrome первый вызов синтеза должен прозвучать из жеста пользователя.
  try {
    const warm = new SpeechSynthesisUtterance(' ');
    warm.lang = preferredVoice && preferredVoice.lang ? preferredVoice.lang : 'en-US';
    warm.volume = 0;
    warm.rate = 2;
    window.speechSynthesis.speak(warm);
  } catch { /* ignore */ }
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

/* ===== Статистика ===== */
function dueTotal() {
  const end = endOfToday();
  return cards.filter(card => card.nextReviewDate <= end).length;
}
function newTotal() { return cards.filter(card => !card.lastReviewedAt).length; }
function learnedTotal() { return cards.filter(isLearned).length; }
function isDifficult(card) {
  return (card.easeFactor || 2.5) < DIFFICULT_EF
    || ((card.lapses || 0) >= 2 && (card.repetition || 0) < 5);
}
function difficultTotal() { return cards.filter(isDifficult).length; }

function updateStats() {
  const due = dueTotal();
  const fresh = newTotal();
  const learned = learnedTotal();
  const difficult = difficultTotal();
  const values = {
    studyDue: due,
    studyNew: fresh,
    studyLearned: learned,
    statTotal: cards.length,
    statDue: due,
    statNew: fresh,
    statLearned: learned,
    countAll: cards.length,
    countDue: due,
    countLearned: learned,
    countNew: fresh,
    countDifficult: difficult,
    studyDifficultCount: difficult
  };
  Object.entries(values).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(value);
  });
  const difficultBtn = $('#difficultStudyBtn');
  if (difficultBtn) difficultBtn.hidden = difficult === 0;
  updateStudyModeUI();
  const headerMeta = $('#headerMeta');
  if (headerMeta) {
    headerMeta.textContent = cards.length
      ? `${due ? `${due} к повторению` : 'Всё повторено'} · ${wordCount(cards.length)}`
      : 'Офлайн-тренажёр';
  }
}

/* ===== Активность (IndexedDB) ===== */
function idbRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('idb-request-failed'));
  });
}
function idbTransactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('idb-transaction-failed'));
    tx.onabort = () => reject(tx.error || new Error('idb-transaction-aborted'));
  });
}
function openActivityDb() {
  if (activityDb) return Promise.resolve(activityDb);
  if (activityDbPromise) return activityDbPromise;
  activityDbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB недоступен'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(ACTIVITY_DB, ACTIVITY_DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ACTIVITY_STORE)) {
        db.createObjectStore(ACTIVITY_STORE, { keyPath: 'date' });
      }
    };
    request.onsuccess = () => {
      activityDb = request.result;
      resolve(activityDb);
    };
    request.onerror = () => reject(request.error || new Error('Не удалось открыть IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB заблокирован'));
  });
  return activityDbPromise;
}
function normalizeActivityRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const date = String(raw.date || '').trim();
  if (!isValidDateKey(date)) return null;
  const again = clamp(Math.round(asNumber(raw.again)), 0, 100000);
  const hard = clamp(Math.round(asNumber(raw.hard)), 0, 100000);
  const good = clamp(Math.round(asNumber(raw.good)), 0, 100000);
  const easy = clamp(Math.round(asNumber(raw.easy)), 0, 100000);
  const total = clamp(Math.max(Math.round(asNumber(raw.total)), again + hard + good + easy), 0, 400000);
  if (!total) return null;
  return {
    date,
    total,
    again,
    hard,
    good,
    easy,
    newCards: clamp(Math.round(asNumber(raw.newCards)), 0, total),
    learnedCount: clamp(Math.round(asNumber(raw.learnedCount)), 0, total),
    updatedAt: asNumber(raw.updatedAt) || Date.now()
  };
}
function hasLearnedCount(raw) {
  return !!raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, 'learnedCount');
}
function betterActivityRecord(a, b) {
  if (!b) return a;
  if ((a.total || 0) !== (b.total || 0)) return (a.total || 0) > (b.total || 0) ? a : b;
  return (a.learnedCount || 0) >= (b.learnedCount || 0) ? a : b;
}
function normalizeActivityList(list) {
  const byDate = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const record = normalizeActivityRecord(raw);
    if (!record) continue;
    byDate.set(record.date, betterActivityRecord(record, byDate.get(record.date)));
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
function activityList() {
  return [...activity.values()].sort((a, b) => a.date.localeCompare(b.date));
}
function learnedByDate() {
  const counts = new Map();
  for (const card of cards) {
    if (!isLearned(card)) continue;
    const stamp = card.learnedAt || card.lastReviewedAt || card.updatedAt;
    if (!stamp) continue;
    const key = localDateStamp(new Date(stamp));
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}
/* Миграция старых записей без learnedCount: досчитываем выученные слова по карточкам. */
function backfillLearnedCounts(missingDates) {
  if (!missingDates || !missingDates.size) return false;
  const counts = learnedByDate();
  let changed = false;
  for (const date of missingDates) {
    const record = activity.get(date);
    if (!record) continue;
    record.learnedCount = clamp(counts.get(date) || 0, 0, record.total || 0);
    changed = true;
  }
  return changed;
}
async function loadActivity() {
  try {
    const db = await openActivityDb();
    const tx = db.transaction(ACTIVITY_STORE, 'readonly');
    const done = idbTransactionDone(tx);
    const rawRecords = await idbRequest(tx.objectStore(ACTIVITY_STORE).getAll());
    await done;
    const missingDates = new Set(
      rawRecords
        .filter(raw => raw && typeof raw === 'object' && !hasLearnedCount(raw) && isValidDateKey(raw.date))
        .map(raw => String(raw.date))
    );
    activity = new Map(normalizeActivityList(rawRecords).map(record => [record.date, record]));
    if (backfillLearnedCounts(missingDates)) {
      await persistActivityRecords(activityList(), { replace: true });
    }
  } catch (error) {
    console.warn('Не удалось загрузить историю активности:', error);
    activity = new Map();
  }
}
function handleActivityWriteError(error) {
  console.warn('Не удалось сохранить историю активности:', error);
  if (activityWriteErrorShown) return;
  activityWriteErrorShown = true;
  toast('Не удалось сохранить статистику активности', 'error', 4000);
}
async function persistActivity(record) {
  try {
    const db = await openActivityDb();
    const tx = db.transaction(ACTIVITY_STORE, 'readwrite');
    const done = idbTransactionDone(tx);
    tx.objectStore(ACTIVITY_STORE).put(record);
    await done;
  } catch (error) {
    handleActivityWriteError(error);
  }
}
async function persistActivityRecords(records, options = {}) {
  try {
    const db = await openActivityDb();
    const tx = db.transaction(ACTIVITY_STORE, 'readwrite');
    const done = idbTransactionDone(tx);
    const store = tx.objectStore(ACTIVITY_STORE);
    if (options.replace) store.clear();
    for (const record of records) store.put(record);
    await done;
  } catch (error) {
    handleActivityWriteError(error);
  }
}
function recordActivity(rating, isNew, learnedNow = false) {
  const date = localDateStamp();
  const record = activity.get(date) || {
    date,
    total: 0,
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
    newCards: 0,
    learnedCount: 0,
    updatedAt: 0
  };
  record[rating] = (record[rating] || 0) + 1;
  record.total += 1;
  if (isNew) record.newCards += 1;
  if (learnedNow) record.learnedCount = (record.learnedCount || 0) + 1;
  record.updatedAt = Date.now();
  activity.set(date, record);
  persistActivity(record);
  renderStreak();
}
function mergeActivityRecords(incoming, missingDates) {
  let changed = false;
  const backfillDates = new Set();
  for (const record of incoming) {
    const current = activity.get(record.date);
    const winner = betterActivityRecord(record, current);
    if (winner === record && winner !== current) {
      activity.set(record.date, record);
      changed = true;
      if (missingDates && missingDates.has(record.date)) backfillDates.add(record.date);
    }
  }
  return { changed, backfillDates };
}
function replaceActivityRecords(incoming) {
  activity = new Map(incoming.map(record => [record.date, record]));
}
function activeDateSet() {
  const active = new Set();
  for (const [date, record] of activity) {
    if ((record.total || 0) > 0) active.add(date);
  }
  return active;
}
function computeStreak() {
  const active = activeDateSet();
  const today = localDateStamp();
  let cursor = active.has(today) ? today : shiftDateKey(today, -1);
  let current = 0;
  while (active.has(cursor)) {
    current += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  const sorted = [...active].sort();
  let best = 0;
  let run = 0;
  let previous = '';
  for (const date of sorted) {
    if (previous && shiftDateKey(previous, 1) === date) run += 1;
    else run = 1;
    if (run > best) best = run;
    previous = date;
  }

  return { current, best, activeDays: active.size, todayActive: active.has(today) };
}
function renderStreak() {
  const stats = computeStreak();
  const currentEl = $('#streakCurrent');
  const bestEl = $('#streakBest');
  const daysEl = $('#streakDays');
  const hint = $('#streakHint');
  const badge = $('#streakBadge');

  if (currentEl) currentEl.textContent = String(stats.current);
  if (bestEl) bestEl.textContent = String(stats.best);
  if (daysEl) daysEl.textContent = String(stats.activeDays);

  if (badge) {
    badge.hidden = stats.current === 0;
    badge.textContent = stats.current ? `🔥 ${stats.current}` : '';
    badge.title = stats.current ? `Текущая серия: ${dayCount(stats.current)}` : '';
    badge.setAttribute('aria-label', stats.current ? `Текущая серия: ${dayCount(stats.current)}` : '');
  }

  if (hint) {
    if (stats.todayActive) hint.textContent = 'Сегодня уже занимались — серия продолжается.';
    else if (stats.current > 0) hint.textContent = 'Позанимайтесь сегодня, чтобы продлить серию.';
    else hint.textContent = 'Одно повторение сегодня — и серия начнётся.';
  }

  renderCalendar();
}

/* ===== Календарь активности ===== */
function activityLevel(total) {
  return total <= 0 ? 0 : total < 5 ? 1 : total < 10 ? 2 : total < 20 ? 3 : 4;
}
function activityLabel(record) {
  if (!record || !record.total) return 'нет активности';
  const parts = [`${record.total} ${plural(record.total, 'повторение', 'повторения', 'повторений')}`];
  if (record.learnedCount) parts.push(`выучено ${record.learnedCount}`);
  return parts.join(', ');
}
function currentMonthIndex() {
  const now = new Date();
  return now.getFullYear() * 12 + now.getMonth();
}
function lastActiveDayOfMonth(year, month) {
  for (let day = daysInMonth(year, month); day >= 1; day -= 1) {
    const key = monthKey(year, month, day);
    const record = activity.get(key);
    if (record && record.total > 0) return key;
  }
  return '';
}
function chooseDefaultDay() {
  const now = new Date();
  if (calendarYear === now.getFullYear() && calendarMonth === now.getMonth()) {
    selectedDate = localDateStamp(now);
    return;
  }
  selectedDate = lastActiveDayOfMonth(calendarYear, calendarMonth) || monthKey(calendarYear, calendarMonth, 1);
}
function syncCalendarState() {
  const now = new Date();
  const todayKey = localDateStamp(now);
  const viewIndex = calendarYear * 12 + calendarMonth;
  if (viewIndex > currentMonthIndex()) {
    calendarYear = now.getFullYear();
    calendarMonth = now.getMonth();
    selectedDate = todayKey;
    return;
  }
  const selected = dateKeyToLocalDate(selectedDate);
  if (selected.getFullYear() * 12 + selected.getMonth() !== viewIndex) {
    chooseDefaultDay();
    return;
  }
  if (selectedDate > todayKey) selectedDate = todayKey;
}
function refreshDayState() {
  const todayKey = localDateStamp();
  if (todayKey === knownToday) return false;
  const now = new Date();
  knownToday = todayKey;
  calendarYear = now.getFullYear();
  calendarMonth = now.getMonth();
  selectedDate = todayKey;
  return true;
}
function shiftMonth(delta) {
  const targetIndex = calendarYear * 12 + calendarMonth + delta;
  if (targetIndex > currentMonthIndex()) return;
  calendarYear = Math.floor(targetIndex / 12);
  calendarMonth = ((targetIndex % 12) + 12) % 12;
  chooseDefaultDay();
  renderCalendar();
}
function renderCalendar() {
  syncCalendarState();
  const todayKey = localDateStamp();
  const atCurrentMonth = calendarYear * 12 + calendarMonth >= currentMonthIndex();

  const title = $('#calTitle');
  const nextBtn = $('#calNext');
  if (title) title.textContent = `${MONTHS_NOM[calendarMonth]} ${calendarYear}`;
  if (nextBtn) {
    nextBtn.disabled = atCurrentMonth;
    nextBtn.setAttribute('aria-disabled', String(atCurrentMonth));
  }

  const grid = $('#calGrid');
  if (grid) {
    const first = new Date(calendarYear, calendarMonth, 1, 12);
    const offset = (first.getDay() + 6) % 7;
    const totalDays = daysInMonth(calendarYear, calendarMonth);
    const cells = [];

    for (let i = 0; i < offset; i += 1) {
      const blank = document.createElement('span');
      blank.className = 'cal-day blank';
      blank.setAttribute('aria-hidden', 'true');
      cells.push(blank);
    }

    for (let day = 1; day <= totalDays; day += 1) {
      const key = monthKey(calendarYear, calendarMonth, day);
      const record = activity.get(key);
      const total = record ? record.total : 0;
      const future = key > todayKey;
      const selected = key === selectedDate;

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `cal-day level-${activityLevel(total)}`;
      cell.dataset.date = key;
      cell.textContent = String(day);
      cell.setAttribute('aria-pressed', String(selected));
      if (future) {
        cell.disabled = true;
        cell.classList.add('future');
        cell.setAttribute('aria-label', `${capitalize(formatLongDateKey(key))}, будущий день`);
      } else {
        const label = `${capitalize(formatLongDateKey(key))}: ${activityLabel(record)}`;
        cell.title = label;
        cell.setAttribute('aria-label', label);
      }
      if (key === todayKey) cell.classList.add('today');
      if (selected) cell.classList.add('selected');
      cells.push(cell);
    }

    const tail = (7 - ((offset + totalDays) % 7)) % 7;
    for (let i = 0; i < tail; i += 1) {
      const blank = document.createElement('span');
      blank.className = 'cal-day blank';
      blank.setAttribute('aria-hidden', 'true');
      cells.push(blank);
    }
    grid.replaceChildren(...cells);
  }

  renderPeriodStats();
}
function periodKeys() {
  if (statsPeriod === 'week') {
    const date = dateKeyToLocalDate(selectedDate);
    const mondayOffset = (date.getDay() + 6) % 7;
    const mondayKey = shiftDateKey(selectedDate, -mondayOffset);
    return Array.from({ length: 7 }, (_, index) => shiftDateKey(mondayKey, index));
  }
  if (statsPeriod === 'month') {
    const totalDays = daysInMonth(calendarYear, calendarMonth);
    return Array.from({ length: totalDays }, (_, index) => monthKey(calendarYear, calendarMonth, index + 1));
  }
  return [selectedDate];
}
function sumActivity(keys) {
  const sums = { learned: 0, total: 0, again: 0, hard: 0, good: 0, easy: 0, newCards: 0, activeDays: 0 };
  for (const key of keys) {
    const record = activity.get(key);
    if (!record) continue;
    sums.learned += record.learnedCount || 0;
    sums.total += record.total || 0;
    sums.again += record.again || 0;
    sums.hard += record.hard || 0;
    sums.good += record.good || 0;
    sums.easy += record.easy || 0;
    sums.newCards += record.newCards || 0;
    if ((record.total || 0) > 0) sums.activeDays += 1;
  }
  return sums;
}
function renderPeriodStats() {
  const host = $('#periodStats');
  if (!host) return;

  $$('#statsPeriod [data-period]').forEach(button => {
    const active = button.dataset.period === statsPeriod;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  const keys = periodKeys();
  const sums = sumActivity(keys);
  let title = '';
  let detail = '';

  if (statsPeriod === 'week') {
    const start = formatDate(dateKeyToLocalDate(keys[0]).getTime());
    const end = formatDate(dateKeyToLocalDate(keys[6]).getTime());
    title = `Неделя: ${start} – ${end}`;
    detail = `Активных дней: ${sums.activeDays} из 7`;
  } else if (statsPeriod === 'month') {
    title = `${MONTHS_NOM[calendarMonth]} ${calendarYear}`;
    detail = `Активных дней: ${sums.activeDays} из ${keys.length}`;
  } else {
    title = capitalize(formatLongDateKey(selectedDate));
    detail = `Новых слов: ${sums.newCards}`;
  }
  const breakdown = `Снова ${sums.again} · Трудно ${sums.hard} · Хорошо ${sums.good} · Легко ${sums.easy}`;

  const head = document.createElement('div');
  head.className = 'period-head';
  const titleEl = document.createElement('strong');
  titleEl.textContent = title;
  head.appendChild(titleEl);

  const grid = document.createElement('div');
  grid.className = 'period-grid';

  const learnedCell = document.createElement('div');
  const learnedLabel = document.createElement('span');
  learnedLabel.textContent = 'Выучено слов';
  const learnedValue = document.createElement('strong');
  learnedValue.id = 'periodLearned';
  learnedValue.textContent = String(sums.learned);
  learnedCell.append(learnedLabel, learnedValue);

  const totalCell = document.createElement('div');
  const totalLabel = document.createElement('span');
  totalLabel.textContent = 'Всего повторений';
  const totalValue = document.createElement('strong');
  totalValue.id = 'periodTotal';
  totalValue.textContent = String(sums.total);
  totalCell.append(totalLabel, totalValue);

  grid.append(learnedCell, totalCell);

  const detailEl = document.createElement('p');
  detailEl.className = 'period-detail muted small-text';
  detailEl.textContent = `${detail} · ${breakdown}`;

  host.replaceChildren(head, grid, detailEl);
}

/* ===== Напоминание о резервной копии ===== */
function backupDaysAgo() {
  if (!meta.lastBackupAt) return null;
  return Math.max(0, Math.floor((Date.now() - meta.lastBackupAt) / DAY));
}
function updateBackupBanner() {
  const banner = $('#backupBanner');
  if (!banner) return;
  const days = backupDaysAgo();
  const needsBackup = days === null || days >= 7;
  const snoozed = meta.backupSnoozeUntil > Date.now();
  if (!cards.length || !needsBackup || snoozed) {
    banner.hidden = true;
    return;
  }
  const text = $('#backupBannerText');
  if (text) {
    text.textContent = days === null
      ? 'Копия ещё не создавалась. Сохраните базу в файл, чтобы не потерять прогресс.'
      : `Последняя копия ${days === 0 ? 'сегодня' : `${dayCount(days)} назад`}. Самое время сохранить базу.`;
  }
  banner.hidden = false;
}
function markBackupDone() {
  meta.lastBackupAt = Date.now();
  meta.backupSnoozeUntil = 0;
  saveMeta();
  updateBackupBanner();
  renderSettings();
}
function snoozeBackup() {
  meta.backupSnoozeUntil = Date.now() + DAY;
  saveMeta();
  updateBackupBanner();
}

/* ===== Интервальное повторение (SM-2) ===== */
function applyRating(card, rating) {
  const now = Date.now();
  const beforeInterval = Math.max(0, card.interval || 0);
  let interval = beforeInterval;
  let repetition = Math.max(0, card.repetition || 0);
  let easeFactor = card.easeFactor || 2.5;
  let requeue = false;

  if (rating === 'again') {
    card.lapses = (card.lapses || 0) + 1;
    repetition = 0;
    interval = 0;
    easeFactor = clamp(easeFactor - 0.2, 1.3, 2.8);
    card.nextReviewDate = now + 10 * MINUTE;
    requeue = true;
  } else if (rating === 'hard') {
    easeFactor = clamp(easeFactor - 0.15, 1.3, 2.8);
    repetition += 1;
    interval = beforeInterval <= 1
      ? 1
      : Math.min(HARD_INTERVAL_CAP, Math.max(1, Math.round(beforeInterval * 0.7)));
    card.nextReviewDate = now + interval * DAY;
  } else if (rating === 'easy') {
    if (repetition === 0) interval = 4;
    else if (repetition === 1) interval = 10;
    else interval = Math.min(3650, Math.max(1, Math.round(beforeInterval * easeFactor * 1.3)));
    repetition += 1;
    easeFactor = clamp(easeFactor + 0.1, 1.3, 2.8);
    card.nextReviewDate = now + interval * DAY;
  } else {
    if (repetition === 0) interval = 1;
    else if (repetition === 1) interval = 6;
    else interval = Math.min(3650, Math.max(1, Math.round(beforeInterval * easeFactor)));
    repetition += 1;
    card.nextReviewDate = now + interval * DAY;
  }

  card.interval = interval;
  card.repetition = repetition;
  card.easeFactor = Math.round(easeFactor * 100) / 100;
  card.lastReviewedAt = now;
  card.updatedAt = now;
  card.lastRating = rating;
  if (!card.firstReviewedAt) card.firstReviewedAt = now;
  return { interval, requeue };
}

/* ===== Тренировка ===== */
function updateStudyModeUI() {
  const bar = $('#studyModeBar');
  const label = $('#studyModeLabel');
  if (bar) bar.hidden = studyMode !== 'difficult';
  if (label) label.textContent = `сложные слова · ${difficultTotal()}`;
}

function updateTrainingModeUI() {
  $$('[data-training-mode]').forEach(button => {
    const mode = button.dataset.trainingMode;
    const active = meta.trainingMode === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    if (mode === 'listening') {
      button.disabled = !speechSupported;
      button.setAttribute('aria-disabled', String(!speechSupported));
      button.title = speechSupported ? '' : 'Озвучивание недоступно в этом браузере';
    }
  });

  const studySwitch = $('#trainingModeSwitch');
  if (studySwitch) studySwitch.hidden = !speechSupported;

  const toggle = $('#autoSpeakToggle');
  if (toggle) {
    toggle.checked = !!meta.autoSpeak && speechSupported;
    toggle.disabled = !speechSupported;
  }
  const autoSpeakRow = $('#autoSpeakRow');
  if (autoSpeakRow) autoSpeakRow.hidden = !speechSupported;
  const unsupportedHint = $('#speechUnsupportedHint');
  if (unsupportedHint) unsupportedHint.hidden = speechSupported;
  const listeningHint = $('#listeningHint');
  if (listeningHint) listeningHint.hidden = !speechSupported;

  const frontSpeak = $('#speakFrontBtn');
  const backSpeak = $('#speakBackBtn');
  if (frontSpeak) frontSpeak.hidden = !speechSupported || isListeningMode();
  if (backSpeak) backSpeak.hidden = !speechSupported;
}

function setTrainingMode(mode) {
  const next = (mode === 'listening' && speechSupported) ? 'listening' : 'normal';
  if (meta.trainingMode === next) {
    updateTrainingModeUI();
    return;
  }
  meta.trainingMode = next;
  saveMeta();
  if (isListeningMode()) stopSpeaking();
  updateTrainingModeUI();
  if (!$('#view-study').hidden) startStudy(studyMode);
  else stopSpeaking();
}

function setAutoSpeak(enabled) {
  const next = !!enabled && speechSupported;
  meta.autoSpeak = next;
  saveMeta();
  if (!next) stopSpeaking();
  updateTrainingModeUI();
}

function startStudy(mode = 'due') {
  studyMode = mode === 'difficult' ? 'difficult' : 'due';
  const end = endOfToday();
  if (studyMode === 'difficult') {
    queue = cards
      .filter(isDifficult)
      .sort((a, b) => (a.easeFactor || 2.5) - (b.easeFactor || 2.5)
        || (b.lapses || 0) - (a.lapses || 0)
        || a.nextReviewDate - b.nextReviewDate);
  } else {
    queue = cards
      .filter(card => card.nextReviewDate <= end)
      .sort((a, b) => a.nextReviewDate - b.nextReviewDate || a.createdAt - b.createdAt);
  }
  current = null;
  isFlipped = false;
  sessionRated = 0;
  updateStudyModeUI();
  nextCard();
}

function cardAriaLabel(card, flipped, listening = isListeningMode()) {
  if (listening) {
    if (!flipped) return 'Аудирование · Прослушайте слово и введите его написание';
    const parts = [`Слово: ${card.front}`];
    if (card.transcription) parts.push(card.transcription);
    parts.push(`Перевод: ${card.back}`);
    if (card.example) parts.push(`Пример: ${card.example}`);
    parts.push('Оцените, насколько хорошо помните слово');
    return parts.join(' · ');
  }
  const parts = [`Слово: ${card.front}`];
  if (card.transcription) parts.push(card.transcription);
  if (flipped) {
    parts.push(`Перевод: ${card.back}`);
    if (card.example) parts.push(`Пример: ${card.example}`);
    parts.push('Оцените, насколько хорошо помните слово');
  } else {
    parts.push('Нажмите, чтобы увидеть перевод');
  }
  return parts.join(' · ');
}

function updateFaceAria(flipped) {
  const front = $('#card .front');
  const back = $('#card .back');
  if (front) front.setAttribute('aria-hidden', String(!!flipped));
  if (back) back.setAttribute('aria-hidden', String(!flipped));
}

function nextCard() {
  stopSpeaking();
  current = queue.shift() || null;
  isFlipped = false;
  listeningChecked = false;
  listeningCorrect = false;
  autoSpokenForCard = false;

  const area = $('#studyArea');
  const empty = $('#studyEmpty');
  const card = $('#card');
  const answers = $('#answers');
  const counter = $('#counter');
  if (!area || !empty || !card || !answers) return;

  if (!current) {
    area.hidden = true;
    empty.hidden = false;
    answers.hidden = true;
    counter.textContent = '';
    const title = empty.querySelector('h2');
    const text = empty.querySelector('p');
    if (title) {
      if (!cards.length) title.textContent = 'Пока пусто';
      else if (studyMode === 'difficult') title.textContent = 'Сложных слов нет';
      else title.textContent = 'На сегодня всё';
    }
    if (text) {
      if (!cards.length) text.textContent = 'Добавьте первое английское слово — и начнём тренировку.';
      else if (studyMode === 'difficult') text.textContent = 'Отличная работа! Слова с низким ease factor или частыми ошибками появятся здесь.';
      else text.textContent = 'Повторений больше нет. Добавьте новые слова или возвращайтесь позже.';
    }
    return;
  }

  const listening = isListeningMode();
  area.hidden = false;
  empty.hidden = true;
  answers.hidden = true;
  card.classList.remove('flipped');
  card.classList.toggle('listening', listening);
  card.setAttribute('aria-label', cardAriaLabel(current, false, listening));
  updateFaceAria(false);

  const frontWord = $('#frontWord');
  const frontTranscription = $('#frontTranscription');
  const frontHint = $('#frontHint');
  const listenFront = $('#listenFront');
  const listenInput = $('#listenInput');
  const listenHint = $('#listenHint');
  const backFrontWord = $('#backFrontWord');
  const backTranscription = $('#backTranscription');
  const listenResult = $('#listenResult');

  if (frontWord) {
    frontWord.textContent = current.front;
    frontWord.hidden = listening;
  }
  if (frontTranscription) {
    frontTranscription.textContent = current.transcription;
    frontTranscription.hidden = listening || !current.transcription;
  }
  if (frontHint) frontHint.hidden = listening;
  if (listenFront) listenFront.hidden = !listening;
  if (listenInput) {
    listenInput.value = '';
    listenInput.classList.remove('invalid');
  }
  if (listenHint) {
    listenHint.textContent = '';
    listenHint.classList.remove('error');
  }
  if (backFrontWord) {
    backFrontWord.textContent = current.front;
    backFrontWord.hidden = true;
  }
  if (backTranscription) {
    backTranscription.textContent = current.transcription;
    backTranscription.hidden = true;
  }
  if (listenResult) {
    listenResult.textContent = '';
    listenResult.className = 'listen-result';
    listenResult.hidden = true;
  }

  const backWord = $('#backWord');
  if (backWord) backWord.textContent = current.back;
  const example = $('#backExample');
  if (example) {
    example.textContent = current.example;
    example.hidden = !current.example;
  }

  const frontFace = card.querySelector('.front');
  const backFace = card.querySelector('.back');
  if (frontFace) frontFace.scrollTop = 0;
  if (backFace) backFace.scrollTop = 0;

  updateTrainingModeUI();
  counter.textContent = `Осталось: ${queue.length + 1}${sessionRated ? ` · оценено: ${sessionRated}` : ''}`;

  if (speechSupported) {
    if (listening) {
      if (speechUnlocked) {
        autoSpokenForCard = true;
        speakWord(current.front);
      }
    } else if (meta.autoSpeak && speechUnlocked) {
      autoSpokenForCard = true;
      speakWord(current.front);
    }
  }
}

function flipCard() {
  if (!current) return;
  if (isListeningMode()) return;
  isFlipped = !isFlipped;
  const card = $('#card');
  card.classList.toggle('flipped', isFlipped);
  card.setAttribute('aria-label', cardAriaLabel(current, isFlipped, false));
  $('#answers').hidden = !isFlipped;
  updateFaceAria(isFlipped);
  if (isFlipped && meta.autoSpeak && speechSupported) {
    autoSpokenForCard = true;
    speakWord(current.front);
  }
}

function checkListeningAnswer() {
  if (!current || !isListeningMode() || listeningChecked) return;
  const input = $('#listenInput');
  const hint = $('#listenHint');
  const raw = input ? input.value : '';
  const answer = raw.trim().toLowerCase();
  if (!answer) {
    if (hint) {
      hint.textContent = 'Введите слово, которое услышали';
      hint.classList.add('error');
    }
    if (input) {
      input.classList.add('invalid');
      input.focus();
    }
    return;
  }

  listeningChecked = true;
  listeningCorrect = answer === current.front.trim().toLowerCase();
  isFlipped = true;

  const card = $('#card');
  if (card) {
    card.classList.add('flipped');
    card.setAttribute('aria-label', cardAriaLabel(current, true, true));
  }
  updateFaceAria(true);
  const answers = $('#answers');
  if (answers) answers.hidden = false;

  const backFrontWord = $('#backFrontWord');
  if (backFrontWord) {
    backFrontWord.textContent = current.front;
    backFrontWord.hidden = false;
  }
  const backTranscription = $('#backTranscription');
  if (backTranscription) {
    backTranscription.textContent = current.transcription;
    backTranscription.hidden = !current.transcription;
  }
  const result = $('#listenResult');
  if (result) {
    result.className = `listen-result ${listeningCorrect ? 'correct' : 'wrong'}`;
    result.textContent = listeningCorrect
      ? '✓ Верно'
      : `✗ Неверно · Введено: «${raw.trim()}»`;
    result.hidden = false;
  }
  if (hint) {
    hint.textContent = '';
    hint.classList.remove('error');
  }
  if (input) input.blur();
}

function rateCard(rating) {
  if (!current || !isFlipped || !RATING_LABELS[rating]) return;
  const card = cards.find(item => String(item.id) === String(current.id));
  if (!card) {
    nextCard();
    return;
  }

  const wasNew = !card.lastReviewedAt;
  const wasLearned = isLearned(card);
  const result = applyRating(card, rating);
  const nowLearned = isLearned(card);
  const becameLearned = nowLearned && !wasLearned;

  if (becameLearned) {
    card.learnedAt = card.updatedAt || Date.now();
  } else if (!nowLearned) {
    card.learnedAt = 0;
  } else if (!card.learnedAt) {
    card.learnedAt = card.lastReviewedAt || card.updatedAt || Date.now();
  }

  saveCards();
  recordActivity(rating, wasNew, becameLearned);
  sessionRated += 1;

  if (result.requeue) {
    const insertAt = Math.min(3, queue.length);
    queue.splice(insertAt, 0, card);
    toast(insertAt > 0
      ? 'Снова · вернём слово через несколько карточек'
      : 'Снова · повторим ещё раз', 'warn', 2200);
  } else {
    const prefix = becameLearned ? 'Выучено! ' : `${RATING_LABELS[rating]} · `;
    toast(`${prefix}следующее повторение через ${intervalLabel(result.interval)}`, 'success', 2200);
  }

  current = card;
  updateAll();
  nextCard();
}

/* ===== Список слов ===== */
function cardStatus(card) {
  if (!card.lastReviewedAt) return { label: 'Новое', cls: 'new' };
  if (isLearned(card)) return { label: 'Выучено', cls: 'learned' };
  if (isDueToday(card)) return { label: 'На сегодня', cls: 'due' };
  return { label: 'В плане', cls: 'scheduled' };
}
function scheduleText(card) {
  if (!card.lastReviewedAt) return 'Ещё не изучено';
  if (isDueToday(card)) return 'Пора повторить';
  return `Следующее: ${formatDate(card.nextReviewDate)}`;
}
function matchesFilter(card) {
  if (activeFilter === 'due') return isDueToday(card);
  if (activeFilter === 'learned') return isLearned(card);
  if (activeFilter === 'new') return !card.lastReviewedAt;
  if (activeFilter === 'difficult') return isDifficult(card);
  return true;
}

function createWordRow(card) {
  const li = document.createElement('li');
  li.className = 'word-row';

  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'word-main';
  main.setAttribute('aria-label', `Редактировать «${card.front}»`);
  main.addEventListener('click', () => openWordDialog(card));

  const textWrap = document.createElement('span');
  textWrap.className = 'word-text';

  const title = document.createElement('span');
  title.className = 'word-title';
  const word = document.createElement('b');
  word.textContent = card.front;
  title.appendChild(word);
  if (card.transcription) {
    const transcription = document.createElement('span');
    transcription.className = 'word-transcription';
    transcription.textContent = card.transcription;
    title.appendChild(transcription);
  }

  const translation = document.createElement('span');
  translation.className = 'word-translation';
  translation.textContent = card.back;

  const meta = document.createElement('span');
  meta.className = 'word-meta';
  const status = cardStatus(card);
  const chip = document.createElement('span');
  chip.className = `chip ${status.cls}`;
  chip.textContent = status.label;
  const schedule = document.createElement('span');
  schedule.className = 'word-schedule';
  schedule.textContent = scheduleText(card);
  meta.append(chip);
  if (isDifficult(card)) {
    const difficultChip = document.createElement('span');
    difficultChip.className = 'chip difficult';
    difficultChip.textContent = 'Сложное';
    meta.appendChild(difficultChip);
  }
  meta.append(schedule);

  textWrap.append(title, translation, meta);
  main.appendChild(textWrap);

  const actions = document.createElement('div');
  actions.className = 'word-actions';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.textContent = '✎';
  editBtn.title = 'Редактировать';
  editBtn.setAttribute('aria-label', `Редактировать «${card.front}»`);
  editBtn.addEventListener('click', () => openWordDialog(card));

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'danger';
  deleteBtn.textContent = '✕';
  deleteBtn.title = 'Удалить';
  deleteBtn.setAttribute('aria-label', `Удалить «${card.front}»`);
  deleteBtn.addEventListener('click', () => askDelete(card));

  actions.append(editBtn, deleteBtn);
  li.append(main, actions);
  return li;
}

function renderList() {
  const ul = $('#words');
  const empty = $('#listEmpty');
  const summary = $('#listSummary');
  if (!ul) return;

  const query = ($('#search')?.value || '').trim().toLowerCase();
  const dueBoundary = endOfToday();
  const list = cards.filter(card => {
    if (!matchesFilter(card)) return false;
    if (!query) return true;
    const haystack = `${card.front} ${card.back} ${card.transcription} ${card.example}`.toLowerCase();
    return haystack.includes(query);
  });

  list.sort((a, b) => {
    const aDue = a.nextReviewDate <= dueBoundary ? 0 : 1;
    const bDue = b.nextReviewDate <= dueBoundary ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    return a.nextReviewDate - b.nextReviewDate || a.front.localeCompare(b.front, 'ru');
  });

  ul.innerHTML = '';
  for (const card of list) ul.appendChild(createWordRow(card));

  if (summary) {
    summary.textContent = cards.length
      ? `${wordCount(cards.length)} · ${dueTotal()} на сегодня`
      : 'Добавьте первое слово';
  }

  if (empty) {
    if (list.length) {
      empty.hidden = true;
    } else {
      empty.hidden = false;
      const text = $('#listEmptyText');
      if (text) text.textContent = cards.length
        ? 'Ничего не найдено. Попробуйте изменить запрос или фильтр.'
        : 'Пока нет карточек. Добавьте первое слово.';
    }
  }

  $$('.chip-btn').forEach(button => button.classList.toggle('active', button.dataset.filter === activeFilter));
}

/* ===== Настройки ===== */
function renderSettings() {
  const installBtn = $('#installBtn');
  if (installBtn) {
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
    installBtn.hidden = !deferredInstallPrompt || standalone;
  }

  const status = $('#backupStatus');
  if (status) {
    const days = backupDaysAgo();
    if (days === null) {
      status.textContent = 'Резервная копия ещё не создавалась. Сохраните базу после первых карточек — так прогресс не потеряется.';
      status.classList.add('warning');
    } else {
      status.textContent = `Последняя копия: ${formatDate(meta.lastBackupAt)}${days === 0 ? ' (сегодня)' : ` (${dayCount(days)} назад)`}.`;
      status.classList.toggle('warning', days >= 7);
    }
  }

  $$('#themeChoices [data-theme-choice]').forEach(button => {
    const active = button.dataset.themeChoice === meta.theme;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  updateTrainingModeUI();
}

function updateAll() {
  updateStats();
  if (!$('#view-cards').hidden) renderList();
  renderSettings();
  updateBackupBanner();
  applyTheme();
  renderStreak();
}

/* ===== Вкладки ===== */
function showTab(name, options = {}) {
  const known = ['study', 'cards', 'settings'];
  if (!known.includes(name)) name = 'study';
  refreshDayState();
  stopSpeaking();

  $$('.tabbar [data-tab]').forEach(button => {
    const active = button.dataset.tab === name;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  $$('main > section').forEach(section => {
    section.hidden = section.id !== `view-${name}`;
  });

  if (name === 'study') startStudy(options.mode || 'due');
  if (name === 'cards') renderList();
  if (name === 'settings') {
    renderSettings();
    renderStreak();
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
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

/* ===== Создание и редактирование ===== */
function refreshCurrentCardText() {
  if (!current) return;
  $('#frontWord').textContent = current.front;
  const transcription = $('#frontTranscription');
  transcription.textContent = current.transcription;
  transcription.hidden = isListeningMode() || !current.transcription;
  $('#backWord').textContent = current.back;
  const example = $('#backExample');
  example.textContent = current.example;
  example.hidden = !current.example;
  const backFrontWord = $('#backFrontWord');
  if (backFrontWord) backFrontWord.textContent = current.front;
  const backTranscription = $('#backTranscription');
  if (backTranscription) {
    backTranscription.textContent = current.transcription;
    if (!backTranscription.hidden) backTranscription.hidden = !current.transcription;
  }
  $('#card').setAttribute('aria-label', cardAriaLabel(current, isFlipped));
}

function openWordDialog(card = null) {
  const dialog = $('#wordDialog');
  if (!dialog) return;
  stopSpeaking();
  editingId = card ? String(card.id) : null;
  $('#wordDialogTitle').textContent = card ? 'Редактировать карточку' : 'Новая карточка';
  $('#fFront').value = card ? card.front : '';
  $('#fBack').value = card ? card.back : '';
  $('#fTranscription').value = card ? card.transcription : '';
  $('#fExample').value = card ? card.example : '';
  $('#wordFormError').textContent = '';
  if (dialog.open) dialog.close();
  dialog.showModal();
  window.setTimeout(() => $('#fFront')?.focus(), 60);
}

function saveWordFromForm() {
  const front = $('#fFront').value.trim().replace(/\s+/g, ' ');
  const back = $('#fBack').value.trim().replace(/\s+/g, ' ');
  const transcription = $('#fTranscription').value.trim();
  const example = $('#fExample').value.trim();
  const error = $('#wordFormError');

  if (!front || !back) {
    error.textContent = 'Заполните слово и перевод';
    return;
  }

  const now = Date.now();
  if (editingId) {
    const card = cards.find(item => String(item.id) === editingId);
    if (!card) {
      $('#wordDialog').close();
      return;
    }
    card.front = front;
    card.back = back;
    card.transcription = transcription;
    card.example = example;
    card.updatedAt = now;
    saveCards();
    if (current && String(current.id) === editingId) refreshCurrentCardText();
    toast('Карточка обновлена', 'success');
  } else {
    const card = {
      id: uid(),
      front,
      back,
      transcription,
      example,
      interval: 0,
      repetition: 0,
      easeFactor: 2.5,
      nextReviewDate: 0,
      createdAt: now,
      updatedAt: now,
      lastReviewedAt: 0,
      firstReviewedAt: 0,
      lapses: 0,
      lastRating: '',
      learnedAt: 0
    };
    cards.push(card);
    saveCards();
    toast(`Добавлено: ${front}`, 'success');
    if (!$('#view-study').hidden) {
      if (!current) startStudy(studyMode);
      else queue.push(card);
    }
  }

  $('#wordDialog').close();
  updateAll();
}

/* ===== Подтверждение ===== */
function openConfirm(title, message, confirmLabel, action, danger = false) {
  const dialog = $('#confirmDialog');
  if (!dialog) return;
  stopSpeaking();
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

function askDelete(card) {
  openConfirm(
    'Удалить карточку?',
    `«${card.front}» и весь прогресс повторений будут удалены. Это действие нельзя отменить.`,
    'Удалить',
    () => {
      cards = cards.filter(item => String(item.id) !== String(card.id));
      queue = queue.filter(item => String(item.id) !== String(card.id));
      saveCards();
      if (current && String(current.id) === String(card.id)) {
        current = null;
        nextCard();
      }
      updateAll();
      toast('Карточка удалена', 'success');
    },
    true
  );
}

/* ===== Экспорт ===== */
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

async function exportBackup() {
  if (!cards.length) {
    toast('Пока нечего сохранять — добавьте хотя бы одно слово', 'info');
    return;
  }

  const filename = `vocab-backup-${localDateStamp()}.json`;
  const payload = {
    app: 'cards',
    schema: 4,
    version: 4,
    exportedAt: new Date().toISOString(),
    count: cards.length,
    learnedCriterion: {
      minIntervalDays: LEARNED_MIN_INTERVAL,
      minRepetition: LEARNED_MIN_REPETITION
    },
    cards,
    activity: activityList()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });

  let file = null;
  try {
    file = new File([blob], filename, { type: 'application/json' });
  } catch {
    file = null;
  }

  let canShareFiles = false;
  try {
    canShareFiles = !!(file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
  } catch {
    canShareFiles = false;
  }

  if (canShareFiles) {
    try {
      await navigator.share({
        files: [file],
        title: 'Резервная копия словаря',
        text: `Карточки английских слов: ${wordCount(cards.length)}`
      });
      markBackupDone();
      toast('Резервная копия сохранена', 'success');
      return;
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      // Если системное меню недоступно — скачиваем файл обычным способом.
    }
  }

  downloadBlob(blob, filename);
  markBackupDone();
  toast(`Файл ${filename} сохранён`, 'success', 4000);
}

/* ===== Импорт ===== */
function readFileText(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('read-error'));
    reader.readAsText(file);
  });
}

function wordKey(card) {
  return `${card.front.trim().toLowerCase()}\u0000${card.back.trim().toLowerCase()}`;
}

function mergeCardLists(base, incoming) {
  const result = base.map(card => ({ ...card }));
  const byId = new Map(result.map(card => [String(card.id), card]));
  const byWord = new Map(result.map(card => [wordKey(card), card]));
  let added = 0;
  let updated = 0;

  for (const item of incoming) {
    const target = byId.get(String(item.id)) || byWord.get(wordKey(item));
    if (!target) {
      const copy = { ...item };
      result.push(copy);
      byId.set(String(copy.id), copy);
      byWord.set(wordKey(copy), copy);
      added += 1;
      continue;
    }

    const winner = item.updatedAt >= target.updatedAt ? item : target;
    const loser = winner === item ? target : item;
    const merged = {
      ...target,
      ...winner,
      id: target.id,
      transcription: winner.transcription || loser.transcription,
      example: winner.example || loser.example,
      firstReviewedAt: winner.firstReviewedAt || loser.firstReviewedAt,
      lastRating: winner.lastRating || loser.lastRating,
      lapses: Math.max(asNumber(target.lapses), asNumber(winner.lapses)),
      learnedAt: isLearned(winner) ? (winner.learnedAt || loser.learnedAt || 0) : 0
    };
    Object.assign(target, merged);
    byId.set(String(target.id), target);
    byWord.set(wordKey(target), target);
    updated += 1;
  }

  return { cards: result, added, updated };
}

async function handleImportFile(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    toast('Файл слишком большой (максимум 10 МБ)', 'error', 4000);
    return;
  }

  try {
    const text = await readFileText(file);
    const parsed = JSON.parse(text);
    const rawCards = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.cards) ? parsed.cards : null);
    if (!rawCards) throw new Error('bad-format');

    const imported = normalizeCards(rawCards);
    if (!imported.length) throw new Error('empty');
    const rawActivity = Array.isArray(parsed.activity) ? parsed.activity : [];
    const importedActivity = normalizeActivityList(rawActivity);
    const missingLearnedDates = rawActivity
      .filter(item => item && typeof item === 'object' && !hasLearnedCount(item))
      .map(item => String(item.date || ''))
      .filter(isValidDateKey);

    pendingImport = {
      cards: imported,
      total: rawCards.length,
      fileName: file.name,
      activity: importedActivity,
      missingLearnedDates
    };
    const activityNote = importedActivity.length ? `, дней активности: ${importedActivity.length}` : '';
    $('#importSummary').textContent = `Файл «${file.name}»: распознано ${cardCount(imported.length)} из ${rawCards.length}${activityNote}.`;
    $('#importWarning').textContent = cards.length
      ? `В текущей базе ${cardCount(cards.length)}. При объединении совпадения обновятся по более свежему прогрессу.`
      : 'Текущая база пуста.';
    const dialog = $('#importDialog');
    stopSpeaking();
    if (dialog.open) dialog.close();
    dialog.showModal();
  } catch (error) {
    toast('Не удалось прочитать файл. Нужен JSON, созданный этим приложением.', 'error', 5000);
  }
}

function mergeImport() {
  if (!pendingImport) return;
  const data = pendingImport;
  pendingImport = null;
  $('#importDialog').close();

  const result = mergeCardLists(cards, data.cards);
  cards = result.cards;
  saveCards();
  if (data.activity.length) {
    const merged = mergeActivityRecords(data.activity, new Set(data.missingLearnedDates || []));
    backfillLearnedCounts(merged.backfillDates);
    persistActivityRecords(activityList(), { replace: true });
  }
  afterBulkChange();
  const activityNote = data.activity.length ? `, дней активности: ${data.activity.length}` : '';
  toast(`Импорт: добавлено ${result.added}, обновлено ${result.updated}${activityNote}`, 'success', 4000);
}

function replaceImport() {
  if (!pendingImport) return;
  const data = pendingImport;
  pendingImport = null;
  $('#importDialog').close();
  openConfirm(
    'Перезаписать базу?',
    `Текущие карточки (${cardCount(cards.length)}) будут заменены данными из файла (${cardCount(data.cards.length)}). Рекомендуем сначала сохранить копию.`,
    'Перезаписать',
    () => {
      cards = data.cards.map(card => ({ ...card }));
      if (data.activity.length) {
        replaceActivityRecords(data.activity);
        backfillLearnedCounts(new Set(data.missingLearnedDates || []));
        persistActivityRecords(activityList(), { replace: true });
      }
      saveCards();
      afterBulkChange();
      toast(`База заменена: ${cardCount(cards.length)}`, 'success', 3500);
    },
    true
  );
}

function afterBulkChange() {
  current = null;
  queue = [];
  sessionRated = 0;
  updateAll();
  if (!$('#view-study').hidden) startStudy(studyMode);
}

/* ===== Обработчики событий ===== */
function bindEvents() {
  $$('.tabbar [data-tab]').forEach(button => {
    button.addEventListener('click', () => showTab(button.dataset.tab));
  });

  document.addEventListener('click', event => {
    const addButton = event.target.closest('[data-action="add"]');
    if (addButton) {
      event.preventDefault();
      openWordDialog();
    }
  });

  $$('[data-close-dialog]').forEach(button => {
    button.addEventListener('click', () => {
      const dialog = button.closest('dialog');
      if (dialog) dialog.close();
    });
  });

  $('#wordForm')?.addEventListener('submit', event => {
    event.preventDefault();
    saveWordFromForm();
  });

  $('#confirmCancel')?.addEventListener('click', () => closeConfirm(false));
  $('#confirmOk')?.addEventListener('click', () => closeConfirm(true));
  $('#confirmDialog')?.addEventListener('cancel', () => { confirmAction = null; });

  $('#search')?.addEventListener('input', renderList);
  $$('.chip-btn').forEach(button => {
    button.addEventListener('click', () => {
      activeFilter = button.dataset.filter || 'all';
      renderList();
    });
  });

  $$('#answers [data-rating]').forEach(button => {
    button.addEventListener('click', () => rateCard(button.dataset.rating));
  });

  $('#card')?.addEventListener('click', flipCard);
  $('#speakFrontBtn')?.addEventListener('click', event => {
    event.stopPropagation();
    if (current) speakWord(current.front);
  });
  $('#speakBackBtn')?.addEventListener('click', event => {
    event.stopPropagation();
    if (current) speakWord(current.front);
  });
  $('#listenFront')?.addEventListener('click', event => event.stopPropagation());
  $('#listenPlayBtn')?.addEventListener('click', event => {
    event.stopPropagation();
    if (!current) return;
    autoSpokenForCard = true;
    speakWord(current.front);
  });
  $('#listenFront')?.addEventListener('submit', event => {
    event.preventDefault();
    checkListeningAnswer();
  });
  $('#listenInput')?.addEventListener('input', () => {
    const input = $('#listenInput');
    if (input) input.classList.remove('invalid');
    const hint = $('#listenHint');
    if (hint) {
      hint.textContent = '';
      hint.classList.remove('error');
    }
  });
  $$('[data-training-mode]').forEach(button => {
    button.addEventListener('click', () => setTrainingMode(button.dataset.trainingMode));
  });
  $('#autoSpeakToggle')?.addEventListener('change', event => {
    setAutoSpeak(event.target.checked);
  });

  if (speechSupported) {
    const unlockOptions = { capture: true, passive: true };
    document.addEventListener('pointerdown', handleSpeechUnlock, unlockOptions);
    document.addEventListener('touchstart', handleSpeechUnlock, unlockOptions);
    document.addEventListener('keydown', handleSpeechUnlock, unlockOptions);
    document.addEventListener('click', handleSpeechUnlock, unlockOptions);
    refreshSpeechVoices();
    try {
      window.speechSynthesis.addEventListener('voiceschanged', refreshSpeechVoices);
    } catch {
      window.speechSynthesis.onvoiceschanged = refreshSpeechVoices;
    }
  }

  $('#difficultStudyBtn')?.addEventListener('click', () => showTab('study', { mode: 'difficult' }));
  $('#studyModeReset')?.addEventListener('click', () => startStudy('due'));

  $('#calPrev')?.addEventListener('click', () => shiftMonth(-1));
  $('#calNext')?.addEventListener('click', () => shiftMonth(1));
  $('#calGrid')?.addEventListener('click', event => {
    const button = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[data-date]')
      : null;
    if (!button || button.disabled) return;
    const key = button.dataset.date;
    if (!isValidDateKey(key) || key > localDateStamp()) return;
    selectedDate = key;
    renderCalendar();
  });
  $$('#statsPeriod [data-period]').forEach(button => {
    button.addEventListener('click', () => {
      const period = button.dataset.period;
      if (!['day', 'week', 'month'].includes(period)) return;
      statsPeriod = period;
      renderPeriodStats();
    });
  });

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
    if ($('#view-study').hidden || $$('dialog[open]').length) return;

    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault();
      flipCard();
      return;
    }

    if (isFlipped && ['1', '2', '3', '4'].includes(event.key)) {
      event.preventDefault();
      rateCard(['again', 'hard', 'good', 'easy'][Number(event.key) - 1]);
    }
  });

  $$('#themeChoices [data-theme-choice]').forEach(button => {
    button.addEventListener('click', () => {
      meta.theme = button.dataset.themeChoice;
      saveMeta();
      applyTheme();
      renderSettings();
    });
  });

  $('#backupNowBtn')?.addEventListener('click', exportBackup);
  $('#backupLaterBtn')?.addEventListener('click', snoozeBackup);
  $('#exportBtn')?.addEventListener('click', exportBackup);

  $('#importInput')?.addEventListener('change', async event => {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) await handleImportFile(file);
  });
  $('#importBtn')?.addEventListener('click', () => $('#importInput')?.click());
  $('#importMerge')?.addEventListener('click', mergeImport);
  $('#importReplace')?.addEventListener('click', replaceImport);
  $('#importClose')?.addEventListener('click', () => {
    pendingImport = null;
    $('#importDialog').close();
  });

  ['wordDialog', 'confirmDialog', 'importDialog'].forEach(id => {
    const dialog = document.getElementById(id);
    if (!dialog) return;
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside = event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (inside) return;
      if (id === 'confirmDialog') closeConfirm(false);
      else dialog.close();
    });
  });

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
    renderSettings();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    toast('Приложение установлено на устройство', 'success');
    renderSettings();
  });
  $('#installBtn')?.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch { /* ignore */ }
    deferredInstallPrompt = null;
    renderSettings();
  });

  if (window.matchMedia) {
    const themeMedia = window.matchMedia('(prefers-color-scheme: dark)');
    const onThemeChange = () => { if (meta.theme === 'auto') applyTheme(); };
    if (typeof themeMedia.addEventListener === 'function') themeMedia.addEventListener('change', onThemeChange);
    else if (typeof themeMedia.addListener === 'function') themeMedia.addListener(onThemeChange);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopSpeaking();
      return;
    }
    const dayChanged = refreshDayState();
    updateStats();
    renderSettings();
    updateBackupBanner();
    renderStreak();
    if (!$('#view-study').hidden && (dayChanged || !current) && $$('dialog[open]').length === 0) startStudy(studyMode);
  });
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

/* ===== Запуск ===== */
async function init() {
  loadData();
  await loadActivity();
  bindEvents();
  applyTheme();
  updateStats();
  renderSettings();
  updateBackupBanner();
  renderStreak();
  registerServiceWorker();

  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab === 'add') {
    showTab('study');
    window.setTimeout(() => openWordDialog(), 120);
  } else if (tab === 'cards' || tab === 'settings') {
    showTab(tab);
  } else {
    showTab('study');
  }
}

init();
