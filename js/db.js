/**
 * ตารางเรียน — IndexedDB storage layer
 *
 * Database: tarang-rian (keep this name to preserve existing user data)
 * Stores: subjects, tasks, attachments, schedule, settings
 *
 * Design notes:
 * - Reuse one IndexedDB connection instead of opening a connection per operation.
 * - Register transaction completion handlers before issuing requests.
 * - Keep destructive imports atomic: a failed import must not leave the DB half-cleared.
 * - Preserve the existing exported API so js/app.js remains compatible.
 */

const DB_NAME = 'tarang-rian';
const DB_VERSION = 1;

const STORES = Object.freeze({
  subjects: 'subjects',
  tasks: 'tasks',
  attachments: 'attachments',
  schedule: 'schedule',
  settings: 'settings'
});

let dbPromise = null;

function uid() {
  return globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('เบราว์เซอร์นี้ไม่รองรับ IndexedDB'));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains(STORES.subjects)) {
        const store = db.createObjectStore(STORES.subjects, { keyPath: 'id' });
        store.createIndex('name', 'name', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.tasks)) {
        const store = db.createObjectStore(STORES.tasks, { keyPath: 'id' });
        store.createIndex('subjectId', 'subjectId', { unique: false });
        store.createIndex('dueDate', 'dueDate', { unique: false });
        store.createIndex('status', 'status', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.attachments)) {
        const store = db.createObjectStore(STORES.attachments, { keyPath: 'id' });
        store.createIndex('taskId', 'taskId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.schedule)) {
        const store = db.createObjectStore(STORES.schedule, { keyPath: 'id' });
        store.createIndex('dayOfWeek', 'dayOfWeek', { unique: false });
        store.createIndex('subjectId', 'subjectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('เปิดฐานข้อมูลไม่สำเร็จ'));
    };

    req.onblocked = () => {
      dbPromise = null;
      reject(new Error('ฐานข้อมูลกำลังถูกใช้งานในแท็บอื่น กรุณาปิดแท็บแอปที่เปิดค้างอยู่แล้วลองใหม่'));
    };
  });

  return dbPromise;
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('บันทึกข้อมูลไม่สำเร็จ'));
    tx.onabort = () => reject(tx.error || new Error('รายการบันทึกถูกยกเลิก'));
  });
}

function requestResult(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('อ่านข้อมูลไม่สำเร็จ'));
  });
}

async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const done = transactionDone(tx);
  const result = await requestResult(tx.objectStore(storeName).getAll());
  await done;
  return result;
}

async function getById(storeName, id) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const done = transactionDone(tx);
  const result = await requestResult(tx.objectStore(storeName).get(id));
  await done;
  return result;
}

async function put(storeName, value) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore(storeName).put(value);
  await done;
  return value;
}

async function remove(storeName, id) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore(storeName).delete(id);
  await done;
}

async function getByIndex(storeName, indexName, value) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const done = transactionDone(tx);
  const result = await requestResult(tx.objectStore(storeName).index(indexName).getAll(value));
  await done;
  return result;
}

/* ---- Subjects ---- */

export async function listSubjects() {
  const list = await getAll(STORES.subjects);
  return list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'th'));
}

export async function getSubject(id) {
  return getById(STORES.subjects, id);
}

export async function saveSubject({ id, name, color }) {
  const now = new Date().toISOString();
  const existing = id ? await getById(STORES.subjects, id) : null;
  const subject = {
    id: existing ? existing.id : uid(),
    name: String(name || '').trim(),
    color: color || '#2563eb',
    createdAt: existing ? existing.createdAt : now
  };
  if (!subject.name) throw new Error('กรุณาใส่ชื่อวิชา');
  await put(STORES.subjects, subject);
  return subject;
}

export async function deleteSubject(id, { deleteTasks = false } = {}) {
  const db = await openDB();
  const tx = db.transaction(
    [STORES.subjects, STORES.tasks, STORES.attachments, STORES.schedule],
    'readwrite'
  );
  const done = transactionDone(tx);
  const tasksStore = tx.objectStore(STORES.tasks);
  const attachmentsStore = tx.objectStore(STORES.attachments);
  const scheduleStore = tx.objectStore(STORES.schedule);

  const taskReq = tasksStore.index('subjectId').getAll(id);
  taskReq.onsuccess = () => {
    for (const task of taskReq.result || []) {
      if (deleteTasks) {
        const attReq = attachmentsStore.index('taskId').getAll(task.id);
        attReq.onsuccess = () => {
          for (const attachment of attReq.result || []) attachmentsStore.delete(attachment.id);
        };
        tasksStore.delete(task.id);
      } else {
        tasksStore.put({ ...task, subjectId: null, updatedAt: new Date().toISOString() });
      }
    }
  };

  const slotReq = scheduleStore.index('subjectId').getAll(id);
  slotReq.onsuccess = () => {
    for (const slot of slotReq.result || []) scheduleStore.delete(slot.id);
  };

  tx.objectStore(STORES.subjects).delete(id);
  await done;
}

/* ---- Tasks ---- */

export async function listTasks() {
  const list = await getAll(STORES.tasks);
  return list.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
  });
}

export async function getTask(id) {
  return getById(STORES.tasks, id);
}

export async function tasksBySubject(subjectId) {
  return getByIndex(STORES.tasks, 'subjectId', subjectId);
}

export async function saveTask(data) {
  const now = new Date().toISOString();
  const existing = data.id ? await getById(STORES.tasks, data.id) : null;
  const task = {
    id: existing ? existing.id : uid(),
    subjectId: data.subjectId || null,
    title: String(data.title || '').trim(),
    description: String(data.description || '').trim(),
    instructions: String(data.instructions || '').trim(),
    assignedDate: data.assignedDate || now.slice(0, 10),
    dueDate: data.dueDate || '',
    status: data.status === 'done' ? 'done' : 'pending',
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now
  };
  if (!task.title) throw new Error('กรุณาใส่ชื่องาน');
  await put(STORES.tasks, task);
  return task;
}

export async function setTaskStatus(id, status) {
  const task = await getById(STORES.tasks, id);
  if (!task) throw new Error('ไม่พบงาน');
  task.status = status === 'done' ? 'done' : 'pending';
  task.updatedAt = new Date().toISOString();
  await put(STORES.tasks, task);
  return task;
}

export async function deleteTask(id) {
  const db = await openDB();
  const tx = db.transaction([STORES.tasks, STORES.attachments], 'readwrite');
  const done = transactionDone(tx);
  const attachments = tx.objectStore(STORES.attachments);
  const req = attachments.index('taskId').getAll(id);
  req.onsuccess = () => {
    for (const item of req.result || []) attachments.delete(item.id);
  };
  tx.objectStore(STORES.tasks).delete(id);
  await done;
}

/* ---- Attachments (metadata + Blob) ---- */

export async function listAttachments(taskId) {
  return getByIndex(STORES.attachments, 'taskId', taskId);
}

export async function saveAttachment({ taskId, fileName, fileType, blob, url }) {
  if (!taskId) throw new Error('ไม่พบงานที่ต้องการแนบไฟล์');
  const attachment = {
    id: uid(),
    taskId,
    fileName: fileName || 'file',
    fileType: fileType || 'application/octet-stream',
    blob: blob || null,
    url: url || null,
    createdAt: new Date().toISOString()
  };
  await put(STORES.attachments, attachment);
  return attachment;
}

export async function deleteAttachment(id) {
  await remove(STORES.attachments, id);
}

export async function getAttachment(id) {
  return getById(STORES.attachments, id);
}

/* ---- Schedule ---- */

export async function listSchedule() {
  const list = await getAll(STORES.schedule);
  return list.sort((a, b) => {
    if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
    return String(a.startTime || '').localeCompare(String(b.startTime || ''));
  });
}

export async function saveScheduleSlot(data) {
  const existing = data.id ? await getById(STORES.schedule, data.id) : null;
  const slot = {
    id: existing ? existing.id : uid(),
    subjectId: data.subjectId || null,
    dayOfWeek: Number(data.dayOfWeek),
    startTime: data.startTime || '',
    endTime: data.endTime || '',
    room: String(data.room || '').trim(),
    note: String(data.note || '').trim()
  };
  if (!Number.isInteger(slot.dayOfWeek) || slot.dayOfWeek < 1 || slot.dayOfWeek > 5) {
    throw new Error('วันต้องเป็นจันทร์–ศุกร์');
  }
  if (!slot.subjectId) throw new Error('กรุณาเลือกวิชา');
  await put(STORES.schedule, slot);
  return slot;
}

export async function deleteScheduleSlot(id) {
  await remove(STORES.schedule, id);
}

/* ---- Settings ---- */

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'system',
  notificationsEnabled: false,
  notifyDaysBefore: 1
});

export async function getSettings() {
  const rows = await getAll(STORES.settings);
  const settings = { ...DEFAULT_SETTINGS };
  for (const row of rows) settings[row.key] = row.value;
  return settings;
}

export async function setSetting(key, value) {
  if (!key) throw new Error('ไม่พบชื่อการตั้งค่า');
  await put(STORES.settings, { key, value });
}

export async function saveSettings(partial) {
  const db = await openDB();
  const tx = db.transaction(STORES.settings, 'readwrite');
  const done = transactionDone(tx);
  const store = tx.objectStore(STORES.settings);
  for (const [key, value] of Object.entries(partial || {})) {
    if (key) store.put({ key, value });
  }
  await done;
  return getSettings();
}

/* ---- Backup / Restore ---- */

export async function exportData() {
  const [subjects, tasks, attachments, schedule, settings] = await Promise.all([
    getAll(STORES.subjects),
    getAll(STORES.tasks),
    getAll(STORES.attachments),
    getAll(STORES.schedule),
    getAll(STORES.settings)
  ]);

  // Internal recovery snapshots must not be copied into user backup files.
  const exportedSettings = settings.filter((row) => row.key !== 'preImportSnapshot');
  const attachmentsOut = [];
  for (const attachment of attachments) {
    attachmentsOut.push({
      id: attachment.id,
      taskId: attachment.taskId,
      fileName: attachment.fileName,
      fileType: attachment.fileType,
      url: attachment.url || null,
      createdAt: attachment.createdAt,
      blobBase64: attachment.blob instanceof Blob
        ? await blobToBase64(attachment.blob)
        : null
    });
  }

  return {
    app: 'ตารางเรียน',
    version: 2,
    exportedAt: new Date().toISOString(),
    subjects,
    tasks,
    attachments: attachmentsOut,
    schedule,
    settings: exportedSettings
  };
}

function validateBackupPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('ไฟล์สำรองไม่ถูกต้อง');
  }
  if (payload.app !== 'ตารางเรียน') throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของแอปตารางเรียน');

  for (const key of ['subjects', 'tasks', 'attachments', 'schedule', 'settings']) {
    if (payload[key] !== undefined && !Array.isArray(payload[key])) {
      throw new Error(`ข้อมูลส่วน ${key} ผิดรูปแบบ`);
    }
  }

  const ids = new Map();
  for (const [storeName, rows, idKey] of [
    ['subjects', payload.subjects || [], 'id'],
    ['tasks', payload.tasks || [], 'id'],
    ['attachments', payload.attachments || [], 'id'],
    ['schedule', payload.schedule || [], 'id'],
    ['settings', payload.settings || [], 'key']
  ]) {
    const seen = new Set();
    for (const row of rows) {
      if (!row || typeof row !== 'object' || row[idKey] === undefined || row[idKey] === null) {
        throw new Error(`พบรายการข้อมูลที่ไม่มีรหัสในส่วน ${storeName}`);
      }
      const id = String(row[idKey]);
      if (seen.has(id)) throw new Error(`พบรหัสซ้ำในส่วน ${storeName}`);
      seen.add(id);
    }
    ids.set(storeName, seen);
  }

  for (const task of payload.tasks || []) {
    if (typeof task.title !== 'string' || !task.title.trim()) {
      throw new Error('พบงานที่ไม่มีชื่องานในไฟล์สำรอง');
    }
  }
  return true;
}

export function validateBackup(payload) {
  return validateBackupPayload(payload);
}

export async function importData(payload, { mode = 'merge', preImportSnapshot = null } = {}) {
  validateBackupPayload(payload);
  if (!['merge', 'replace'].includes(mode)) throw new Error('รูปแบบการนำเข้าไม่ถูกต้อง');

  // Convert base64 to Blob before opening the transaction. IndexedDB transactions
  // can become inactive while waiting for unrelated asynchronous work.
  const attachments = (payload.attachments || []).map((item) => ({
    id: item.id,
    taskId: item.taskId,
    fileName: item.fileName || 'file',
    fileType: item.fileType || 'application/octet-stream',
    url: item.url || null,
    createdAt: item.createdAt || new Date().toISOString(),
    blob: item.blobBase64
      ? base64ToBlob(item.blobBase64, item.fileType)
      : (item.blob instanceof Blob ? item.blob : null)
  }));

  const db = await openDB();
  const storeNames = Object.values(STORES);
  const tx = db.transaction(storeNames, 'readwrite');
  const done = transactionDone(tx);

  if (mode === 'replace') {
    for (const storeName of storeNames) tx.objectStore(storeName).clear();
  }

  for (const subject of payload.subjects || []) tx.objectStore(STORES.subjects).put(subject);
  for (const task of payload.tasks || []) tx.objectStore(STORES.tasks).put(task);
  for (const attachment of attachments) tx.objectStore(STORES.attachments).put(attachment);
  for (const slot of payload.schedule || []) tx.objectStore(STORES.schedule).put(slot);
  for (const setting of payload.settings || []) tx.objectStore(STORES.settings).put(setting);
  if (preImportSnapshot) {
    tx.objectStore(STORES.settings).put({
      key: 'preImportSnapshot',
      value: preImportSnapshot
    });
  }

  await done;
  return { imported: true, mode };
}

export async function restoreSnapshot() {
  const settings = await getSettings();
  const snapshot = settings.preImportSnapshot;
  if (!snapshot) throw new Error('ไม่พบจุดคืนข้อมูล');
  await importData(snapshot, { mode: 'replace' });
  await remove(STORES.settings, 'preImportSnapshot');
  return true;
}

async function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || '');
      resolve(value.split(',')[1] || '');
    };
    reader.onerror = () => reject(reader.error || new Error('อ่านไฟล์แนบไม่สำเร็จ'));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64, type) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: type || 'application/octet-stream' });
}

/* ---- Storage diagnostics ---- */

export async function getStorageInfo() {
  if (!navigator.storage?.estimate) {
    return { supported: false, usage: null, quota: null, usageDetails: null };
  }
  const [estimate, persisted] = await Promise.all([
    navigator.storage.estimate(),
    navigator.storage.persisted ? navigator.storage.persisted() : Promise.resolve(false)
  ]);
  return {
    supported: true,
    usage: estimate.usage ?? null,
    quota: estimate.quota ?? null,
    usageDetails: estimate.usageDetails ?? null,
    persisted: !!persisted
  };
}

export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}

export { uid };
