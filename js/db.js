/**
 * ตารางเรียน — IndexedDB layer
 * Stores: subjects, tasks, attachments, schedule, settings
 */
const DB_NAME = 'tarang-rian';
const DB_VERSION = 1;

const STORES = {
  subjects: 'subjects',
  tasks: 'tasks',
  attachments: 'attachments',
  schedule: 'schedule',
  settings: 'settings'
};

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.subjects)) {
        const s = db.createObjectStore(STORES.subjects, { keyPath: 'id' });
        s.createIndex('name', 'name', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.tasks)) {
        const t = db.createObjectStore(STORES.tasks, { keyPath: 'id' });
        t.createIndex('subjectId', 'subjectId', { unique: false });
        t.createIndex('dueDate', 'dueDate', { unique: false });
        t.createIndex('status', 'status', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.attachments)) {
        const a = db.createObjectStore(STORES.attachments, { keyPath: 'id' });
        a.createIndex('taskId', 'taskId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.schedule)) {
        const c = db.createObjectStore(STORES.schedule, { keyPath: 'id' });
        c.createIndex('dayOfWeek', 'dayOfWeek', { unique: false });
        c.createIndex('subjectId', 'subjectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.settings)) {
        db.createObjectStore(STORES.settings, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('aborted'));
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const result = await reqToPromise(tx.objectStore(storeName).getAll());
  await txDone(tx);
  return result;
}

async function getById(storeName, id) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const result = await reqToPromise(tx.objectStore(storeName).get(id));
  await txDone(tx);
  return result;
}

async function put(storeName, value) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  await reqToPromise(tx.objectStore(storeName).put(value));
  await txDone(tx);
  return value;
}

async function remove(storeName, id) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  await reqToPromise(tx.objectStore(storeName).delete(id));
  await txDone(tx);
}

async function getByIndex(storeName, indexName, value) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const result = await reqToPromise(tx.objectStore(storeName).index(indexName).getAll(value));
  await txDone(tx);
  return result;
}

/* ---- Subjects ---- */
export async function listSubjects() {
  const list = await getAll(STORES.subjects);
  return list.sort((a, b) => a.name.localeCompare(b.name, 'th'));
}

export async function getSubject(id) {
  return getById(STORES.subjects, id);
}

export async function saveSubject({ id, name, color }) {
  const now = new Date().toISOString();
  const existing = id ? await getById(STORES.subjects, id) : null;
  const subject = {
    id: existing ? existing.id : uid(),
    name: (name || '').trim(),
    color: color || '#2563eb',
    createdAt: existing ? existing.createdAt : now
  };
  if (!subject.name) throw new Error('กรุณาใส่ชื่อวิชา');
  await put(STORES.subjects, subject);
  return subject;
}

export async function deleteSubject(id, { deleteTasks = false } = {}) {
  const tasks = await getByIndex(STORES.tasks, 'subjectId', id);
  if (deleteTasks) {
    for (const t of tasks) await deleteTask(t.id);
  } else {
    for (const t of tasks) {
      t.subjectId = null;
      t.updatedAt = new Date().toISOString();
      await put(STORES.tasks, t);
    }
  }
  const slots = await getByIndex(STORES.schedule, 'subjectId', id);
  for (const s of slots) await remove(STORES.schedule, s.id);
  await remove(STORES.subjects, id);
}

/* ---- Tasks ---- */
export async function listTasks() {
  const list = await getAll(STORES.tasks);
  return list.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    return (a.dueDate || '').localeCompare(b.dueDate || '');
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
    title: (data.title || '').trim(),
    description: (data.description || '').trim(),
    instructions: (data.instructions || '').trim(),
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
  const attachments = await getByIndex(STORES.attachments, 'taskId', id);
  for (const a of attachments) await remove(STORES.attachments, a.id);
  await remove(STORES.tasks, id);
}

/* ---- Attachments (metadata + blob) ---- */
export async function listAttachments(taskId) {
  return getByIndex(STORES.attachments, 'taskId', taskId);
}

export async function saveAttachment({ taskId, fileName, fileType, blob, url }) {
  const att = {
    id: uid(),
    taskId,
    fileName: fileName || 'file',
    fileType: fileType || 'application/octet-stream',
    blob: blob || null,
    url: url || null,
    createdAt: new Date().toISOString()
  };
  await put(STORES.attachments, att);
  return att;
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
    return (a.startTime || '').localeCompare(b.startTime || '');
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
    room: (data.room || '').trim(),
    note: (data.note || '').trim()
  };
  if (slot.dayOfWeek < 1 || slot.dayOfWeek > 5) throw new Error('วันต้องเป็นจันทร์–ศุกร์');
  if (!slot.subjectId) throw new Error('กรุณาเลือกวิชา');
  await put(STORES.schedule, slot);
  return slot;
}

export async function deleteScheduleSlot(id) {
  await remove(STORES.schedule, id);
}

/* ---- Settings ---- */
const DEFAULT_SETTINGS = {
  theme: 'system',
  notificationsEnabled: false,
  notifyDaysBefore: 1
};

export async function getSettings() {
  const rows = await getAll(STORES.settings);
  const map = { ...DEFAULT_SETTINGS };
  for (const r of rows) map[r.key] = r.value;
  return map;
}

export async function setSetting(key, value) {
  await put(STORES.settings, { key, value });
}

export async function saveSettings(partial) {
  for (const [key, value] of Object.entries(partial)) {
    await put(STORES.settings, { key, value });
  }
  return getSettings();
}

/* ---- Backup / Restore ---- */
export async function exportData() {
  const [subjects, tasks, schedule, settingsRows] = await Promise.all([
    getAll(STORES.subjects),
    getAll(STORES.tasks),
    getAll(STORES.schedule),
    getAll(STORES.settings)
  ]);
  // attachments without huge blobs in JSON export of metadata only;
  // full export includes base64 for small files
  const attachments = await getAll(STORES.attachments);
  const attachmentsOut = [];
  for (const a of attachments) {
    const item = {
      id: a.id,
      taskId: a.taskId,
      fileName: a.fileName,
      fileType: a.fileType,
      url: a.url,
      createdAt: a.createdAt,
      blobBase64: null
    };
    if (a.blob instanceof Blob) {
      item.blobBase64 = await blobToBase64(a.blob);
    }
    attachmentsOut.push(item);
  }
  return {
    app: 'ตารางเรียน',
    version: 1,
    exportedAt: new Date().toISOString(),
    subjects,
    tasks,
    schedule,
    settings: settingsRows,
    attachments: attachmentsOut
  };
}

export async function importData(payload, { mode = 'merge' } = {}) {
  if (!payload || payload.app !== 'ตารางเรียน') {
    throw new Error('ไฟล์สำรองไม่ถูกต้อง');
  }
  if (mode === 'replace') {
    await clearAllStores();
  }
  for (const s of payload.subjects || []) await put(STORES.subjects, s);
  for (const t of payload.tasks || []) await put(STORES.tasks, t);
  for (const c of payload.schedule || []) await put(STORES.schedule, c);
  for (const r of payload.settings || []) await put(STORES.settings, r);
  for (const a of payload.attachments || []) {
    const item = {
      id: a.id,
      taskId: a.taskId,
      fileName: a.fileName,
      fileType: a.fileType,
      url: a.url || null,
      createdAt: a.createdAt,
      blob: a.blobBase64 ? base64ToBlob(a.blobBase64, a.fileType) : null
    };
    await put(STORES.attachments, item);
  }
}

async function clearAllStores() {
  const db = await openDB();
  const names = Object.values(STORES);
  const tx = db.transaction(names, 'readwrite');
  for (const n of names) tx.objectStore(n).clear();
  await txDone(tx);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      const base64 = String(result).split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64, type) {
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: type || 'application/octet-stream' });
}

export { uid, DEFAULT_SETTINGS };
