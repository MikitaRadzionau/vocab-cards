'use strict';

/* Poglyad · Резервные копии: экспорт, импорт, ZIP и напоминания */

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

/* ===== Экспорт ===== */
function getExamsBackupData() {
  const examsModule = PG.getModule('exams');
  if (!examsModule || typeof examsModule.getBackupData !== 'function') {
    return { version: 1, activeDeckId: null, decks: [], progress: [], attempts: [] };
  }
  const data = examsModule.getBackupData();
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { version: 1, activeDeckId: null, decks: [], progress: [], attempts: [] };
  }
  return data;
}
function hasExamsModuleData() {
  const examsModule = PG.getModule('exams');
  return !!(examsModule && typeof examsModule.hasData === 'function' && examsModule.hasData());
}

function buildBackupPayload(options = {}) {
  const wordsModule = PG.getModule('words');
  const sportModule = PG.getModule('sport');
  const wordsBackup = wordsModule.getBackupData(options);
  const sportBackup = sportModule.getBackupData();
  return {
    app: BACKUP_APP,
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    count: wordsBackup.count,
    settings: {
      vocabulary: wordsBackup.settings,
      sport: sportBackup.settings.sport,
      health: sportBackup.settings.health
    },
    data: {
      vocabulary: wordsBackup.data,
      sport: sportBackup.data.sport,
      health: sportBackup.data.health,
      exams: getExamsBackupData()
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
  const wordsModule = PG.getModule('words');
  const sportModule = PG.getModule('sport');
  const hasSport = sportModule.hasSportData();
  const hasHealth = sportModule.hasHealthData();
  const hasExams = hasExamsModuleData();
  if (!wordsModule.hasData() && !hasSport && !hasHealth && !hasExams) {
    toast('Пока нечего сохранять — добавьте слова, отметьте тренировки, запишите вес или загрузите колоду экзаменов', 'info', 4000);
    return;
  }

  const filename = `poglyad-backup-${localDateStamp()}.json`;
  const payload = buildBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const shareParts = [`Карточки: ${wordCount(wordsModule.getCount())}`];
  if (hasSport) shareParts.push('спорт и привычки');
  if (hasHealth) shareParts.push('дневник веса');
  if (hasExams) shareParts.push('экзамены');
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
    const shareText = `Poglyad — слова, спорт, вес, экзамены и аудио: ${wordCount(PG.getModule('words').getCount())}, аудиофайлов: ${manifest.length}`;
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
      backupVersion: 0,
      rawCards: parsed,
      activityLog: [],
      settingsVocabulary: null,
      sportRaw: null,
      hasSportDomain: false,
      healthRaw: null,
      healthSettings: null,
      hasHealthDomain: false,
      examsRaw: null,
      hasExamsDomain: false,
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
    const examsRaw = data ? asPlainObject(data.exams) : null;
    if (!rawCards && !sportRaw && !healthRaw && !examsRaw) return { valid: false };
    const activityLog = vocabulary && Array.isArray(vocabulary.activityLog)
      ? vocabulary.activityLog
      : (data && Array.isArray(data.activityLog) ? data.activityLog : []);
    const backupVersion = obj.app === BACKUP_APP && asNumber(obj.schemaVersion) >= 3 ? 3 : 2;
    return {
      valid: true,
      v2: true,
      backupVersion,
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
      examsRaw,
      hasExamsDomain: !!examsRaw,
      hasCardsDomain: rawCards !== null,
      audioManifest: backupAudioManifest(obj)
    };
  }
  const rawCards = Array.isArray(obj.cards) ? obj.cards : null;
  const sportRaw = asPlainObject(obj.sport);
  if (!rawCards && !sportRaw) return { valid: false };
  return {
    valid: true,
    v2: false,
    backupVersion: 0,
    rawCards: rawCards || [],
    activityLog: Array.isArray(obj.activity) ? obj.activity : (Array.isArray(obj.activityLog) ? obj.activityLog : []),
    settingsVocabulary: asPlainObject(obj.settings),
    sportRaw: sportRaw ? { ...sportRaw, plankTime: normalizeSportTime(sportRaw.plankTime, DEFAULT_PLANK_TIME) } : null,
    hasSportDomain: !!sportRaw,
    healthRaw: null,
    healthSettings: null,
    hasHealthDomain: false,
    examsRaw: null,
    hasExamsDomain: false,
    hasCardsDomain: rawCards !== null,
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
  const importedExams = envelope.hasExamsDomain
    ? (typeof normalizeExamsBackup === 'function'
      ? normalizeExamsBackup(envelope.examsRaw)
      : { version: 1, activeDeckId: null, decks: [], progress: [], attempts: [] })
    : null;
  if (!imported.length && !importedActivity.length && !importedSport && !importedHealth && !importedExams) throw new Error('empty');
  return {
    cards: imported,
    total: (sourceCards || []).length,
    fileName,
    activity: importedActivity,
    missingLearnedDates,
    sport: importedSport,
    health: importedHealth,
    hasHealthDomain: envelope.hasHealthDomain,
    exams: importedExams,
    hasExamsDomain: envelope.hasExamsDomain,
    hasSportDomain: envelope.hasSportDomain,
    hasCardsDomain: envelope.hasCardsDomain !== false,
    hasActivityDomain: envelope.v2 || rawActivity.length > 0,
    backupVersion: envelope.backupVersion || (envelope.v2 ? 2 : 0),
    settings: normalizeImportedSettings(envelope.settingsVocabulary),
    audioRecords: Array.isArray(audioRecords) ? audioRecords : [],
    hasAudioManifest: hasAudioManifest === true
  };
}

function showImportDialog(data) {
  pendingImport = data;
  const parts = [];
  if (data.hasCardsDomain !== false) parts.push(`распознано ${cardCount(data.cards.length)} из ${data.total}`);
  if (data.activity.length) parts.push(`дней активности: ${data.activity.length}`);
  if (data.sport) parts.push(`дней спорта: ${Object.keys(data.sport.days).length}`);
  if (data.hasHealthDomain && data.health) parts.push(`записей веса: ${data.health.weightLogs.length}`);
  if (data.hasExamsDomain && data.exams) parts.push(`колод экзаменов: ${data.exams.decks.length}`);
  if (data.hasAudioManifest) parts.push(`аудиофайлов: ${data.audioRecords.length}`);
  if (!parts.length) parts.push(`распознано ${cardCount(data.cards.length)} из ${data.total}`);
  $('#importSummary').textContent = `Файл «${data.fileName}»: ${parts.join(', ')}.`;
  const wordsModule = PG.getModule('words');
  const sportModule = PG.getModule('sport');
  const localCards = wordsModule.getCount();
  const localExams = hasExamsModuleData();
  const hasLocal = wordsModule.hasData()
    || sportModule.hasSportData()
    || sportModule.hasHealthData()
    || localExams;
  const examsNote = localExams
    ? (data.hasExamsDomain
      ? ' Колоды экзаменов тоже будут заменены.'
      : ' Текущие колоды экзаменов сохранятся: в файле их нет.')
    : '';
  $('#importWarning').textContent = hasLocal
    ? `В текущей базе ${cardCount(localCards)}. «Объединить» сохранит текущие настройки, расписание и напоминания, а совпадения обновит по более свежим данным; записи веса объединятся по датам, колоды экзаменов и прогресс — по более свежим данным. «Перезаписать» заменит базу данными из файла.${examsNote}`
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

async function mergeImport() {
  if (!pendingImport) return;
  const data = pendingImport;
  pendingImport = null;
  $('#importDialog').close();

  const result = PG.getModule('words').applyBackup(data, 'merge');
  PG.getModule('sport').applyBackup(data, 'merge');
  const examsModule = PG.getModule('exams');
  let examsResult = null;
  if (examsModule && typeof examsModule.applyBackup === 'function') {
    try {
      examsResult = await examsModule.applyBackup(data, 'merge');
    } catch (error) {
      console.warn('Не удалось импортировать экзамены:', error);
    }
  }
  if (data.audioRecords.length) {
    importAudioRecordsWithMerge(data.audioRecords).catch(error => {
      console.warn('Не удалось импортировать аудио:', error);
      toast('Часть аудио не удалось сохранить на устройстве', 'error', 4000);
    });
  }
  PG.afterDataChange();
  const parts = [`добавлено ${result.added}`, `обновлено ${result.updated}`];
  if (data.activity.length) parts.push(`дней активности: ${data.activity.length}`);
  if (data.sport) parts.push(`дней спорта: ${Object.keys(data.sport.days).length}`);
  if (data.health) parts.push(`записей веса: ${data.health.weightLogs.length}`);
  if (examsResult && examsResult.applied
    && (examsResult.added || examsResult.updated || examsResult.attemptsAdded || examsResult.attemptsUpdated)) {
    parts.push(`колод экзаменов: +${examsResult.added || 0}, обновлено ${examsResult.updated || 0}, попыток +${examsResult.attemptsAdded || 0}`);
  }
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
  const examsNote = data.hasExamsDomain
    ? ' Колоды экзаменов, прогресс и попытки тоже будут заменены.'
    : (hasExamsModuleData() ? ' Текущие колоды экзаменов сохранятся: в файле их нет.' : '');
  const audioNote = data.hasAudioManifest ? ' Аудиофайлы будут заменены данными из архива.' : ' Аудио карточек для оставшихся слов сохранится.';
  openConfirm(
    'Перезаписать базу?',
    `Текущие карточки (${cardCount(PG.getModule('words').getCount())}) будут заменены данными из файла (${cardCount(data.cards.length)}).${sportNote}${healthNote}${examsNote}${audioNote} Рекомендуем сначала сохранить копию.`,
    'Перезаписать',
    async () => {
      const wordsModule = PG.getModule('words');
      const sportModule = PG.getModule('sport');
      wordsModule.applyBackup(data, 'replace');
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
      sportModule.applyBackup(data, 'replace');
      // В v2-бэкапах нет раздела экзаменов: при перезаписи из такого файла
      // текущие колоды, прогресс и попытки сохраняются. Очищаем/заменяем только
      // если в файле есть data.exams (v3).
      const examsModule = PG.getModule('exams');
      let examsResult = null;
      if (data.hasExamsDomain && examsModule && typeof examsModule.applyBackup === 'function') {
        try {
          examsResult = await examsModule.applyBackup(data, 'replace');
        } catch (error) {
          console.warn('Не удалось заменить экзамены:', error);
        }
      }
      PG.afterDataChange();
      const replacedParts = [cardCount(wordsModule.getCount())];
      if (data.hasHealthDomain) replacedParts.push(`записей веса: ${health.weightLogs.length}`);
      if (examsResult && examsResult.applied) replacedParts.push(`колод экзаменов: ${examsResult.decks || 0}`);
      toast(`База заменена: ${replacedParts.join(', ')}`, 'success', 3500);
    },
    true
  );
}

function afterBulkChange() {
  if (typeof PG.afterDataChange === 'function') PG.afterDataChange();
}
