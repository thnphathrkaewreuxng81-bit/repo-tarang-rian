import * as db from './db.js';

const DAYS = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์'];
const COLORS = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#d97706', '#16a34a', '#0891b2', '#475569'];
const PERIODS = [
  ['คาบ 1', '08:30', '09:20'],
  ['คาบ 2', '09:20', '10:10'],
  ['คาบ 3', '10:10', '11:00'],
  ['คาบ 4', '11:00', '11:50'],
  ['คาบ 5', '12:50', '13:40'],
  ['คาบ 6', '13:40', '14:30'],
  ['คาบ 7', '14:30', '15:20'],
  ['คาบ 8', '15:20', '16:10']
];

const state = {
  page: 'home',
  subjects: [],
  tasks: [],
  schedule: [],
  settings: { ...db.DEFAULT_SETTINGS },
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(),
  selectedDate: isoDate(new Date()),
  searchQuery: '',
  filterStatus: 'all',
  filterSubject: 'all',
  filterDue: 'all',
  filterDueDate: '',
  editingTaskId: null,
  editingSubjectId: null,
  editingSlotId: null,
  scheduleDay: (new Date().getDay() >= 1 && new Date().getDay() <= 5) ? new Date().getDay() : 1,
  subjectTaskFilter: 'all'
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function isoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDate(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatThaiDate(s) {
  const d = parseDate(s);
  if (!d) return '—';
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
}

function daysUntil(due) {
  const d = parseDate(due);
  if (!d) return null;
  const today = parseDate(isoDate(new Date()));
  return Math.round((d - today) / 86400000);
}

function subjectById(id) {
  return state.subjects.find((s) => s.id === id) || null;
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2200);
}

function applyTheme() {
  const t = state.settings.theme || 'system';
  let mode = t;
  if (t === 'system') {
    mode = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', mode);
}

async function loadAll() {
  const [subjects, tasks, schedule, settings] = await Promise.all([
    db.listSubjects(),
    db.listTasks(),
    db.listSchedule(),
    db.getSettings()
  ]);
  state.subjects = subjects;
  state.tasks = tasks;
  state.schedule = schedule;
  state.settings = settings;
  applyTheme();
  render();
  maybeNotifyDue();
}

function navigate(page) {
  state.page = page;
  $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.page === page));
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${page}`));
  renderPage();
}

function render() {
  renderPage();
}

function renderPage() {
  const map = {
    home: renderHome,
    subjects: renderSubjects,
    schedule: renderSchedule,
    search: renderSearch,
    settings: renderSettings
  };
  (map[state.page] || renderHome)();
}

/* ---------- Home ---------- */
function renderHome() {
  const pending = state.tasks.filter((t) => t.status === 'pending');
  const done = state.tasks.filter((t) => t.status === 'done');
  const soon = pending
    .filter((t) => t.dueDate)
    .filter((t) => {
      const d = daysUntil(t.dueDate);
      return d !== null && d <= 3;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  $('#home-date').textContent = new Date().toLocaleDateString('th-TH', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  $('#stat-pending').textContent = pending.length;
  $('#stat-soon').textContent = soon.length;
  $('#stat-done').textContent = done.length;

  renderCalendar();
  const dayTitle = $('#home-day-tasks').parentElement.querySelector('.card-title');
  if (dayTitle) dayTitle.textContent = `งานในวันที่ ${formatThaiDate(state.selectedDate)}`;
  renderHomeShortcuts();
  renderHomeTodaySchedule();
  renderTaskList($('#home-day-tasks'), tasksOnDate(state.selectedDate));
  renderTaskList($('#home-soon-list'), soon.slice(0, 8));
}

function renderHomeShortcuts() {
  const box = $('#home-subject-chips');
  if (!box) return;
  if (!state.subjects.length) {
    box.innerHTML = `<button type="button" class="chip" data-goto-subjects-empty>+ เพิ่มวิชาแรกของคุณ</button>`;
    box.querySelector('[data-goto-subjects-empty]').onclick = () => openSubjectForm();
    return;
  }
  box.innerHTML = state.subjects
    .map((sub) => {
      const pending = state.tasks.filter((t) => t.subjectId === sub.id && t.status === 'pending').length;
      return `<button type="button" class="chip" data-shortcut-sub="${sub.id}"><span style="color:${sub.color}">●</span> ${escapeHtml(sub.name)}${pending ? ` (${pending})` : ''}</button>`;
    })
    .join('');
  box.querySelectorAll('[data-shortcut-sub]').forEach((btn) => {
    btn.onclick = () => {
      navigate('subjects');
      openSubjectDetail(btn.dataset.shortcutSub);
    };
  });
}

function renderHomeTodaySchedule() {
  const box = $('#home-today-schedule');
  if (!box) return;
  const dow = new Date().getDay();
  const slots = state.schedule.filter((s) => s.dayOfWeek === dow);
  if (!slots.length) {
    box.innerHTML = `<p class="muted" style="margin:0;font-size:0.85rem">${dow === 0 || dow === 6 ? 'วันนี้เป็นวันหยุดสุดสัปดาห์' : 'วันนี้ยังไม่มีคาบเรียนในตาราง'}</p>`;
    return;
  }
  box.innerHTML = slots
    .map((slot) => {
      const sub = subjectById(slot.subjectId);
      return `<div class="row-between" style="padding:0.3rem 0;border-bottom:1px solid var(--border)">
        <span style="font-size:0.85rem;color:var(--muted)">${escapeHtml(slot.startTime || '')}–${escapeHtml(slot.endTime || '')}</span>
        <span style="font-weight:600;font-size:0.9rem">${sub ? escapeHtml(sub.name) : '—'}</span>
        <span class="muted" style="font-size:0.8rem">${escapeHtml(slot.room || '')}</span>
      </div>`;
    })
    .join('');
}

function tasksOnDate(dateStr) {
  return state.tasks.filter((t) => t.dueDate === dateStr);
}

function renderCalendar() {
  const y = state.calYear;
  const m = state.calMonth;
  const first = new Date(y, m, 1);
  const startDow = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const title = first.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' });
  $('#cal-title').textContent = title;

  const dueSet = new Set(state.tasks.filter((t) => t.status === 'pending' && t.dueDate).map((t) => t.dueDate));
  const today = isoDate(new Date());
  const grid = $('#cal-grid');
  grid.innerHTML = '';

  ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].forEach((d) => {
    const el = document.createElement('div');
    el.className = 'cal-dow';
    el.textContent = d;
    grid.appendChild(el);
  });

  for (let i = 0; i < startDow; i++) {
    const el = document.createElement('div');
    el.className = 'cal-day empty';
    grid.appendChild(el);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'cal-day';
    el.textContent = day;
    if (dateStr === today) el.classList.add('today');
    if (dateStr === state.selectedDate) el.classList.add('selected');
    if (dueSet.has(dateStr)) el.classList.add('has-task');
    el.addEventListener('click', () => {
      state.selectedDate = dateStr;
      renderHome();
    });
    grid.appendChild(el);
  }
}

function renderTaskList(container, tasks) {
  if (!tasks.length) {
    container.innerHTML = `<div class="empty-state"><p>ไม่มีงานในรายการนี้</p></div>`;
    return;
  }
  container.innerHTML = tasks
    .map((t) => {
      const sub = subjectById(t.subjectId);
      const d = daysUntil(t.dueDate);
      let badge = '';
      if (t.status === 'done') badge = `<span class="badge done">เสร็จแล้ว</span>`;
      else if (d !== null && d < 0) badge = `<span class="badge overdue">เลยกำหนด</span>`;
      else if (d !== null && d === 0) badge = `<span class="badge warn">วันนี้</span>`;
      else if (d !== null && d <= 3) badge = `<span class="badge warn">อีก ${d} วัน</span>`;

      return `
        <div class="list-item" data-task-id="${t.id}">
          <button type="button" class="check ${t.status === 'done' ? 'done' : ''}" data-toggle="${t.id}" aria-label="เปลี่ยนสถานะ">
            ${t.status === 'done' ? '✓' : ''}
          </button>
          <div style="flex:1;min-width:0">
            <p class="item-title">${escapeHtml(t.title)}</p>
            <p class="item-meta">
              ${sub ? `<span style="color:${sub.color}">●</span> ${escapeHtml(sub.name)} · ` : ''}
              ส่ง ${formatThaiDate(t.dueDate)}
            </p>
          </div>
          ${badge}
        </div>`;
    })
    .join('');

  container.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.toggle;
      const task = state.tasks.find((t) => t.id === id);
      if (!task) return;
      await db.setTaskStatus(id, task.status === 'done' ? 'pending' : 'done');
      await loadAll();
      toast(task.status === 'done' ? 'เปลี่ยนเป็นยังไม่ทำ' : 'ทำเครื่องหมายเสร็จแล้ว');
    });
  });

  container.querySelectorAll('[data-task-id]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-toggle]')) return;
      openTaskModal(row.dataset.taskId);
    });
  });
}

/* ---------- Subjects ---------- */
function renderSubjects() {
  const list = $('#subjects-list');
  if (!state.subjects.length) {
    list.innerHTML = `<div class="empty-state"><p>ยังไม่มีรายวิชา<br>กด + เพื่อเพิ่มวิชา</p></div>`;
    return;
  }
  list.innerHTML = state.subjects
    .map((s) => {
      const count = state.tasks.filter((t) => t.subjectId === s.id).length;
      const pending = state.tasks.filter((t) => t.subjectId === s.id && t.status === 'pending').length;
      return `
        <button type="button" class="card row-between" data-subject="${s.id}" style="width:100%;text-align:left">
          <div class="row">
            <span class="dot" style="background:${s.color};margin:0"></span>
            <div>
              <p class="item-title" style="margin:0">${escapeHtml(s.name)}</p>
              <p class="item-meta">${count} งาน · ยังไม่เสร็จ ${pending}</p>
            </div>
          </div>
          <span class="muted">›</span>
        </button>`;
    })
    .join('');

  list.querySelectorAll('[data-subject]').forEach((btn) => {
    btn.addEventListener('click', () => openSubjectDetail(btn.dataset.subject));
  });
}

function renderSubjectDetailTasks(id) {
  const box = $('#subject-tasks');
  if (!box) return;
  let tasks = state.tasks.filter((t) => t.subjectId === id);
  if (state.subjectTaskFilter !== 'all') tasks = tasks.filter((t) => t.status === state.subjectTaskFilter);
  tasks.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
  });
  renderTaskList(box, tasks);
}

function openSubjectDetail(id) {
  const sub = subjectById(id);
  if (!sub) return;
  state.subjectTaskFilter = 'all';
  const body = $('#modal-body');
  $('#modal-title').textContent = sub.name;
  body.innerHTML = `
    <div class="row" style="margin-bottom:0.75rem;gap:0.5rem">
      <button type="button" class="btn btn-secondary" id="btn-edit-subject">แก้ไขวิชา</button>
      <button type="button" class="btn btn-danger" id="btn-del-subject">ลบวิชา</button>
    </div>
    <div class="row-between" style="margin-bottom:0.5rem">
      <span class="card-title" style="margin:0">งานในวิชานี้</span>
      <button type="button" class="btn btn-primary" id="btn-add-task-sub" style="min-height:36px;padding:0.35rem 0.75rem">+ งาน</button>
    </div>
    <div class="chip-row" style="margin-bottom:0.5rem">
      <button type="button" class="chip active" data-sub-task-filter="all">ทั้งหมด</button>
      <button type="button" class="chip" data-sub-task-filter="pending">ยังไม่ทำ</button>
      <button type="button" class="chip" data-sub-task-filter="done">ทำแล้ว</button>
    </div>
    <div id="subject-tasks"></div>
  `;
  openModal();
  renderSubjectDetailTasks(id);
  $$('[data-sub-task-filter]').forEach((chip) => {
    chip.onclick = () => {
      state.subjectTaskFilter = chip.dataset.subTaskFilter;
      $$('[data-sub-task-filter]').forEach((c) => c.classList.toggle('active', c === chip));
      renderSubjectDetailTasks(id);
    };
  });
  $('#btn-add-task-sub').onclick = () => openTaskModal(null, { subjectId: id });
  $('#btn-edit-subject').onclick = () => openSubjectForm(id);
  $('#btn-del-subject').onclick = () => confirmDeleteSubject(id);
}

function openSubjectForm(id = null) {
  state.editingSubjectId = id;
  const existing = id ? subjectById(id) : null;
  $('#modal-title').textContent = existing ? 'แก้ไขวิชา' : 'เพิ่มวิชา';
  $('#modal-body').innerHTML = `
    <div class="field">
      <label for="sub-name">ชื่อวิชา</label>
      <input id="sub-name" maxlength="80" value="${escapeAttr(existing?.name || '')}" placeholder="เช่น คณิตศาสตร์" />
    </div>
    <div class="field">
      <label>สี</label>
      <div class="color-row" id="color-row">
        ${COLORS.map(
          (c) =>
            `<button type="button" class="color-chip ${(existing?.color || COLORS[0]) === c ? 'selected' : ''}" data-color="${c}" style="background:${c}"></button>`
        ).join('')}
      </div>
    </div>
    <div class="form-actions">
      <button type="button" class="btn btn-secondary" id="btn-cancel">ยกเลิก</button>
      <button type="button" class="btn btn-primary" id="btn-save-sub">บันทึก</button>
    </div>
  `;
  openModal();
  let color = existing?.color || COLORS[0];
  $$('#color-row .color-chip').forEach((chip) => {
    chip.onclick = () => {
      $$('#color-row .color-chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      color = chip.dataset.color;
    };
  });
  $('#btn-cancel').onclick = closeModal;
  $('#btn-save-sub').onclick = async () => {
    try {
      await db.saveSubject({ id, name: $('#sub-name').value, color });
      closeModal();
      await loadAll();
      toast('บันทึกวิชาแล้ว');
    } catch (err) {
      toast(err.message || 'บันทึกไม่สำเร็จ');
    }
  };
}

async function confirmDeleteSubject(id) {
  const name = subjectById(id)?.name || '';
  const count = state.tasks.filter((t) => t.subjectId === id).length;
  const choice = await showChoiceDialog({
    title: `ลบวิชา "${name}"?`,
    message: `วิชานี้มีงานอยู่ ${count} ชิ้น คุณต้องการจัดการงานเหล่านี้อย่างไร`,
    choices: [
      { label: 'เก็บงานไว้ (ไม่มีวิชา)', value: 'keep', cls: 'btn-primary' },
      { label: `ลบงานด้วย (${count} ชิ้น)`, value: 'delete', cls: 'btn-danger' },
      { label: 'ยกเลิก', value: null, cls: 'btn-secondary' }
    ]
  });
  if (!choice) return;
  await db.deleteSubject(id, { deleteTasks: choice === 'delete' });
  await loadAll();
  toast('ลบวิชาแล้ว');
}

/* ---------- Schedule ---------- */
function renderSchedule() {
  const tabs = $('#schedule-day-tabs');
  if (tabs) {
    tabs.innerHTML = [1, 2, 3, 4, 5]
      .map((d) => {
        const n = state.schedule.filter((s) => s.dayOfWeek === d).length;
        return `<button type="button" class="chip ${state.scheduleDay === d ? 'active' : ''}" data-sched-day="${d}">${DAYS[d]}${n ? ` (${n})` : ''}</button>`;
      })
      .join('');
    tabs.querySelectorAll('[data-sched-day]').forEach((b) => {
      b.onclick = () => {
        state.scheduleDay = Number(b.dataset.schedDay);
        renderSchedule();
      };
    });
  }
  const titleEl = $('#schedule-day-title');
  if (titleEl) {
    const isToday = new Date().getDay() === state.scheduleDay;
    titleEl.textContent = `${DAYS[state.scheduleDay]}${isToday ? ' (วันนี้)' : ''}`;
  }
  const box = $('#schedule-list');
  const slots = state.schedule.filter((s) => s.dayOfWeek === state.scheduleDay);
  if (!slots.length) {
    box.innerHTML = `<div class="empty-state"><p>วัน${DAYS[state.scheduleDay]}ยังไม่มีคาบเรียน<br>กด + เพิ่มคาบ หรือ คัดลอกวัน จากวันอื่นได้</p></div>`;
    return;
  }
  box.innerHTML = slots
    .map((slot) => {
      const sub = subjectById(slot.subjectId);
      return `
        <button type="button" class="slot" data-slot="${slot.id}" style="width:100%;text-align:left">
          <time>${escapeHtml(slot.startTime || '--:--')}<br>${escapeHtml(slot.endTime || '')}</time>
          <div style="flex:1">
            <div class="item-title" style="margin:0"><span style="color:${sub ? sub.color : '#888'}">●</span> ${sub ? escapeHtml(sub.name) : '—'}</div>
            <div class="item-meta">${slot.room ? 'ห้อง ' + escapeHtml(slot.room) : ''}${slot.room && slot.note ? ' · ' : ''}${slot.note ? escapeHtml(slot.note) : ''}</div>
          </div>
          <span class="muted">›</span>
        </button>`;
    })
    .join('');
  box.querySelectorAll('[data-slot]').forEach((el) => {
    el.onclick = () => openSlotForm(el.dataset.slot);
  });
}

async function openCopyDayModal() {
  const fromDay = state.scheduleDay;
  const srcSlots = state.schedule.filter((s) => s.dayOfWeek === fromDay);
  if (!srcSlots.length) {
    toast(`วัน${DAYS[fromDay]}ยังไม่มีคาบให้คัดลอก`);
    return;
  }
  const others = [1, 2, 3, 4, 5].filter((d) => d !== fromDay);
  $('#modal-title').textContent = `คัดลอกคาบจากวัน${DAYS[fromDay]}`;
  $('#modal-body').innerHTML = `
    <p class="muted" style="margin:0 0 0.4rem;font-size:0.85rem">คัดลอก ${srcSlots.length} คาบ ไปยังวันที่เลือก</p>
    ${others.map((d) => `<label class="copy-day-row"><input type="checkbox" data-copy-to="${d}" /> วัน${DAYS[d]}</label>`).join('')}
    <label class="copy-day-row" style="margin-top:0.3rem"><input type="checkbox" id="copy-replace" /> <span style="color:var(--danger,#dc2626)">แทนที่คาบเดิมในวันปลายทางทั้งหมด</span></label>
    <div class="form-actions">
      <button type="button" class="btn btn-secondary" id="btn-copy-cancel">ยกเลิก</button>
      <button type="button" class="btn btn-primary" id="btn-copy-confirm">คัดลอก</button>
    </div>
  `;
  openModal();
  $('#btn-copy-cancel').onclick = closeModal;
  $('#btn-copy-confirm').onclick = async () => {
    const targets = $$('[data-copy-to]').filter((c) => c.checked).map((c) => Number(c.dataset.copyTo));
    if (!targets.length) {
      toast('กรุณาเลือกวันปลายทางอย่างน้อย 1 วัน');
      return;
    }
    const replace = $('#copy-replace').checked;
    if (replace && !confirm('คำเตือน: คาบเดิมในวันปลายทางที่เลือกจะถูกลบและแทนที่ ยืนยันหรือไม่?')) return;
    for (const d of targets) {
      if (replace) {
        for (const old of state.schedule.filter((s) => s.dayOfWeek === d)) {
          await db.deleteScheduleSlot(old.id);
        }
      }
      for (const s of srcSlots) {
        await db.saveScheduleSlot({
          subjectId: s.subjectId,
          dayOfWeek: d,
          startTime: s.startTime,
          endTime: s.endTime,
          room: s.room,
          note: s.note
        });
      }
    }
    closeModal();
    await loadAll();
    toast('คัดลอกตารางเรียนแล้ว');
  };
}

function openSlotForm(id = null, presets = {}) {
  state.editingSlotId = id;
  const existing = id ? state.schedule.find((s) => s.id === id) : null;
  $('#modal-title').textContent = existing ? 'แก้ไขคาบเรียน' : 'เพิ่มคาบเรียน';
  const subjectOptions = state.subjects
    .map((s) => `<option value="${s.id}" ${existing?.subjectId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`)
    .join('');
  $('#modal-body').innerHTML = `
    <div class="field">
      <label>วิชา</label>
      <select id="slot-subject">
        <option value="">— เลือกวิชา —</option>
        ${subjectOptions}
      </select>
    </div>
    <div class="field">
      <label>วัน</label>
      <select id="slot-day">
        ${[1, 2, 3, 4, 5]
          .map((d) => `<option value="${d}" ${(existing?.dayOfWeek || presets.dayOfWeek || state.scheduleDay) === d ? 'selected' : ''}>${DAYS[d]}</option>`)
          .join('')}
      </select>
    </div>
    <div class="field">
      <label>เลือกคาบมาตรฐาน (เติมเวลาอัตโนมัติ ปรับเองได้)</label>
      <select id="slot-period-preset">
        <option value="">— กำหนดเวลาเอง —</option>
        ${PERIODS.map((p, i) => `<option value="${i}">${p[0]} (${p[1]} – ${p[2]})</option>`).join('')}
      </select>
    </div>
    <div class="row" style="gap:0.5rem">
      <div class="field" style="flex:1">
        <label>เริ่ม</label>
        <input type="time" id="slot-start" value="${escapeAttr(existing?.startTime || presets.startTime || '08:30')}" />
      </div>
      <div class="field" style="flex:1">
        <label>จบ</label>
        <input type="time" id="slot-end" value="${escapeAttr(existing?.endTime || presets.endTime || '09:20')}" />
      </div>
    </div>
    <div class="field">
      <label>ห้อง</label>
      <input id="slot-room" value="${escapeAttr(existing?.room || '')}" placeholder="เช่น 301" />
    </div>
    <div class="field">
      <label>หมายเหตุ</label>
      <input id="slot-note" value="${escapeAttr(existing?.note || '')}" />
    </div>
    <div class="form-actions">
      ${existing ? `<button type="button" class="btn btn-danger" id="btn-del-slot">ลบ</button>` : ''}
      <button type="button" class="btn btn-secondary" id="btn-cancel">ยกเลิก</button>
      <button type="button" class="btn btn-primary" id="btn-save-slot">บันทึก</button>
    </div>
  `;
  openModal();
  $('#slot-period-preset').onchange = (e) => {
    const idx = e.target.value;
    if (idx === '') return;
    const p = PERIODS[Number(idx)];
    $('#slot-start').value = p[1];
    $('#slot-end').value = p[2];
  };
  if (!state.subjects.length) {
    toast('เพิ่มวิชาก่อน จึงจะสร้างตารางได้');
  }
  $('#btn-cancel').onclick = closeModal;
  const delBtn = $('#btn-del-slot');
  if (delBtn) {
    delBtn.onclick = async () => {
      if (!confirm('ลบคาบเรียนนี้?')) return;
      await db.deleteScheduleSlot(id);
      closeModal();
      await loadAll();
      toast('ลบแล้ว');
    };
  }
  $('#btn-save-slot').onclick = async () => {
    try {
      await db.saveScheduleSlot({
        id,
        subjectId: $('#slot-subject').value || null,
        dayOfWeek: Number($('#slot-day').value),
        startTime: $('#slot-start').value,
        endTime: $('#slot-end').value,
        room: $('#slot-room').value,
        note: $('#slot-note').value
      });
      closeModal();
      await loadAll();
      toast('บันทึกตารางแล้ว');
    } catch (err) {
      toast(err.message || 'บันทึกไม่สำเร็จ');
    }
  };
}

/* ---------- Search ---------- */
function renderSearch() {
  const q = state.searchQuery.trim().toLowerCase();
  let list = [...state.tasks];
  if (state.filterStatus !== 'all') {
    list = list.filter((t) => t.status === state.filterStatus);
  }
  if (state.filterSubject !== 'all') {
    list = list.filter((t) => t.subjectId === state.filterSubject);
  }
  const today = isoDate(new Date());
  if (state.filterDue === 'overdue') {
    list = list.filter((t) => t.status === 'pending' && t.dueDate && t.dueDate < today);
  } else if (state.filterDue === 'today') {
    list = list.filter((t) => t.dueDate === today);
  } else if (state.filterDue === 'week') {
    list = list.filter((t) => {
      const d = daysUntil(t.dueDate);
      return d !== null && d >= 0 && d <= 7;
    });
  } else if (state.filterDue === 'date') {
    if (state.filterDueDate) list = list.filter((t) => t.dueDate === state.filterDueDate);
  } else if (state.filterDue === 'none') {
    list = list.filter((t) => !t.dueDate);
  }
  if (q) {
    list = list.filter((t) => {
      const sub = subjectById(t.subjectId);
      const hay = [t.title, t.description, t.instructions, sub?.name || ''].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }
  list.sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));

  const subFilter = $('#filter-subject');
  if (subFilter) {
    subFilter.innerHTML =
      `<option value="all">ทุกวิชา</option>` +
      state.subjects.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
    subFilter.value = state.filterSubject;
  }
  const dueFilter = $('#filter-due');
  if (dueFilter) dueFilter.value = state.filterDue;
  const dueWrap = $('#filter-due-date-wrap');
  if (dueWrap) dueWrap.classList.toggle('hidden', state.filterDue !== 'date');

  renderTaskList($('#search-results'), list);
  $('#search-count').textContent = `${list.length} รายการ`;
}

/* ---------- Settings ---------- */
function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'ไม่ทราบ';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function renderStorageInfo() {
  const el = $('#storage-info');
  if (!el) return;
  try {
    const info = await db.getStorageInfo();
    if (!info.supported) {
      el.textContent = 'เบราว์เซอร์ไม่เปิดเผยข้อมูลพื้นที่จัดเก็บ';
      return;
    }
    const usage = formatBytes(info.usage || 0);
    const quota = formatBytes(info.quota || 0);
    const persistence = info.persisted ? 'เปิดการเก็บข้อมูลถาวรแล้ว' : 'ยังไม่ได้รับสิทธิ์เก็บข้อมูลถาวร';
    el.textContent = `ใช้ประมาณ ${usage} จาก ${quota} · ${persistence}`;
  } catch {
    el.textContent = 'ตรวจสอบพื้นที่จัดเก็บไม่ได้';
  }
}

function renderSettings() {
  const snapBtn = $('#btn-restore-snapshot');
  if (snapBtn) snapBtn.classList.toggle('hidden', !state.settings.preImportSnapshot);
  const theme = state.settings.theme || 'system';
  $$('[data-theme-opt]').forEach((el) => {
    el.classList.toggle('active', el.dataset.themeOpt === theme);
  });
  const sw = $('#sw-notify');
  if (sw) sw.classList.toggle('on', !!state.settings.notificationsEnabled);
  $('#notify-days').value = String(state.settings.notifyDaysBefore ?? 1);
  renderStorageInfo();
}

/* ---------- Task modal ---------- */
async function openTaskModal(id = null, presets = {}) {
  state.editingTaskId = id;
  const existing = id ? await db.getTask(id) : null;
  const attachments = id ? await db.listAttachments(id) : [];
  $('#modal-title').textContent = existing ? 'รายละเอียดงาน' : 'เพิ่มงาน';
  const subjectOptions = state.subjects
    .map(
      (s) =>
        `<option value="${s.id}" ${(existing?.subjectId || presets.subjectId) === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
    )
    .join('');
  const today = isoDate(new Date());
  $('#modal-body').innerHTML = `
    <div class="field">
      <label>ชื่องาน</label>
      <input id="task-title" value="${escapeAttr(existing?.title || '')}" placeholder="เช่น แบบฝึกหัดบทที่ 3" />
    </div>
    <div class="field">
      <label>รายวิชา</label>
      <select id="task-subject">
        <option value="">— ไม่ระบุ —</option>
        ${subjectOptions}
      </select>
    </div>
    <div class="row" style="gap:0.5rem">
      <div class="field" style="flex:1">
        <label>วันที่ได้รับ</label>
        <input type="date" id="task-assigned" value="${escapeAttr(existing?.assignedDate || today)}" />
      </div>
      <div class="field" style="flex:1">
        <label>กำหนดส่ง</label>
        <input type="date" id="task-due" value="${escapeAttr(existing?.dueDate || state.selectedDate || today)}" />
      </div>
    </div>
    <div class="field">
      <label>รายละเอียด</label>
      <textarea id="task-desc" placeholder="รายละเอียดงาน">${escapeHtml(existing?.description || '')}</textarea>
    </div>
    <div class="field">
      <label>คำสั่งจากครู / วิธีทำ</label>
      <textarea id="task-inst">${escapeHtml(existing?.instructions || '')}</textarea>
    </div>
    <div class="field">
      <label>สถานะ</label>
      <select id="task-status">
        <option value="pending" ${existing?.status !== 'done' ? 'selected' : ''}>ยังไม่ทำ</option>
        <option value="done" ${existing?.status === 'done' ? 'selected' : ''}>ทำแล้ว</option>
      </select>
    </div>
    <div class="field">
      <label>ไฟล์แนบ (รูป / PDF / ลิงก์)</label>
      <div class="att-list" id="att-list">${renderAttachmentsHtml(attachments)}</div>
      <div id="att-queue-list"></div>
      <div class="row" style="margin-top:0.5rem;gap:0.4rem;flex-wrap:wrap">
        <label class="btn btn-secondary" style="min-height:36px;padding:0.35rem 0.7rem">
          เลือกไฟล์
          <input type="file" id="att-file" accept="image/*,application/pdf" multiple hidden />
        </label>
        <label class="btn btn-secondary" style="min-height:36px;padding:0.35rem 0.7rem">
          ถ่ายรูป
          <input type="file" id="att-camera" accept="image/*" capture="environment" hidden />
        </label>
        <button type="button" class="btn btn-secondary" id="btn-att-link" style="min-height:36px;padding:0.35rem 0.7rem">แนบลิงก์</button>
      </div>
    </div>
    <div class="form-actions">
      ${existing ? `<button type="button" class="btn btn-danger" id="btn-del-task">ลบ</button>` : ''}
      <button type="button" class="btn btn-secondary" id="btn-cancel">ยกเลิก</button>
      <button type="button" class="btn btn-primary" id="btn-save-task">บันทึก</button>
    </div>
  `;
  openModal();
  const queued = await wireAttachmentUi(id);
  $('#btn-cancel').onclick = closeModal;
  const del = $('#btn-del-task');
  if (del) {
    del.onclick = async () => {
      if (!confirm('ลบงานนี้และไฟล์แนบทั้งหมด?')) return;
      await db.deleteTask(id);
      closeModal();
      await loadAll();
      toast('ลบงานแล้ว');
    };
  }
  $('#btn-save-task').onclick = async () => {
    try {
      const saved = await db.saveTask({
        id,
        title: $('#task-title').value,
        subjectId: $('#task-subject').value || null,
        assignedDate: $('#task-assigned').value,
        dueDate: $('#task-due').value,
        description: $('#task-desc').value,
        instructions: $('#task-inst').value,
        status: $('#task-status').value
      });
      for (const q of queued.getFiles()) {
        if (q.isLink) {
          await db.saveAttachment({ taskId: saved.id, fileName: q.name, fileType: 'text/uri-list', url: q.url });
        } else {
          const f = q.file;
          await db.saveAttachment({ taskId: saved.id, fileName: f.name, fileType: f.type, blob: f });
        }
      }
      queued.clear();
      closeModal();
      await loadAll();
      toast('บันทึกงานแล้ว');
    } catch (err) {
      toast(err.message || 'บันทึกไม่สำเร็จ');
    }
  };
}

const attUrls = new Map();

function getAttUrl(att) {
  if (!att.blob) return null;
  if (!attUrls.has(att.id)) attUrls.set(att.id, URL.createObjectURL(att.blob));
  return attUrls.get(att.id);
}

function releaseAttUrls() {
  for (const u of attUrls.values()) URL.revokeObjectURL(u);
  attUrls.clear();
}

function renderAttachmentsHtml(attachments) {
  if (!attachments.length) return `<p class="muted" style="margin:0;font-size:0.85rem">ยังไม่มีไฟล์แนบ</p>`;
  return attachments
    .map((a) => {
      const isImg = (a.fileType || '').startsWith('image/') && a.blob;
      const icon = a.url ? '🔗' : isImg ? '' : '📄';
      const thumb = isImg ? `<img class="att-thumb" src="${getAttUrl(a)}" alt="" />` : `<span style="width:36px;text-align:center">${icon}</span>`;
      const label = escapeHtml(a.fileName || a.url || 'ไฟล์');
      return `
        <div class="att-item">
          ${thumb}
          <a href="#" data-open-att="${a.id}" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${label}</a>
          <button type="button" class="muted" data-del-att="${a.id}" aria-label="ลบ">✕</button>
        </div>`;
    })
    .join('');
}

async function wireAttachmentUi(taskId) {
  const queuedFiles = [];
  const listEl = $('#att-list');
  const queueEl = $('#att-queue-list');

  const api = {
    getFiles: () => queuedFiles.slice(),
    clear: () => { queuedFiles.length = 0; }
  };

  const refreshQueue = () => {
    if (!queueEl) return;
    queueEl.innerHTML = queuedFiles
      .map((q, i) => {
        const icon = q.isLink ? '🔗' : '📎';
        const label = q.isLink ? `ลิงก์: ${q.url}` : `${q.file.name} (รอบันทึกงาน)`;
        return `<div class="att-item"><span style="width:36px;text-align:center">${icon}</span><span style="flex:1;font-size:0.85rem;overflow:hidden;text-overflow:ellipsis">${escapeHtml(label)}</span><button type="button" class="muted" data-rm-q="${i}">✕</button></div>`;
      })
      .join('');
    queueEl.querySelectorAll('[data-rm-q]').forEach((b) => {
      b.onclick = () => {
        queuedFiles.splice(Number(b.dataset.rmQ), 1);
        refreshQueue();
      };
    });
  };

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    for (const file of files) {
      if (file.size > 8 * 1024 * 1024) {
        toast(`"${file.name}" ใหญ่เกิน 8 MB`);
        continue;
      }
      if (taskId) {
        await db.saveAttachment({ taskId, fileName: file.name, fileType: file.type, blob: file });
      } else {
        queuedFiles.push({ file });
      }
    }
    if (!files.length) return;
    if (taskId) {
      const atts = await db.listAttachments(taskId);
      releaseAttUrls();
      listEl.innerHTML = renderAttachmentsHtml(atts);
      bindOpenDelete(taskId, listEl);
      toast('แนบไฟล์แล้ว');
    }
    refreshQueue();
  };

  const fileInput = $('#att-file');
  if (fileInput) {
    fileInput.onchange = () => {
      handleFiles(fileInput.files);
      fileInput.value = '';
    };
  }
  const camInput = $('#att-camera');
  if (camInput) {
    camInput.onchange = () => {
      handleFiles(camInput.files);
      camInput.value = '';
    };
  }

  const linkBtn = $('#btn-att-link');
  if (linkBtn) {
    linkBtn.onclick = async () => {
      const url = prompt('วางลิงก์เว็บไซต์ (เช่น https://...)');
      if (!url) return;
      try {
        const u = new URL(url.startsWith('http') ? url : `https://${url}`);
        if (!taskId) {
          queuedFiles.push({ isLink: true, url: u.href, name: u.hostname });
          refreshQueue();
          toast('เพิ่มลิงก์ในรายการแล้ว กดบันทึกงานเพื่อเก็บ');
          return;
        }
        await db.saveAttachment({ taskId, fileName: u.hostname, fileType: 'text/uri-list', url: u.href });
        listEl.innerHTML = renderAttachmentsHtml(await db.listAttachments(taskId));
        bindOpenDelete(taskId, listEl);
        toast('แนบลิงก์แล้ว');
      } catch {
        toast('ลิงก์ไม่ถูกต้อง');
      }
    };
  }

  if (taskId) bindOpenDelete(taskId, listEl);
  return api;
}

function bindOpenDelete(taskId, listEl) {
  listEl.querySelectorAll('[data-open-att]').forEach((a) => {
    a.onclick = async (e) => {
      e.preventDefault();
      const att = await db.getAttachment(a.dataset.openAtt);
      if (!att) return;
      if (att.url) {
        window.open(att.url, '_blank', 'noopener');
        return;
      }
      if (att.blob) {
        const obj = getAttUrl(att);
        if ((att.fileType || '').startsWith('image/')) {
          openLightbox(obj, att.fileName);
        } else {
          const link = document.createElement('a');
          link.href = obj;
          link.target = '_blank';
          link.rel = 'noopener';
          document.body.appendChild(link);
          link.click();
          link.remove();
          toast('กำลังเปิดไฟล์ในแอปอ่านไฟล์ของเครื่อง');
        }
      }
    };
  });
  listEl.querySelectorAll('[data-del-att]').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('ลบไฟล์แนบนี้?')) return;
      await db.deleteAttachment(btn.dataset.delAtt);
      listEl.innerHTML = renderAttachmentsHtml(await db.listAttachments(taskId));
      bindOpenDelete(taskId, listEl);
    };
  });
}

function openLightbox(url, name) {
  $('#lightbox-img').src = url;
  $('#lightbox-name').textContent = name || '';
  const dl = $('#lightbox-download');
  dl.href = url;
  dl.download = name || 'image';
  $('#lightbox').classList.add('open');
}

function closeLightbox() {
  $('#lightbox').classList.remove('open');
  $('#lightbox-img').src = '';
}

/* ---------- Modal helpers ---------- */
function openModal() {
  $('#modal-close').onclick = closeModal;
  $('#modal-backdrop').onclick = (e) => {
    if (e.target === $('#modal-backdrop')) closeModal();
  };
  $('#modal-backdrop').classList.add('open');
}

function closeModal() {
  $('#modal-backdrop').classList.remove('open');
  $('#modal-body').innerHTML = '';
  releaseAttUrls();
}

function showChoiceDialog({ title, message, choices }) {
  return new Promise((resolve) => {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = `
      <p style="margin:0 0 0.9rem;font-size:0.92rem">${escapeHtml(message)}</p>
      <div class="stack" id="choice-actions"></div>
    `;
    const box = $('#choice-actions');
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      closeModal();
      resolve(v);
    };
    choices.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn ${c.cls || 'btn-secondary'} btn-block`;
      b.textContent = c.label;
      b.onclick = () => finish(c.value);
      box.appendChild(b);
    });
    $('#modal-backdrop').classList.add('open');
    $('#modal-close').onclick = () => finish(null);
    $('#modal-backdrop').onclick = (e) => {
      if (e.target === $('#modal-backdrop')) finish(null);
    };
  });
}

/* ---------- Notifications (best-effort) ---------- */
async function maybeNotifyDue() {
  if (!state.settings.notificationsEnabled) return;
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const days = Number(state.settings.notifyDaysBefore ?? 1);
  const due = state.tasks.filter((t) => {
    if (t.status !== 'pending' || !t.dueDate) return false;
    const d = daysUntil(t.dueDate);
    return d !== null && d >= 0 && d <= days;
  });
  if (!due.length) return;
  const key = `notified-${isoDate(new Date())}`;
  if (sessionStorage.getItem(key)) return;
  try {
    new Notification('ตารางเรียน', {
      body: `มีงานใกล้ครบกำหนด ${due.length} ชิ้น`,
      icon: 'icons/icon-192.svg'
    });
    sessionStorage.setItem(key, '1');
  } catch {
    /* ignore */
  }
}

async function enableNotifications() {
  if (!('Notification' in window)) {
    toast('เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน');
    return false;
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    toast('ไม่ได้รับอนุญาตแจ้งเตือน');
    return false;
  }
  return true;
}

/* ---------- Backup ---------- */
async function exportBackup() {
  const data = await db.exportData();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tarang-rian-backup-${isoDate(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('ส่งออกข้อมูลแล้ว');
}

function validateBackup(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('ไฟล์ไม่ใช่ JSON ออบเจ็กต์');
  if (payload.app !== 'ตารางเรียน') throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของแอปตารางเรียน');
  for (const k of ['subjects', 'tasks', 'schedule']) {
    if (payload[k] !== undefined && !Array.isArray(payload[k])) throw new Error(`ข้อมูลส่วน ${k} ผิดรูปแบบ`);
  }
  return true;
}

async function importBackup(file) {
  const text = await file.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('อ่านไฟล์ JSON ไม่ได้ ไฟล์อาจเสียหาย');
  }
  validateBackup(payload);

  const mode = await showChoiceDialog({
    title: 'นำเข้าไฟล์สำรอง',
    message: `ไฟล์นี้มีวิชา ${(payload.subjects || []).length} วิชา และงาน ${(payload.tasks || []).length} ชิ้น — ต้องการนำเข้าอย่างไร?`,
    choices: [
      { label: 'รวมกับข้อมูลเดิม (แนะนำ)', value: 'merge', cls: 'btn-primary' },
      { label: 'แทนที่ข้อมูลทั้งหมด (มีจุดคืนชีวิตให้)', value: 'replace', cls: 'btn-danger' },
      { label: 'ยกเลิก', value: null, cls: 'btn-secondary' }
    ]
  });
  if (!mode) return;

  const before = await db.exportData();
  await db.importData(payload, { mode });
  // Save pre-import snapshot AFTER import because replace mode clears the settings store
  await db.setSetting('preImportSnapshot', before);
  await loadAll();
  toast(mode === 'replace' ? 'กู้คืนแบบแทนที่แล้ว (กู้ย้อนได้)' : 'นำเข้าและรวมข้อมูลแล้ว');
}

/* ---------- Utils ---------- */
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, '&#39;');
}

/* ---------- Events ---------- */
function syncStatusChips() {
  $$('[data-status-filter]').forEach((c) => c.classList.toggle('active', c.dataset.statusFilter === state.filterStatus));
}

function bindEvents() {
  $$('.nav-item').forEach((item) => {
    item.addEventListener('click', () => navigate(item.dataset.page));
  });

  $('#cal-prev').onclick = () => {
    state.calMonth -= 1;
    if (state.calMonth < 0) {
      state.calMonth = 11;
      state.calYear -= 1;
    }
    renderHome();
  };
  $('#cal-next').onclick = () => {
    state.calMonth += 1;
    if (state.calMonth > 11) {
      state.calMonth = 0;
      state.calYear += 1;
    }
    renderHome();
  };

  $('#fab').onclick = () => {
    if (state.page === 'subjects') openSubjectForm();
    else if (state.page === 'schedule') openSlotForm(null, { dayOfWeek: state.scheduleDay });
    else openTaskModal();
  };

  $('#modal-close').onclick = closeModal;
  $('#modal-backdrop').addEventListener('click', (e) => {
    if (e.target === $('#modal-backdrop')) closeModal();
  });

  $('#search-input').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderSearch();
  });

  $$('[data-status-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.filterStatus = chip.dataset.statusFilter;
      syncStatusChips();
      renderSearch();
    });
  });

  $('#filter-subject').addEventListener('change', (e) => {
    state.filterSubject = e.target.value;
    renderSearch();
  });

  $('#filter-due').addEventListener('change', (e) => {
    state.filterDue = e.target.value;
    renderSearch();
  });
  $('#filter-due-date').addEventListener('change', (e) => {
    state.filterDueDate = e.target.value;
    renderSearch();
  });

  $('#stat-card-pending').onclick = () => {
    state.filterStatus = 'pending';
    state.filterDue = 'all';
    syncStatusChips();
    navigate('search');
  };
  $('#stat-card-done').onclick = () => {
    state.filterStatus = 'done';
    state.filterDue = 'all';
    syncStatusChips();
    navigate('search');
  };
  $('#stat-card-soon').onclick = () => {
    state.filterStatus = 'pending';
    state.filterDue = 'week';
    syncStatusChips();
    navigate('search');
  };
  $('#btn-goto-subjects').onclick = () => navigate('subjects');
  $('#btn-add-slot-day').onclick = () => openSlotForm(null, { dayOfWeek: state.scheduleDay });
  $('#btn-copy-day').onclick = () => openCopyDayModal();

  $('#lightbox-close').onclick = closeLightbox;
  $('#lightbox').addEventListener('click', (e) => {
    if (e.target === $('#lightbox')) closeLightbox();
  });

  $('#btn-restore-snapshot').onclick = async () => {
    const snap = state.settings.preImportSnapshot;
    if (!snap) return;
    const ok = await showChoiceDialog({
      title: 'ย้อนกลับข้อมูลก่อนนำเข้า',
      message: 'ข้อมูลปัจจุบันจะถูกแทนที่ด้วยข้อมูล ณ ก่อนนำเข้าครั้งล่าสุด',
      choices: [
        { label: 'ยืนยันย้อนกลับ', value: true, cls: 'btn-primary' },
        { label: 'ยกเลิก', value: false, cls: 'btn-secondary' }
      ]
    });
    if (!ok) return;
    await db.importData(snap, { mode: 'replace' });
    await db.setSetting('preImportSnapshot', snap);
    await loadAll();
    toast('ย้อนกลับข้อมูลแล้ว');
  };

  $$('[data-theme-opt]').forEach((chip) => {
    chip.addEventListener('click', async () => {
      await db.saveSettings({ theme: chip.dataset.themeOpt });
      state.settings.theme = chip.dataset.themeOpt;
      applyTheme();
      renderSettings();
      toast('เปลี่ยนธีมแล้ว');
    });
  });

  $('#sw-notify').onclick = async () => {
    const next = !state.settings.notificationsEnabled;
    if (next) {
      const ok = await enableNotifications();
      if (!ok) return;
    }
    await db.saveSettings({ notificationsEnabled: next });
    state.settings.notificationsEnabled = next;
    renderSettings();
    toast(next ? 'เปิดการแจ้งเตือนแล้ว' : 'ปิดการแจ้งเตือนแล้ว');
    if (next) maybeNotifyDue();
  };

  $('#notify-days').onchange = async (e) => {
    const v = Math.max(0, Math.min(14, Number(e.target.value) || 1));
    await db.saveSettings({ notifyDaysBefore: v });
    state.settings.notifyDaysBefore = v;
    toast('บันทึกการตั้งค่าแล้ว');
  };

  $('#btn-export').onclick = () => exportBackup();

  $('#btn-persist-storage').onclick = async () => {
    try {
      const granted = await db.requestPersistentStorage();
      toast(granted ? 'เปิดการเก็บข้อมูลถาวรแล้ว' : 'เบราว์เซอร์ยังไม่อนุญาตการเก็บข้อมูลถาวร');
      await renderStorageInfo();
    } catch (err) {
      toast(err.message || 'ตั้งค่าพื้นที่จัดเก็บไม่สำเร็จ');
    }
  };

  $('#btn-restore-snapshot').onclick = async () => {
    if (!confirm('ต้องการย้อนกลับไปยังข้อมูลก่อนนำเข้าสำรองครั้งล่าสุดหรือไม่?')) return;
    try {
      await db.restoreSnapshot();
      await loadAll();
      toast('ย้อนกลับข้อมูลแล้ว');
    } catch (err) {
      toast(err.message || 'ย้อนกลับข้อมูลไม่สำเร็จ');
    }
  };

  $('#import-file').onchange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await importBackup(file);
    } catch (err) {
      toast(err.message || 'นำเข้าไม่สำเร็จ');
    }
  };

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.settings.theme === 'system') applyTheme();
  });
}

/* ---------- Boot ---------- */
async function boot() {
  bindEvents();
  navigate('home');
  await loadAll();
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch {
      /* offline first-run without SW is ok */
    }
  }
}

boot();
