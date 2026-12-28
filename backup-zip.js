'use strict';

/* ===== Минимальный ZIP (store, без сжатия) для полного бэкапа ===== */
(function (global) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8');
  const LOCAL_SIG = 0x04034b50;
  const CENTRAL_SIG = 0x02014b50;
  const EOCD_SIG = 0x06054b50;
  const UTF8_FLAG = 0x0800;
  const MAX_ENTRIES = 2000;
  const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (typeof data === 'string') return encoder.encode(data);
    throw new Error('Неподдерживаемый тип данных для ZIP');
  }

  async function dataToBytes(data) {
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      return new Uint8Array(await data.arrayBuffer());
    }
    return toBytes(data);
  }

  function dosDateTime(date = new Date()) {
    const year = Math.max(1980, date.getFullYear());
    return {
      time: ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((Math.floor(date.getSeconds() / 2)) & 0x1f),
      date: (((year - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f)
    };
  }

  function validateEntryName(name) {
    const value = String(name || '');
    if (!value || value.length > 500 || value.startsWith('/') || value.includes('\\') || value.includes('\0')) {
      throw new Error('Некорректное имя файла в архиве');
    }
    if (value.split('/').some(part => part === '..' || part === '.')) {
      throw new Error('Некорректный путь в архиве');
    }
    return value;
  }

  async function createZip(entries) {
    if (!Array.isArray(entries) || !entries.length) throw new Error('Архив пуст');
    if (entries.length > MAX_ENTRIES) throw new Error('Слишком много файлов в архиве');

    const stamp = dosDateTime(new Date());
    const parts = [];
    const central = [];
    let offset = 0;
    let totalBytes = 0;
    const seen = new Set();

    for (const entry of entries) {
      const name = validateEntryName(entry && entry.name);
      if (seen.has(name)) throw new Error('Повторяющееся имя файла в архиве');
      seen.add(name);

      const bytes = await dataToBytes(entry.data);
      totalBytes += bytes.length;
      if (totalBytes > MAX_TOTAL_BYTES) throw new Error('Архив слишком большой');

      const nameBytes = encoder.encode(name);
      const crc = crc32(bytes);
      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, LOCAL_SIG, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, UTF8_FLAG, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, stamp.time, true);
      lv.setUint16(12, stamp.date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, bytes.length, true);
      lv.setUint32(22, bytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      const header = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(header.buffer);
      cv.setUint32(0, CENTRAL_SIG, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, UTF8_FLAG, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, stamp.time, true);
      cv.setUint16(14, stamp.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, bytes.length, true);
      cv.setUint32(24, bytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      header.set(nameBytes, 46);

      parts.push(local, bytes);
      central.push(header);
      offset += local.length + bytes.length;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const header of central) {
      parts.push(header);
      centralSize += header.length;
    }

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, EOCD_SIG, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);
    parts.push(eocd);

    return new Blob(parts, { type: 'application/zip' });
  }

  async function readZip(input, options = {}) {
    const maxEntries = options.maxEntries || MAX_ENTRIES;
    const maxTotalBytes = options.maxTotalBytes || MAX_TOTAL_BYTES;
    let bytes;
    if (input instanceof Uint8Array) bytes = input;
    else if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
    else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    else if (typeof Blob !== 'undefined' && input instanceof Blob) bytes = new Uint8Array(await input.arrayBuffer());
    else throw new Error('Неподдерживаемый источник архива');

    if (bytes.length < 22) throw new Error('Файл не похож на ZIP-архив');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const minPos = Math.max(0, bytes.length - 22 - 0xffff);
    let eocdPos = -1;
    for (let pos = bytes.length - 22; pos >= minPos; pos -= 1) {
      if (view.getUint32(pos, true) === EOCD_SIG) {
        const commentLen = view.getUint16(pos + 20, true);
        if (pos + 22 + commentLen === bytes.length) {
          eocdPos = pos;
          break;
        }
      }
    }
    if (eocdPos < 0) throw new Error('Не найден конец ZIP-архива');

    const disk = view.getUint16(eocdPos + 4, true);
    const cdDisk = view.getUint16(eocdPos + 6, true);
    const entriesOnDisk = view.getUint16(eocdPos + 8, true);
    const totalEntries = view.getUint16(eocdPos + 10, true);
    const cdSize = view.getUint32(eocdPos + 12, true);
    const cdOffset = view.getUint32(eocdPos + 16, true);
    if (disk !== 0 || cdDisk !== 0 || entriesOnDisk !== totalEntries) {
      throw new Error('Многотомные ZIP-архивы не поддерживаются');
    }
    if (totalEntries > maxEntries) throw new Error('Слишком много файлов в архиве');
    if (cdOffset + cdSize > eocdPos) throw new Error('Повреждено оглавление архива');

    const files = new Map();
    let totalBytes = 0;
    let pos = cdOffset;
    for (let i = 0; i < totalEntries; i += 1) {
      if (pos + 46 > bytes.length || view.getUint32(pos, true) !== CENTRAL_SIG) {
        throw new Error('Повреждено оглавление архива');
      }
      const flags = view.getUint16(pos + 8, true);
      const method = view.getUint16(pos + 10, true);
      const crc = view.getUint32(pos + 16, true);
      const compSize = view.getUint32(pos + 20, true);
      const uncompSize = view.getUint32(pos + 24, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localOffset = view.getUint32(pos + 42, true);
      if (pos + 46 + nameLen + extraLen + commentLen > bytes.length) {
        throw new Error('Повреждены записи архива');
      }
      if (flags & 0x0001) throw new Error('Зашифрованные архивы не поддерживаются');
      if (method !== 0) throw new Error('Поддерживаются только архивы, созданные этим приложением');
      const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      validateEntryName(name);
      if (files.has(name)) throw new Error('Повторяющееся имя файла в архиве');

      if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== LOCAL_SIG) {
        throw new Error('Повреждён заголовок файла в архиве');
      }
      const localNameLen = view.getUint16(localOffset + 26, true);
      const localExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compSize;
      if (dataEnd > bytes.length || uncompSize !== compSize) throw new Error('Повреждены данные архива');
      totalBytes += uncompSize;
      if (totalBytes > maxTotalBytes) throw new Error('Архив слишком большой после распаковки');
      const data = bytes.slice(dataStart, dataEnd);
      if (crc32(data) !== crc) throw new Error('Не совпала контрольная сумма файла');
      files.set(name, data);
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  global.VocabZip = { createZip, readZip, crc32 };
})(typeof window !== 'undefined' ? window : globalThis);
