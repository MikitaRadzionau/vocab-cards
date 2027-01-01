'use strict';

/* Poglyad · Модуль «Спорт»: тренировки, планка, вес и замеры */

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

/* ===== Вес и замеры ===== */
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
  const dot = document.getElementById('sportTabDot');
  if (dot) {
    dot.hidden = pending.count === 0;
    dot.title = hint;
  }
  const todayTab = $('.tabbar [data-tab="today"]');
  if (todayTab) {
    todayTab.setAttribute('aria-label', pending.count ? `Сегодня, есть задачи на сегодня: ${hint}` : 'Сегодня');
    todayTab.title = hint;
  }
  if (typeof PG.refreshBadges === 'function') PG.refreshBadges();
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

/* ===== Контракт модуля «Спорт» ===== */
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

function sportHubBadge() {
  const today = localDateStamp();
  const day = sport.days[today] || null;
  const workouts = effectiveWorkoutsFor(today);
  let workoutLabel;
  if (workouts.length) {
    if (day && day.done) {
      workoutLabel = 'Тренировка ✓';
    } else {
      const time = workouts[0].time ? ` ${workouts[0].time}` : '';
      workoutLabel = `Тренировка${time}`;
    }
  } else if (day && day.movedOut) {
    workoutLabel = 'Тренировка перенесена';
  } else {
    workoutLabel = 'Отдых';
  }
  const plankLabel = day && day.plank ? 'Планка ✓' : 'Планка —';
  return `${plankLabel} · ${workoutLabel}`;
}

PG.registerModule({
  id: 'sport',
  title: 'Спорт',
  icon: '◆',
  tabs: [
    { id: 'today', label: 'Сегодня', icon: '✓' },
    { id: 'schedule', label: 'Расписание', icon: '▦' },
    { id: 'stats', label: 'Статистика', icon: '≋' }
  ],
  hasSportData() {
    return !!(sport && sport.days && Object.keys(sport.days).length > 0);
  },
  hasHealthData() {
    return health.weightLogs.length > 0 || health.settings.targetWeight !== null;
  },
  hasData() {
    return this.hasSportData() || this.hasHealthData();
  },
  getBadge() {
    return sportHubBadge();
  },
  refresh() {
    renderSport();
  },
  getBackupData() {
    return {
      hasSportData: this.hasSportData(),
      hasHealthData: this.hasHealthData(),
      settings: {
        sport: {
          reminders: {
            plankTime: normalizeSportTime(sport.plankTime, DEFAULT_PLANK_TIME)
          }
        },
        health: backupHealthSettingsSnapshot()
      },
      data: {
        sport: backupSportSnapshot(),
        health: {
          weightLogs: health.weightLogs.map(log => JSON.parse(JSON.stringify(log)))
        }
      }
    };
  },
  applyBackup(data, mode = 'merge') {
    if (mode === 'replace') {
      if (data.sport) {
        sport = normalizeSportData(data.sport, null);
        saveSport();
        scheduleEditorBuilt = false;
        scheduleEditorDirty = false;
      }
      if (data.hasHealthDomain) {
        applyHealthReplacement(data.health);
      }
      return;
    }
    if (data.sport) {
      mergeSportData(data.sport);
      saveSport();
    }
    if (data.health) {
      mergeHealthData(data.health);
    }
  }
});
