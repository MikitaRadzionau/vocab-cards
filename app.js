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
const MEDIA_DB = 'vocab-cards-media';
const MEDIA_STORE = 'audio';
const MEDIA_DB_VERSION = 1;
const SPORT_KEY = 'cards-sport-v1';
const SPORT_VERSION = 1;
const HEALTH_KEY = 'cards-health-v1';
const HEALTH_VERSION = 1;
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

/* ===== Состояние ===== */
let cards = [];
let meta = { ...DEFAULT_META };
let queue = [];
let current = null;
let isFlipped = false;
let sessionRated = 0;
let speechVoices = [];
let preferredVoice = null;
let playbackUnlocked = false;
let autoSpokenForCard = false;
let listeningChecked = false;
let listeningCorrect = false;
let audioCardIds = new Set();
let mediaDb = null;
let mediaDbPromise = null;
let audioDraft = null;
let audioDraftDirty = false;
let audioDraftRemoved = false;
let audioDialogToken = 0;
let audioDialogLoading = false;
let audioRecordingPending = false;
let audioOriginalRecord = null;
let audioRecorder = null;
let audioRecorderStream = null;
let audioRecorderChunks = [];
let audioRecorderStartedAt = 0;
let audioRecorderTick = null;
let audioRecorderAutoStop = null;
let audioPreviewPlaying = false;
let currentAudioEl = null;
let currentAudioUrl = null;
let currentAudioCleanup = null;
let playToken = 0;
const audioRecordCache = new Map();
let editingId = null;
let newCardId = null;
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
let sport = createDefaultSportData();
let moreTab = 'words';
let sportCalendarYear = todayDate.getFullYear();
let sportCalendarMonth = todayDate.getMonth();
let sportSelectedDate = localDateStamp(todayDate);
let sportMoveContext = null;
let plankTimerRunning = false;
let plankTimerRemaining = PLANK_SECONDS;
let plankTimerEndsAt = 0;
let plankTimerInterval = null;
let plankAudioContext = null;
let scheduleDraft = null;
let scheduleEditorBuilt = false;
let scheduleEditorDirty = false;
let lastAppBadgeCount = -1;
let savingWord = false;
let health = createDefaultHealthData();
let weightPeriod = 'month';
let weightShowAll = false;
let editingWeightId = null;
let weightSelectedPointId = null;
let weightResizeTimer = null;
let weightFormToday = '';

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
  meta.trainingMode = (meta.trainingMode === 'listening' && (speechSupported || audioCardIds.size > 0)) ? 'listening' : 'normal';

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

/* ===== Аудио (IndexedDB) и озвучивание (Web Speech API) ===== */
function openMediaDb() {
  if (mediaDb) return Promise.resolve(mediaDb);
  if (mediaDbPromise) return mediaDbPromise;
  mediaDbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB недоступен'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(MEDIA_DB, MEDIA_DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: 'cardId' });
      }
    };
    request.onsuccess = () => {
      mediaDb = request.result;
      resolve(mediaDb);
    };
    request.onerror = () => reject(request.error || new Error('Не удалось открыть базу аудио'));
    request.onblocked = () => reject(new Error('База аудио заблокирована'));
  }).catch(error => {
    mediaDbPromise = null;
    throw error;
  });
  return mediaDbPromise;
}

async function loadAudioIndex() {
  try {
    const db = await openMediaDb();
    const tx = db.transaction(MEDIA_STORE, 'readonly');
    const done = idbTransactionDone(tx);
    const keys = await idbRequest(tx.objectStore(MEDIA_STORE).getAllKeys());
    await done;
    audioCardIds = new Set(keys.map(key => String(key)));
  } catch (error) {
    console.warn('Не удалось загрузить список аудио:', error);
    audioCardIds = new Set();
  }
}

function hasCustomAudio(cardOrId) {
  const id = cardOrId && typeof cardOrId === 'object' ? cardOrId.id : cardOrId;
  return id !== null && id !== undefined && audioCardIds.has(String(id));
}

function canUseAnyAudio() {
  return speechSupported || audioCardIds.size > 0;
}

function canPlayCard(card) {
  return !!card && (speechSupported || hasCustomAudio(card));
}

async function getAudioRecord(cardId) {
  const key = String(cardId);
  if (audioRecordCache.has(key)) return audioRecordCache.get(key);
  const db = await openMediaDb();
  const tx = db.transaction(MEDIA_STORE, 'readonly');
  const done = idbTransactionDone(tx);
  const record = await idbRequest(tx.objectStore(MEDIA_STORE).get(key));
  await done;
  if (record) audioRecordCache.set(key, record);
  return record || null;
}

async function putAudioRecord(record) {
  const key = String(record.cardId);
  const db = await openMediaDb();
  const tx = db.transaction(MEDIA_STORE, 'readwrite');
  const done = idbTransactionDone(tx);
  tx.objectStore(MEDIA_STORE).put(record);
  await done;
  audioRecordCache.set(key, record);
  audioCardIds.add(key);
}

async function deleteAudioRecord(cardId) {
  const key = String(cardId);
  const db = await openMediaDb();
  const tx = db.transaction(MEDIA_STORE, 'readwrite');
  const done = idbTransactionDone(tx);
  tx.objectStore(MEDIA_STORE).delete(key);
  await done;
  audioRecordCache.delete(key);
  audioCardIds.delete(key);
}

async function getAllAudioRecords() {
  const db = await openMediaDb();
  const tx = db.transaction(MEDIA_STORE, 'readonly');
  const done = idbTransactionDone(tx);
  const records = await idbRequest(tx.objectStore(MEDIA_STORE).getAll());
  await done;
  return Array.isArray(records) ? records : [];
}

async function clearAudioRecords() {
  const db = await openMediaDb();
  const tx = db.transaction(MEDIA_STORE, 'readwrite');
  const done = idbTransactionDone(tx);
  tx.objectStore(MEDIA_STORE).clear();
  await done;
  audioCardIds = new Set();
  audioRecordCache.clear();
}

async function replaceAudioRecords(records) {
  const db = await openMediaDb();
  const tx = db.transaction(MEDIA_STORE, 'readwrite');
  const done = idbTransactionDone(tx);
  const store = tx.objectStore(MEDIA_STORE);
  store.clear();
  for (const record of records) store.put(record);
  await done;
  audioCardIds = new Set(records.map(record => String(record.cardId)));
  audioRecordCache.clear();
  for (const record of records) audioRecordCache.set(String(record.cardId), record);
}

function preloadAudioForCard(card) {
  if (!card || !hasCustomAudio(card)) return;
  const key = String(card.id);
  if (audioRecordCache.has(key)) return;
  getAudioRecord(key).catch(() => {});
}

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

function updateAudioPreviewButton() {
  const button = $('#audioPreviewBtn');
  if (!button) return;
  button.textContent = audioPreviewPlaying ? '■ Остановить' : '▶ Прослушать';
}

function stopAudioElement() {
  const cleanup = currentAudioCleanup;
  currentAudioCleanup = null;
  if (cleanup) {
    cleanup();
    return;
  }
  if (currentAudioEl) {
    try {
      currentAudioEl.pause();
      currentAudioEl.removeAttribute('src');
    } catch { /* ignore */ }
    currentAudioEl = null;
  }
  if (currentAudioUrl) {
    try { URL.revokeObjectURL(currentAudioUrl); } catch { /* ignore */ }
    currentAudioUrl = null;
  }
  if (audioPreviewPlaying) {
    audioPreviewPlaying = false;
    updateAudioPreviewButton();
  }
}

function stopPlayback() {
  playToken += 1;
  stopSpeaking();
  stopAudioElement();
}

function playBlobRange(blob, startMs, endMs, token, isPreview = false) {
  return new Promise(resolve => {
    if (!blob || token !== playToken) {
      resolve(false);
      return;
    }
    let startResolved = false;
    let finished = false;
    let el = null;
    let url = null;
    let checkTimer = null;
    let endTimer = null;
    const resolveStart = value => {
      if (!startResolved) {
        startResolved = true;
        resolve(value);
      }
    };
    const cleanup = () => {
      if (finished) {
        resolveStart(false);
        return;
      }
      finished = true;
      if (checkTimer) clearInterval(checkTimer);
      if (endTimer) clearTimeout(endTimer);
      if (el) {
        el.onended = null;
        el.onerror = null;
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch { /* ignore */ }
      }
      if (currentAudioEl === el) currentAudioEl = null;
      if (currentAudioUrl === url) currentAudioUrl = null;
      if (currentAudioCleanup === cleanup) currentAudioCleanup = null;
      if (url) {
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      }
      audioPreviewPlaying = false;
      updateAudioPreviewButton();
      resolveStart(false);
    };
    try {
      url = URL.createObjectURL(blob);
      el = new Audio();
      el.preload = 'auto';
      el.src = url;
      currentAudioEl = el;
      currentAudioUrl = url;
      currentAudioCleanup = cleanup;
      const startSec = Math.max(0, (Number(startMs) || 0) / 1000);
      const endSec = Math.max(0, (Number(endMs) || 0) / 1000);
      const applyStart = () => {
        if (startSec <= 0) return;
        try {
          if (!Number.isFinite(el.duration) || startSec < el.duration) el.currentTime = startSec;
        } catch { /* ignore */ }
      };
      el.addEventListener('loadedmetadata', applyStart);
      el.addEventListener('ended', cleanup);
      el.addEventListener('error', cleanup);
      if (isPreview) {
        audioPreviewPlaying = true;
        updateAudioPreviewButton();
      }
      checkTimer = setInterval(() => {
        if (token !== playToken) {
          cleanup();
          return;
        }
        if (endSec > 0 && el.currentTime >= endSec - 0.03) cleanup();
      }, 80);
      const playPromise = el.play();
      if (!playPromise || typeof playPromise.then !== 'function') {
        applyStart();
        resolveStart(true);
        return;
      }
      playPromise.then(() => {
        if (token !== playToken || finished) {
          cleanup();
          return;
        }
        applyStart();
        resolveStart(true);
        if (endSec > 0) {
          const durationMs = Math.max(100, (endSec - startSec) * 1000);
          endTimer = window.setTimeout(() => {
            if (!finished && token === playToken) cleanup();
          }, durationMs + 150);
        }
      }).catch(() => cleanup());
    } catch {
      cleanup();
    }
  });
}

async function playCardAudio(card) {
  if (!card) return false;
  stopPlayback();
  const token = playToken;
  if (hasCustomAudio(card)) {
    try {
      const key = String(card.id);
      const cached = audioRecordCache.get(key);
      if (cached && cached.blob) {
        const played = await playBlobRange(cached.blob, cached.startMs || 0, cached.endMs || 0, token, false);
        if (played) return true;
        if (token !== playToken) return false;
      } else {
        const record = await getAudioRecord(key);
        if (token !== playToken) return false;
        if (record && record.blob) {
          const played = await playBlobRange(record.blob, record.startMs || 0, record.endMs || 0, token, false);
          if (played) return true;
          if (token !== playToken) return false;
        }
      }
    } catch { /* если аудио не проигралось, пробуем синтез речи */ }
  }
  if (token !== playToken) return false;
  return speechSupported ? speakWord(card.front) : false;
}

function isListeningMode() {
  return canUseAnyAudio() && meta.trainingMode === 'listening';
}

function handlePlaybackUnlock(event) {
  if (playbackUnlocked) return;
  playbackUnlocked = true;
  if (!speechSupported && !audioCardIds.size) return;
  if (speechSupported) refreshSpeechVoices();

  const target = event && event.target instanceof Element ? event.target : null;
  const onControl = target ? !!target.closest('button, a, .tabbar') : false;
  const inCard = target ? !!target.closest('#card') : false;
  if (!onControl && current && !autoSpokenForCard) {
    if (isListeningMode() && !listeningChecked) {
      autoSpokenForCard = true;
      playCardAudio(current);
      return;
    }
    if (!isListeningMode() && meta.autoSpeak && !isFlipped && !inCard) {
      autoSpokenForCard = true;
      playCardAudio(current);
      return;
    }
  }

  // На iOS Safari и Android Chrome первый вызов воспроизведения должен прозвучать из жеста пользователя.
  if (speechSupported) {
    try {
      const warm = new SpeechSynthesisUtterance(' ');
      warm.lang = preferredVoice && preferredVoice.lang ? preferredVoice.lang : 'en-US';
      warm.volume = 0;
      warm.rate = 2;
      window.speechSynthesis.speak(warm);
    } catch { /* ignore */ }
  }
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
  sportCalendarYear = now.getFullYear();
  sportCalendarMonth = now.getMonth();
  sportSelectedDate = todayKey;
  if (plankTimerRunning) stopPlankTimer(true);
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
  const audioReady = canUseAnyAudio();
  if (!audioReady && meta.trainingMode === 'listening') {
    meta.trainingMode = 'normal';
    saveMeta();
  }
  $$('[data-training-mode]').forEach(button => {
    const mode = button.dataset.trainingMode;
    const active = meta.trainingMode === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    if (mode === 'listening') {
      button.disabled = !audioReady;
      button.setAttribute('aria-disabled', String(!audioReady));
      button.title = audioReady ? '' : 'Озвучивание недоступно в этом браузере';
    }
  });

  const studySwitch = $('#trainingModeSwitch');
  if (studySwitch) studySwitch.hidden = !audioReady;

  const toggle = $('#autoSpeakToggle');
  if (toggle) {
    toggle.checked = !!meta.autoSpeak && audioReady;
    toggle.disabled = !audioReady;
  }
  const autoSpeakRow = $('#autoSpeakRow');
  if (autoSpeakRow) autoSpeakRow.hidden = !audioReady;
  const unsupportedHint = $('#speechUnsupportedHint');
  if (unsupportedHint) unsupportedHint.hidden = audioReady;
  const listeningHint = $('#listeningHint');
  if (listeningHint) listeningHint.hidden = !audioReady;

  const frontSpeak = $('#speakFrontBtn');
  const backSpeak = $('#speakBackBtn');
  const playable = canPlayCard(current);
  if (frontSpeak) frontSpeak.hidden = !playable || isListeningMode();
  if (backSpeak) backSpeak.hidden = !playable;
}

function setTrainingMode(mode) {
  const next = (mode === 'listening' && canUseAnyAudio()) ? 'listening' : 'normal';
  if (meta.trainingMode === next) {
    updateTrainingModeUI();
    return;
  }
  meta.trainingMode = next;
  saveMeta();
  stopPlayback();
  updateTrainingModeUI();
  if (!$('#view-study').hidden) startStudy(studyMode);
}

function setAutoSpeak(enabled) {
  const next = !!enabled && canUseAnyAudio();
  meta.autoSpeak = next;
  saveMeta();
  if (!next) stopPlayback();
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
  stopPlayback();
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
    listenHint.textContent = listening && !canPlayCard(current)
      ? 'У этой карточки нет своего аудио, а синтез речи недоступен в браузере'
      : '';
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

  preloadAudioForCard(current);
  updateTrainingModeUI();
  counter.textContent = `Осталось: ${queue.length + 1}${sessionRated ? ` · оценено: ${sessionRated}` : ''}`;

  if (canPlayCard(current)) {
    if (listening) {
      if (playbackUnlocked) {
        autoSpokenForCard = true;
        playCardAudio(current);
      }
    } else if (meta.autoSpeak && playbackUnlocked) {
      autoSpokenForCard = true;
      playCardAudio(current);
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
  if (isFlipped && meta.autoSpeak && canPlayCard(current)) {
    autoSpokenForCard = true;
    playCardAudio(current);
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
  if (hasCustomAudio(card)) {
    const audioChip = document.createElement('span');
    audioChip.className = 'chip audio';
    audioChip.textContent = 'Своё аудио';
    audioChip.title = 'У карточки есть записанное или загруженное аудио';
    meta.appendChild(audioChip);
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
  renderSport();
}

function setMoreTab(tab) {
  moreTab = tab === 'sport' ? 'sport' : 'words';
  $$('#moreTabs [data-more-tab]').forEach(button => {
    const active = button.dataset.moreTab === moreTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const wordsHost = $('#moreWords');
  const sportHost = $('#moreSport');
  if (wordsHost) wordsHost.hidden = moreTab !== 'words';
  if (sportHost) sportHost.hidden = moreTab !== 'sport';
  if (moreTab === 'sport') renderSport();
  else renderStreak();
}

/* ===== Вкладки ===== */
function showTab(name, options = {}) {
  const known = ['study', 'cards', 'settings'];
  if (!known.includes(name)) name = 'study';
  refreshDayState();
  stopPlayback();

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
    renderSport();
    if (options.moreTab) setMoreTab(options.moreTab);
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

function formatAudioSeconds(seconds) {
  return `${Math.max(0, Number(seconds) || 0).toFixed(1).replace('.', ',')} с`;
}
function formatFileSize(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} Б`;
  return `${(value / 1024).toFixed(0)} КБ`;
}
function setAudioError(message) {
  const el = $('#audioError');
  if (el) el.textContent = message || '';
}
function canRecordAudio() {
  return !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'
    && typeof MediaRecorder !== 'undefined');
}
function chooseAudioRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const mime of AUDIO_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch { /* ignore */ }
  }
  return '';
}
function mediaErrorMessage(error) {
  const name = error && error.name ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Нет доступа к микрофону. Разрешите запись в настройках браузера.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Микрофон не найден.';
  if (name === 'NotReadableError') return 'Микрофон занят другим приложением.';
  return 'Не удалось начать запись с микрофона.';
}
function getBlobDuration(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    let done = false;
    const finish = (ok, value) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      try {
        audio.removeAttribute('src');
        audio.load();
      } catch { /* ignore */ }
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      if (ok) resolve(value);
      else reject(value || new Error('duration'));
    };
    const timer = window.setTimeout(() => finish(false), 5000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const duration = Number(audio.duration);
      if (Number.isFinite(duration) && duration > 0) finish(true, duration);
      else finish(false);
    };
    audio.onerror = () => finish(false);
    audio.src = url;
  });
}
function populateAudioTrimInputs() {
  const wrap = $('#audioTrim');
  const start = $('#audioTrimStart');
  const end = $('#audioTrimEnd');
  if (!wrap || !start || !end) return;
  if (!audioDraft || !(audioDraft.duration > AUDIO_MIN_TRIM)) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  const duration = audioDraft.duration;
  start.min = '0';
  start.max = String(Math.max(0, duration - AUDIO_MIN_TRIM).toFixed(1));
  start.value = ((audioDraft.startMs || 0) / 1000).toFixed(1);
  end.min = String(AUDIO_MIN_TRIM.toFixed(1));
  end.max = duration.toFixed(1);
  end.value = ((audioDraft.endMs || duration * 1000) / 1000).toFixed(1);
}
function renderAudioDialogUI() {
  const recordBtn = $('#audioRecordBtn');
  const stopBtn = $('#audioStopBtn');
  const previewBtn = $('#audioPreviewBtn');
  const deleteBtn = $('#audioDeleteBtn');
  const uploadLabel = $('#audioUploadLabel');
  const fileInput = $('#audioFileInput');
  const status = $('#audioStatus');
  const meta = $('#audioMeta');
  const trim = $('#audioTrim');
  const recordingActive = !!(audioRecorder && audioRecorder.state !== 'inactive');
  const busy = audioDialogLoading || audioRecordingPending;
  const hasAudio = !!audioDraft && !audioDraftRemoved;
  const recordAvailable = canRecordAudio();

  if (recordBtn) {
    recordBtn.hidden = !recordAvailable || recordingActive || audioRecordingPending;
    recordBtn.disabled = busy || recordingActive;
    recordBtn.textContent = hasAudio ? '● Перезаписать' : '● Записать';
  }
  if (stopBtn) stopBtn.hidden = !recordingActive;
  if (previewBtn) {
    previewBtn.hidden = busy || recordingActive || !hasAudio;
    previewBtn.disabled = busy || recordingActive;
    previewBtn.textContent = audioPreviewPlaying ? '■ Остановить' : '▶ Прослушать';
  }
  if (deleteBtn) {
    deleteBtn.hidden = busy || recordingActive || !hasAudio;
    deleteBtn.disabled = busy || recordingActive;
  }
  if (uploadLabel) uploadLabel.classList.toggle('disabled', busy || recordingActive);
  if (fileInput) fileInput.disabled = busy || recordingActive;

  if (status) {
    if (audioDialogLoading) status.textContent = 'Загрузка…';
    else if (audioRecordingPending) status.textContent = 'Запрос микрофона…';
    else if (recordingActive) status.textContent = 'Идёт запись…';
    else if (hasAudio) status.textContent = 'Своё аудио';
    else status.textContent = speechSupported ? 'Синтез речи' : 'Нет аудио';
  }
  if (meta) {
    if (audioRecordingPending) {
      meta.textContent = 'Разрешите доступ к микрофону в браузере.';
    } else if (recordingActive) {
      const elapsed = Math.min(AUDIO_MAX_SECONDS, Math.max(0, (Date.now() - audioRecorderStartedAt) / 1000));
      meta.textContent = `Запись… ${elapsed.toFixed(1).replace('.', ',')} / ${AUDIO_MAX_SECONDS} с`;
    } else if (hasAudio) {
      const duration = audioDraft.duration || 0;
      const start = (audioDraft.startMs || 0) / 1000;
      const end = (audioDraft.endMs || duration * 1000) / 1000;
      let text = `Длительность: ${formatAudioSeconds(duration)} · ${formatFileSize(audioDraft.blob.size)}`;
      if (start > 0.05 || end < duration - 0.05) text += ` · фрагмент ${start.toFixed(1).replace('.', ',')}–${end.toFixed(1).replace('.', ',')} с`;
      text += `. Лимит: ${AUDIO_MAX_SECONDS} с / 2 МБ.`;
      meta.textContent = text;
    } else {
      meta.textContent = speechSupported
        ? `Можно записать с микрофона или загрузить файл до ${AUDIO_MAX_SECONDS} с и 2 МБ. Без своего аудио используется синтез речи.`
        : `Можно записать с микрофона или загрузить файл до ${AUDIO_MAX_SECONDS} с и 2 МБ.`;
      if (!recordAvailable) meta.textContent += ' Запись с микрофона в этом браузере недоступна.';
    }
  }
  if (trim) trim.hidden = busy || recordingActive || !hasAudio || !(audioDraft.duration > AUDIO_MIN_TRIM);
}

function cleanupRecorderState() {
  if (audioRecorderTick) {
    clearInterval(audioRecorderTick);
    audioRecorderTick = null;
  }
  if (audioRecorderAutoStop) {
    clearTimeout(audioRecorderAutoStop);
    audioRecorderAutoStop = null;
  }
  if (audioRecorderStream) {
    try { audioRecorderStream.getTracks().forEach(track => track.stop()); } catch { /* ignore */ }
    audioRecorderStream = null;
  }
  audioRecorder = null;
  audioRecorderChunks = [];
  audioRecorderStartedAt = 0;
  audioRecordingPending = false;
}
function abortAudioRecorder() {
  const recorder = audioRecorder;
  if (recorder) {
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch { /* ignore */ }
  }
  cleanupRecorderState();
}
function stopAudioRecording() {
  if (!audioRecorder) return;
  if (audioRecorderAutoStop) {
    clearTimeout(audioRecorderAutoStop);
    audioRecorderAutoStop = null;
  }
  try {
    if (audioRecorder.state !== 'inactive') audioRecorder.stop();
  } catch { /* ignore */ }
}
function updateAudioRecordingUI() {
  if (!audioRecorder) return;
  renderAudioDialogUI();
}
async function startAudioRecording() {
  if (audioDialogLoading || audioRecordingPending || (audioRecorder && audioRecorder.state !== 'inactive')) return;
  if (!canRecordAudio()) {
    setAudioError('Запись с микрофона недоступна в этом браузере');
    renderAudioDialogUI();
    return;
  }
  setAudioError('');
  stopPlayback();
  const token = audioDialogToken;
  audioRecordingPending = true;
  renderAudioDialogUI();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    if (token === audioDialogToken) {
      audioRecordingPending = false;
      setAudioError(mediaErrorMessage(error));
      renderAudioDialogUI();
    }
    return;
  }
  if (token !== audioDialogToken) {
    try { stream.getTracks().forEach(track => track.stop()); } catch { /* ignore */ }
    return;
  }
  audioRecordingPending = false;
  try {
    const mime = chooseAudioRecorderMime();
    const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    audioRecorderStream = stream;
    audioRecorder = recorder;
    audioRecorderChunks = [];
    audioRecorderStartedAt = Date.now();
    recorder.addEventListener('dataavailable', event => {
      if (event.data && event.data.size) audioRecorderChunks.push(event.data);
    });
    recorder.addEventListener('error', () => {
      setAudioError('Ошибка записи с микрофона');
      stopAudioRecording();
    });
    recorder.addEventListener('stop', () => {
      const elapsed = Math.round(Math.min(AUDIO_MAX_SECONDS, Math.max(0, (Date.now() - audioRecorderStartedAt) / 1000)) * 100) / 100;
      const chunks = audioRecorderChunks.slice();
      const type = recorder.mimeType || mime || 'audio/webm';
      cleanupRecorderState();
      if (token !== audioDialogToken) return;
      setAudioError('');
      const blob = new Blob(chunks, { type });
      if (!blob.size) {
        setAudioError('Не удалось сохранить запись — попробуйте ещё раз');
        renderAudioDialogUI();
        return;
      }
      if (blob.size > AUDIO_MAX_BYTES) {
        setAudioError('Запись получилась больше 2 МБ — попробуйте короче');
        renderAudioDialogUI();
        return;
      }
      if (elapsed < 0.2) {
        setAudioError('Слишком короткая запись');
        renderAudioDialogUI();
        return;
      }
      audioDraft = {
        blob,
        mime: blob.type || 'audio/webm',
        duration: elapsed,
        startMs: 0,
        endMs: Math.round(elapsed * 1000),
        source: 'record',
        fileName: '',
        updatedAt: Date.now()
      };
      audioDraftDirty = true;
      audioDraftRemoved = false;
      audioPreviewPlaying = false;
      populateAudioTrimInputs();
      renderAudioDialogUI();
    });
    recorder.start();
    audioRecorderTick = setInterval(updateAudioRecordingUI, 150);
    audioRecorderAutoStop = setTimeout(() => stopAudioRecording(), AUDIO_MAX_SECONDS * 1000);
    renderAudioDialogUI();
  } catch (error) {
    cleanupRecorderState();
    try { stream.getTracks().forEach(track => track.stop()); } catch { /* ignore */ }
    if (token === audioDialogToken) {
      setAudioError('Не удалось начать запись с микрофона');
      renderAudioDialogUI();
    }
  }
}
async function handleAudioFileSelected(file) {
  if (!file) return;
  setAudioError('');
  stopPlayback();
  const looksAudio = (file.type && file.type.startsWith('audio/'))
    || /\.(mp3|wav|m4a|aac|ogg|oga|opus|webm|flac|mp4)$/i.test(file.name || '');
  if (!looksAudio) {
    setAudioError('Выберите аудиофайл');
    return;
  }
  if (!file.size) {
    setAudioError('Файл пустой');
    return;
  }
  if (file.size > AUDIO_MAX_BYTES) {
    setAudioError('Файл больше 2 МБ — выберите более короткий фрагмент');
    return;
  }
  const token = audioDialogToken;
  audioDialogLoading = true;
  renderAudioDialogUI();
  let duration;
  try {
    duration = await getBlobDuration(file);
  } catch {
    if (token !== audioDialogToken) return;
    audioDialogLoading = false;
    setAudioError('Не удалось прочитать аудиофайл');
    renderAudioDialogUI();
    return;
  }
  if (token !== audioDialogToken) return;
  audioDialogLoading = false;
  if (!Number.isFinite(duration) || duration <= 0.05) {
    setAudioError('Не удалось определить длительность аудио');
    renderAudioDialogUI();
    return;
  }
  if (duration > AUDIO_MAX_SECONDS + 0.05) {
    setAudioError(`Файл длится ${formatAudioSeconds(duration)} — максимум ${AUDIO_MAX_SECONDS} с. Выберите фрагмент короче.`);
    renderAudioDialogUI();
    return;
  }
  const rounded = Math.round(duration * 100) / 100;
  audioDraft = {
    blob: file,
    mime: file.type || 'audio/mpeg',
    duration: rounded,
    startMs: 0,
    endMs: Math.round(rounded * 1000),
    source: 'file',
    fileName: file.name || '',
    updatedAt: Date.now()
  };
  audioDraftDirty = true;
  audioDraftRemoved = false;
  audioPreviewPlaying = false;
  populateAudioTrimInputs();
  renderAudioDialogUI();
}
function updateAudioTrimFromInputs() {
  if (!audioDraft) return;
  const startInput = $('#audioTrimStart');
  const endInput = $('#audioTrimEnd');
  if (!startInput || !endInput) return;
  const duration = Math.max(0.1, audioDraft.duration || 0);
  let start = Number(startInput.value);
  let end = Number(endInput.value);
  if (!Number.isFinite(start)) start = 0;
  if (!Number.isFinite(end)) end = duration;
  start = clamp(start, 0, Math.max(0, duration - AUDIO_MIN_TRIM));
  end = clamp(end, start + AUDIO_MIN_TRIM, duration);
  const startMs = Math.round(start * 1000);
  const endMs = Math.round(end * 1000);
  startInput.value = start.toFixed(1);
  endInput.value = end.toFixed(1);
  if (startMs === Math.round(asNumber(audioDraft.startMs)) && endMs === Math.round(asNumber(audioDraft.endMs))) return;
  audioDraft.startMs = startMs;
  audioDraft.endMs = endMs;
  audioDraftDirty = true;
  audioDraftRemoved = false;
  setAudioError('');
  if (audioPreviewPlaying) stopPlayback();
  renderAudioDialogUI();
}
async function previewAudioDraft() {
  if (!audioDraft) return;
  if (audioPreviewPlaying) {
    stopPlayback();
    renderAudioDialogUI();
    return;
  }
  setAudioError('');
  stopPlayback();
  const token = playToken;
  const started = await playBlobRange(audioDraft.blob, audioDraft.startMs || 0, audioDraft.endMs || 0, token, true);
  if (!started && token === playToken) setAudioError('Не удалось воспроизвести аудио');
  renderAudioDialogUI();
}
function deleteAudioDraft() {
  if (!audioDraft && !audioOriginalRecord) return;
  stopPlayback();
  audioDraft = null;
  audioPreviewPlaying = false;
  if (audioOriginalRecord) {
    audioDraftDirty = true;
    audioDraftRemoved = true;
  } else {
    audioDraftDirty = false;
    audioDraftRemoved = false;
  }
  setAudioError('');
  const trim = $('#audioTrim');
  if (trim) trim.hidden = true;
  renderAudioDialogUI();
}
function cleanupAudioDialog() {
  audioDialogToken += 1;
  stopPlayback();
  abortAudioRecorder();
  audioDraft = null;
  audioDraftDirty = false;
  audioDraftRemoved = false;
  audioOriginalRecord = null;
  audioDialogLoading = false;
  audioPreviewPlaying = false;
  audioRecordingPending = false;
  setAudioError('');
  const fileInput = $('#audioFileInput');
  if (fileInput) fileInput.value = '';
  const trim = $('#audioTrim');
  if (trim) trim.hidden = true;
}
async function deleteAudioForCard(cardId) {
  stopPlayback();
  try {
    await deleteAudioRecord(String(cardId));
  } catch (error) {
    console.warn('Не удалось удалить аудио карточки:', error);
    toast('Не удалось удалить аудио карточки', 'error', 3500);
    return;
  }
  if (current && String(current.id) === String(cardId)) updateTrainingModeUI();
}

async function openWordDialog(card = null) {
  const dialog = $('#wordDialog');
  if (!dialog) return;
  cleanupAudioDialog();
  stopPlayback();
  const token = audioDialogToken;
  editingId = card ? String(card.id) : null;
  newCardId = card ? null : uid();
  $('#wordDialogTitle').textContent = card ? 'Редактировать карточку' : 'Новая карточка';
  $('#fFront').value = card ? card.front : '';
  $('#fBack').value = card ? card.back : '';
  $('#fTranscription').value = card ? card.transcription : '';
  $('#fExample').value = card ? card.example : '';
  $('#wordFormError').textContent = '';
  if (dialog.open) dialog.close();
  dialog.showModal();
  window.setTimeout(() => $('#fFront')?.focus(), 60);
  if (!card) {
    populateAudioTrimInputs();
    renderAudioDialogUI();
    return;
  }

  audioDialogLoading = true;
  renderAudioDialogUI();
  try {
    const record = await getAudioRecord(editingId);
    if (token !== audioDialogToken) return;
    audioOriginalRecord = record || null;
    if (record && record.blob) {
      const duration = Math.max(0.1, asNumber(record.duration) || 0);
      audioDraft = {
        blob: record.blob,
        mime: record.mime || record.blob.type || 'audio/webm',
        duration,
        startMs: clamp(asNumber(record.startMs), 0, Math.max(0, duration * 1000 - 100)),
        endMs: clamp(asNumber(record.endMs) || duration * 1000, 100, duration * 1000),
        source: record.source === 'record' ? 'record' : 'file',
        fileName: record.fileName || '',
        updatedAt: asNumber(record.updatedAt)
      };
      if (audioDraft.endMs <= audioDraft.startMs) {
        audioDraft.startMs = 0;
        audioDraft.endMs = Math.round(duration * 1000);
      }
    }
  } catch {
    if (token === audioDialogToken) setAudioError('Не удалось загрузить сохранённое аудио');
  }
  if (token !== audioDialogToken) return;
  audioDialogLoading = false;
  populateAudioTrimInputs();
  renderAudioDialogUI();
}

async function saveWordFromForm() {
  if (savingWord) return;
  savingWord = true;
  try {
    const front = $('#fFront').value.trim().replace(/\s+/g, ' ');
    const back = $('#fBack').value.trim().replace(/\s+/g, ' ');
    const transcription = $('#fTranscription').value.trim();
    const example = $('#fExample').value.trim();
    const error = $('#wordFormError');

    if (audioDialogLoading) {
      error.textContent = 'Дождитесь загрузки аудио';
      return;
    }
    if (audioRecordingPending || (audioRecorder && audioRecorder.state !== 'inactive')) {
      error.textContent = 'Остановите запись перед сохранением';
      return;
    }
    if (!front || !back) {
      error.textContent = 'Заполните слово и перевод';
      return;
    }

    const targetId = editingId || newCardId || uid();
    let audioChanged = false;
    if (audioDraftDirty || audioDraftRemoved) {
      try {
        if (audioDraftRemoved || !audioDraft) {
          await deleteAudioRecord(targetId);
        } else {
          const duration = Math.max(0.1, asNumber(audioDraft.duration));
          let startMs = clamp(asNumber(audioDraft.startMs), 0, Math.max(0, duration * 1000 - 100));
          let endMs = asNumber(audioDraft.endMs) || duration * 1000;
          if (endMs <= startMs) endMs = duration * 1000;
          endMs = clamp(endMs, startMs + 100, duration * 1000);
          await putAudioRecord({
            cardId: String(targetId),
            blob: audioDraft.blob,
            mime: audioDraft.mime || audioDraft.blob.type || 'audio/webm',
            size: audioDraft.blob.size,
            duration,
            startMs: Math.round(startMs),
            endMs: Math.round(endMs),
            source: audioDraft.source === 'record' ? 'record' : 'file',
            fileName: audioDraft.fileName || '',
            updatedAt: Date.now()
          });
        }
        audioChanged = true;
      } catch (audioError) {
        console.warn('Не удалось сохранить аудио:', audioError);
        setAudioError('Не удалось сохранить аудио на устройстве');
        return;
      }
      audioDraftDirty = false;
      audioDraftRemoved = false;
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
        id: targetId,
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
    if (current && String(current.id) === String(targetId)) {
      if (audioChanged) preloadAudioForCard(current);
      updateTrainingModeUI();
    }
  } finally {
    savingWord = false;
  }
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
      if (hasCustomAudio(card.id)) deleteAudioForCard(card.id);
      updateAll();
      toast('Карточка удалена', 'success');
    },
    true
  );
}

/* ===== Спорт и привычки: данные ===== */
function defaultSportSchedule() {
  return SPORT_DEFAULT_SCHEDULE.map(item => ({ ...item }));
}
function cloneSchedule(list) {
  return (Array.isArray(list) ? list : SPORT_DEFAULT_SCHEDULE).map(item => ({
    kind: item && item.kind === 'workout' ? 'workout' : 'rest',
    title: item && item.title ? String(item.title) : 'Отдых',
    time: item && item.time ? String(item.time) : DEFAULT_WORKOUT_TIME
  }));
}
function cloneSportData(data) {
  return JSON.parse(JSON.stringify(data));
}
function createDefaultSportData() {
  const today = localDateStamp();
  return {
    version: SPORT_VERSION,
    startDate: today,
    schedule: defaultSportSchedule(),
    scheduleHistory: [{ from: SPORT_HISTORY_BASELINE, schedule: defaultSportSchedule() }],
    plankTime: DEFAULT_PLANK_TIME,
    days: {},
    updatedAt: 0
  };
}
function normalizeSportTime(value, fallback) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return fallback;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
function normalizeSportScheduleItem(raw, fallback) {
  const fb = fallback && typeof fallback === 'object'
    ? fallback
    : { kind: 'rest', title: 'Отдых', time: DEFAULT_WORKOUT_TIME };
  const fbTime = normalizeSportTime(fb.time, DEFAULT_WORKOUT_TIME);
  if (!raw || typeof raw !== 'object') {
    return { kind: fb.kind === 'workout' ? 'workout' : 'rest', title: fb.kind === 'workout' ? firstText(fb.title, 'Тренировка').slice(0, 80) : 'Отдых', time: fbTime };
  }
  const time = normalizeSportTime(raw.time, fbTime);
  if (raw.kind !== 'workout') return { kind: 'rest', title: 'Отдых', time };
  return { kind: 'workout', title: firstText(raw.title, 'Тренировка').slice(0, 80), time };
}
function normalizeSportSchedule(list, fallbackList) {
  const source = Array.isArray(list) ? list : [];
  const fallback = Array.isArray(fallbackList) ? fallbackList : SPORT_DEFAULT_SCHEDULE;
  return Array.from({ length: 7 }, (_, index) => normalizeSportScheduleItem(source[index], normalizeSportScheduleItem(fallback[index], SPORT_DEFAULT_SCHEDULE[index])));
}
function normalizeSportDay(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const day = {
    done: raw.done === true,
    stretch: raw.stretch === true,
    plank: raw.plank === true,
    note: String(raw.note === undefined || raw.note === null ? '' : raw.note).replace(/\r\n/g, '\n').slice(0, 500),
    movedOut: null,
    added: [],
    updatedAt: asNumber(raw.updatedAt)
  };
  if (raw.movedOut && typeof raw.movedOut === 'object' && isValidDateKey(raw.movedOut.to)) {
    day.movedOut = { to: String(raw.movedOut.to), movedAt: asNumber(raw.movedOut.movedAt) };
  }
  const seen = new Set();
  for (const item of Array.isArray(raw.added) ? raw.added : []) {
    if (!item || typeof item !== 'object') continue;
    const from = String(item.from || '');
    if (!isValidDateKey(from)) continue;
    const id = firstText(item.id, `sched:${from}`);
    if (seen.has(id)) continue;
    seen.add(id);
    day.added.push({
      id,
      from,
      title: firstText(item.title, 'Тренировка').slice(0, 80),
      time: normalizeSportTime(item.time, DEFAULT_WORKOUT_TIME),
      movedAt: asNumber(item.movedAt)
    });
  }
  if (!day.done && !day.stretch && !day.plank && !day.note && !day.movedOut && !day.added.length) return null;
  return day;
}
function normalizeSportData(raw, fallbackStart) {
  const today = localDateStamp();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return createDefaultSportData();
  let history = [];
  for (const entry of Array.isArray(raw.scheduleHistory) ? raw.scheduleHistory : []) {
    if (!entry || typeof entry !== 'object' || !isValidDateKey(entry.from)) continue;
    if (String(entry.from) > today) continue;
    history.push({ from: String(entry.from), schedule: normalizeSportSchedule(entry.schedule, raw.schedule) });
  }
  history.sort((a, b) => a.from.localeCompare(b.from));
  const dedup = new Map();
  for (const entry of history) dedup.set(entry.from, entry);
  history = [...dedup.values()].sort((a, b) => a.from.localeCompare(b.from));
  const rawSchedule = normalizeSportSchedule(raw.schedule);
  let resolved = rawSchedule;
  for (const entry of history) {
    if (entry.from <= today) resolved = entry.schedule;
  }
  if (!history.length) history = [{ from: SPORT_HISTORY_BASELINE, schedule: cloneSchedule(resolved) }];
  else if (!history.some(entry => entry.from <= today)) history.unshift({ from: SPORT_HISTORY_BASELINE, schedule: cloneSchedule(resolved) });

  const days = {};
  let earliest = '';
  const rawDays = raw.days && typeof raw.days === 'object' && !Array.isArray(raw.days) ? raw.days : {};
  for (const [key, value] of Object.entries(rawDays)) {
    if (!isValidDateKey(key)) continue;
    const day = normalizeSportDay(value);
    if (!day) continue;
    days[key] = day;
    if (!earliest || key < earliest) earliest = key;
  }

  let startDate = isValidDateKey(raw.startDate) ? String(raw.startDate) : '';
  for (const entry of history) {
    if (entry.from === SPORT_HISTORY_BASELINE) continue;
    if (!startDate || entry.from < startDate) startDate = entry.from;
  }
  if (earliest && (!startDate || earliest < startDate)) startDate = earliest;
  if (!startDate) startDate = isValidDateKey(fallbackStart) ? fallbackStart : today;
  if (startDate > today) startDate = today;

  return {
    version: SPORT_VERSION,
    startDate,
    schedule: cloneSchedule(resolved),
    scheduleHistory: history.map(entry => ({ from: entry.from, schedule: cloneSchedule(entry.schedule) })),
    plankTime: normalizeSportTime(raw.plankTime, DEFAULT_PLANK_TIME),
    days,
    updatedAt: asNumber(raw.updatedAt)
  };
}
function loadSport() {
  const raw = parseJSON(storageGet(SPORT_KEY), null);
  sport = normalizeSportData(raw, null);
}
function pruneSportDays() {
  for (const key of Object.keys(sport.days)) {
    const day = sport.days[key];
    if (!day) { delete sport.days[key]; continue; }
    if (day.done && !effectiveWorkoutsFor(key).length) day.done = false;
    const cleaned = normalizeSportDay(day);
    if (cleaned) sport.days[key] = cleaned;
    else delete sport.days[key];
  }
}
function saveSport() {
  pruneSportDays();
  sport.updatedAt = Date.now();
  const ok = storageSet(SPORT_KEY, JSON.stringify(sport));
  if (!ok) toast('Не удалось сохранить данные спорта на устройстве', 'error', 4000);
  return ok;
}
function ensureSportDay(dateKey) {
  const existing = sport.days[dateKey];
  if (existing) return existing;
  const day = { done: false, stretch: false, plank: false, note: '', movedOut: null, added: [], updatedAt: 0 };
  sport.days[dateKey] = day;
  return day;
}
function noteSportDayTouched(dateKey) {
  if (isValidDateKey(dateKey) && dateKey < sport.startDate) sport.startDate = dateKey;
}

/* ===== Спорт: расписание и план на день ===== */
function weekdayIndexFor(dateKey) {
  return (dateKeyToLocalDate(dateKey).getDay() + 6) % 7;
}
function scheduleForDate(dateKey) {
  const history = Array.isArray(sport.scheduleHistory) ? sport.scheduleHistory : [];
  let chosen = null;
  for (const entry of history) {
    if (entry.from <= dateKey) chosen = entry;
    else break;
  }
  return normalizeSportSchedule(chosen ? chosen.schedule : sport.schedule, sport.schedule);
}
function baseWorkoutFor(dateKey) {
  if (!isValidDateKey(dateKey)) return null;
  const item = scheduleForDate(dateKey)[weekdayIndexFor(dateKey)];
  if (!item || item.kind !== 'workout') return null;
  return { id: `sched:${dateKey}`, date: dateKey, title: item.title, time: item.time, moved: false };
}
function effectiveWorkoutsFor(dateKey) {
  const day = sport.days[dateKey];
  const out = [];
  const base = baseWorkoutFor(dateKey);
  if (base && !(day && day.movedOut)) out.push(base);
  if (day && Array.isArray(day.added)) {
    for (const item of day.added) {
      out.push({ id: item.id, date: dateKey, title: item.title, time: item.time, from: item.from, moved: true });
    }
  }
  return out;
}
function sportDayStatus(dateKey) {
  const today = localDateStamp();
  const workouts = effectiveWorkoutsFor(dateKey);
  const day = sport.days[dateKey];
  if (workouts.length) {
    if (day && day.done) return 'done';
    return dateKey < today ? 'missed' : 'planned';
  }
  if (day && day.movedOut) return 'moved';
  return 'rest';
}
function sportStatusLabel(status) {
  return {
    done: 'Выполнена',
    planned: 'Запланирована',
    missed: 'Пропущена',
    rest: 'Отдых',
    moved: 'Перенесена'
  }[status] || 'Отдых';
}
function formatSportDate(dateKey) {
  return capitalize(dateKeyToLocalDate(dateKey).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' }));
}
function sportTodayPending() {
  const today = localDateStamp();
  const day = sport.days[today] || null;
  const hasWorkout = effectiveWorkoutsFor(today).length > 0;
  const workoutPending = hasWorkout && !(day && day.done);
  const plankPending = !(day && day.plank);
  return {
    hasWorkout,
    workoutPending,
    plankPending,
    count: (workoutPending ? 1 : 0) + (plankPending ? 1 : 0)
  };
}

/* ===== Спорт: серии ===== */
function isSportPlankDone(dateKey) {
  const day = sport.days[dateKey];
  return !!(day && day.plank);
}
function computePlankStreak() {
  const today = localDateStamp();
  const start = sport.startDate && sport.startDate <= today ? sport.startDate : today;
  let current = 0;
  let cursor = isSportPlankDone(today) ? today : shiftDateKey(today, -1);
  let guard = 0;
  while (cursor >= start && guard < 100000) {
    if (!isSportPlankDone(cursor)) break;
    current += 1;
    cursor = shiftDateKey(cursor, -1);
    guard += 1;
  }
  let best = current;
  let run = 0;
  cursor = start;
  guard = 0;
  while (cursor <= today && guard < 100000) {
    if (cursor === today && !isSportPlankDone(today)) break;
    if (isSportPlankDone(cursor)) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 0;
    }
    cursor = shiftDateKey(cursor, 1);
    guard += 1;
  }
  return { current, best, todayDone: isSportPlankDone(today) };
}
function computeScheduleStreak() {
  const today = localDateStamp();
  const start = sport.startDate && sport.startDate <= today ? sport.startDate : today;
  const stateOf = dateKey => {
    const hasPlan = effectiveWorkoutsFor(dateKey).length > 0;
    const day = sport.days[dateKey];
    return { hasPlan, done: hasPlan && !!(day && day.done) };
  };
  const todayState = stateOf(today);
  let current = 0;
  let cursor = todayState.hasPlan && !todayState.done ? shiftDateKey(today, -1) : today;
  let guard = 0;
  while (cursor >= start && guard < 100000) {
    const state = stateOf(cursor);
    if (state.hasPlan) {
      if (!state.done) break;
      current += 1;
    }
    cursor = shiftDateKey(cursor, -1);
    guard += 1;
  }
  let best = current;
  let run = 0;
  cursor = start;
  guard = 0;
  while (cursor <= today && guard < 100000) {
    const state = stateOf(cursor);
    if (cursor === today && state.hasPlan && !state.done) break;
    if (state.hasPlan) {
      if (state.done) {
        run += 1;
        if (run > best) best = run;
      } else {
        run = 0;
      }
    }
    cursor = shiftDateKey(cursor, 1);
    guard += 1;
  }
  return { current, best, todayPlanned: todayState.hasPlan, todayDone: todayState.done };
}

/* ===== Спорт: действия ===== */
function setSportDone(dateKey, checked) {
  if (!isValidDateKey(dateKey) || dateKey > localDateStamp()) return;
  const workouts = effectiveWorkoutsFor(dateKey);
  if (!workouts.length) return;
  const day = ensureSportDay(dateKey);
  const next = !!checked;
  if (day.done === next && !next) return;
  day.done = next;
  day.updatedAt = Date.now();
  if (next) noteSportDayTouched(dateKey);
  saveSport();
  renderSport();
  if (next) toast('Тренировка отмечена выполненной', 'success', 2000);
}
function stopPlankTimer(reset) {
  if (plankTimerInterval) {
    clearInterval(plankTimerInterval);
    plankTimerInterval = null;
  }
  plankTimerRunning = false;
  if (reset !== false) plankTimerRemaining = PLANK_SECONDS;
}
function setSportHabit(dateKey, field, checked) {
  if (!['plank', 'stretch'].includes(field)) return;
  if (!isValidDateKey(dateKey) || dateKey > localDateStamp()) return;
  const day = ensureSportDay(dateKey);
  const next = !!checked;
  day[field] = next;
  day.updatedAt = Date.now();
  if (next) noteSportDayTouched(dateKey);
  if (field === 'plank' && dateKey === localDateStamp()) stopPlankTimer(true);
  saveSport();
  renderSport();
  if (field === 'plank' && next) toast('Планка отмечена выполненной', 'success', 2000);
}
function setSportNote(dateKey, value) {
  if (!isValidDateKey(dateKey) || dateKey > localDateStamp()) return;
  const day = ensureSportDay(dateKey);
  const text = String(value === undefined || value === null ? '' : value).replace(/\r\n/g, '\n').slice(0, 500);
  if (day.note === text) return;
  day.note = text;
  day.updatedAt = Date.now();
  saveSport();
}
function moveWorkout(sourceDate, targetDate) {
  const today = localDateStamp();
  if (!isValidDateKey(sourceDate) || !isValidDateKey(targetDate)) return { ok: false, error: 'Некорректная дата' };
  const base = baseWorkoutFor(sourceDate);
  if (!base) return { ok: false, error: 'В этот день нет тренировки по расписанию' };
  const sourceDay = sport.days[sourceDate] || null;
  if (sourceDay && sourceDay.movedOut) return { ok: false, error: 'Тренировка уже перенесена' };
  if (sourceDay && sourceDay.done) return { ok: false, error: 'Сначала снимите отметку выполнения' };
  if (targetDate === sourceDate) return { ok: false, error: 'Выберите другой день' };
  if (targetDate < today) return { ok: false, error: 'Перенести можно только на сегодня или будущую дату' };
  const source = ensureSportDay(sourceDate);
  const target = ensureSportDay(targetDate);
  if (target.added.some(item => item.id === base.id)) return { ok: false, error: 'Тренировка уже перенесена на этот день' };
  const now = Date.now();
  source.done = false;
  source.movedOut = { to: targetDate, movedAt: now };
  source.updatedAt = now;
  target.added.push({ id: base.id, from: sourceDate, title: base.title, time: base.time, movedAt: now });
  target.updatedAt = now;
  noteSportDayTouched(sourceDate);
  saveSport();
  renderSport();
  return { ok: true };
}
function undoWorkoutMove(sourceDate) {
  if (!isValidDateKey(sourceDate)) return;
  const source = sport.days[sourceDate];
  if (!source || !source.movedOut) return;
  const targetDate = source.movedOut.to;
  const baseId = `sched:${sourceDate}`;
  const target = sport.days[targetDate];
  if (target && Array.isArray(target.added)) {
    target.added = target.added.filter(item => item.id !== baseId);
    target.updatedAt = Date.now();
  }
  delete source.movedOut;
  source.updatedAt = Date.now();
  saveSport();
  renderSport();
  toast('Тренировка возвращена в исходный день', 'success', 2400);
}
function mergeSportData(incoming) {
  if (!incoming) return;
  if (incoming.startDate && (!sport.startDate || incoming.startDate < sport.startDate)) sport.startDate = incoming.startDate;
  for (const [key, day] of Object.entries(incoming.days || {})) {
    const currentDay = sport.days[key];
    if (!currentDay || asNumber(day.updatedAt) > asNumber(currentDay.updatedAt)) {
      const copy = normalizeSportDay(day);
      if (copy) sport.days[key] = copy;
    }
  }
}

/* ===== Вес и замеры: данные ===== */
function roundToTenth(value) {
  return Math.round(asNumber(value) * 10) / 10;
}
function createDefaultHealthData() {
  return {
    version: HEALTH_VERSION,
    settings: { ...DEFAULT_HEALTH_SETTINGS },
    weightLogs: [],
    updatedAt: 0
  };
}
function normalizeHealthSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const mode = WEIGHT_CHECKPOINT_MODES.includes(src.weightCheckpointMode)
    ? src.weightCheckpointMode
    : DEFAULT_HEALTH_SETTINGS.weightCheckpointMode;
  let dow = Number(src.checkpointDayOfWeek);
  if (!Number.isInteger(dow) || dow < 0 || dow > 6) dow = DEFAULT_HEALTH_SETTINGS.checkpointDayOfWeek;
  let targetWeight = null;
  if (src.targetWeight !== undefined && src.targetWeight !== null && src.targetWeight !== '') {
    const n = Number(String(src.targetWeight).trim().replace(',', '.'));
    if (Number.isFinite(n) && n >= WEIGHT_MIN && n <= WEIGHT_MAX) targetWeight = roundToTenth(n);
  }
  return { weightCheckpointMode: mode, checkpointDayOfWeek: dow, targetWeight };
}
function normalizeWeightMeasurements(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const field of MEASUREMENT_FIELDS) {
    const value = raw[field.key];
    if (value === undefined || value === null || value === '') continue;
    const n = Number(String(value).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < MEASUREMENT_MIN || n > MEASUREMENT_MAX) continue;
    out[field.key] = roundToTenth(n);
  }
  return out;
}
function normalizeWeightLog(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  if (!isValidDateKey(date) || date > localDateStamp()) return null;
  const weightRaw = typeof raw.weight === 'string' ? raw.weight.trim().replace(',', '.') : raw.weight;
  if (weightRaw === '' || weightRaw === null || weightRaw === undefined) return null;
  const weight = Number(weightRaw);
  if (!Number.isFinite(weight) || weight < WEIGHT_MIN || weight > WEIGHT_MAX) return null;
  return {
    id: firstText(raw.id, `weight:${date}`).slice(0, 120),
    date,
    weight: roundToTenth(weight),
    isCheckpoint: raw.isCheckpoint === true,
    measurements: normalizeWeightMeasurements(raw.measurements),
    note: String(raw.note === undefined || raw.note === null ? '' : raw.note).replace(/\r\n/g, '\n').trim().slice(0, WEIGHT_NOTE_MAX),
    updatedAt: Math.max(0, Math.round(asNumber(raw.updatedAt)))
  };
}
function recomputeHealthCheckpoints(data = health) {
  const logs = Array.isArray(data.weightLogs) ? data.weightLogs : [];
  const mode = data.settings.weightCheckpointMode;
  if (mode === 'daily') {
    logs.forEach(log => { log.isCheckpoint = true; });
    return;
  }
  if (mode === 'weekly') {
    const dow = data.settings.checkpointDayOfWeek;
    logs.forEach(log => { log.isCheckpoint = dateKeyToLocalDate(log.date).getDay() === dow; });
    return;
  }
  let lastCheckpoint = null;
  for (const log of logs) {
    if (!lastCheckpoint || weightDayDiff(lastCheckpoint, log.date) >= 3) {
      log.isCheckpoint = true;
      lastCheckpoint = log.date;
    } else {
      log.isCheckpoint = false;
    }
  }
}
function normalizeHealthData(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const settings = normalizeHealthSettings(src.settings && typeof src.settings === 'object' && !Array.isArray(src.settings) ? src.settings : src);
  const byDate = new Map();
  for (const item of Array.isArray(src.weightLogs) ? src.weightLogs : []) {
    const log = normalizeWeightLog(item);
    if (!log) continue;
    const prev = byDate.get(log.date);
    if (!prev || log.updatedAt >= prev.updatedAt) byDate.set(log.date, log);
  }
  const logs = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const usedIds = new Set();
  for (const log of logs) {
    const base = log.id || `weight:${log.date}`;
    let id = base;
    let n = 1;
    while (usedIds.has(id)) {
      n += 1;
      id = `${base}#${n}`;
    }
    usedIds.add(id);
    log.id = id;
  }
  const data = {
    version: HEALTH_VERSION,
    settings,
    weightLogs: logs,
    updatedAt: Math.max(0, Math.round(asNumber(src.updatedAt)))
  };
  recomputeHealthCheckpoints(data);
  return data;
}
function cloneHealthData(data) {
  return JSON.parse(JSON.stringify({
    version: HEALTH_VERSION,
    settings: data.settings,
    weightLogs: data.weightLogs,
    updatedAt: data.updatedAt
  }));
}
function loadHealth() {
  const raw = parseJSON(storageGet(HEALTH_KEY), null);
  health = normalizeHealthData(raw);
}
function saveHealth() {
  recomputeHealthCheckpoints();
  health.updatedAt = Date.now();
  const ok = storageSet(HEALTH_KEY, JSON.stringify(health));
  if (!ok) toast('Не удалось сохранить данные веса на устройстве', 'error', 4000);
  return ok;
}
function weightDayDiff(fromKey, toKey) {
  return Math.round((dateKeyToLocalDate(toKey).getTime() - dateKeyToLocalDate(fromKey).getTime()) / DAY);
}
function weightCount(n) {
  return `${n} ${plural(n, 'запись', 'записи', 'записей')}`;
}
function formatWeightNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(1).replace('.', ',') : '—';
}
function formatWeightKg(value) {
  return value !== null && value !== undefined && Number.isFinite(Number(value)) ? `${formatWeightNumber(value)} кг` : '—';
}
function formatWeightDelta(delta) {
  if (delta === null || delta === undefined) return '—';
  const n = roundToTenth(delta);
  if (!Number.isFinite(n)) return '—';
  if (n > 0) return `+${formatWeightNumber(n)} кг`;
  if (n < 0) return `−${formatWeightNumber(Math.abs(n))} кг`;
  return '0,0 кг';
}
function formatWeightInput(value) {
  return value === null || value === undefined ? '' : String(roundToTenth(value));
}
function formatChartDate(dateKey, withYear = false) {
  if (!isValidDateKey(dateKey)) return '';
  const date = dateKeyToLocalDate(dateKey);
  let text = `${date.getDate()} ${WEIGHT_MONTHS_SHORT[date.getMonth()]}`;
  if (withYear && date.getFullYear() !== new Date().getFullYear()) text += ` ${date.getFullYear()}`;
  return text;
}
function formatWeightDateLong(dateKey) {
  if (!isValidDateKey(dateKey)) return '';
  const date = dateKeyToLocalDate(dateKey);
  const options = { weekday: 'short', day: 'numeric', month: 'long' };
  if (date.getFullYear() !== new Date().getFullYear()) options.year = 'numeric';
  return capitalize(date.toLocaleDateString('ru-RU', options));
}
function formatWeightDateFull(dateKey) {
  if (!isValidDateKey(dateKey)) return '';
  return capitalize(dateKeyToLocalDate(dateKey).toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }));
}
function formatWeightMeasurements(log) {
  if (!log || !log.measurements) return '';
  const parts = [];
  for (const field of MEASUREMENT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(log.measurements, field.key)) {
      parts.push(`${field.label} ${formatWeightNumber(log.measurements[field.key])} см`);
    }
  }
  return parts.join(' · ');
}
function weightPeriodLogs() {
  const days = WEIGHT_PERIOD_DAYS[weightPeriod];
  if (!days) return health.weightLogs.slice();
  const start = shiftDateKey(localDateStamp(), -(days - 1));
  return health.weightLogs.filter(log => log.date >= start);
}
function movingAverage7For(log) {
  const start = shiftDateKey(log.date, -6);
  let sum = 0;
  let count = 0;
  for (const item of health.weightLogs) {
    if (item.date < start) continue;
    if (item.date > log.date) break;
    sum += item.weight;
    count += 1;
  }
  return count ? roundToTenth(sum / count) : null;
}

/* ===== Вес и замеры: контрольные точки ===== */
function nextWeeklyDateOnOrAfter(dateKey, dow) {
  const current = dateKeyToLocalDate(dateKey).getDay();
  return shiftDateKey(dateKey, (dow - current + 7) % 7);
}
function nextWeeklyDateAfter(dateKey, dow) {
  return nextWeeklyDateOnOrAfter(shiftDateKey(dateKey, 1), dow);
}
function computeWeightPlan() {
  const today = localDateStamp();
  const logs = health.weightLogs;
  const mode = health.settings.weightCheckpointMode;
  let nextDate = today;
  if (mode === 'daily') {
    nextDate = logs.some(log => log.date === today) ? shiftDateKey(today, 1) : today;
  } else if (mode === 'every_3_days') {
    const checkpoints = logs.filter(log => log.isCheckpoint);
    nextDate = checkpoints.length ? shiftDateKey(checkpoints[checkpoints.length - 1].date, 3) : today;
  } else {
    const dow = health.settings.checkpointDayOfWeek;
    const latest = logs.length ? logs[logs.length - 1] : null;
    if (!latest) nextDate = nextWeeklyDateOnOrAfter(today, dow);
    else if (latest.isCheckpoint) nextDate = shiftDateKey(latest.date, 7);
    else nextDate = nextWeeklyDateAfter(latest.date, dow);
  }
  const daysUntil = weightDayDiff(today, nextDate);
  return { nextDate, daysUntil, status: daysUntil < 0 ? 'overdue' : (daysUntil === 0 ? 'due' : 'upcoming') };
}
function describeWeightPlan(plan = computeWeightPlan()) {
  if (plan.status === 'overdue') {
    return `Следующее взвешивание просрочено: ${formatWeightDateLong(plan.nextDate)} · ${dayCount(Math.abs(plan.daysUntil))} назад. Внесите вес — следующая точка пересчитается.`;
  }
  if (plan.status === 'due') {
    return `Следующее взвешивание: сегодня · ${formatWeightDateLong(plan.nextDate)}.`;
  }
  const when = plan.daysUntil === 1 ? 'завтра' : `через ${dayCount(plan.daysUntil)}`;
  return `Следующее взвешивание: ${formatWeightDateLong(plan.nextDate)} · ${when}.`;
}
function previewCheckpointForDate(dateKey, replaceId = null) {
  const logs = health.weightLogs.filter(log => log.id !== replaceId);
  const temp = { id: '__preview__', date: dateKey, weight: WEIGHT_MIN, isCheckpoint: false, measurements: {}, note: '', updatedAt: 1 };
  const data = {
    version: HEALTH_VERSION,
    settings: { ...health.settings },
    weightLogs: [...logs, temp].sort((a, b) => a.date.localeCompare(b.date)),
    updatedAt: 0
  };
  recomputeHealthCheckpoints(data);
  return temp.isCheckpoint;
}

/* ===== Вес и замеры: действия ===== */
function upsertWeightLog({ date, weight, note, measurements }) {
  const cleanMeasurements = {};
  for (const field of MEASUREMENT_FIELDS) {
    if (measurements && Object.prototype.hasOwnProperty.call(measurements, field.key)) {
      cleanMeasurements[field.key] = roundToTenth(clamp(asNumber(measurements[field.key]), MEASUREMENT_MIN, MEASUREMENT_MAX));
    }
  }
  const editing = editingWeightId ? health.weightLogs.find(log => log.id === editingWeightId) : null;
  let target = editing || null;
  let updated = false;
  if (editing) {
    const collision = health.weightLogs.find(log => log.date === date && log.id !== editing.id);
    if (collision) {
      return { ok: false, error: `На ${formatWeightDateLong(date)} уже есть запись ${formatWeightKg(collision.weight)}. Измените её или выберите другую дату.` };
    }
    editing.date = date;
    editing.weight = roundToTenth(weight);
    editing.note = note;
    editing.measurements = cleanMeasurements;
    editing.updatedAt = Math.max(Date.now(), asNumber(editing.updatedAt) + 1);
    updated = true;
  } else {
    const existing = health.weightLogs.find(log => log.date === date);
    if (existing) {
      existing.weight = roundToTenth(weight);
      existing.note = note;
      existing.measurements = cleanMeasurements;
      existing.updatedAt = Math.max(Date.now(), asNumber(existing.updatedAt) + 1);
      target = existing;
      updated = true;
    } else {
      const base = `weight:${date}`;
      let id = base;
      let n = 1;
      while (health.weightLogs.some(log => log.id === id)) {
        n += 1;
        id = `${base}#${n}`;
      }
      target = {
        id,
        date,
        weight: roundToTenth(weight),
        isCheckpoint: false,
        measurements: cleanMeasurements,
        note,
        updatedAt: Date.now()
      };
      health.weightLogs.push(target);
    }
  }
  health.weightLogs.sort((a, b) => a.date.localeCompare(b.date));
  recomputeHealthCheckpoints();
  target = health.weightLogs.find(log => log.id === target.id) || target;
  saveHealth();
  return { ok: true, log: target, updated };
}
function saveWeightFromForm() {
  const errorEl = $('#weightFormError');
  if (errorEl) errorEl.textContent = '';
  const weightRaw = String($('#weightInput')?.value ?? '').trim().replace(',', '.');
  const weight = Number(weightRaw);
  if (!weightRaw || !Number.isFinite(weight) || weight < WEIGHT_MIN || weight > WEIGHT_MAX) {
    if (errorEl) errorEl.textContent = `Укажите вес от ${WEIGHT_MIN} до ${WEIGHT_MAX} кг.`;
    $('#weightInput')?.focus();
    return false;
  }
  const date = String($('#weightDateInput')?.value || '').trim();
  if (!isValidDateKey(date)) {
    if (errorEl) errorEl.textContent = 'Укажите корректную дату.';
    return false;
  }
  if (date > localDateStamp()) {
    if (errorEl) errorEl.textContent = 'Дата не может быть позже сегодняшней.';
    return false;
  }
  const measurements = {};
  for (const field of MEASUREMENT_FIELDS) {
    const raw = String($(`#weight${field.key.charAt(0).toUpperCase()}${field.key.slice(1)}Input`)?.value ?? '').trim().replace(',', '.');
    if (raw === '') continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < MEASUREMENT_MIN || n > MEASUREMENT_MAX) {
      if (errorEl) errorEl.textContent = `${field.label}: укажите от ${MEASUREMENT_MIN} до ${MEASUREMENT_MAX} см.`;
      return false;
    }
    measurements[field.key] = roundToTenth(n);
  }
  const note = String($('#weightNoteInput')?.value ?? '').replace(/\r\n/g, '\n').trim().slice(0, WEIGHT_NOTE_MAX);
  const result = upsertWeightLog({ date, weight: roundToTenth(weight), note, measurements });
  if (!result.ok) {
    if (errorEl) errorEl.textContent = result.error;
    return false;
  }
  resetWeightForm();
  renderWeight();
  const message = result.updated
    ? `Запись за ${formatWeightDateLong(date)} обновлена`
    : `Вес ${formatWeightKg(result.log.weight)} записан${result.log.isCheckpoint ? ' · контрольная точка' : ''}`;
  toast(message, 'success', 2800);
  return true;
}
function askDeleteWeight(log) {
  if (!log) return;
  openConfirm(
    'Удалить запись веса?',
    `Запись за ${formatWeightDateLong(log.date)} (${formatWeightKg(log.weight)}) будет удалена без возможности восстановления.`,
    'Удалить',
    () => {
      health.weightLogs = health.weightLogs.filter(item => item.id !== log.id);
      recomputeHealthCheckpoints();
      saveHealth();
      if (editingWeightId === log.id) resetWeightForm();
      if (weightSelectedPointId === log.id) weightSelectedPointId = null;
      renderWeight();
      toast('Запись веса удалена', 'success', 2400);
    },
    true
  );
}
function setWeightCheckpointMode(mode) {
  if (!WEIGHT_CHECKPOINT_MODES.includes(mode)) return;
  if (health.settings.weightCheckpointMode === mode) return;
  health.settings.weightCheckpointMode = mode;
  saveHealth();
  renderWeight();
  toast(`Контрольные взвешивания: ${WEIGHT_MODE_LABELS[mode].toLowerCase()}`, 'success', 2400);
}
function setWeightCheckpointDay(dow) {
  const value = Number(dow);
  if (!Number.isInteger(value) || value < 0 || value > 6) return;
  if (health.settings.checkpointDayOfWeek === value) return;
  health.settings.checkpointDayOfWeek = value;
  saveHealth();
  renderWeight();
}
function applyWeightTargetFromInput() {
  const input = $('#weightTargetInput');
  if (!input) return;
  const raw = String(input.value ?? '').trim().replace(',', '.');
  let target = null;
  if (raw !== '') {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < WEIGHT_MIN || n > WEIGHT_MAX) {
      toast(`Целевой вес — от ${WEIGHT_MIN} до ${WEIGHT_MAX} кг`, 'error', 3200);
      input.value = formatWeightInput(health.settings.targetWeight);
      return;
    }
    target = roundToTenth(n);
  }
  if (health.settings.targetWeight === target) {
    input.value = formatWeightInput(target);
    return;
  }
  health.settings.targetWeight = target;
  saveHealth();
  input.value = formatWeightInput(target);
  renderWeight();
  toast(target === null ? 'Целевой вес убран' : `Целевой вес: ${formatWeightKg(target)}`, 'success', 2400);
}
function mergeHealthData(incoming) {
  if (!incoming) return { added: 0, updated: 0, total: health.weightLogs.length };
  const localHadLogs = health.weightLogs.length > 0;
  const localHadTarget = health.settings.targetWeight !== null && health.settings.targetWeight !== undefined;
  const byDate = new Map(health.weightLogs.map(log => [log.date, log]));
  let added = 0;
  let updated = 0;
  for (const raw of Array.isArray(incoming.weightLogs) ? incoming.weightLogs : []) {
    const log = normalizeWeightLog(raw);
    if (!log) continue;
    const currentLog = byDate.get(log.date);
    if (!currentLog) {
      byDate.set(log.date, log);
      added += 1;
    } else if (asNumber(log.updatedAt) > asNumber(currentLog.updatedAt)) {
      byDate.set(log.date, log);
      updated += 1;
    }
  }
  const mergedLogs = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const incomingSettings = normalizeHealthSettings(incoming.settings);
  const settings = (!localHadLogs && !localHadTarget)
    ? { ...incomingSettings }
    : { ...health.settings };
  health = normalizeHealthData({ settings, weightLogs: mergedLogs, updatedAt: Math.max(asNumber(health.updatedAt), Date.now()) });
  saveHealth();
  return { added, updated, total: health.weightLogs.length };
}
function applyHealthReplacement(incoming) {
  health = normalizeHealthData(incoming || {});
  saveHealth();
  editingWeightId = null;
  weightSelectedPointId = null;
  weightShowAll = false;
  if ($('#weightForm')) resetWeightForm();
}

/* ===== Вес и замеры: форма ===== */
const WEIGHT_MEASUREMENT_INPUT_IDS = {
  waist: '#weightWaistInput',
  chest: '#weightChestInput',
  hips: '#weightHipsInput',
  neck: '#weightNeckInput'
};
function initWeightFormDefaults() {
  const today = localDateStamp();
  const dateInput = $('#weightDateInput');
  if (dateInput) {
    dateInput.max = today;
    if (!dateInput.value) dateInput.value = today;
  }
  weightFormToday = today;
}
function updateWeightFormHint() {
  const hint = $('#weightFormHint');
  if (!hint) return;
  const date = String($('#weightDateInput')?.value || '');
  const today = localDateStamp();
  const editing = editingWeightId ? health.weightLogs.find(log => log.id === editingWeightId) : null;
  if (!isValidDateKey(date)) {
    hint.textContent = 'Укажите дату взвешивания.';
    return;
  }
  if (date > today) {
    hint.textContent = 'Дата не может быть позже сегодняшней.';
    return;
  }
  const existing = health.weightLogs.find(log => log.date === date);
  if (editing && existing && existing.id === editing.id) {
    hint.textContent = `Редактирование записи за ${formatWeightDateLong(date)}${editing.isCheckpoint ? ' · контрольная точка' : ' · вне графика'}.`;
    return;
  }
  if (existing) {
    hint.textContent = `На ${formatWeightDateLong(date)} уже есть запись ${formatWeightKg(existing.weight)} — сохранение обновит её.`;
    return;
  }
  const checkpoint = previewCheckpointForDate(date, editing ? editing.id : null);
  hint.textContent = checkpoint
    ? 'Это будет контрольная точка.'
    : 'Это взвешивание вне графика — на графике будет обычной точкой.';
}
function updateWeightFormUI() {
  const editing = editingWeightId ? health.weightLogs.find(log => log.id === editingWeightId) : null;
  const title = $('#weightFormTitle');
  if (title) title.textContent = editing ? 'Редактировать запись' : 'Записать вес';
  const cancel = $('#weightCancelEdit');
  if (cancel) cancel.hidden = !editing;
  const save = $('#weightSaveBtn');
  if (save) save.textContent = editing ? 'Сохранить изменения' : 'Записать';
  updateWeightFormHint();
}
function resetWeightForm() {
  editingWeightId = null;
  const form = $('#weightForm');
  if (form) form.reset();
  const today = localDateStamp();
  const dateInput = $('#weightDateInput');
  if (dateInput) {
    dateInput.max = today;
    dateInput.value = today;
  }
  const noteDetails = $('#weightNoteDetails');
  if (noteDetails) noteDetails.open = false;
  const measurements = $('#weightMeasurements');
  if (measurements) measurements.open = false;
  const error = $('#weightFormError');
  if (error) error.textContent = '';
  weightFormToday = today;
  updateWeightFormUI();
}
function startWeightEdit(id) {
  const log = health.weightLogs.find(item => item.id === id);
  if (!log) return;
  editingWeightId = id;
  const weightInput = $('#weightInput');
  if (weightInput) weightInput.value = formatWeightInput(log.weight);
  const dateInput = $('#weightDateInput');
  if (dateInput) {
    dateInput.max = localDateStamp();
    dateInput.value = log.date;
  }
  const noteInput = $('#weightNoteInput');
  if (noteInput) noteInput.value = log.note || '';
  for (const field of MEASUREMENT_FIELDS) {
    const input = $(WEIGHT_MEASUREMENT_INPUT_IDS[field.key]);
    if (!input) continue;
    input.value = Object.prototype.hasOwnProperty.call(log.measurements || {}, field.key) ? formatWeightInput(log.measurements[field.key]) : '';
  }
  const noteDetails = $('#weightNoteDetails');
  if (noteDetails) noteDetails.open = !!log.note;
  const measurements = $('#weightMeasurements');
  if (measurements) measurements.open = Object.keys(log.measurements || {}).length > 0;
  const error = $('#weightFormError');
  if (error) error.textContent = '';
  updateWeightFormUI();
  const form = $('#weightForm');
  if (form && typeof form.scrollIntoView === 'function') form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (weightInput) {
    try { weightInput.focus({ preventScroll: true }); } catch { weightInput.focus(); }
  }
}

/* ===== Вес и замеры: отображение ===== */
function createWeightStat(id, label, value, detail, valueClass = '') {
  const box = document.createElement('div');
  box.className = 'weight-stat';
  const title = document.createElement('span');
  title.textContent = label;
  const strong = document.createElement('strong');
  strong.id = id;
  strong.textContent = value;
  if (valueClass) strong.className = valueClass;
  const small = document.createElement('small');
  small.textContent = detail;
  box.append(title, strong, small);
  return box;
}
function weightDeltaClass(delta) {
  if (delta === null || delta === undefined || roundToTenth(delta) === 0) return '';
  return delta > 0 ? 'delta-up' : 'delta-down';
}
function getWeightSummary() {
  const logs = health.weightLogs;
  const current = logs.length ? logs[logs.length - 1] : null;
  let prevCheckpoint = null;
  if (current) {
    for (const log of logs) {
      if (log.date < current.date && log.isCheckpoint) prevCheckpoint = log;
    }
  }
  const checkpointDelta = current && prevCheckpoint ? roundToTenth(current.weight - prevCheckpoint.weight) : null;
  const periodLogs = weightPeriodLogs();
  const periodDelta = periodLogs.length >= 2
    ? roundToTenth(periodLogs[periodLogs.length - 1].weight - periodLogs[0].weight)
    : null;
  const target = health.settings.targetWeight;
  const targetDiff = current && target !== null && target !== undefined ? roundToTenth(current.weight - target) : null;
  return { current, prevCheckpoint, checkpointDelta, periodLogs, periodDelta, target, targetDiff };
}
function renderWeightPeriodButtons() {
  $$('#weightPeriods [data-weight-period]').forEach(button => {
    const active = button.dataset.weightPeriod === weightPeriod;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}
function renderWeightSummary() {
  const host = $('#weightSummary');
  if (!host) return;
  const summary = getWeightSummary();
  const current = summary.current;
  const currentDetail = current
    ? `${formatWeightDateLong(current.date)}${current.isCheckpoint ? ' · контрольная' : ''}`
    : 'нет записей';
  let checkpointDetail = 'нет данных';
  if (current) {
    checkpointDetail = summary.prevCheckpoint
      ? `к ${formatChartDate(summary.prevCheckpoint.date, true)} (${formatWeightKg(summary.prevCheckpoint.weight)})`
      : 'нет прошлой точки';
  }
  let periodDetail = 'нужно минимум 2 записи';
  if (summary.periodLogs.length >= 2) {
    const first = summary.periodLogs[0];
    const last = summary.periodLogs[summary.periodLogs.length - 1];
    periodDetail = `${formatChartDate(first.date, true)} → ${formatChartDate(last.date, true)}`;
  }
  let targetValue = '—';
  let targetDetail = 'цель не задана';
  if (summary.target !== null && summary.target !== undefined) {
    targetDetail = `цель ${formatWeightKg(summary.target)}`;
    if (summary.targetDiff !== null) {
      targetValue = formatWeightKg(Math.abs(summary.targetDiff));
      if (summary.targetDiff > 0) targetDetail = `сбросить · цель ${formatWeightKg(summary.target)}`;
      else if (summary.targetDiff < 0) targetDetail = `набрать · цель ${formatWeightKg(summary.target)}`;
      else targetDetail = `цель достигнута · ${formatWeightKg(summary.target)}`;
    }
  }
  host.replaceChildren(
    createWeightStat('weightStatCurrent', 'Текущий вес', current ? formatWeightKg(current.weight) : '—', currentDetail),
    createWeightStat('weightStatCheckpoint', 'С прошлой контрольной', summary.checkpointDelta === null ? '—' : formatWeightDelta(summary.checkpointDelta), checkpointDetail, weightDeltaClass(summary.checkpointDelta)),
    createWeightStat('weightStatPeriod', `За ${WEIGHT_PERIOD_LABELS[weightPeriod] || 'период'}`, summary.periodDelta === null ? '—' : formatWeightDelta(summary.periodDelta), periodDetail, weightDeltaClass(summary.periodDelta)),
    createWeightStat('weightStatTarget', 'До цели', targetValue, targetDetail)
  );
}
function renderWeightPlanHint() {
  const el = $('#weightPlanHint');
  if (!el) return;
  const plan = computeWeightPlan();
  el.textContent = describeWeightPlan(plan);
  el.className = `weight-plan ${plan.status}`;
}
function renderWeightLegend(hasPoints) {
  const host = $('#weightLegend');
  if (!host) return;
  host.replaceChildren();
  if (!hasPoints) return;
  const logs = weightPeriodLogs();
  const add = (cls, text) => {
    const span = document.createElement('span');
    const icon = document.createElement('i');
    icon.className = cls;
    span.append(icon, document.createTextNode(text));
    host.appendChild(span);
  };
  const mode = health.settings.weightCheckpointMode;
  if (logs.some(log => log.isCheckpoint)) add('legend-weight-dot', 'Контрольная точка');
  if (logs.some(log => !log.isCheckpoint)) add('legend-weight-dot small', 'Вне графика');
  if (mode === 'daily' && logs.length >= 2) add('legend-weight-line', 'Среднее за 7 дней');
  if (health.settings.targetWeight !== null) add('legend-weight-target', 'Цель');
}
function svgNode(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== null && value !== undefined) el.setAttribute(key, String(value));
  }
  if (text !== null) el.textContent = text;
  return el;
}
function niceWeightScale(values) {
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 70; max = 80; }
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const pad = Math.max(span * 0.12, 0.4);
  const low = min - pad;
  const high = max + pad;
  const rawStep = (high - low) / 4;
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100];
  const step = steps.find(item => item >= rawStep) || Math.ceil(rawStep / 100) * 100;
  const lo = Math.floor(low / step) * step;
  const hi = Math.ceil(high / step) * step;
  const ticks = [];
  for (let value = lo; value <= hi + step * 0.001; value += step) {
    ticks.push(Math.round(value * 100) / 100);
    if (ticks.length > 20) break;
  }
  return { lo, hi: hi > lo ? hi : lo + step, ticks, step };
}
function formatWeightScaleTick(value, step) {
  if (step < 1) return Number(value).toFixed(1).replace('.', ',');
  if (Math.abs(value - Math.round(value)) < 0.0001) return String(Math.round(value));
  return formatWeightNumber(value);
}
function renderWeightChart() {
  const svg = $('#weightChart');
  const wrap = $('#weightChartWrap');
  const empty = $('#weightChartEmpty');
  if (!svg || !wrap) return;
  const logs = weightPeriodLogs();
  if (!logs.length) {
    svg.setAttribute('hidden', '');
    svg.replaceChildren();
    if (empty) {
      empty.hidden = false;
      empty.textContent = health.weightLogs.length
        ? 'За выбранный период записей нет. Выберите «Всё» или добавьте вес.'
        : 'График появится после первой записи веса.';
    }
    renderWeightLegend(false);
    return;
  }
  if (empty) empty.hidden = true;
  svg.removeAttribute('hidden');
  const today = localDateStamp();
  const width = Math.max(280, Math.round(wrap.clientWidth || 340));
  const height = 224;
  const margin = { top: 18, right: 14, bottom: 26, left: 42 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const days = WEIGHT_PERIOD_DAYS[weightPeriod];
  let startKey = days ? shiftDateKey(today, -(days - 1)) : (logs[0].date < today ? logs[0].date : shiftDateKey(today, -7));
  const endKey = today;
  if (startKey >= endKey) startKey = shiftDateKey(endKey, -7);
  const startMs = dateKeyToLocalDate(startKey).getTime();
  const endMs = dateKeyToLocalDate(endKey).getTime();
  const xFor = dateKey => margin.left + ((dateKeyToLocalDate(dateKey).getTime() - startMs) / (endMs - startMs)) * plotW;

  const trend = health.settings.weightCheckpointMode === 'daily'
    ? logs.map(log => ({ log, avg: movingAverage7For(log) })).filter(item => item.avg !== null)
    : [];
  const values = logs.map(log => log.weight).concat(trend.map(item => item.avg));
  if (health.settings.targetWeight !== null) values.push(health.settings.targetWeight);
  const scale = niceWeightScale(values);
  const yFor = value => margin.top + ((scale.hi - value) / (scale.hi - scale.lo)) * plotH;

  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('aria-label', `График веса за ${WEIGHT_PERIOD_LABELS[weightPeriod] || 'период'}`);
  const nodes = [];
  nodes.push(svgNode('title', {}, `График веса: ${WEIGHT_PERIOD_LABELS[weightPeriod] || 'период'}, записей: ${logs.length}`));

  for (const tick of scale.ticks) {
    const y = yFor(tick);
    nodes.push(svgNode('line', { class: 'weight-grid-line', x1: margin.left, y1: y.toFixed(1), x2: margin.left + plotW, y2: y.toFixed(1) }));
    nodes.push(svgNode('text', { class: 'weight-axis-label y', x: margin.left - 6, y: (y + 3.5).toFixed(1) }, formatWeightScaleTick(tick, scale.step)));
  }
  const midKey = localDateStamp(new Date((startMs + endMs) / 2));
  const xLabels = [
    { key: startKey, x: margin.left, anchor: 'start' },
    { key: midKey, x: margin.left + plotW / 2, anchor: 'middle' },
    { key: endKey, x: margin.left + plotW, anchor: 'end' }
  ];
  for (const label of xLabels) {
    nodes.push(svgNode('text', { class: 'weight-axis-label x', x: label.x.toFixed(1), y: height - 7, 'text-anchor': label.anchor }, formatChartDate(label.key, true)));
  }

  const target = health.settings.targetWeight;
  if (target !== null) {
    const targetY = yFor(target);
    nodes.push(svgNode('line', { class: 'weight-target-line', x1: margin.left, y1: targetY.toFixed(1), x2: margin.left + plotW, y2: targetY.toFixed(1) }));
    const labelY = targetY - margin.top < 14 ? targetY + 13 : targetY - 5;
    nodes.push(svgNode('text', { class: 'weight-target-label', x: margin.left + plotW - 2, y: labelY.toFixed(1), 'text-anchor': 'end' }, `Цель ${formatWeightKg(target)}`));
  }

  const points = logs.map(log => ({ log, x: xFor(log.date), y: yFor(log.weight) }));
  const baseY = margin.top + plotH;
  if (points.length >= 2) {
    const areaPoints = points.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
      + ` ${points[points.length - 1].x.toFixed(1)},${baseY} ${points[0].x.toFixed(1)},${baseY}`;
    nodes.push(svgNode('polygon', { class: 'weight-area', points: areaPoints }));
  }
  if (trend.length >= 2) {
    const trendPoints = trend.map(item => `${xFor(item.log.date).toFixed(1)},${yFor(item.avg).toFixed(1)}`).join(' ');
    nodes.push(svgNode('polyline', { class: 'weight-trend-line', points: trendPoints }));
  }
  if (points.length >= 2) {
    nodes.push(svgNode('polyline', { class: 'weight-line', points: points.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ') }));
  }
  for (const point of points) {
    const selected = point.log.id === weightSelectedPointId;
    const g = svgNode('g', {
      class: `weight-point${point.log.isCheckpoint ? ' checkpoint' : ''}${selected ? ' selected' : ''}`,
      'data-weight-point': point.log.id,
      tabindex: '0',
      role: 'button',
      'aria-label': `${formatWeightDateFull(point.log.date)}: ${formatWeightKg(point.log.weight)}${point.log.isCheckpoint ? ', контрольная точка' : ', вне графика'}`
    });
    g.appendChild(svgNode('circle', { class: 'weight-dot-hit', cx: point.x.toFixed(1), cy: point.y.toFixed(1), r: 14 }));
    g.appendChild(svgNode('circle', { class: 'weight-dot', cx: point.x.toFixed(1), cy: point.y.toFixed(1), r: point.log.isCheckpoint ? 5.5 : 3.4 }));
    nodes.push(g);
  }
  svg.replaceChildren(...nodes);
  renderWeightLegend(true);
}
function renderWeightPointInfo() {
  const host = $('#weightPointInfo');
  if (!host) return;
  const log = health.weightLogs.find(item => item.id === weightSelectedPointId);
  if (!log) {
    host.hidden = true;
    host.replaceChildren();
    return;
  }
  host.hidden = false;
  host.replaceChildren();
  const head = document.createElement('div');
  head.className = 'weight-point-info-head';
  const title = document.createElement('strong');
  title.textContent = formatWeightDateFull(log.date);
  const chip = document.createElement('span');
  chip.className = `chip ${log.isCheckpoint ? 'weight-checkpoint' : 'weight-regular'}`;
  chip.textContent = log.isCheckpoint ? 'Контрольная точка' : 'Вне графика';
  head.append(title, chip);
  const value = document.createElement('div');
  value.className = 'weight-point-info-value';
  value.textContent = formatWeightKg(log.weight);
  host.append(head, value);
  const index = health.weightLogs.findIndex(item => item.id === log.id);
  const prev = index > 0 ? health.weightLogs[index - 1] : null;
  if (prev) {
    const delta = document.createElement('p');
    delta.textContent = `К предыдущей записи (${formatChartDate(prev.date, true)}): ${formatWeightDelta(log.weight - prev.weight)}`;
    host.appendChild(delta);
  }
  const measurements = formatWeightMeasurements(log);
  if (measurements) {
    const line = document.createElement('p');
    line.textContent = measurements;
    host.appendChild(line);
  }
  if (log.note) {
    const note = document.createElement('p');
    note.className = 'weight-point-note';
    note.textContent = log.note;
    host.appendChild(note);
  }
}
function selectWeightPoint(id) {
  if (!health.weightLogs.some(log => log.id === id)) return;
  weightSelectedPointId = id;
  renderWeightChart();
  renderWeightPointInfo();
}
function renderWeightSettings() {
  const mode = health.settings.weightCheckpointMode;
  $$('#weightMode [data-weight-mode]').forEach(button => {
    const active = button.dataset.weightMode === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const weekly = mode === 'weekly';
  const weekdayField = $('#weightWeekdayField');
  if (weekdayField) weekdayField.hidden = !weekly;
  const weekday = $('#weightWeekday');
  if (weekday) weekday.value = String(health.settings.checkpointDayOfWeek);
  const targetInput = $('#weightTargetInput');
  if (targetInput && document.activeElement !== targetInput) {
    targetInput.value = formatWeightInput(health.settings.targetWeight);
  }
  const hint = $('#weightModeHint');
  if (hint) {
    if (mode === 'daily') hint.textContent = 'Каждый замер считается контрольной точкой; на графике дополнительно показывается скользящее среднее за 7 дней.';
    else if (mode === 'every_3_days') hint.textContent = 'Контрольные точки — первая запись и далее каждая запись не раньше чем через 3 дня от предыдущей. Вес можно вносить в любой день.';
    else hint.textContent = 'Контрольные точки — по выбранному дню недели. Вес можно вносить в любой день, но контрольной станет только запись в этот день.';
  }
}
function createWeightRow(log, prev) {
  const li = document.createElement('li');
  li.className = `weight-row${log.isCheckpoint ? ' checkpoint' : ''}`;
  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'weight-log-main';
  main.setAttribute('aria-label', `Редактировать запись за ${formatWeightDateLong(log.date)}: ${formatWeightKg(log.weight)}`);
  main.addEventListener('click', () => startWeightEdit(log.id));

  const top = document.createElement('span');
  top.className = 'weight-log-top';
  const weight = document.createElement('b');
  weight.textContent = formatWeightKg(log.weight);
  const date = document.createElement('span');
  date.className = 'weight-log-date';
  date.textContent = formatWeightDateLong(log.date);
  top.append(weight, date);

  const meta = document.createElement('span');
  meta.className = 'weight-log-meta';
  const chip = document.createElement('span');
  chip.className = `chip ${log.isCheckpoint ? 'weight-checkpoint' : 'weight-regular'}`;
  chip.textContent = log.isCheckpoint ? 'Контрольная' : 'Вне графика';
  meta.appendChild(chip);
  if (prev) {
    const delta = document.createElement('span');
    delta.className = 'weight-log-delta';
    delta.textContent = `${formatWeightDelta(log.weight - prev.weight)} к прошлой`;
    meta.appendChild(delta);
  }
  main.append(top, meta);

  const measurements = formatWeightMeasurements(log);
  if (measurements) {
    const extra = document.createElement('span');
    extra.className = 'weight-log-extra';
    extra.textContent = measurements;
    main.appendChild(extra);
  }
  if (log.note) {
    const note = document.createElement('span');
    note.className = 'weight-log-note';
    note.textContent = log.note;
    main.appendChild(note);
  }

  const actions = document.createElement('div');
  actions.className = 'weight-log-actions';
  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.textContent = '✎';
  editBtn.title = 'Редактировать';
  editBtn.setAttribute('aria-label', `Редактировать запись за ${formatWeightDateLong(log.date)}`);
  editBtn.addEventListener('click', () => startWeightEdit(log.id));
  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'danger';
  deleteBtn.textContent = '✕';
  deleteBtn.title = 'Удалить';
  deleteBtn.setAttribute('aria-label', `Удалить запись за ${formatWeightDateLong(log.date)}`);
  deleteBtn.addEventListener('click', () => askDeleteWeight(log));
  actions.append(editBtn, deleteBtn);
  li.append(main, actions);
  return li;
}
function renderWeightList() {
  const list = $('#weightLogList');
  const empty = $('#weightLogEmpty');
  const count = $('#weightLogCount');
  const showAllBtn = $('#weightShowAll');
  if (!list) return;
  const logs = health.weightLogs;
  const desc = logs.slice().reverse();
  const visible = weightShowAll ? desc : desc.slice(0, WEIGHT_LOG_PREVIEW);
  list.replaceChildren();
  if (!logs.length) {
    if (empty) {
      empty.hidden = false;
      empty.textContent = 'Пока нет записей. Внесите первый вес в форме выше.';
    }
    if (count) count.textContent = '';
    if (showAllBtn) showAllBtn.hidden = true;
    return;
  }
  if (empty) empty.hidden = true;
  if (count) {
    count.textContent = visible.length < logs.length
      ? `показано ${visible.length} из ${weightCount(logs.length)}`
      : weightCount(logs.length);
  }
  if (showAllBtn) {
    showAllBtn.hidden = logs.length <= WEIGHT_LOG_PREVIEW;
    showAllBtn.textContent = weightShowAll ? `Свернуть до ${WEIGHT_LOG_PREVIEW}` : `Показать все (${logs.length})`;
  }
  for (const log of visible) {
    const index = logs.findIndex(item => item.id === log.id);
    const prev = index > 0 ? logs[index - 1] : null;
    list.appendChild(createWeightRow(log, prev));
  }
}
function renderWeight() {
  const dateInput = $('#weightDateInput');
  const today = localDateStamp();
  if (dateInput) {
    dateInput.max = today;
    if (!dateInput.value) dateInput.value = today;
    if (weightFormToday && weightFormToday !== today && !editingWeightId && dateInput.value === weightFormToday) {
      dateInput.value = today;
    }
  }
  weightFormToday = today;
  if (weightSelectedPointId && !weightPeriodLogs().some(log => log.id === weightSelectedPointId)) {
    weightSelectedPointId = null;
  }
  renderWeightPeriodButtons();
  renderWeightSummary();
  renderWeightPlanHint();
  renderWeightChart();
  renderWeightPointInfo();
  renderWeightSettings();
  renderWeightList();
  updateWeightFormUI();
}

/* ===== Спорт: отображение ===== */
function createSportToggle(labelText, checked, onChange) {
  const label = document.createElement('label');
  label.className = 'toggle-row sport-check';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = !!checked;
  input.addEventListener('change', () => onChange(input.checked));
  const span = document.createElement('span');
  span.textContent = labelText;
  label.append(input, span);
  return label;
}
function createSportWorkoutRow(workout) {
  const row = document.createElement('div');
  row.className = 'sport-workout-item';
  const title = document.createElement('strong');
  title.textContent = workout.title;
  const meta = document.createElement('span');
  meta.className = 'sport-workout-meta';
  const parts = [workout.time || DEFAULT_WORKOUT_TIME];
  if (workout.moved && workout.from) parts.push(`перенесена с ${formatSportDate(workout.from)}`);
  meta.textContent = parts.join(' · ');
  row.append(title, meta);
  return row;
}
function createMoveWorkoutButton(sourceDate) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn small secondary sport-move-btn';
  button.textContent = 'Перенести на другую дату';
  button.addEventListener('click', () => openSportMoveDialog(sourceDate));
  return button;
}
function createUndoMoveButton(sourceDate) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn small ghost sport-move-btn';
  button.textContent = 'Вернуть тренировку';
  button.addEventListener('click', () => undoWorkoutMove(sourceDate));
  return button;
}

function renderSportToday() {
  const today = localDateStamp();
  const label = $('#sportTodayLabel');
  if (label) label.textContent = `Сегодня · ${formatSportDate(today)}`;
  const host = $('#sportTodayWorkout');
  if (host) {
    const workouts = effectiveWorkoutsFor(today);
    const base = baseWorkoutFor(today);
    const day = sport.days[today] || null;
    host.replaceChildren();
    if (workouts.length) {
      for (const workout of workouts) host.appendChild(createSportWorkoutRow(workout));
      host.appendChild(createSportToggle('Тренировка выполнена', day && day.done, checked => setSportDone(today, checked)));
      if (base && !(day && day.movedOut) && !(day && day.done)) host.appendChild(createMoveWorkoutButton(today));
    } else if (day && day.movedOut) {
      const text = document.createElement('p');
      text.className = 'sport-moved-note';
      text.textContent = `Тренировка${base ? ` «${base.title}»` : ''} перенесена на ${formatSportDate(day.movedOut.to)}.`;
      host.appendChild(text);
      host.appendChild(createUndoMoveButton(today));
    } else {
      const rest = document.createElement('p');
      rest.className = 'sport-rest-note';
      rest.textContent = 'Сегодня отдых — восстановление после тренировок.';
      host.appendChild(rest);
    }
  }
  const note = $('#sportTodayNote');
  if (note && document.activeElement !== note) {
    note.value = (sport.days[today] && sport.days[today].note) || '';
  }
  const stretch = $('#sportTodayStretch');
  if (stretch) stretch.checked = !!(sport.days[today] && sport.days[today].stretch);
  const plank = $('#sportTodayPlank');
  if (plank) plank.checked = !!(sport.days[today] && sport.days[today].plank);
  renderPlankTimerUI();
}

function renderSportStreaks() {
  const plank = computePlankStreak();
  const schedule = computeScheduleStreak();
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(value);
  };
  set('plankStreakCurrent', plank.current);
  set('plankStreakBest', plank.best);
  set('scheduleStreakCurrent', schedule.current);
  set('scheduleStreakBest', schedule.best);
  const hint = $('#sportStreakHint');
  if (!hint) return;
  const pending = sportTodayPending();
  if (pending.workoutPending && pending.plankPending) {
    hint.textContent = 'На сегодня не отмечены тренировка и планка. Пропуск плановой тренировки или планки сбрасывает серию, дни отдыха её не прерывают.';
  } else if (pending.workoutPending) {
    hint.textContent = 'Планка выполнена. Отметьте тренировку по графику, чтобы продлить серию.';
  } else if (pending.plankPending) {
    hint.textContent = pending.hasWorkout
      ? 'Тренировка выполнена. Осталась планка — она нужна каждый день.'
      : 'Сегодня отдых по графику. Отметьте планку, чтобы продлить серию.';
  } else {
    hint.textContent = pending.hasWorkout
      ? 'Тренировка и планка выполнены — обе серии продолжаются.'
      : 'Сегодня отдых по графику, планка выполнена. Дни отдыха серию не прерывают.';
  }
}

function renderSportCalendar() {
  const todayKey = localDateStamp();
  const title = $('#sportCalTitle');
  if (title) title.textContent = `${MONTHS_NOM[sportCalendarMonth]} ${sportCalendarYear}`;
  const grid = $('#sportCalGrid');
  if (!grid) return;
  const first = new Date(sportCalendarYear, sportCalendarMonth, 1, 12);
  const offset = (first.getDay() + 6) % 7;
  const totalDays = daysInMonth(sportCalendarYear, sportCalendarMonth);
  const cells = [];
  for (let i = 0; i < offset; i += 1) {
    const blank = document.createElement('span');
    blank.className = 'cal-day blank';
    blank.setAttribute('aria-hidden', 'true');
    cells.push(blank);
  }
  for (let dayNumber = 1; dayNumber <= totalDays; dayNumber += 1) {
    const key = monthKey(sportCalendarYear, sportCalendarMonth, dayNumber);
    const status = sportDayStatus(key);
    const workouts = effectiveWorkoutsFor(key);
    const day = sport.days[key] || null;
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = `cal-day sport-cell status-${status}`;
    cell.dataset.sportDate = key;
    if (key === todayKey) cell.classList.add('today');
    if (key === sportSelectedDate) cell.classList.add('selected');
    cell.setAttribute('aria-pressed', String(key === sportSelectedDate));
    const num = document.createElement('span');
    num.className = 'sport-day-num';
    num.textContent = String(dayNumber);
    cell.appendChild(num);
    const marks = document.createElement('span');
    marks.className = 'sport-marks';
    marks.setAttribute('aria-hidden', 'true');
    if (day && day.plank) {
      const mark = document.createElement('i');
      mark.className = 'sport-mark plank';
      marks.appendChild(mark);
    }
    if (day && day.stretch) {
      const mark = document.createElement('i');
      mark.className = 'sport-mark stretch';
      marks.appendChild(mark);
    }
    if (marks.children.length) cell.appendChild(marks);
    const parts = [formatSportDate(key)];
    if (workouts.length) parts.push(`${sportStatusLabel(status)}: ${workouts.map(item => item.title).join(', ')}`);
    else parts.push(sportStatusLabel(status));
    if (day && day.movedOut) parts.push(`перенесена на ${formatSportDate(day.movedOut.to)}`);
    if (day && day.plank) parts.push('планка выполнена');
    if (day && day.stretch) parts.push('растяжка сделана');
    const aria = parts.join(', ');
    cell.title = aria;
    cell.setAttribute('aria-label', aria);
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

function shiftSportMonth(delta) {
  const target = sportCalendarYear * 12 + sportCalendarMonth + delta;
  sportCalendarYear = Math.floor(target / 12);
  sportCalendarMonth = ((target % 12) + 12) % 12;
  const now = dateKeyToLocalDate(localDateStamp());
  if (sportCalendarYear === now.getFullYear() && sportCalendarMonth === now.getMonth()) {
    sportSelectedDate = localDateStamp();
  } else {
    sportSelectedDate = monthKey(sportCalendarYear, sportCalendarMonth, 1);
  }
  renderSportCalendar();
  renderSportDayDetails();
}
function selectSportDate(dateKey) {
  if (!isValidDateKey(dateKey)) return;
  sportSelectedDate = dateKey;
  renderSportCalendar();
  renderSportDayDetails();
}

function renderSportDayDetails() {
  const host = $('#sportDayDetails');
  if (!host) return;
  const key = sportSelectedDate;
  host.replaceChildren();
  if (!isValidDateKey(key)) return;
  const today = localDateStamp();
  const future = key > today;
  const status = sportDayStatus(key);
  const workouts = effectiveWorkoutsFor(key);
  const base = baseWorkoutFor(key);
  const day = sport.days[key] || null;

  const head = document.createElement('div');
  head.className = 'sport-details-head';
  const title = document.createElement('strong');
  title.textContent = formatSportDate(key);
  const badge = document.createElement('span');
  badge.className = `sport-status-badge status-${status}`;
  badge.textContent = sportStatusLabel(status);
  head.append(title, badge);
  host.appendChild(head);

  if (workouts.length) {
    const list = document.createElement('div');
    list.className = 'sport-workouts';
    for (const workout of workouts) list.appendChild(createSportWorkoutRow(workout));
    host.appendChild(list);
  } else if (!(day && day.movedOut)) {
    const rest = document.createElement('p');
    rest.className = 'sport-rest-note';
    rest.textContent = 'День отдыха — восстановление после тренировок.';
    host.appendChild(rest);
  }

  if (day && day.movedOut) {
    const moved = document.createElement('p');
    moved.className = 'sport-moved-note';
    moved.textContent = `Тренировка${base ? ` «${base.title}»` : ''} перенесена на ${formatSportDate(day.movedOut.to)}.`;
    host.appendChild(moved);
    host.appendChild(createUndoMoveButton(key));
  }

  if (!future) {
    if (workouts.length) {
      host.appendChild(createSportToggle('Тренировка выполнена', day && day.done, checked => setSportDone(key, checked)));
    }
    const habits = document.createElement('div');
    habits.className = 'sport-details-habits';
    habits.appendChild(createSportToggle('Планка выполнена', day && day.plank, checked => setSportHabit(key, 'plank', checked)));
    habits.appendChild(createSportToggle('Растяжка сделана', day && day.stretch, checked => setSportHabit(key, 'stretch', checked)));
    host.appendChild(habits);
    const noteLabel = document.createElement('label');
    noteLabel.className = 'field compact-field';
    noteLabel.textContent = 'Заметка';
    const note = document.createElement('textarea');
    note.rows = 2;
    note.maxLength = 500;
    note.placeholder = 'Веса, самочувствие, что сделано';
    note.value = day && day.note ? day.note : '';
    note.addEventListener('input', () => setSportNote(key, note.value));
    noteLabel.appendChild(note);
    host.appendChild(noteLabel);
  } else {
    const hint = document.createElement('p');
    hint.className = 'hint-text';
    hint.textContent = 'Будущий день: отметки и заметка станут доступны в этот день. Перенести тренировку на другую дату можно уже сейчас.';
    host.appendChild(hint);
  }

  if (base && !(day && day.movedOut) && !(day && day.done)) {
    host.appendChild(createMoveWorkoutButton(key));
  }
}

function renderSport() {
  renderSportToday();
  renderSportStreaks();
  renderSportCalendar();
  renderSportDayDetails();
  renderScheduleEditor(false);
  const plankInput = $('#plankReminderTime');
  if (plankInput && document.activeElement !== plankInput) plankInput.value = sport.plankTime || DEFAULT_PLANK_TIME;
  renderWeight();
  updateSportIndicators();
}

function updateSportIndicators() {
  const pending = sportTodayPending();
  const pendingBits = [];
  if (pending.workoutPending) pendingBits.push('тренировка');
  if (pending.plankPending) pendingBits.push('планка');
  const hint = pendingBits.length ? `На сегодня: ${pendingBits.join(', ')}` : '';
  for (const id of ['settingsTabDot', 'sportTabDot']) {
    const dot = document.getElementById(id);
    if (dot) {
      dot.hidden = pending.count === 0;
      dot.title = hint;
    }
  }
  const settingsTab = $('.tabbar [data-tab="settings"]');
  if (settingsTab) {
    settingsTab.setAttribute('aria-label', pending.count ? `Ещё, есть задачи на сегодня: ${hint}` : 'Ещё');
  }
  if (lastAppBadgeCount !== pending.count) {
    lastAppBadgeCount = pending.count;
    try {
      if (pending.count > 0 && typeof navigator.setAppBadge === 'function') {
        const result = navigator.setAppBadge(pending.count);
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } else if (typeof navigator.clearAppBadge === 'function') {
        const result = navigator.clearAppBadge();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      }
    } catch { /* Badging API может быть запрещён */ }
  }
}

/* ===== Спорт: таймер планки ===== */
function ensurePlankAudioContext() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!plankAudioContext) plankAudioContext = new Ctx();
    if (plankAudioContext.state === 'suspended') {
      const resumed = plankAudioContext.resume();
      if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
    }
    return plankAudioContext;
  } catch {
    return null;
  }
}
function playPlankSignal() {
  try {
    const ctx = ensurePlankAudioContext();
    if (ctx) {
      const run = () => {
        try {
          const base = ctx.currentTime + 0.02;
          [0, 0.24, 0.48].forEach((offset, index) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(index === 2 ? 1174.66 : 880, base + offset);
            gain.gain.setValueAtTime(0.0001, base + offset);
            gain.gain.exponentialRampToValueAtTime(0.28, base + offset + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, base + offset + 0.2);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(base + offset);
            osc.stop(base + offset + 0.22);
          });
        } catch { /* ignore */ }
      };
      if (ctx.state === 'suspended') {
        const resumed = ctx.resume();
        if (resumed && typeof resumed.then === 'function') resumed.then(run).catch(() => {});
        else run();
      } else {
        run();
      }
    }
  } catch { /* ignore */ }
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate([200, 100, 200]);
  } catch { /* ignore */ }
}
function formatPlankTime(seconds) {
  const total = Math.max(0, Math.ceil(seconds - 0.0001));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
function renderPlankTimerUI() {
  const display = $('#plankTimerDisplay');
  const toggle = $('#plankTimerToggle');
  const reset = $('#plankTimerReset');
  const card = $('.plank-card');
  if (display) display.textContent = formatPlankTime(plankTimerRemaining);
  if (toggle) {
    toggle.textContent = plankTimerRunning
      ? 'Пауза'
      : (plankTimerRemaining > 0 && plankTimerRemaining < PLANK_SECONDS - 0.05 ? 'Продолжить' : 'Старт');
  }
  if (reset) reset.disabled = !plankTimerRunning && plankTimerRemaining >= PLANK_SECONDS;
  if (card) {
    card.classList.toggle('running', plankTimerRunning);
    card.classList.toggle('finished', !plankTimerRunning && plankTimerRemaining <= 0);
  }
}
function finishPlankTimer() {
  if (plankTimerInterval) {
    clearInterval(plankTimerInterval);
    plankTimerInterval = null;
  }
  plankTimerRunning = false;
  plankTimerRemaining = 0;
  const today = localDateStamp();
  const wasDone = isSportPlankDone(today);
  if (!wasDone) {
    const day = ensureSportDay(today);
    day.plank = true;
    day.updatedAt = Date.now();
    noteSportDayTouched(today);
    saveSport();
    renderSport();
  } else {
    renderPlankTimerUI();
  }
  playPlankSignal();
  toast(wasDone ? '60 секунд планки — отлично!' : 'Планка 60 секунд — выполнена!', 'success', 3200);
}
function plankTimerTick() {
  if (!plankTimerRunning) return;
  const remaining = (plankTimerEndsAt - Date.now()) / 1000;
  if (remaining <= 0) {
    finishPlankTimer();
    return;
  }
  plankTimerRemaining = remaining;
  renderPlankTimerUI();
}
function togglePlankTimer() {
  if (plankTimerRunning) {
    const remaining = Math.max(0, (plankTimerEndsAt - Date.now()) / 1000);
    stopPlankTimer(false);
    plankTimerRemaining = remaining;
    renderPlankTimerUI();
    return;
  }
  if (plankTimerRemaining <= 0) plankTimerRemaining = PLANK_SECONDS;
  plankTimerRunning = true;
  plankTimerEndsAt = Date.now() + plankTimerRemaining * 1000;
  if (plankTimerInterval) clearInterval(plankTimerInterval);
  plankTimerInterval = setInterval(plankTimerTick, 150);
  ensurePlankAudioContext();
  renderPlankTimerUI();
}
function resetPlankTimer() {
  stopPlankTimer(true);
  renderPlankTimerUI();
}

/* ===== Спорт: редактор расписания ===== */
function renderScheduleEditor(force) {
  const host = $('#sportScheduleEditor');
  if (!host) return;
  if (scheduleEditorBuilt && scheduleEditorDirty && !force) return;
  scheduleDraft = cloneSchedule(sport.schedule);
  scheduleEditorDirty = false;
  scheduleEditorBuilt = true;
  host.replaceChildren();
  for (let index = 0; index < 7; index += 1) host.appendChild(createScheduleEditorRow(index));
}
function createScheduleEditorRow(index) {
  const row = document.createElement('div');
  row.className = 'schedule-row';
  const head = document.createElement('div');
  head.className = 'schedule-row-head';
  const dayName = document.createElement('strong');
  dayName.textContent = SPORT_WEEKDAYS_LONG[index];
  const select = document.createElement('select');
  select.className = 'schedule-kind-select';
  select.setAttribute('aria-label', `Тип дня: ${SPORT_WEEKDAYS_LONG[index]}`);
  for (const [value, text] of [['workout', 'Тренировка'], ['rest', 'Отдых']]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  }
  head.append(dayName, select);

  const fields = document.createElement('div');
  fields.className = 'schedule-fields';
  const titleLabel = document.createElement('label');
  titleLabel.className = 'schedule-field grow';
  titleLabel.textContent = 'Название / группы мышц';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.maxLength = 80;
  titleInput.placeholder = 'Например, Ноги и ягодицы';
  titleLabel.appendChild(titleInput);
  const timeLabel = document.createElement('label');
  timeLabel.className = 'schedule-field time';
  timeLabel.textContent = 'Время';
  const timeInput = document.createElement('input');
  timeInput.type = 'time';
  timeInput.step = '300';
  timeLabel.appendChild(timeInput);
  fields.append(titleLabel, timeLabel);

  const syncRow = () => {
    const item = scheduleDraft[index];
    select.value = item.kind;
    const isWorkout = item.kind === 'workout';
    titleInput.disabled = !isWorkout;
    timeInput.disabled = !isWorkout;
    titleLabel.classList.toggle('disabled', !isWorkout);
    timeLabel.classList.toggle('disabled', !isWorkout);
    titleInput.value = isWorkout ? (item.title === 'Отдых' ? '' : item.title) : 'Отдых';
    timeInput.value = normalizeSportTime(item.time, DEFAULT_WORKOUT_TIME);
  };

  select.addEventListener('change', () => {
    const item = scheduleDraft[index];
    item.kind = select.value === 'workout' ? 'workout' : 'rest';
    if (item.kind === 'workout' && (!item.title || item.title === 'Отдых')) item.title = '';
    scheduleEditorDirty = true;
    syncRow();
  });
  titleInput.addEventListener('input', () => {
    scheduleDraft[index].title = titleInput.value;
    scheduleEditorDirty = true;
  });
  timeInput.addEventListener('input', () => {
    if (timeInput.value) scheduleDraft[index].time = timeInput.value;
    scheduleEditorDirty = true;
  });

  row.append(head, fields);
  syncRow();
  return row;
}
function saveScheduleFromEditor() {
  if (!Array.isArray(scheduleDraft)) return;
  const next = [];
  for (let index = 0; index < 7; index += 1) {
    const item = scheduleDraft[index] || SPORT_DEFAULT_SCHEDULE[index];
    const time = normalizeSportTime(item.time, DEFAULT_WORKOUT_TIME);
    if (item.kind === 'workout') {
      next.push({ kind: 'workout', title: firstText(item.title, 'Тренировка').slice(0, 80), time });
    } else {
      next.push({ kind: 'rest', title: 'Отдых', time });
    }
  }
  if (JSON.stringify(next) === JSON.stringify(sport.schedule)) {
    scheduleEditorDirty = false;
    renderScheduleEditor(true);
    toast('Расписание не изменилось', 'info', 2000);
    return;
  }
  const today = localDateStamp();
  const todayIndex = weekdayIndexFor(today);
  const beforeToday = scheduleForDate(today)[todayIndex];
  const afterToday = next[todayIndex];
  let history = sport.scheduleHistory.filter(entry => entry.from < today);
  if (!history.length) {
    history = [{ from: SPORT_HISTORY_BASELINE, schedule: cloneSchedule(scheduleForDate(today)) }];
  }
  history.push({ from: today, schedule: cloneSchedule(next) });
  sport.scheduleHistory = history;
  sport.schedule = next;
  const planChanged = beforeToday.kind !== afterToday.kind
    || (afterToday.kind === 'workout' && beforeToday.title !== afterToday.title);
  const todayDay = sport.days[today];
  if (planChanged && todayDay) {
    todayDay.done = false;
    todayDay.updatedAt = Date.now();
  }
  if (afterToday.kind === 'workout') noteSportDayTouched(today);
  saveSport();
  scheduleEditorDirty = false;
  renderSport();
  toast('Расписание сохранено и действует с сегодняшнего дня', 'success', 3200);
}

/* ===== Спорт: перенос тренировки ===== */
function openSportMoveDialog(sourceDate) {
  const dialog = $('#sportMoveDialog');
  if (!dialog || !isValidDateKey(sourceDate)) return;
  const base = baseWorkoutFor(sourceDate);
  if (!base) {
    toast('В этот день нет тренировки по расписанию', 'info', 2600);
    return;
  }
  const day = sport.days[sourceDate] || null;
  if (day && day.movedOut) {
    toast('Эта тренировка уже перенесена', 'info', 2600);
    return;
  }
  if (day && day.done) {
    toast('Сначала снимите отметку выполнения', 'info', 2600);
    return;
  }
  const today = localDateStamp();
  sportMoveContext = { sourceDate };
  const info = $('#sportMoveInfo');
  if (info) {
    info.textContent = `Тренировка «${base.title}» (${formatSportDate(sourceDate)}, ${base.time}). Выберите день: сегодня или позже. Если в выбранном дне уже есть тренировка, перенесённая добавится второй.`;
  }
  const input = $('#sportMoveDate');
  if (input) {
    input.min = today;
    const nextDay = shiftDateKey(sourceDate, 1);
    input.value = nextDay >= today ? nextDay : today;
  }
  const error = $('#sportMoveError');
  if (error) error.textContent = '';
  if (dialog.open) dialog.close();
  dialog.showModal();
}
function closeSportMoveDialog() {
  sportMoveContext = null;
  const dialog = $('#sportMoveDialog');
  if (dialog && dialog.open) dialog.close();
}
function confirmSportMove() {
  if (!sportMoveContext) return;
  const sourceDate = sportMoveContext.sourceDate;
  const input = $('#sportMoveDate');
  const targetDate = input ? input.value : '';
  const error = $('#sportMoveError');
  const today = localDateStamp();
  if (!isValidDateKey(targetDate)) {
    if (error) error.textContent = 'Выберите дату';
    return;
  }
  if (targetDate === sourceDate) {
    if (error) error.textContent = 'Выберите другой день';
    return;
  }
  if (targetDate < today) {
    if (error) error.textContent = 'Можно перенести только на сегодня или будущую дату';
    return;
  }
  const result = moveWorkout(sourceDate, targetDate);
  if (!result.ok) {
    if (error) error.textContent = result.error || 'Не удалось перенести тренировку';
    return;
  }
  closeSportMoveDialog();
  toast(`Тренировка перенесена на ${formatSportDate(targetDate)}`, 'success', 3200);
}

/* ===== Спорт: напоминания .ics ===== */
function icsEscape(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}
function icsFold(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return [line];
  const out = [];
  let current = '';
  let currentBytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (currentBytes + size > 75 && current) {
      out.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + size;
    } else {
      current += ch;
      currentBytes += size;
    }
  }
  if (current) out.push(current);
  return out;
}
function icsUtcStamp(date) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}
function icsLocalStamp(date) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
function parseSportTimeOnDate(dateKey, time) {
  const [hours, minutes] = normalizeSportTime(time, DEFAULT_WORKOUT_TIME).split(':').map(Number);
  const date = dateKeyToLocalDate(dateKey);
  date.setHours(hours, minutes, 0, 0);
  return date;
}
function nextDateKeyForWeekday(weekdayIndex) {
  const today = localDateStamp();
  const delta = (weekdayIndex - weekdayIndexFor(today) + 7) % 7;
  return shiftDateKey(today, delta);
}
function buildWorkoutIcs() {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vocab Cards//Sport Schedule//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Тренировки'
  ];
  const stamp = icsUtcStamp(new Date());
  const schedule = sport.schedule || defaultSportSchedule();
  let count = 0;
  for (let index = 0; index < 7; index += 1) {
    const item = schedule[index];
    if (!item || item.kind !== 'workout') continue;
    const time = normalizeSportTime(item.time, DEFAULT_WORKOUT_TIME);
    const title = firstText(item.title, 'Тренировка');
    const start = parseSportTimeOnDate(nextDateKeyForWeekday(index), time);
    const end = new Date(start.getTime() + 45 * MINUTE);
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:workout-${index}@vocab-cards.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART:${icsLocalStamp(start)}`);
    lines.push(`DTEND:${icsLocalStamp(end)}`);
    lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${ICS_WEEKDAYS[index]}`);
    lines.push(`SUMMARY:${icsEscape(`Тренировка: ${title}`)}`);
    lines.push(`DESCRIPTION:${icsEscape(`Плановая тренировка (${SPORT_WEEKDAYS_SHORT[index]}, ${time}).`)}`);
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${icsEscape(`Скоро тренировка: ${title}`)}`);
    lines.push('TRIGGER:-PT10M');
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
    count += 1;
  }
  lines.push('END:VCALENDAR');
  return { count, text: lines.flatMap(icsFold).join('\r\n') + '\r\n' };
}
function buildPlankIcs() {
  const time = normalizeSportTime(sport.plankTime, DEFAULT_PLANK_TIME);
  const start = parseSportTimeOnDate(localDateStamp(), time);
  const end = new Date(start.getTime() + 2 * MINUTE);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vocab Cards//Sport Habits//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Планка',
    'BEGIN:VEVENT',
    'UID:plank-daily@vocab-cards.local',
    `DTSTAMP:${icsUtcStamp(new Date())}`,
    `DTSTART:${icsLocalStamp(start)}`,
    `DTEND:${icsLocalStamp(end)}`,
    'RRULE:FREQ=DAILY',
    'SUMMARY:Утренняя планка 60 секунд',
    `DESCRIPTION:${icsEscape(`Ежедневная планка 60 секунд. Напоминание на ${time}.`)}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Пора делать планку — 60 секунд',
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  return lines.flatMap(icsFold).join('\r\n') + '\r\n';
}
function exportWorkoutIcs() {
  const built = buildWorkoutIcs();
  if (!built.count) {
    toast('В расписании нет тренировочных дней', 'info', 3000);
    return;
  }
  downloadBlob(new Blob([built.text], { type: 'text/calendar;charset=utf-8' }), `workouts-${localDateStamp()}.ics`);
  toast('Файл .ics тренировок сохранён', 'success', 3000);
}
function exportPlankIcs() {
  downloadBlob(new Blob([buildPlankIcs()], { type: 'text/calendar;charset=utf-8' }), `plank-${localDateStamp()}.ics`);
  toast('Файл .ics планки сохранён', 'success', 3000);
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

function backupSettingsSnapshot() {
  return {
    theme: meta.theme,
    autoSpeak: meta.autoSpeak === true,
    trainingMode: meta.trainingMode === 'listening' ? 'listening' : 'normal'
  };
}

function backupHealthSettingsSnapshot() {
  return {
    weightCheckpointMode: health.settings.weightCheckpointMode,
    checkpointDayOfWeek: health.settings.checkpointDayOfWeek,
    targetWeight: health.settings.targetWeight
  };
}
function backupSportSnapshot() {
  const snapshot = cloneSportData(sport);
  delete snapshot.plankTime;
  return snapshot;
}
function buildBackupPayload(options = {}) {
  const vocabulary = {
    learnedCriterion: {
      minIntervalDays: LEARNED_MIN_INTERVAL,
      minRepetition: LEARNED_MIN_REPETITION
    },
    cards: cards.map(card => ({ ...card })),
    activityLog: activityList()
  };
  if (Array.isArray(options.audioManifest)) vocabulary.audio = options.audioManifest;
  return {
    app: BACKUP_APP,
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    count: cards.length,
    settings: {
      vocabulary: backupSettingsSnapshot(),
      sport: {
        reminders: {
          plankTime: normalizeSportTime(sport.plankTime, DEFAULT_PLANK_TIME)
        }
      },
      health: backupHealthSettingsSnapshot()
    },
    data: {
      vocabulary,
      sport: backupSportSnapshot(),
      health: {
        weightLogs: health.weightLogs.map(log => JSON.parse(JSON.stringify(log)))
      }
    }
  };
}

function audioExtensionForMime(mime) {
  const value = String(mime || '').toLowerCase();
  if (value.includes('webm')) return 'webm';
  if (value.includes('mp4') || value.includes('m4a')) return 'm4a';
  if (value.includes('ogg')) return 'ogg';
  if (value.includes('mpeg') || value.includes('mp3')) return 'mp3';
  if (value.includes('wav')) return 'wav';
  if (value.includes('aac')) return 'aac';
  return 'bin';
}

async function saveExportBlob(blob, filename, mime, shareTitle, shareText) {
  let file = null;
  try {
    file = new File([blob], filename, { type: mime });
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
      await navigator.share({ files: [file], title: shareTitle, text: shareText });
      return 'shared';
    } catch (error) {
      if (error && error.name === 'AbortError') return 'cancelled';
      // Если системное меню недоступно — скачиваем файл обычным способом.
    }
  }

  downloadBlob(blob, filename);
  return 'downloaded';
}

async function exportBackup() {
  const hasSport = sport && sport.days && Object.keys(sport.days).length > 0;
  const hasHealth = health.weightLogs.length > 0 || health.settings.targetWeight !== null;
  if (!cards.length && !hasSport && !hasHealth) {
    toast('Пока нечего сохранять — добавьте слова, отметьте тренировки или запишите вес', 'info', 4000);
    return;
  }

  const filename = `poglyad-backup-${localDateStamp()}.json`;
  const payload = buildBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const shareParts = [`Карточки: ${wordCount(cards.length)}`];
  if (hasSport) shareParts.push('спорт и привычки');
  if (hasHealth) shareParts.push('дневник веса');
  const result = await saveExportBlob(blob, filename, 'application/json', 'Резервная копия Poglyad', shareParts.join(', '));
  if (result === 'cancelled') return;
  markBackupDone();
  if (result === 'shared') toast('Резервная копия сохранена', 'success');
  else toast(`Файл ${filename} сохранён`, 'success', 4000);
}

async function exportFullBackup() {
  const zip = window.VocabZip;
  if (!zip || typeof zip.createZip !== 'function') {
    toast('Модуль ZIP не загружен — обновите страницу', 'error', 4000);
    return;
  }
  try {
    const records = (await getAllAudioRecords())
      .filter(record => record && record.cardId !== undefined && record.blob)
      .sort((a, b) => String(a.cardId).localeCompare(String(b.cardId)));
    const entries = [];
    const manifest = [];
    records.forEach((record, index) => {
      const mime = record.mime || record.blob.type || 'audio/webm';
      const file = `audio/${index + 1}.${audioExtensionForMime(mime)}`;
      manifest.push({
        cardId: String(record.cardId),
        file,
        mime,
        size: record.blob.size || asNumber(record.size),
        duration: asNumber(record.duration),
        startMs: Math.round(asNumber(record.startMs)),
        endMs: Math.round(asNumber(record.endMs)),
        source: record.source === 'record' ? 'record' : 'file',
        fileName: record.fileName || '',
        updatedAt: asNumber(record.updatedAt)
      });
      entries.push({ name: file, data: record.blob });
    });
    const payload = buildBackupPayload({ audioManifest: manifest });
    entries.unshift({
      name: 'backup.json',
      data: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    });
    const zipBlob = await zip.createZip(entries);
    const filename = `poglyad-full-backup-${localDateStamp()}.zip`;
    const shareText = `Poglyad — слова, спорт, вес и аудио: ${wordCount(cards.length)}, аудиофайлов: ${manifest.length}`;
    const result = await saveExportBlob(zipBlob, filename, 'application/zip', 'Полная резервная копия Poglyad', shareText);
    if (result === 'cancelled') return;
    markBackupDone();
    toast(`Полная копия сохранена: ${manifest.length} ${plural(manifest.length, 'аудиофайл', 'аудиофайла', 'аудиофайлов')}`, 'success', 4000);
  } catch (error) {
    console.warn('Не удалось создать полную копию:', error);
    const message = error && error.message ? error.message : 'неизвестная ошибка';
    toast(`Не удалось создать архив: ${message}`, 'error', 4500);
  }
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

function normalizeImportedSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const theme = ['auto', 'light', 'dark'].includes(raw.theme) ? raw.theme : 'auto';
  return {
    theme,
    autoSpeak: raw.autoSpeak === true,
    trainingMode: raw.trainingMode === 'listening' ? 'listening' : 'normal'
  };
}

function asPlainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}
function backupAudioManifest(parsed) {
  const obj = asPlainObject(parsed);
  if (!obj) return null;
  const data = asPlainObject(obj.data);
  const vocabulary = data ? asPlainObject(data.vocabulary) : null;
  if (vocabulary && Array.isArray(vocabulary.audio)) return vocabulary.audio;
  if (Array.isArray(obj.audio)) return obj.audio;
  return null;
}
function extractBackupEnvelope(parsed) {
  if (Array.isArray(parsed)) {
    return {
      valid: true,
      v2: false,
      rawCards: parsed,
      activityLog: [],
      settingsVocabulary: null,
      sportRaw: null,
      hasSportDomain: false,
      healthRaw: null,
      healthSettings: null,
      hasHealthDomain: false,
      audioManifest: null
    };
  }
  const obj = asPlainObject(parsed);
  if (!obj) return { valid: false };
  const v2 = obj.app === BACKUP_APP || obj.app === 'vocab-sport-pwa' || asNumber(obj.schemaVersion) >= 2;
  if (v2) {
    const data = asPlainObject(obj.data);
    const vocabulary = data ? asPlainObject(data.vocabulary) : null;
    const settings = asPlainObject(obj.settings);
    const vocabularySettings = settings ? asPlainObject(settings.vocabulary) : null;
    const sportSettings = settings ? asPlainObject(settings.sport) : null;
    const reminders = sportSettings ? asPlainObject(sportSettings.reminders) : null;
    const healthSettings = settings ? asPlainObject(settings.health) : null;
    const rawCards = vocabulary && Array.isArray(vocabulary.cards) ? vocabulary.cards : null;
    const sportRaw = data ? asPlainObject(data.sport) : null;
    const healthRaw = data ? asPlainObject(data.health) : null;
    if (!rawCards && !sportRaw && !healthRaw) return { valid: false };
    const activityLog = vocabulary && Array.isArray(vocabulary.activityLog)
      ? vocabulary.activityLog
      : (data && Array.isArray(data.activityLog) ? data.activityLog : []);
    return {
      valid: true,
      v2: true,
      rawCards: rawCards || [],
      activityLog,
      settingsVocabulary: vocabularySettings,
      sportRaw: sportRaw
        ? {
          ...sportRaw,
          plankTime: normalizeSportTime(
            reminders ? reminders.plankTime : '',
            normalizeSportTime(sportRaw.plankTime, DEFAULT_PLANK_TIME)
          )
        }
        : null,
      hasSportDomain: !!sportRaw,
      healthRaw,
      healthSettings,
      hasHealthDomain: !!healthRaw,
      audioManifest: backupAudioManifest(obj)
    };
  }
  const rawCards = Array.isArray(obj.cards) ? obj.cards : null;
  const sportRaw = asPlainObject(obj.sport);
  if (!rawCards && !sportRaw) return { valid: false };
  return {
    valid: true,
    v2: false,
    rawCards: rawCards || [],
    activityLog: Array.isArray(obj.activity) ? obj.activity : (Array.isArray(obj.activityLog) ? obj.activityLog : []),
    settingsVocabulary: asPlainObject(obj.settings),
    sportRaw: sportRaw ? { ...sportRaw, plankTime: normalizeSportTime(sportRaw.plankTime, DEFAULT_PLANK_TIME) } : null,
    hasSportDomain: !!sportRaw,
    healthRaw: null,
    healthSettings: null,
    hasHealthDomain: false,
    audioManifest: backupAudioManifest(obj)
  };
}
function preparePendingImport(parsed, rawCards, fileName, audioRecords, hasAudioManifest) {
  const envelope = extractBackupEnvelope(parsed);
  if (!envelope.valid) throw new Error('bad-format');
  const sourceCards = Array.isArray(rawCards) ? rawCards : envelope.rawCards;
  const imported = normalizeCards(sourceCards || []);
  const rawActivity = envelope.activityLog;
  const importedActivity = normalizeActivityList(rawActivity);
  const missingLearnedDates = rawActivity
    .filter(item => item && typeof item === 'object' && !hasLearnedCount(item))
    .map(item => String(item.date || ''))
    .filter(isValidDateKey);
  const importedSport = envelope.hasSportDomain ? normalizeSportData(envelope.sportRaw, null) : null;
  let importedHealth = null;
  if (envelope.hasHealthDomain) {
    const healthRaw = envelope.healthRaw || {};
    importedHealth = normalizeHealthData({
      settings: envelope.healthSettings || (healthRaw ? healthRaw.settings : null) || {},
      weightLogs: Array.isArray(healthRaw.weightLogs) ? healthRaw.weightLogs : [],
      updatedAt: asNumber(healthRaw.updatedAt)
    });
  }
  if (!imported.length && !importedActivity.length && !importedSport && !importedHealth) throw new Error('empty');
  return {
    cards: imported,
    total: (sourceCards || []).length,
    fileName,
    activity: importedActivity,
    missingLearnedDates,
    sport: importedSport,
    health: importedHealth,
    hasHealthDomain: envelope.hasHealthDomain,
    hasActivityDomain: envelope.v2 || rawActivity.length > 0,
    backupVersion: envelope.v2 ? 2 : 0,
    settings: normalizeImportedSettings(envelope.settingsVocabulary),
    audioRecords: Array.isArray(audioRecords) ? audioRecords : [],
    hasAudioManifest: hasAudioManifest === true
  };
}

function showImportDialog(data) {
  pendingImport = data;
  const parts = [`распознано ${cardCount(data.cards.length)} из ${data.total}`];
  if (data.activity.length) parts.push(`дней активности: ${data.activity.length}`);
  if (data.sport) parts.push(`дней спорта: ${Object.keys(data.sport.days).length}`);
  if (data.hasHealthDomain && data.health) parts.push(`записей веса: ${data.health.weightLogs.length}`);
  if (data.hasAudioManifest) parts.push(`аудиофайлов: ${data.audioRecords.length}`);
  $('#importSummary').textContent = `Файл «${data.fileName}»: ${parts.join(', ')}.`;
  const hasLocal = cards.length > 0
    || health.weightLogs.length > 0
    || health.settings.targetWeight !== null
    || !!(sport && sport.days && Object.keys(sport.days).length);
  $('#importWarning').textContent = hasLocal
    ? `В текущей базе ${cardCount(cards.length)}. «Объединить» сохранит текущие настройки, расписание и напоминания, а совпадения обновит по более свежим данным; записи веса объединятся по датам. «Перезаписать» заменит базу данными из файла.`
    : 'Текущая база пуста. «Объединить» и «Перезаписать» дадут почти одинаковый результат.';
  const dialog = $('#importDialog');
  stopPlayback();
  if (dialog.open) dialog.close();
  dialog.showModal();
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
    const data = preparePendingImport(parsed, null, file.name, [], false);
    showImportDialog(data);
  } catch (error) {
    toast('Не удалось прочитать файл. Нужен JSON, созданный этим приложением.', 'error', 5000);
  }
}

function buildAudioRecordsFromZip(parsed, files, manifestOverride) {
  const manifest = Array.isArray(manifestOverride) ? manifestOverride : (backupAudioManifest(parsed) || []);
  const records = [];
  for (const entry of manifest) {
    if (!entry || typeof entry !== 'object') continue;
    const cardId = entry.cardId === undefined || entry.cardId === null ? '' : String(entry.cardId);
    const file = String(entry.file || '');
    if (!cardId || !file) continue;
    const bytes = files.get(file);
    if (!bytes || !bytes.length) continue;
    if (bytes.length > AUDIO_MAX_BYTES) continue;
    const duration = asNumber(entry.duration);
    if (!(duration > 0.05) || duration > AUDIO_MAX_SECONDS + 1) continue;
    const mime = typeof entry.mime === 'string' && /^audio\//i.test(entry.mime) ? entry.mime : 'audio/webm';
    let startMs = clamp(Math.round(asNumber(entry.startMs)), 0, Math.max(0, Math.round(duration * 1000) - 100));
    let endMs = clamp(Math.round(asNumber(entry.endMs)) || Math.round(duration * 1000), startMs + 100, Math.round(duration * 1000));
    if (endMs <= startMs) { startMs = 0; endMs = Math.round(duration * 1000); }
    records.push({
      cardId,
      blob: new Blob([bytes], { type: mime }),
      mime,
      duration,
      startMs,
      endMs,
      source: entry.source === 'record' ? 'record' : 'file',
      fileName: typeof entry.fileName === 'string' ? entry.fileName.slice(0, 200) : '',
      updatedAt: asNumber(entry.updatedAt) || Date.now()
    });
  }
  return records;
}

async function handleImportZipFile(file) {
  if (!file) return;
  const zip = window.VocabZip;
  if (!zip || typeof zip.readZip !== 'function') {
    toast('Модуль ZIP не загружен — обновите страницу', 'error', 4000);
    return;
  }
  if (file.size > 100 * 1024 * 1024) {
    toast('Архив слишком большой (максимум 100 МБ)', 'error', 4000);
    return;
  }

  try {
    const files = await zip.readZip(file, { maxTotalBytes: 100 * 1024 * 1024 });
    const backupBytes = files.get('backup.json');
    if (!backupBytes) throw new Error('bad-format');
    const parsed = JSON.parse(new TextDecoder('utf-8').decode(backupBytes));
    const manifest = backupAudioManifest(parsed);
    const hasAudioManifest = Array.isArray(manifest);
    const audioRecords = hasAudioManifest ? buildAudioRecordsFromZip(parsed, files, manifest) : [];
    const data = preparePendingImport(parsed, null, file.name, audioRecords, hasAudioManifest);
    showImportDialog(data);
  } catch (error) {
    console.warn('Не удалось прочитать ZIP-архив:', error);
    toast('Не удалось прочитать архив. Нужен полный ZIP-бэкап, созданный этим приложением.', 'error', 5000);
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
  if (data.sport) {
    mergeSportData(data.sport);
    saveSport();
  }
  if (data.health) {
    mergeHealthData(data.health);
  }
  if (data.audioRecords.length) {
    importAudioRecordsWithMerge(data.audioRecords).catch(error => {
      console.warn('Не удалось импортировать аудио:', error);
      toast('Часть аудио не удалось сохранить на устройстве', 'error', 4000);
    });
  }
  afterBulkChange();
  const parts = [`добавлено ${result.added}`, `обновлено ${result.updated}`];
  if (data.activity.length) parts.push(`дней активности: ${data.activity.length}`);
  if (data.sport) parts.push(`дней спорта: ${Object.keys(data.sport.days).length}`);
  if (data.health) parts.push(`записей веса: ${data.health.weightLogs.length}`);
  if (data.audioRecords.length) parts.push(`аудио: ${data.audioRecords.length}`);
  toast(`Импорт: ${parts.join(', ')}`, 'success', 4000);
}

async function importAudioRecordsWithMerge(incoming) {
  const validIds = new Set(cards.map(card => String(card.id)));
  const existing = new Map((await getAllAudioRecords()).map(record => [String(record.cardId), record]));
  let changed = false;
  let failed = false;
  for (const record of incoming) {
    if (!validIds.has(String(record.cardId))) continue;
    const currentRecord = existing.get(String(record.cardId));
    if (currentRecord && asNumber(record.updatedAt) <= asNumber(currentRecord.updatedAt)) continue;
    try {
      await putAudioRecord(record);
      changed = true;
    } catch (error) {
      console.warn('Не удалось сохранить аудио карточки:', error);
      failed = true;
    }
  }
  if (changed) {
    if (current && hasCustomAudio(current)) preloadAudioForCard(current);
    updateTrainingModeUI();
    if (!$('#view-cards').hidden) renderList();
  }
  if (failed) toast('Часть аудио не поместилась в хранилище устройства', 'error', 4500);
}

async function applyAudioReplacement(records) {
  const validIds = new Set(cards.map(card => String(card.id)));
  try {
    await replaceAudioRecords(records.filter(record => validIds.has(String(record.cardId))));
    return true;
  } catch (error) {
    console.warn('Не удалось заменить аудио:', error);
    toast('Не удалось обновить аудио на устройстве', 'error', 4000);
    return false;
  }
}

function replaceImport() {
  if (!pendingImport) return;
  const data = pendingImport;
  pendingImport = null;
  $('#importDialog').close();
  const sportNote = data.sport ? ' Расписание, спорт и привычки тоже будут заменены.' : '';
  const healthNote = data.hasHealthDomain ? ' Дневник веса тоже будет заменён.' : '';
  const audioNote = data.hasAudioManifest ? ' Аудиофайлы будут заменены данными из архива.' : ' Аудио карточек для оставшихся слов сохранится.';
  openConfirm(
    'Перезаписать базу?',
    `Текущие карточки (${cardCount(cards.length)}) будут заменены данными из файла (${cardCount(data.cards.length)}).${sportNote}${healthNote}${audioNote} Рекомендуем сначала сохранить копию.`,
    'Перезаписать',
    async () => {
      cards = data.cards.map(card => ({ ...card }));
      saveCards();
      if (data.activity.length || data.hasActivityDomain) {
        replaceActivityRecords(data.activity);
        backfillLearnedCounts(new Set(data.missingLearnedDates || []));
        persistActivityRecords(activityList(), { replace: true });
      }
      // Аудио заменяем до применения настроек, чтобы новый режим «Аудирование»
      // и автоозвучивание учитывали аудио из архива, даже если раньше аудио не было.
      let audioRecords = data.audioRecords;
      if (!data.hasAudioManifest) {
        try { audioRecords = await getAllAudioRecords(); } catch { audioRecords = []; }
      }
      await applyAudioReplacement(audioRecords);
      if (data.settings) {
        meta.theme = data.settings.theme;
        const audioReady = canUseAnyAudio();
        meta.autoSpeak = data.settings.autoSpeak === true && audioReady;
        meta.trainingMode = (data.settings.trainingMode === 'listening' && audioReady) ? 'listening' : 'normal';
        saveMeta();
      }
      if (data.sport) {
        sport = normalizeSportData(data.sport, null);
        saveSport();
        scheduleEditorBuilt = false;
        scheduleEditorDirty = false;
      }
      if (data.hasHealthDomain) {
        applyHealthReplacement(data.health);
      }
      afterBulkChange();
      const replacedParts = [cardCount(cards.length)];
      if (data.hasHealthDomain) replacedParts.push(`записей веса: ${health.weightLogs.length}`);
      toast(`База заменена: ${replacedParts.join(', ')}`, 'success', 3500);
    },
    true
  );
}

function afterBulkChange() {
  current = null;
  queue = [];
  sessionRated = 0;
  scheduleEditorBuilt = false;
  scheduleEditorDirty = false;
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
    if (current) playCardAudio(current);
  });
  $('#speakBackBtn')?.addEventListener('click', event => {
    event.stopPropagation();
    if (current) playCardAudio(current);
  });
  $('#listenFront')?.addEventListener('click', event => event.stopPropagation());
  $('#listenPlayBtn')?.addEventListener('click', event => {
    event.stopPropagation();
    if (!current) return;
    autoSpokenForCard = true;
    playCardAudio(current);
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

  const unlockOptions = { capture: true, passive: true };
  document.addEventListener('pointerdown', handlePlaybackUnlock, unlockOptions);
  document.addEventListener('touchstart', handlePlaybackUnlock, unlockOptions);
  document.addEventListener('keydown', handlePlaybackUnlock, unlockOptions);
  document.addEventListener('click', handlePlaybackUnlock, unlockOptions);
  if (speechSupported) {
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

  $('#exportZipBtn')?.addEventListener('click', exportFullBackup);
  $('#importZipBtn')?.addEventListener('click', () => $('#importZipInput')?.click());
  $('#importZipInput')?.addEventListener('change', async event => {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) await handleImportZipFile(file);
  });

  /* Аудио в форме карточки */
  $('#audioRecordBtn')?.addEventListener('click', () => { startAudioRecording(); });
  $('#audioStopBtn')?.addEventListener('click', () => { stopAudioRecording(); });
  $('#audioPreviewBtn')?.addEventListener('click', () => { previewAudioDraft(); });
  $('#audioDeleteBtn')?.addEventListener('click', () => { deleteAudioDraft(); });
  $('#audioFileInput')?.addEventListener('change', async event => {
    const input = event.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (file) await handleAudioFileSelected(file);
  });
  $('#audioTrimStart')?.addEventListener('change', updateAudioTrimFromInputs);
  $('#audioTrimEnd')?.addEventListener('change', updateAudioTrimFromInputs);
  $('#wordDialog')?.addEventListener('close', () => {
    const dialog = $('#wordDialog');
    if (dialog && dialog.open) return;
    cleanupAudioDialog();
    editingId = null;
    newCardId = null;
  });

  /* Вес и замеры */
  $('#weightPeriods')?.addEventListener('click', event => {
    const button = event.target instanceof Element ? event.target.closest('[data-weight-period]') : null;
    if (!button) return;
    const period = button.dataset.weightPeriod;
    if (!Object.prototype.hasOwnProperty.call(WEIGHT_PERIOD_LABELS, period) || weightPeriod === period) return;
    weightPeriod = period;
    renderWeight();
  });
  $('#weightChart')?.addEventListener('click', event => {
    const point = event.target instanceof Element ? event.target.closest('[data-weight-point]') : null;
    if (!point) return;
    selectWeightPoint(point.getAttribute('data-weight-point'));
  });
  $('#weightChart')?.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const point = event.target instanceof Element ? event.target.closest('[data-weight-point]') : null;
    if (!point) return;
    event.preventDefault();
    selectWeightPoint(point.getAttribute('data-weight-point'));
  });
  $('#weightForm')?.addEventListener('submit', event => {
    event.preventDefault();
    saveWeightFromForm();
  });
  $('#weightForm')?.addEventListener('input', event => {
    const error = $('#weightFormError');
    if (error) error.textContent = '';
    if (event.target && event.target.id === 'weightDateInput') updateWeightFormHint();
  });
  $('#weightDateInput')?.addEventListener('change', updateWeightFormHint);
  $('#weightCancelEdit')?.addEventListener('click', () => {
    resetWeightForm();
    renderWeight();
  });
  $('#weightShowAll')?.addEventListener('click', () => {
    weightShowAll = !weightShowAll;
    renderWeightList();
  });
  $$('#weightMode [data-weight-mode]').forEach(button => {
    button.addEventListener('click', () => setWeightCheckpointMode(button.dataset.weightMode));
  });
  $('#weightWeekday')?.addEventListener('change', event => {
    setWeightCheckpointDay(event.target.value);
  });
  $('#weightTargetInput')?.addEventListener('change', applyWeightTargetFromInput);
  $('#weightTargetInput')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyWeightTargetFromInput();
    }
  });
  window.addEventListener('resize', () => {
    if (weightResizeTimer) clearTimeout(weightResizeTimer);
    weightResizeTimer = setTimeout(() => {
      weightResizeTimer = null;
      const sportHost = $('#moreSport');
      if (sportHost && !sportHost.hidden) renderWeightChart();
    }, 120);
  });

  /* Спорт и привычки */
  $$('#moreTabs [data-more-tab]').forEach(button => {
    button.addEventListener('click', () => setMoreTab(button.dataset.moreTab));
  });
  $('#sportTodayNote')?.addEventListener('input', event => setSportNote(localDateStamp(), event.target.value));
  $('#sportTodayStretch')?.addEventListener('change', event => setSportHabit(localDateStamp(), 'stretch', event.target.checked));
  $('#sportTodayPlank')?.addEventListener('change', event => setSportHabit(localDateStamp(), 'plank', event.target.checked));
  $('#plankTimerToggle')?.addEventListener('click', togglePlankTimer);
  $('#plankTimerReset')?.addEventListener('click', resetPlankTimer);
  $('#sportCalPrev')?.addEventListener('click', () => shiftSportMonth(-1));
  $('#sportCalNext')?.addEventListener('click', () => shiftSportMonth(1));
  $('#sportCalGrid')?.addEventListener('click', event => {
    const cell = event.target instanceof Element ? event.target.closest('[data-sport-date]') : null;
    if (!cell) return;
    selectSportDate(cell.dataset.sportDate);
  });
  $('#sportScheduleSave')?.addEventListener('click', saveScheduleFromEditor);
  $('#plankReminderTime')?.addEventListener('change', event => {
    const value = normalizeSportTime(event.target.value, '');
    if (!value) {
      event.target.value = sport.plankTime || DEFAULT_PLANK_TIME;
      return;
    }
    sport.plankTime = value;
    saveSport();
    event.target.value = value;
    toast(`Время напоминания о планке: ${value}`, 'success', 2400);
  });
  $('#exportWorkoutIcsBtn')?.addEventListener('click', exportWorkoutIcs);
  $('#exportPlankIcsBtn')?.addEventListener('click', exportPlankIcs);
  $('#sportMoveConfirm')?.addEventListener('click', confirmSportMove);
  $('#sportMoveCancel')?.addEventListener('click', closeSportMoveDialog);
  $('#sportMoveClose')?.addEventListener('click', closeSportMoveDialog);
  $('#sportMoveDate')?.addEventListener('change', () => {
    const error = $('#sportMoveError');
    if (error) error.textContent = '';
  });
  $('#sportMoveDialog')?.addEventListener('close', () => { sportMoveContext = null; });

  ['wordDialog', 'confirmDialog', 'importDialog', 'sportMoveDialog'].forEach(id => {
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
      stopPlayback();
      return;
    }
    const dayChanged = refreshDayState();
    if (plankTimerRunning) plankTimerTick();
    updateStats();
    renderSettings();
    updateBackupBanner();
    renderStreak();
    renderSport();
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
  await loadAudioIndex();
  loadData();
  loadSport();
  loadHealth();
  await loadActivity();
  bindEvents();
  applyTheme();
  updateStats();
  renderSettings();
  updateBackupBanner();
  renderStreak();
  renderSport();
  registerServiceWorker();

  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab === 'add') {
    showTab('study');
    window.setTimeout(() => openWordDialog(), 120);
  } else if (tab === 'cards') {
    showTab('cards');
  } else if (tab === 'settings' || tab === 'sport') {
    showTab('settings', { moreTab: tab === 'sport' ? 'sport' : 'words' });
  } else {
    showTab('study');
  }
}

init();
