'use strict';

/* Poglyad · Хранилище: нормализация, localStorage и IndexedDB */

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

/* ===== Аудио: IndexedDB ===== */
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
