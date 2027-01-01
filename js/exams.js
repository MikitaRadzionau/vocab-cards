'use strict';

/* ===== Экзамены ===== */
/* Модуль «Экзамены» подключается отдельным файлом; логика будет добавлена на Этапе 4. */

PG.registerModule({
  id: 'exams',
  title: 'Экзамены',
  icon: '?',
  tabs: [
    { id: 'training', label: 'Тренировка', icon: '▣' },
    { id: 'decks', label: 'Колоды', icon: '☰' },
    { id: 'stats', label: 'Статистика', icon: '≋' }
  ],
  getBadge() { return 'Скоро'; },
  hasData() { return false; },
  refresh() {},
  getBackupData() { return null; },
  applyBackup() {}
});
