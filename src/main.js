import './styles/index.css';
import { icons } from './icons.js';
import {
  STATUSES,
  PRIORITIES,
  REMINDER_OPTIONS,
  REPEAT_OPTIONS,
  MOODS,
  PROJECT_COLORS,
  uid,
  getTodayISO,
  getNextRepeatDate,
  formatDateISO,
  formatDateLabel,
  formatTimeRange,
  isOverdue,
  getReminderLabel,
  getRepeatLabel,
  getMoodMeta,
  formatRelativeTime,
  getPriorityLabel,
  getStatusMeta,
  normalizeItem,
  loadState,
  saveState,
  loadTheme,
  saveTheme,
  parseQuickInput,
  collectAllTags,
  filterAndSortTasks,
  computeReviewStats,
} from './store.js';

// ---------- App State ----------
const state = loadState();
let theme = loadTheme();

const ui = {
  search: '',
  kindFilter: 'all', // 'all' | 'schedule' | 'task'
  priorityFilter: 'all',
  tagFilter: 'all',
  sortBy: 'smart',
  selectedTaskId: null,
  focusedTaskId: null,
  mobileMenuOpen: false,
  modal: null, // null | 'palette' | 'shortcuts' | 'new_project' | 'review' | 'notifications'
  reviewModalTaskId: null,
  reviewDraft: { rating: 4, achievement: 80, mood: 'good', note: '' },
  paletteQuery: '',
  paletteIndex: 0,
  newProjectColor: PROJECT_COLORS[0],
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(),
  calSelectedDate: getTodayISO(),
  dragTaskId: null,
  // Quick add draft (separated schedule vs task)
  draftKind: 'schedule', // 'schedule' | 'task'
  draftDate: getTodayISO(),
  draftStartTime: '',
  draftEndTime: '',
  draftReminder: '15',
  draftRepeat: 'none',
  draftPriority: 'medium',
  draftProjectId: '',
  // Pomodoro focus timer
  timer: {
    taskId: null,
    secondsLeft: 25 * 60,
    running: false,
    intervalId: null,
  },
};

const undoStack = [];
let toastTimer = null;
let deferredInstallPrompt = null;

// ---------- Helpers ----------
function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getProject(id) {
  return state.projects.find((p) => p.id === id) || null;
}

function getTask(id) {
  return state.tasks.find((t) => t.id === id) || null;
}

function getScopeTitle(scope) {
  if (state.view === 'review') return '振り返り・自己評価';
  if (scope === 'all') return 'すべて';
  if (scope === 'today') return '今日';
  if (scope === 'schedules') return '予定';
  if (scope === 'tasks') return 'タスク';
  if (scope === 'done') return '完了済み';
  const proj = getProject(scope);
  return proj ? proj.name : 'すべて';
}

function getVisibleTasks() {
  const includeDone = state.scope === 'done' || state.view === 'board' || state.view === 'calendar';
  return filterAndSortTasks(state.tasks, {
    scope: state.scope,
    search: ui.search,
    kindFilter: ui.kindFilter,
    priorityFilter: ui.priorityFilter,
    tagFilter: ui.tagFilter,
    sortBy: ui.sortBy,
    includeDone,
  });
}

function pushUndo(label, snapshotTasks, snapshotProjects = null) {
  undoStack.push({
    label,
    tasks: structuredClone(snapshotTasks),
    projects: snapshotProjects ? structuredClone(snapshotProjects) : null,
  });
  if (undoStack.length > 25) undoStack.shift();
}

function performUndo() {
  const last = undoStack.pop();
  if (!last) {
    showToast('元に戻せる操作はありません');
    return;
  }
  state.tasks = last.tasks;
  if (last.projects) state.projects = last.projects;
  if (ui.selectedTaskId && !getTask(ui.selectedTaskId)) {
    ui.selectedTaskId = null;
  }
  saveState(state);
  render();
  showToast(`「${last.label}」を取り消しました`);
}

function commit(skipRender = false) {
  saveState(state);
  if (!skipRender) render();
}

function showToast(message, { undoable = false, reviewTaskId = null } = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  container.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `
    <span>${esc(message)}</span>
    ${
      reviewTaskId
        ? `<button class="toast-action highlight" type="button" data-action="open-review-modal" data-id="${esc(reviewTaskId)}">自己評価する</button>`
        : ''
    }
    ${
      undoable
        ? `<button class="toast-action" type="button" data-action="undo">元に戻す</button>`
        : ''
    }
  `;
  container.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    () => {
      if (el.parentNode) el.remove();
    },
    reviewTaskId || undoable ? 5500 : 2800
  );
}

// ---------- Notifications & Chime ----------
function playChime() {
  if (!state.settings?.soundEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [587.33, 880]; // D5 -> A5 gentle chime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.14;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.48);
    });
  } catch {}
}

async function enableNotifications() {
  if (!('Notification' in window)) {
    state.settings.notificationsEnabled = true;
    commit();
    showToast('このブラウザはOS通知に非対応のため、アプリ内通知で動作します');
    return;
  }
  if (Notification.permission === 'granted') {
    state.settings.notificationsEnabled = true;
    commit();
    showToast('通知を有効にしました');
    return;
  }
  if (Notification.permission === 'denied') {
    showToast('ブラウザ設定で通知がブロックされています（アプリ内通知は動作します）');
    state.settings.notificationsEnabled = true;
    commit();
    return;
  }
  try {
    const result = await Notification.requestPermission();
    state.settings.notificationsEnabled = true;
    commit();
    if (result === 'granted') {
      showToast('通知を許可しました！開始時刻前にお知らせします');
      sendBrowserNotification('Tact 通知が有効になりました', '予定の開始前にお知らせします。');
    } else {
      showToast('OS通知は拒否されました（アプリ内通知で動作します）');
    }
  } catch {
    state.settings.notificationsEnabled = true;
    commit();
  }
}

function disableNotifications() {
  state.settings.notificationsEnabled = false;
  commit();
  showToast('通知をオフにしました');
}

function sendBrowserNotification(title, body) {
  playChime();
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            icon: './icons/icon-192.png',
            badge: './icons/icon-192.png',
            tag: `tact-${Date.now()}`,
          })
        )
        .catch(() => new Notification(title, { body, icon: './icons/icon-192.png' }));
    } else {
      new Notification(title, { body, icon: './icons/icon-192.png' });
    }
  } catch {}
}

function checkDueReminders() {
  if (!state.settings?.notificationsEnabled) return;
  const now = Date.now();
  let changed = false;

  for (const item of state.tasks) {
    if (item.status === 'done') continue;
    if (item.reminderMin === null || item.reminderMin === undefined) continue;
    if (!item.dueDate) continue;
    if (item.notifiedAt) continue;

    const timePart = item.startTime || '09:00';
    const targetDate = new Date(`${item.dueDate}T${timePart}:00`);
    const targetTs = targetDate.getTime();
    if (Number.isNaN(targetTs)) continue;

    const triggerTs = targetTs - item.reminderMin * 60 * 1000;
    // Trigger if within [triggerTs, targetTs + 15min]
    if (now >= triggerTs && now <= targetTs + 15 * 60 * 1000) {
      item.notifiedAt = now;
      changed = true;
      const timeLabel = formatTimeRange(item.startTime, item.endTime);
      const kindLabel = item.kind === 'schedule' ? '予定' : 'タスク';
      const title = `${kindLabel}のリマインダー：${item.title}`;
      const body = [
        timeLabel ? `時間: ${timeLabel}` : null,
        item.location ? `場所: ${item.location}` : null,
        item.reminderMin === 0 ? '開始時刻になりました' : `開始 ${item.reminderMin}分前です`,
      ]
        .filter(Boolean)
        .join(' / ');
      sendBrowserNotification(title, body);
      showToast(`🔔 ${item.title}${timeLabel ? ` (${timeLabel})` : ''}`);
    }
  }

  if (changed) saveState(state);
}

// ---------- Item Actions ----------
function addItem(overrides = {}) {
  const title = (overrides.title || '').trim();
  if (!title) return null;
  const now = Date.now();
  const kind = overrides.kind === 'schedule' || overrides.kind === 'task' ? overrides.kind : ui.draftKind;

  const defaultProject =
    overrides.projectId !== undefined
      ? overrides.projectId
      : state.scope.startsWith('proj_')
        ? state.scope
        : state.projects[0]?.id || '';

  const defaultDate =
    overrides.dueDate !== undefined
      ? overrides.dueDate
      : kind === 'schedule' || state.scope === 'today'
        ? getTodayISO()
        : '';

  const item = normalizeItem({
    id: uid(kind === 'schedule' ? 's' : 't'),
    kind,
    title,
    description: overrides.description || '',
    status: overrides.status || 'open',
    priority: overrides.priority || 'medium',
    projectId: defaultProject,
    tags: Array.isArray(overrides.tags) ? overrides.tags : [],
    dueDate: defaultDate,
    startTime: overrides.startTime || '',
    endTime: overrides.endTime || '',
    location: overrides.location || '',
    reminderMin:
      overrides.reminderMin !== undefined && overrides.reminderMin !== ''
        ? Number(overrides.reminderMin)
        : null,
    repeat: overrides.repeat || 'none',
    estimateMin: overrides.estimateMin || 0,
    subtasks: Array.isArray(overrides.subtasks) ? overrides.subtasks : [],
    createdAt: now,
    updatedAt: now,
  });

  state.tasks.unshift(item);
  commit();
  return item;
}

function toggleTaskDone(id) {
  const item = getTask(id);
  if (!item) return;
  const prev = structuredClone(state.tasks);
  const wasDone = item.status === 'done';
  const now = Date.now();

  item.status = wasDone ? 'open' : 'done';
  item.completedAt = wasDone ? null : now;
  item.updatedAt = now;

  // Auto-generate next occurrence if recurring item is completed
  let repeatedDate = null;
  if (!wasDone && item.repeat && item.repeat !== 'none') {
    const nextDate = getNextRepeatDate(item.dueDate, item.repeat);
    if (nextDate) {
      repeatedDate = nextDate;
      const nextItem = normalizeItem({
        ...structuredClone(item),
        id: uid(item.kind === 'schedule' ? 's' : 't'),
        status: 'open',
        dueDate: nextDate,
        notifiedAt: null,
        review: null,
        completedAt: null,
        subtasks: (item.subtasks || []).map((s) => ({ ...s, id: uid('sub'), done: false })),
        createdAt: now,
        updatedAt: now,
      });
      state.tasks.unshift(nextItem);
    }
  }

  pushUndo(wasDone ? '未完了に戻す' : '完了にする', prev);
  commit();

  if (wasDone) {
    showToast('未完了に戻しました', { undoable: true });
  } else {
    const msg = repeatedDate
      ? `完了しました（次回: ${formatDateLabel(repeatedDate)} を自動作成）`
      : item.kind === 'schedule'
        ? '予定を完了しました'
        : 'タスクを完了しました';
    showToast(msg, { undoable: true, reviewTaskId: item.id });
  }
}

function updateTaskField(id, field, value, { skipRender = false } = {}) {
  const item = getTask(id);
  if (!item) return;
  item[field] = value;
  if (field === 'dueDate' || field === 'startTime' || field === 'reminderMin') {
    item.notifiedAt = null;
  }
  if (field === 'status') {
    item.completedAt = value === 'done' ? Date.now() : null;
  }
  item.updatedAt = Date.now();
  commit(skipRender);
}

function saveReview(id, reviewData) {
  const item = getTask(id);
  if (!item) return;
  item.review = {
    rating: Number(reviewData.rating) || 0,
    achievement: Math.max(0, Math.min(100, Number(reviewData.achievement) || 0)),
    mood: reviewData.mood || 'good',
    note: (reviewData.note || '').trim(),
    reviewedAt: Date.now(),
  };
  if (item.status !== 'done') {
    item.status = 'done';
    item.completedAt = Date.now();
  }
  item.updatedAt = Date.now();
  commit();
  showToast('事後の自己評価を保存しました');
}

function openReviewModal(id) {
  const item = getTask(id);
  if (!item) return;
  ui.reviewModalTaskId = id;
  ui.reviewDraft = {
    rating: item.review?.rating || 4,
    achievement: item.review?.achievement ?? 85,
    mood: item.review?.mood || 'good',
    note: item.review?.note || '',
  };
  ui.modal = 'review';
  render();
}

function deleteTask(id) {
  const item = getTask(id);
  if (!item) return;
  const prev = structuredClone(state.tasks);
  state.tasks = state.tasks.filter((t) => t.id !== id);
  if (ui.selectedTaskId === id) ui.selectedTaskId = null;
  if (ui.focusedTaskId === id) ui.focusedTaskId = null;
  if (ui.timer.taskId === id) stopTimer();
  pushUndo('削除', prev);
  commit();
  showToast(`「${item.title}」を削除しました`, { undoable: true });
}

function duplicateTask(id) {
  const item = getTask(id);
  if (!item) return;
  const now = Date.now();
  const copy = normalizeItem({
    ...structuredClone(item),
    id: uid(item.kind === 'schedule' ? 's' : 't'),
    title: `${item.title} (コピー)`,
    status: 'open',
    notifiedAt: null,
    review: null,
    completedAt: null,
    subtasks: (item.subtasks || []).map((s) => ({ ...s, id: uid('sub'), done: false })),
    createdAt: now,
    updatedAt: now,
  });
  state.tasks.unshift(copy);
  ui.selectedTaskId = copy.id;
  commit();
  showToast('複製しました');
}

function deleteProject(id) {
  const proj = getProject(id);
  if (!proj) return;
  const prevTasks = structuredClone(state.tasks);
  const prevProjects = structuredClone(state.projects);
  state.projects = state.projects.filter((p) => p.id !== id);
  state.tasks.forEach((t) => {
    if (t.projectId === id) t.projectId = '';
  });
  if (state.scope === id) state.scope = 'all';
  pushUndo('プロジェクト削除', prevTasks, prevProjects);
  commit();
  showToast(`「${proj.name}」を削除しました`, { undoable: true });
}

// ---------- Timer ----------
function startTimer(taskId) {
  if (ui.timer.intervalId) clearInterval(ui.timer.intervalId);
  if (ui.timer.taskId !== taskId) {
    ui.timer.taskId = taskId;
    const item = getTask(taskId);
    const mins = item?.estimateMin && item.estimateMin > 0 ? item.estimateMin : 25;
    ui.timer.secondsLeft = mins * 60;
  }
  ui.timer.running = true;
  ui.timer.intervalId = setInterval(() => {
    if (ui.timer.secondsLeft > 0) {
      ui.timer.secondsLeft -= 1;
      const timeEl = document.getElementById('focus-time-display');
      if (timeEl) timeEl.textContent = formatMMSS(ui.timer.secondsLeft);
      else renderFocusBarOnly();
    } else {
      const doneTask = getTask(ui.timer.taskId);
      stopTimer();
      playChime();
      if (state.settings?.notificationsEnabled) {
        sendBrowserNotification(
          '集中タイマー終了',
          doneTask ? `「${doneTask.title}」のタイマーが完了しました。` : 'お疲れさまでした！'
        );
      }
      showToast(doneTask ? `集中タイマー終了：「${doneTask.title}」` : '集中タイマーが終了しました！', {
        reviewTaskId: doneTask?.id || null,
      });
    }
  }, 1000);
  render();
}

function pauseTimer() {
  if (ui.timer.intervalId) {
    clearInterval(ui.timer.intervalId);
    ui.timer.intervalId = null;
  }
  ui.timer.running = false;
  render();
}

function resetTimer() {
  pauseTimer();
  const item = getTask(ui.timer.taskId);
  const mins = item?.estimateMin && item.estimateMin > 0 ? item.estimateMin : 25;
  ui.timer.secondsLeft = mins * 60;
  render();
}

function stopTimer() {
  if (ui.timer.intervalId) {
    clearInterval(ui.timer.intervalId);
    ui.timer.intervalId = null;
  }
  ui.timer.running = false;
  ui.timer.taskId = null;
  ui.timer.secondsLeft = 25 * 60;
  render();
}

function formatMMSS(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function renderFocusBarOnly() {
  const existing = document.getElementById('focus-bar');
  if (existing) existing.outerHTML = renderFocusBar();
}

// ---------- Export / Import ----------
function exportJSON() {
  const payload = JSON.stringify(
    {
      version: 2,
      exportedAt: new Date().toISOString(),
      projects: state.projects,
      tasks: state.tasks,
      settings: state.settings,
    },
    null,
    2
  );
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tact-backup-${getTodayISO()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('JSONバックアップをダウンロードしました');
}

function triggerImportJSON() {
  const input = document.getElementById('import-file-input');
  if (input) input.click();
}

function handleImportFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      if (!Array.isArray(parsed.tasks) || !Array.isArray(parsed.projects)) {
        throw new Error('Invalid format');
      }
      pushUndo('インポート', state.tasks, state.projects);
      state.projects = parsed.projects;
      state.tasks = parsed.tasks.map(normalizeItem);
      state.scope = 'all';
      ui.selectedTaskId = null;
      commit();
      showToast(`${state.tasks.length}件を読み込みました`, { undoable: true });
    } catch {
      showToast('JSONファイルの形式が正しくありません');
    }
  };
  reader.readAsText(file);
}

// ---------- Command Palette ----------
function getPaletteItems() {
  const q = ui.paletteQuery.trim().toLowerCase();
  const items = [
    {
      group: 'クイック登録',
      id: 'cmd_new_schedule',
      label: q ? `「${ui.paletteQuery.trim()}」を予定に追加` : '新しい予定を追加',
      meta: '予定',
      icon: icons.calendar,
      run: () => {
        if (q) {
          const parsed = parseQuickInput(ui.paletteQuery);
          const created = addItem({
            kind: 'schedule',
            title: parsed.title || ui.paletteQuery.trim(),
            tags: parsed.tags,
            priority: parsed.priority || 'medium',
            dueDate: parsed.dueDate || getTodayISO(),
            startTime: parsed.startTime,
            endTime: parsed.endTime,
            reminderMin: 15,
          });
          closeModal();
          if (created) showToast('予定を追加しました');
        } else {
          ui.draftKind = 'schedule';
          closeModal();
          focusQuickAdd();
        }
      },
    },
    {
      group: 'クイック登録',
      id: 'cmd_new_task',
      label: q ? `「${ui.paletteQuery.trim()}」をタスクに追加` : '新しいタスクを追加',
      meta: 'タスク',
      icon: icons.checkSquare,
      run: () => {
        if (q) {
          const parsed = parseQuickInput(ui.paletteQuery);
          const created = addItem({
            kind: 'task',
            title: parsed.title || ui.paletteQuery.trim(),
            tags: parsed.tags,
            priority: parsed.priority || 'medium',
            dueDate: parsed.dueDate || '',
          });
          closeModal();
          if (created) showToast('タスクを追加しました');
        } else {
          ui.draftKind = 'task';
          closeModal();
          focusQuickAdd();
        }
      },
    },
    {
      group: 'ビュー切替',
      id: 'view_list',
      label: 'リスト表示',
      meta: '1',
      icon: icons.list,
      run: () => {
        state.view = 'list';
        commit();
        closeModal();
      },
    },
    {
      group: 'ビュー切替',
      id: 'view_board',
      label: 'ボード表示（予定 / 完了済み）',
      meta: '2',
      icon: icons.board,
      run: () => {
        state.view = 'board';
        commit();
        closeModal();
      },
    },
    {
      group: 'ビュー切替',
      id: 'view_calendar',
      label: 'カレンダー・タイムライン表示',
      meta: '3',
      icon: icons.calendar,
      run: () => {
        state.view = 'calendar';
        commit();
        closeModal();
      },
    },
    {
      group: 'ビュー切替',
      id: 'view_review',
      label: '振り返り・自己評価ログ',
      meta: '4',
      icon: icons.chart,
      run: () => {
        state.view = 'review';
        commit();
        closeModal();
      },
    },
    {
      group: '設定・操作',
      id: 'cmd_notif',
      label: '通知・リマインダー設定を開く',
      meta: state.settings.notificationsEnabled ? 'ON' : 'OFF',
      icon: icons.bell,
      run: () => {
        ui.modal = 'notifications';
        render();
      },
    },
    {
      group: '設定・操作',
      id: 'cmd_theme',
      label: theme === 'dark' ? 'ライトテーマに切り替え' : 'ダークテーマに切り替え',
      meta: '',
      icon: theme === 'dark' ? icons.sun : icons.moon,
      run: () => {
        toggleTheme();
        closeModal();
      },
    },
    {
      group: '設定・操作',
      id: 'cmd_new_project',
      label: '新しいプロジェクトを作成',
      meta: '',
      icon: icons.layers,
      run: () => {
        ui.modal = 'new_project';
        render();
        setTimeout(() => document.getElementById('new-project-name')?.focus(), 30);
      },
    },
    {
      group: '設定・操作',
      id: 'cmd_export',
      label: 'データを JSON で書き出し',
      meta: '',
      icon: icons.download,
      run: () => {
        exportJSON();
        closeModal();
      },
    },
  ];

  const matched = q
    ? state.tasks.filter((t) =>
        [t.title, t.description || '', t.location || '', ...(t.tags || [])]
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
    : state.tasks.slice(0, 6);

  for (const t of matched.slice(0, 8)) {
    items.push({
      group: 'アイテム',
      id: `item_${t.id}`,
      label: t.title,
      meta: `${t.kind === 'schedule' ? '予定' : 'タスク'} / ${getStatusMeta(t.status).label}`,
      icon: t.kind === 'schedule' ? icons.calendar : icons.checkSquare,
      run: () => {
        ui.selectedTaskId = t.id;
        closeModal();
        render();
      },
    });
  }

  if (!q) return items;
  return items.filter(
    (item) =>
      item.id === 'cmd_new_schedule' ||
      item.id === 'cmd_new_task' ||
      item.label.toLowerCase().includes(q) ||
      item.group.toLowerCase().includes(q)
  );
}

function toggleTheme() {
  theme = theme === 'dark' ? 'light' : 'dark';
  saveTheme(theme);
  render();
}

function closeModal() {
  ui.modal = null;
  ui.reviewModalTaskId = null;
  ui.paletteQuery = '';
  ui.paletteIndex = 0;
  render();
}

function focusQuickAdd(kind = null) {
  if (kind) ui.draftKind = kind;
  if (state.view !== 'list') {
    state.view = 'list';
    commit();
  } else {
    render();
  }
  setTimeout(() => {
    const input = document.getElementById('quick-add-input');
    input?.focus();
    input?.scrollIntoView({ block: 'nearest' });
  }, 20);
}

// ---------- Rendering ----------
function render() {
  const app = document.getElementById('app');
  if (!app) return;

  const activeElId = document.activeElement?.id || '';
  const selectionStart = document.activeElement?.selectionStart ?? null;
  const selectionEnd = document.activeElement?.selectionEnd ?? null;

  const visibleTasks = getVisibleTasks();
  const totalCount = state.tasks.length;
  const doneCount = state.tasks.filter((t) => t.status === 'done').length;
  const completionPct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;

  const counts = {
    all: state.tasks.filter((t) => t.status !== 'done').length,
    today: state.tasks.filter(
      (t) => t.status !== 'done' && (t.dueDate === getTodayISO() || isOverdue(t.dueDate, t.startTime))
    ).length,
    schedules: state.tasks.filter((t) => t.kind === 'schedule' && t.status !== 'done').length,
    tasks: state.tasks.filter((t) => t.kind === 'task' && t.status !== 'done').length,
    done: doneCount,
  };
  const unreviewedCount = state.tasks.filter(
    (t) => t.status === 'done' && (!t.review || !t.review.rating)
  ).length;

  app.innerHTML = `
    <input type="file" id="import-file-input" accept="application/json" style="display:none" />
    <div class="sidebar-backdrop ${ui.mobileMenuOpen ? 'open' : ''}" data-action="close-mobile-menu"></div>

    <aside class="sidebar ${ui.mobileMenuOpen ? 'open' : ''}" aria-label="ナビゲーション">
      <div class="sidebar-header">
        <div class="brand">
          <span class="brand-mark">${icons.logoCheck}</span>
          <span>Tact</span>
        </div>
        <div class="sidebar-header-actions">
          <button class="icon-btn sm" type="button" id="theme-toggle-btn" data-action="toggle-theme" title="テーマ切替">
            ${theme === 'dark' ? icons.sun : icons.moon}
          </button>
          <button class="icon-btn sm" type="button" id="shortcuts-btn" data-action="open-shortcuts" title="ショートカット (?)">
            ${icons.keyboard}
          </button>
        </div>
      </div>

      <button class="sidebar-search-btn" type="button" id="palette-trigger-btn" data-action="open-palette">
        ${icons.command}
        <span>コマンド / 検索</span>
        <kbd>⌘K</kbd>
      </button>

      <div class="sidebar-scroll">
        <nav class="nav-section" aria-label="メインメニュー">
          <button class="nav-item ${state.view !== 'review' && state.scope === 'all' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="all">
            <span class="nav-icon">${icons.inbox}</span>
            <span class="nav-label">すべて</span>
            <span class="nav-count">${counts.all}</span>
          </button>
          <button class="nav-item ${state.view !== 'review' && state.scope === 'today' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="today">
            <span class="nav-icon">${icons.sun}</span>
            <span class="nav-label">今日</span>
            <span class="nav-count">${counts.today}</span>
          </button>
          <button class="nav-item ${state.view !== 'review' && state.scope === 'schedules' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="schedules">
            <span class="nav-icon">${icons.calendar}</span>
            <span class="nav-label">予定</span>
            <span class="nav-count">${counts.schedules}</span>
          </button>
          <button class="nav-item ${state.view !== 'review' && state.scope === 'tasks' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="tasks">
            <span class="nav-icon">${icons.checkSquare}</span>
            <span class="nav-label">タスク</span>
            <span class="nav-count">${counts.tasks}</span>
          </button>
          <button class="nav-item ${state.view !== 'review' && state.scope === 'done' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="done">
            <span class="nav-icon">${icons.doneCircle}</span>
            <span class="nav-label">完了済み</span>
            <span class="nav-count">${counts.done}</span>
          </button>
          <button class="nav-item ${state.view === 'review' ? 'active' : ''}" type="button" data-action="set-view" data-view="review">
            <span class="nav-icon">${icons.star}</span>
            <span class="nav-label">振り返り・評価</span>
            ${unreviewedCount ? `<span class="nav-count" style="color:var(--star-color);font-weight:700;">未${unreviewedCount}</span>` : ''}
          </button>
        </nav>

        <div class="nav-section">
          <div class="nav-section-header">
            <span>プロジェクト</span>
            <button class="icon-btn sm" type="button" id="new-project-btn" data-action="open-new-project" title="プロジェクトを追加" style="width:20px;height:20px;">
              ${icons.plus}
            </button>
          </div>
          ${state.projects
            .map((p) => {
              const pCount = state.tasks.filter((t) => t.projectId === p.id && t.status !== 'done').length;
              return `
                <div class="nav-item nav-item-project ${state.view !== 'review' && state.scope === p.id ? 'active' : ''}" role="button" tabindex="0" data-action="set-scope" data-scope="${esc(p.id)}">
                  <span class="project-dot" style="background:${esc(p.color)}"></span>
                  <span class="nav-label">${esc(p.name)}</span>
                  <span class="nav-count">${pCount}</span>
                  <button class="nav-delete-btn" type="button" data-action="delete-project" data-id="${esc(p.id)}" title="プロジェクトを削除" aria-label="削除">
                    ${icons.close}
                  </button>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="sidebar-footer">
        <div class="sidebar-progress">
          <div class="sidebar-progress-top">
            <span>完了率</span>
            <strong>${doneCount} / ${totalCount} (${completionPct}%)</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${completionPct}%"></div>
          </div>
        </div>
        ${
          deferredInstallPrompt
            ? `<button class="btn btn-outline btn-sm" type="button" id="install-app-btn" data-action="install-app" style="width:100%;">
                ${icons.download} アプリをインストール
              </button>`
            : ''
        }
        <div class="sidebar-footer-actions">
          <button class="btn btn-ghost btn-sm" type="button" id="export-btn" data-action="export-json" title="JSONで書き出し">
            ${icons.download} 書き出し
          </button>
          <button class="btn btn-ghost btn-sm" type="button" id="import-btn" data-action="import-json" title="JSONを読み込み">
            ${icons.upload} 読込
          </button>
        </div>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <div class="topbar-left">
          <button class="icon-btn mobile-menu-btn" type="button" id="mobile-menu-btn" data-action="toggle-mobile-menu" aria-label="メニューを開く">
            ${icons.menu}
          </button>
          <h1 class="page-title">${esc(getScopeTitle(state.scope))}</h1>
          ${state.view !== 'review' ? `<span class="page-subtitle">${visibleTasks.length}件</span>` : ''}
        </div>

        <div class="topbar-right">
          <button
            class="notif-btn ${state.settings.notificationsEnabled ? 'is-on' : ''}"
            id="notif-settings-btn"
            type="button"
            data-action="open-notifications"
            title="通知・リマインダー設定"
          >
            ${state.settings.notificationsEnabled ? icons.bell : icons.bellOff}
            <span>${state.settings.notificationsEnabled ? '通知 ON' : '通知 OFF'}</span>
          </button>

          <div class="view-switcher" role="tablist" aria-label="表示切替">
            <button class="view-btn ${state.view === 'list' ? 'active' : ''}" id="view-list-btn" type="button" role="tab" aria-selected="${state.view === 'list'}" data-action="set-view" data-view="list">
              ${icons.list} <span>リスト</span>
            </button>
            <button class="view-btn ${state.view === 'board' ? 'active' : ''}" id="view-board-btn" type="button" role="tab" aria-selected="${state.view === 'board'}" data-action="set-view" data-view="board">
              ${icons.board} <span>ボード</span>
            </button>
            <button class="view-btn ${state.view === 'calendar' ? 'active' : ''}" id="view-calendar-btn" type="button" role="tab" aria-selected="${state.view === 'calendar'}" data-action="set-view" data-view="calendar">
              ${icons.calendar} <span>カレンダー</span>
            </button>
            <button class="view-btn ${state.view === 'review' ? 'active' : ''}" id="view-review-btn" type="button" role="tab" aria-selected="${state.view === 'review'}" data-action="set-view" data-view="review">
              ${icons.chart} <span>振り返り</span>
            </button>
          </div>
        </div>
      </header>

      ${state.view !== 'review' ? renderToolbar() : ''}

      <section class="workspace ${state.view === 'board' ? 'workspace-board' : ''}" id="workspace">
        ${state.view === 'list' ? renderListView(visibleTasks) : ''}
        ${state.view === 'board' ? renderBoardView(visibleTasks) : ''}
        ${state.view === 'calendar' ? renderCalendarView(visibleTasks) : ''}
        ${state.view === 'review' ? renderReviewView() : ''}
      </section>
    </main>

    ${renderDrawer()}
    ${renderFocusBar()}
    ${renderModal()}
    <div id="toast-container" class="toast-container" aria-live="polite"></div>
  `;

  if (activeElId) {
    const next = document.getElementById(activeElId);
    if (next && typeof next.focus === 'function') {
      next.focus();
      if (selectionStart !== null && typeof next.setSelectionRange === 'function') {
        try {
          next.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
        } catch {}
      }
    }
  }
}

function renderToolbar() {
  const tags = collectAllTags(state.tasks);
  const hasFilters =
    ui.search.trim() !== '' ||
    ui.kindFilter !== 'all' ||
    ui.priorityFilter !== 'all' ||
    ui.tagFilter !== 'all';

  return `
    <div class="toolbar">
      <div class="toolbar-left">
        <div class="search-box">
          <span class="search-icon">${icons.search}</span>
          <input
            id="search-input"
            type="text"
            placeholder="予定・タスク・タグを検索 ( / )"
            value="${esc(ui.search)}"
            autocomplete="off"
          />
          ${
            ui.search
              ? `<button class="search-clear" type="button" data-action="clear-search" aria-label="検索をクリア">${icons.close}</button>`
              : ''
          }
        </div>

        ${
          state.scope !== 'schedules' && state.scope !== 'tasks'
            ? `<select id="kind-filter" class="select-pill ${ui.kindFilter !== 'all' ? 'is-active' : ''}" aria-label="種別フィルタ">
                <option value="all" ${ui.kindFilter === 'all' ? 'selected' : ''}>予定＋タスク</option>
                <option value="schedule" ${ui.kindFilter === 'schedule' ? 'selected' : ''}>予定のみ</option>
                <option value="task" ${ui.kindFilter === 'task' ? 'selected' : ''}>タスクのみ</option>
              </select>`
            : ''
        }

        <select id="priority-filter" class="select-pill ${ui.priorityFilter !== 'all' ? 'is-active' : ''}" aria-label="優先度フィルタ">
          <option value="all" ${ui.priorityFilter === 'all' ? 'selected' : ''}>優先度: すべて</option>
          ${PRIORITIES.map(
            (p) => `<option value="${p.id}" ${ui.priorityFilter === p.id ? 'selected' : ''}>優先度: ${p.label}</option>`
          ).join('')}
        </select>

        ${
          tags.length
            ? `<select id="tag-filter" class="select-pill ${ui.tagFilter !== 'all' ? 'is-active' : ''}" aria-label="タグフィルタ">
                <option value="all" ${ui.tagFilter === 'all' ? 'selected' : ''}>すべてのタグ</option>
                ${tags
                  .map(
                    (tag) => `<option value="${esc(tag)}" ${ui.tagFilter === tag ? 'selected' : ''}>#${esc(tag)}</option>`
                  )
                  .join('')}
              </select>`
            : ''
        }

        ${
          hasFilters
            ? `<button class="btn btn-ghost btn-sm" type="button" data-action="reset-filters">条件クリア</button>`
            : ''
        }
      </div>

      <div class="toolbar-right">
        <select id="sort-select" class="select-pill" aria-label="並び替え">
          <option value="smart" ${ui.sortBy === 'smart' ? 'selected' : ''}>並び替え: 時間・スマート</option>
          <option value="due" ${ui.sortBy === 'due' ? 'selected' : ''}>並び替え: 日時順</option>
          <option value="priority" ${ui.sortBy === 'priority' ? 'selected' : ''}>並び替え: 優先度順</option>
          <option value="rating" ${ui.sortBy === 'rating' ? 'selected' : ''}>並び替え: 自己評価順</option>
          <option value="created" ${ui.sortBy === 'created' ? 'selected' : ''}>並び替え: 作成順</option>
        </select>
      </div>
    </div>
  `;
}

function renderQuickAdd() {
  const isSchedule = ui.draftKind === 'schedule';
  const defaultProject =
    ui.draftProjectId || (state.scope.startsWith('proj_') ? state.scope : state.projects[0]?.id || '');

  return `
    <form class="quick-add" id="quick-add-form" autocomplete="off">
      <div class="quick-add-top">
        <div class="kind-segment" role="tablist" aria-label="登録種別">
          <button
            type="button"
            id="draft-kind-schedule"
            class="kind-seg-btn is-schedule ${isSchedule ? 'active' : ''}"
            data-action="set-draft-kind"
            data-kind="schedule"
          >
            ${icons.calendar} 予定を登録
          </button>
          <button
            type="button"
            id="draft-kind-task"
            class="kind-seg-btn is-task ${!isSchedule ? 'active' : ''}"
            data-action="set-draft-kind"
            data-kind="task"
          >
            ${icons.checkSquare} タスクを登録
          </button>
        </div>

        <div class="quick-add-hints">
          ${
            isSchedule
              ? `<span>入力例:</span> <kbd>14:00-15:00</kbd> <kbd>明日</kbd> <kbd>#MTG</kbd>`
              : `<span>入力例:</span> <kbd>明日</kbd> <kbd>!high</kbd> <kbd>#仕事</kbd>`
          }
        </div>
      </div>

      <div class="quick-add-row">
        <input
          id="quick-add-input"
          class="quick-add-input"
          type="text"
          placeholder="${
            isSchedule
              ? '予定名を入力… 例: クライアント打ち合わせ 14:00-15:00 明日 #仕事'
              : 'タスク名を入力… 例: 企画書を仕上げる 明日 !high #仕事'
          }"
        />
        <button class="btn ${isSchedule ? 'btn-schedule' : 'btn-accent'} btn-sm" type="submit" id="quick-add-submit">
          ${icons.plus} ${isSchedule ? '予定を追加' : 'タスクを追加'}
        </button>
      </div>

      <div class="quick-add-meta">
        <div class="quick-add-controls">
          <input
            id="draft-date"
            class="mini-input"
            type="date"
            value="${esc(ui.draftDate)}"
            aria-label="${isSchedule ? '予定日' : '期日'}"
          />

          ${
            isSchedule
              ? `<div class="time-range-group">
                  <input id="draft-start-time" class="mini-input" type="time" value="${esc(ui.draftStartTime)}" aria-label="開始時刻" />
                  <span>〜</span>
                  <input id="draft-end-time" class="mini-input" type="time" value="${esc(ui.draftEndTime)}" aria-label="終了時刻" />
                </div>`
              : ''
          }

          <select id="draft-reminder" class="mini-select" aria-label="通知リマインダー">
            ${REMINDER_OPTIONS.map(
              (o) => `<option value="${o.value}" ${ui.draftReminder === o.value ? 'selected' : ''}>🔔 ${o.label}</option>`
            ).join('')}
          </select>

          <select id="draft-repeat" class="mini-select" aria-label="繰り返し">
            ${REPEAT_OPTIONS.map(
              (o) => `<option value="${o.value}" ${ui.draftRepeat === o.value ? 'selected' : ''}>${o.label}</option>`
            ).join('')}
          </select>

          <select id="draft-priority" class="mini-select" aria-label="優先度">
            ${PRIORITIES.map(
              (p) => `<option value="${p.id}" ${ui.draftPriority === p.id ? 'selected' : ''}>優先度: ${p.label}</option>`
            ).join('')}
          </select>

          <select id="draft-project" class="mini-select" aria-label="プロジェクト">
            <option value="">プロジェクトなし</option>
            ${state.projects
              .map(
                (p) =>
                  `<option value="${esc(p.id)}" ${defaultProject === p.id ? 'selected' : ''}>${esc(p.name)}</option>`
              )
              .join('')}
          </select>
        </div>
      </div>
    </form>
  `;
}

function renderListView(tasks) {
  if (!tasks.length) {
    return `
      ${renderQuickAdd()}
      <div class="empty-state">
        <div class="empty-state-icon">${icons.inbox}</div>
        <h3>表示する予定・タスクがありません</h3>
        <p>上のフォームから「予定」または「タスク」を切り替えて登録できます。</p>
      </div>
    `;
  }

  const openItems = tasks.filter((t) => t.status !== 'done');
  const doneItems = tasks.filter((t) => t.status === 'done');

  const renderGroup = (title, dotColor, list) => {
    if (!list.length) return '';
    return `
      <div class="task-group">
        <div class="task-group-header">
          <span class="task-group-dot" style="background:${dotColor}"></span>
          <span>${esc(title)}</span>
          <span class="task-group-count">${list.length}</span>
        </div>
        <div class="task-group-list">
          ${list.map(renderTaskRow).join('')}
        </div>
      </div>
    `;
  };

  let body = '';
  if (state.scope === 'done') {
    body = renderGroup('完了済み', 'var(--s-done)', doneItems);
  } else {
    const overdue = openItems.filter((t) => isOverdue(t.dueDate, t.startTime));
    const upcoming = openItems.filter((t) => !isOverdue(t.dueDate, t.startTime));

    body = [
      renderGroup('期限超過', 'var(--p-urgent)', overdue),
      renderGroup('予定・未完了', 'var(--accent)', upcoming),
      renderGroup('完了済み', 'var(--s-done)', doneItems),
    ].join('');
  }

  return `
    ${renderQuickAdd()}
    <div class="task-list-container">
      ${body}
    </div>
  `;
}

function renderTaskRow(item) {
  const isDone = item.status === 'done';
  const isSchedule = item.kind === 'schedule';
  const proj = getProject(item.projectId);
  const subTotal = (item.subtasks || []).length;
  const subDone = (item.subtasks || []).filter((s) => s.done).length;
  const dueOverdue = !isDone && isOverdue(item.dueDate, item.startTime);
  const dueToday = !isDone && item.dueDate === getTodayISO();
  const timeRange = formatTimeRange(item.startTime, item.endTime);
  const reminderLabel = getReminderLabel(item.reminderMin);
  const repeatLabel = getRepeatLabel(item.repeat);

  return `
    <div
      class="task-row ${isDone ? 'is-done' : ''} ${ui.selectedTaskId === item.id ? 'is-selected' : ''} ${
        ui.focusedTaskId === item.id ? 'is-focused' : ''
      }"
      data-task-id="${esc(item.id)}"
      data-action="select-task"
    >
      <button
        type="button"
        class="check-btn ${isSchedule ? 'is-schedule' : ''} priority-${esc(item.priority)} ${isDone ? 'checked' : ''}"
        data-action="toggle-done"
        data-id="${esc(item.id)}"
        aria-label="${isDone ? '未完了に戻す' : '完了にする'}"
      >
        ${isDone ? icons.check : ''}
      </button>

      <div class="task-body">
        <div class="task-title-line">
          <span class="kind-badge ${isSchedule ? 'is-schedule' : 'is-task'}">
            ${isSchedule ? '予定' : 'タスク'}
          </span>
          ${
            timeRange
              ? `<span class="time-pill">${icons.clock} ${esc(timeRange)}</span>`
              : ''
          }
          <span class="task-title">${esc(item.title)}</span>
          ${
            item.priority === 'urgent' || item.priority === 'high'
              ? `<span class="priority-badge p-${esc(item.priority)}">${getPriorityLabel(item.priority)}</span>`
              : ''
          }
        </div>

        <div class="task-meta">
          ${
            item.dueDate
              ? `<span class="task-meta-item ${dueOverdue ? 'overdue' : dueToday ? 'today' : ''}">${icons.calendar}${esc(formatDateLabel(item.dueDate))}</span>`
              : ''
          }
          ${
            item.location
              ? `<span class="task-meta-item">${icons.pin}${esc(item.location)}</span>`
              : ''
          }
          ${
            reminderLabel && !isDone
              ? `<span class="task-meta-item">${icons.bell}${esc(reminderLabel)}</span>`
              : ''
          }
          ${
            repeatLabel
              ? `<span class="task-meta-item">${icons.repeat}${esc(repeatLabel)}</span>`
              : ''
          }
          ${
            proj
              ? `<span class="task-meta-item"><span class="project-dot" style="background:${esc(proj.color)};width:7px;height:7px;"></span>${esc(proj.name)}</span>`
              : ''
          }
          ${
            subTotal
              ? `<span class="task-meta-item">${icons.subtask}${subDone}/${subTotal}</span>`
              : ''
          }
          ${
            item.review?.rating
              ? `<span class="review-pill">${icons.starFilled} ${item.review.rating}.0 · 達成 ${item.review.achievement}%</span>`
              : isDone
                ? `<button type="button" class="review-prompt-btn" data-action="open-review-modal" data-id="${esc(item.id)}">${icons.star} 自己評価を記録</button>`
                : ''
          }
          ${(item.tags || []).map((tag) => `<span class="tag-chip">#${esc(tag)}</span>`).join('')}
        </div>
      </div>

      <div class="task-row-actions">
        <button class="icon-btn sm" type="button" data-action="open-review-modal" data-id="${esc(item.id)}" title="事後の自己評価">
          ${item.review?.rating ? icons.starFilled : icons.star}
        </button>
        <button class="icon-btn sm" type="button" data-action="start-timer" data-id="${esc(item.id)}" title="集中タイマー開始">
          ${icons.timer}
        </button>
        <button class="icon-btn sm danger" type="button" data-action="delete-task" data-id="${esc(item.id)}" title="削除">
          ${icons.trash}
        </button>
      </div>
    </div>
  `;
}

function renderBoardView(tasks) {
  return `
    <div class="board">
      ${STATUSES.map((col) => {
        const colTasks = tasks.filter((t) => t.status === col.id);
        return `
          <div class="board-col" data-status="${col.id}">
            <div class="board-col-header">
              <div class="board-col-title">
                <span class="task-group-dot" style="background:${col.color}"></span>
                <span>${esc(col.label)}</span>
              </div>
              <span class="nav-count">${colTasks.length}</span>
            </div>
            <div class="board-col-body" data-drop-status="${col.id}">
              ${
                colTasks.length
                  ? colTasks.map(renderBoardCard).join('')
                  : `<div style="padding:28px 12px;text-align:center;font-size:12.5px;color:var(--text-tertiary);">ここへドラッグして移動できます</div>`
              }
            </div>
            ${
              col.id === 'open'
                ? `<div class="board-add-row">
                    <button class="board-add-btn" type="button" data-action="board-quick-add" data-kind="schedule">
                      ${icons.calendar} 予定を追加
                    </button>
                    <button class="board-add-btn" type="button" data-action="board-quick-add" data-kind="task">
                      ${icons.checkSquare} タスクを追加
                    </button>
                  </div>`
                : ''
            }
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderBoardCard(item) {
  const isDone = item.status === 'done';
  const isSchedule = item.kind === 'schedule';
  const proj = getProject(item.projectId);
  const timeRange = formatTimeRange(item.startTime, item.endTime);

  return `
    <div
      class="board-card ${isDone ? 'is-done' : ''}"
      draggable="true"
      data-task-id="${esc(item.id)}"
      data-action="select-task"
    >
      <div class="board-card-top">
        <button
          type="button"
          class="check-btn ${isSchedule ? 'is-schedule' : ''} priority-${esc(item.priority)} ${isDone ? 'checked' : ''}"
          data-action="toggle-done"
          data-id="${esc(item.id)}"
          aria-label="完了切替"
          style="width:18px;height:18px;margin-top:2px;"
        >
          ${isDone ? icons.check : ''}
        </button>
        <div class="board-card-title">${esc(item.title)}</div>
      </div>

      <div class="board-card-meta">
        <span class="kind-badge ${isSchedule ? 'is-schedule' : 'is-task'}">${isSchedule ? '予定' : 'タスク'}</span>
        ${timeRange ? `<span class="time-pill">${icons.clock} ${esc(timeRange)}</span>` : ''}
        ${item.dueDate ? `<span class="task-meta-item">${esc(formatDateLabel(item.dueDate))}</span>` : ''}
        ${
          proj
            ? `<span class="task-meta-item"><span class="project-dot" style="background:${esc(proj.color)};width:6px;height:6px;"></span>${esc(proj.name)}</span>`
            : ''
        }
        ${
          item.review?.rating
            ? `<span class="review-pill">${icons.starFilled} ${item.review.rating}.0</span>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderCalendarView(tasks) {
  const year = ui.calYear;
  const month = ui.calMonth;
  const firstDay = new Date(year, month, 1);
  const startDow = firstDay.getDay();
  const startDate = new Date(year, month, 1 - startDow);
  const todayISO = getTodayISO();

  const tasksByDate = new Map();
  for (const t of tasks) {
    if (!t.dueDate) continue;
    if (!tasksByDate.has(t.dueDate)) tasksByDate.set(t.dueDate, []);
    tasksByDate.get(t.dueDate).push(t);
  }
  for (const list of tasksByDate.values()) {
    list.sort((a, b) => (a.startTime || '99:99').localeCompare(b.startTime || '99:99'));
  }

  const dowLabels = ['日', '月', '火', '水', '木', '金', '土'];
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    const iso = formatDateISO(d);
    const isOutside = d.getMonth() !== month;
    const isToday = iso === todayISO;
    const isSelected = iso === ui.calSelectedDate;
    const dayTasks = tasksByDate.get(iso) || [];
    cells.push(`
      <div
        class="calendar-cell ${isOutside ? 'is-outside' : ''} ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected-day' : ''}"
        data-action="cal-select-day"
        data-date="${iso}"
      >
        <div class="calendar-cell-top">
          <span class="cal-day-num">${d.getDate()}</span>
          <button class="cal-add-day" type="button" data-action="cal-add-schedule" data-date="${iso}" title="この日に予定を追加">
            ${icons.plus}
          </button>
        </div>
        ${dayTasks
          .slice(0, 3)
          .map(
            (t) => `
              <button
                type="button"
                class="cal-task-chip ${t.kind === 'schedule' ? 'is-schedule' : ''} ${t.status === 'done' ? 'is-done' : ''}"
                data-action="select-task"
                data-task-id="${esc(t.id)}"
                title="${esc(t.title)}"
              >
                ${t.startTime ? `<span class="cal-chip-time">${esc(t.startTime)}</span>` : ''}
                <span style="overflow:hidden;text-overflow:ellipsis;">${esc(t.title)}</span>
              </button>
            `
          )
          .join('')}
        ${dayTasks.length > 3 ? `<span style="font-size:10.5px;color:var(--text-tertiary);padding-left:4px;">他 ${dayTasks.length - 3}件</span>` : ''}
      </div>
    `);
  }

  const selectedDayItems = tasksByDate.get(ui.calSelectedDate) || [];

  return `
    <div class="calendar-layout">
      <div class="calendar-wrap">
        <div class="calendar-header">
          <h2 class="calendar-month-title">${year}年 ${month + 1}月</h2>
          <div style="display:flex;align-items:center;gap:6px;">
            <button class="btn btn-outline btn-sm" type="button" data-action="cal-prev">${icons.chevronLeft}</button>
            <button class="btn btn-outline btn-sm" type="button" data-action="cal-today">今月</button>
            <button class="btn btn-outline btn-sm" type="button" data-action="cal-next">${icons.chevronRight}</button>
          </div>
        </div>
        <div class="calendar-grid">
          ${dowLabels.map((l) => `<div class="calendar-dow">${l}</div>`).join('')}
          ${cells.join('')}
        </div>
      </div>

      <aside class="day-agenda-panel" aria-label="選択日のタイムライン">
        <div class="day-agenda-header">
          <h3>${esc(formatDateLabel(ui.calSelectedDate))} (${esc(ui.calSelectedDate)})</h3>
          <button class="btn btn-schedule btn-sm" type="button" data-action="cal-add-schedule" data-date="${esc(ui.calSelectedDate)}">
            ${icons.plus} 予定
          </button>
        </div>
        <div class="day-agenda-list">
          ${
            selectedDayItems.length
              ? selectedDayItems
                  .map((item) => {
                    const isDone = item.status === 'done';
                    return `
                      <div class="agenda-item" data-action="select-task" data-task-id="${esc(item.id)}">
                        <div class="agenda-time-col ${item.startTime ? '' : 'is-all-day'}">
                          ${
                            item.startTime
                              ? `<div>${esc(item.startTime)}</div>${item.endTime ? `<div style="opacity:0.65;font-weight:500;">${esc(item.endTime)}</div>` : ''}`
                              : '終日'
                          }
                        </div>
                        <div style="flex:1;min-width:0;">
                          <div style="display:flex;align-items:center;gap:5px;margin-bottom:3px;">
                            <span class="kind-badge ${item.kind === 'schedule' ? 'is-schedule' : 'is-task'}">${item.kind === 'schedule' ? '予定' : 'タスク'}</span>
                            ${isDone ? `<span class="tag-chip" style="color:var(--s-done);background:var(--s-done-bg);">完了</span>` : ''}
                          </div>
                          <div style="font-weight:600;font-size:13.5px;${isDone ? 'text-decoration:line-through;color:var(--text-tertiary);' : ''}">${esc(item.title)}</div>
                          ${item.location ? `<div style="font-size:11.5px;color:var(--text-tertiary);margin-top:2px;">${esc(item.location)}</div>` : ''}
                        </div>
                      </div>
                    `;
                  })
                  .join('')
              : `<div style="padding:36px 14px;text-align:center;color:var(--text-tertiary);font-size:13px;">この日の予定・タスクはありません</div>`
          }
        </div>
      </aside>
    </div>
  `;
}

function renderReviewView() {
  const stats = computeReviewStats(state.tasks);

  return `
    <div class="review-container">
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label">平均自己評価</div>
          <div class="stat-value" style="color:var(--star-color);">
            ${stats.reviewedCount ? stats.avgRating.toFixed(1) : '—'}
            <span class="stat-sub">/ 5.0</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label">平均達成度</div>
          <div class="stat-value">
            ${stats.reviewedCount ? `${stats.avgAchievement}%` : '—'}
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label">完了済み合計</div>
          <div class="stat-value">
            ${stats.totalDone}
            <span class="stat-sub">予定 ${stats.doneSchedules} / タスク ${stats.doneTasks}</span>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label">振り返り記録率</div>
          <div class="stat-value">
            ${stats.totalDone ? `${Math.round((stats.reviewedCount / stats.totalDone) * 100)}%` : '0%'}
            <span class="stat-sub">${stats.reviewedCount}/${stats.totalDone}件</span>
          </div>
        </div>
      </div>

      ${
        stats.unreviewed.length
          ? `<div class="task-group">
              <div class="task-group-header">
                <span class="task-group-dot" style="background:var(--star-color)"></span>
                <span>まだ評価していない完了済みアイテム</span>
                <span class="task-group-count">${stats.unreviewed.length}</span>
              </div>
              <div class="task-group-list">
                ${stats.unreviewed
                  .map(
                    (item) => `
                      <div class="task-row" data-action="open-review-modal" data-id="${esc(item.id)}">
                        <div class="task-body">
                          <div class="task-title-line">
                            <span class="kind-badge ${item.kind === 'schedule' ? 'is-schedule' : 'is-task'}">${item.kind === 'schedule' ? '予定' : 'タスク'}</span>
                            ${item.startTime ? `<span class="time-pill">${icons.clock} ${esc(formatTimeRange(item.startTime, item.endTime))}</span>` : ''}
                            <span class="task-title">${esc(item.title)}</span>
                          </div>
                        </div>
                        <button type="button" class="btn btn-outline btn-sm" data-action="open-review-modal" data-id="${esc(item.id)}">
                          ${icons.star} 評価する
                        </button>
                      </div>
                    `
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }

      <div class="task-group">
        <div class="task-group-header">
          <span class="task-group-dot" style="background:var(--s-done)"></span>
          <span>自己評価・振り返りログ</span>
          <span class="task-group-count">${stats.reviewed.length}</span>
        </div>

        ${
          stats.reviewed.length
            ? `<div style="display:flex;flex-direction:column;gap:10px;">
                ${stats.reviewed
                  .map((item) => {
                    const mood = getMoodMeta(item.review.mood);
                    const timeRange = formatTimeRange(item.startTime, item.endTime);
                    return `
                      <div class="review-card" data-action="select-task" data-task-id="${esc(item.id)}">
                        <div class="review-card-head">
                          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
                            <span class="kind-badge ${item.kind === 'schedule' ? 'is-schedule' : 'is-task'}">${item.kind === 'schedule' ? '予定' : 'タスク'}</span>
                            ${timeRange ? `<span class="time-pill">${icons.clock} ${esc(timeRange)}</span>` : ''}
                            <strong style="font-size:14.5px;">${esc(item.title)}</strong>
                          </div>
                          <div style="display:flex;align-items:center;gap:8px;">
                            <span class="review-pill">${icons.starFilled} ${item.review.rating}.0 · 達成 ${item.review.achievement}%</span>
                            ${mood ? `<span class="tag-chip">${esc(mood.emoji)} ${esc(mood.label)}</span>` : ''}
                          </div>
                        </div>
                        ${
                          item.review.note
                            ? `<div class="review-note-box">${esc(item.review.note)}</div>`
                            : ''
                        }
                        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--text-tertiary);">
                          <span>${item.dueDate ? formatDateLabel(item.dueDate) : ''}</span>
                          <span>評価日時: ${formatRelativeTime(item.review.reviewedAt)}</span>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>`
            : `<div class="empty-state">
                <div class="empty-state-icon">${icons.star}</div>
                <h3>まだ振り返り記録がありません</h3>
                <p>予定やタスクを完了したあと、「自己評価する」から達成度やメモを残せます。</p>
              </div>`
        }
      </div>
    </div>
  `;
}

function renderDrawer() {
  const item = ui.selectedTaskId ? getTask(ui.selectedTaskId) : null;
  if (!item) {
    return `
      <div class="drawer-backdrop" data-action="close-drawer"></div>
      <aside class="drawer" aria-hidden="true"></aside>
    `;
  }

  const isDone = item.status === 'done';
  const subTotal = (item.subtasks || []).length;
  const subDone = (item.subtasks || []).filter((s) => s.done).length;
  const subPct = subTotal ? Math.round((subDone / subTotal) * 100) : 0;
  const currentRating = item.review?.rating || 0;
  const currentAchievement = item.review?.achievement ?? 80;
  const currentMood = item.review?.mood || 'good';

  return `
    <div class="drawer-backdrop open" data-action="close-drawer"></div>
    <aside class="drawer open" aria-label="詳細パネル" data-task-id="${esc(item.id)}">
      <div class="drawer-header">
        <button class="btn ${isDone ? 'btn-outline' : 'btn-primary'} btn-sm" type="button" data-action="toggle-done" data-id="${esc(item.id)}">
          ${isDone ? `${icons.check} 完了済み` : `${icons.doneCircle} 完了にする`}
        </button>
        <div class="drawer-header-actions">
          <button class="icon-btn sm" type="button" data-action="start-timer" data-id="${esc(item.id)}" title="集中タイマー開始">
            ${icons.timer}
          </button>
          <button class="icon-btn sm" type="button" data-action="duplicate-task" data-id="${esc(item.id)}" title="複製">
            ${icons.copy}
          </button>
          <button class="icon-btn sm danger" type="button" data-action="delete-task" data-id="${esc(item.id)}" title="削除">
            ${icons.trash}
          </button>
          <button class="icon-btn sm" type="button" data-action="close-drawer" title="閉じる (Esc)">
            ${icons.close}
          </button>
        </div>
      </div>

      <div class="drawer-body">
        <textarea
          id="drawer-title-input"
          class="drawer-title-input"
          rows="2"
          placeholder="タイトル"
          data-field="title"
          data-id="${esc(item.id)}"
        >${esc(item.title)}</textarea>

        <div class="drawer-grid">
          <label class="drawer-label" for="drawer-kind">種別</label>
          <select id="drawer-kind" class="drawer-control" data-field="kind" data-id="${esc(item.id)}">
            <option value="schedule" ${item.kind === 'schedule' ? 'selected' : ''}>予定（スケジュール）</option>
            <option value="task" ${item.kind === 'task' ? 'selected' : ''}>タスク（ToDo）</option>
          </select>

          <label class="drawer-label" for="drawer-status">状態</label>
          <select id="drawer-status" class="drawer-control" data-field="status" data-id="${esc(item.id)}">
            ${STATUSES.map(
              (s) => `<option value="${s.id}" ${item.status === s.id ? 'selected' : ''}>${s.label}</option>`
            ).join('')}
          </select>

          <label class="drawer-label" for="drawer-due">日付</label>
          <input id="drawer-due" class="drawer-control" type="date" value="${esc(item.dueDate || '')}" data-field="dueDate" data-id="${esc(item.id)}" />

          <label class="drawer-label">時間</label>
          <div class="drawer-time-row">
            <input id="drawer-start-time" class="drawer-control" type="time" value="${esc(item.startTime || '')}" data-field="startTime" data-id="${esc(item.id)}" aria-label="開始時刻" />
            <span style="color:var(--text-tertiary);font-size:12px;">〜</span>
            <input id="drawer-end-time" class="drawer-control" type="time" value="${esc(item.endTime || '')}" data-field="endTime" data-id="${esc(item.id)}" aria-label="終了時刻" />
          </div>

          <label class="drawer-label" for="drawer-reminder">通知</label>
          <select id="drawer-reminder" class="drawer-control" data-field="reminderMin" data-id="${esc(item.id)}">
            ${REMINDER_OPTIONS.map(
              (o) =>
                `<option value="${o.value}" ${
                  (item.reminderMin === null || item.reminderMin === undefined ? '' : String(item.reminderMin)) === o.value
                    ? 'selected'
                    : ''
                }>${o.label}</option>`
            ).join('')}
          </select>

          <label class="drawer-label" for="drawer-repeat">繰り返し</label>
          <select id="drawer-repeat" class="drawer-control" data-field="repeat" data-id="${esc(item.id)}">
            ${REPEAT_OPTIONS.map(
              (o) => `<option value="${o.value}" ${item.repeat === o.value ? 'selected' : ''}>${o.label}</option>`
            ).join('')}
          </select>

          <label class="drawer-label" for="drawer-location">場所 / URL</label>
          <input id="drawer-location" class="drawer-control" type="text" value="${esc(item.location || '')}" placeholder="例: 会議室A / Zoomリンク" data-field="location" data-id="${esc(item.id)}" />

          <label class="drawer-label" for="drawer-priority">優先度</label>
          <select id="drawer-priority" class="drawer-control" data-field="priority" data-id="${esc(item.id)}">
            ${PRIORITIES.map(
              (p) => `<option value="${p.id}" ${item.priority === p.id ? 'selected' : ''}>${p.label}</option>`
            ).join('')}
          </select>

          <label class="drawer-label" for="drawer-project">プロジェクト</label>
          <select id="drawer-project" class="drawer-control" data-field="projectId" data-id="${esc(item.id)}">
            <option value="">なし</option>
            ${state.projects
              .map(
                (p) => `<option value="${esc(p.id)}" ${item.projectId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`
              )
              .join('')}
          </select>

          <label class="drawer-label" for="drawer-tags">タグ</label>
          <input id="drawer-tags" class="drawer-control" type="text" value="${esc((item.tags || []).join(', '))}" placeholder="カンマ区切り (例: MTG, 重要)" data-field="tags" data-id="${esc(item.id)}" />
        </div>

        <div>
          <div class="drawer-section-title">
            <span>詳細メモ</span>
          </div>
          <textarea
            id="drawer-desc-input"
            class="drawer-desc"
            placeholder="背景・準備物・メモなど…"
            data-field="description"
            data-id="${esc(item.id)}"
          >${esc(item.description || '')}</textarea>
        </div>

        <div>
          <div class="drawer-section-title">
            <span>事後の自己評価・振り返り</span>
            ${currentRating ? `<span class="review-pill">${icons.starFilled} ${currentRating}.0</span>` : ''}
          </div>
          <div class="review-box">
            <div>
              <div class="field-label">満足度・評価（★1〜5）</div>
              <div class="star-picker">
                ${[1, 2, 3, 4, 5]
                  .map(
                    (n) => `
                      <button
                        type="button"
                        class="star-btn ${n <= currentRating ? 'active' : ''}"
                        data-action="drawer-set-rating"
                        data-id="${esc(item.id)}"
                        data-rating="${n}"
                        aria-label="${n}つ星"
                      >
                        ${n <= currentRating ? icons.starFilled : icons.star}
                      </button>
                    `
                  )
                  .join('')}
              </div>
            </div>

            <div>
              <div class="field-label">達成度</div>
              <div class="range-row">
                <input
                  id="drawer-review-achievement"
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value="${currentAchievement}"
                  data-review-field="achievement"
                  data-id="${esc(item.id)}"
                />
                <span class="range-val" id="drawer-review-achievement-val">${currentAchievement}%</span>
              </div>
            </div>

            <div>
              <div class="field-label">手応え</div>
              <div class="mood-picker">
                ${MOODS.map(
                  (m) => `
                    <button
                      type="button"
                      class="mood-btn ${currentMood === m.id && item.review ? 'active' : ''}"
                      data-action="drawer-set-mood"
                      data-id="${esc(item.id)}"
                      data-mood="${m.id}"
                    >
                      <span>${m.emoji}</span> ${m.label}
                    </button>
                  `
                ).join('')}
              </div>
            </div>

            <div>
              <label class="field-label" for="drawer-review-note">振り返りメモ</label>
              <textarea
                id="drawer-review-note"
                class="drawer-desc"
                style="min-height:74px;background:var(--bg-surface);"
                placeholder="うまくいった点・次回改善したいこと…"
                data-review-field="note"
                data-id="${esc(item.id)}"
              >${esc(item.review?.note || '')}</textarea>
            </div>
          </div>
        </div>

        <div>
          <div class="drawer-section-title">
            <span>サブタスク</span>
            <span class="nav-count">${subDone}/${subTotal}</span>
          </div>
          ${
            subTotal
              ? `<div class="progress-track" style="margin-bottom:8px;"><div class="progress-fill" style="width:${subPct}%"></div></div>`
              : ''
          }
          <div class="subtask-list">
            ${(item.subtasks || [])
              .map(
                (s) => `
                  <div class="subtask-item ${s.done ? 'done' : ''}">
                    <button
                      type="button"
                      class="check-btn ${s.done ? 'checked' : ''}"
                      data-action="toggle-subtask"
                      data-task-id="${esc(item.id)}"
                      data-subtask-id="${esc(s.id)}"
                      style="width:16px;height:16px;margin:0;"
                    >
                      ${s.done ? icons.check : ''}
                    </button>
                    <span class="subtask-text">${esc(s.title)}</span>
                    <button
                      type="button"
                      class="icon-btn sm danger"
                      data-action="delete-subtask"
                      data-task-id="${esc(item.id)}"
                      data-subtask-id="${esc(s.id)}"
                      style="width:22px;height:22px;"
                    >
                      ${icons.close}
                    </button>
                  </div>
                `
              )
              .join('')}
          </div>
          <form class="subtask-add-row" id="subtask-add-form" data-task-id="${esc(item.id)}">
            <input id="subtask-add-input" type="text" placeholder="サブタスクを追加…" autocomplete="off" />
            <button class="btn btn-outline btn-sm" type="submit">追加</button>
          </form>
        </div>
      </div>

      <div class="drawer-footer">
        <span>作成: ${formatRelativeTime(item.createdAt)}</span>
        <span>更新: ${formatRelativeTime(item.updatedAt)}</span>
      </div>
    </aside>
  `;
}

function renderFocusBar() {
  if (!ui.timer.taskId) return '<div id="focus-bar" style="display:none"></div>';
  const item = getTask(ui.timer.taskId);
  if (!item) return '<div id="focus-bar" style="display:none"></div>';
  return `
    <div id="focus-bar" class="focus-bar" role="region" aria-label="集中タイマー">
      <span style="display:inline-flex;opacity:0.8;">${icons.timer}</span>
      <span id="focus-time-display" class="focus-time">${formatMMSS(ui.timer.secondsLeft)}</span>
      <span class="focus-task-name">${esc(item.title)}</span>
      <div style="display:flex;align-items:center;gap:2px;">
        <button class="icon-btn sm" type="button" data-action="${ui.timer.running ? 'pause-timer' : 'resume-timer'}" title="${ui.timer.running ? '一時停止' : '再開'}">
          ${ui.timer.running ? icons.pause : icons.play}
        </button>
        <button class="icon-btn sm" type="button" data-action="reset-timer" title="リセット">
          ${icons.reset}
        </button>
        <button class="icon-btn sm" type="button" data-action="stop-timer" title="終了">
          ${icons.close}
        </button>
      </div>
    </div>
  `;
}

function renderModal() {
  if (!ui.modal) return '';

  if (ui.modal === 'palette') {
    const items = getPaletteItems();
    if (ui.paletteIndex >= items.length) ui.paletteIndex = 0;

    let lastGroup = '';
    const listHtml = items
      .map((item, idx) => {
        const groupHeader =
          item.group !== lastGroup
            ? `<div class="palette-group-label">${esc(item.group)}</div>`
            : '';
        lastGroup = item.group;
        return `
          ${groupHeader}
          <button
            type="button"
            class="palette-item ${idx === ui.paletteIndex ? 'active' : ''}"
            data-action="palette-run"
            data-index="${idx}"
          >
            <span style="display:inline-flex;color:var(--text-tertiary);">${item.icon || ''}</span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.label)}</span>
            ${item.meta ? `<span class="palette-item-meta">${esc(item.meta)}</span>` : ''}
          </button>
        `;
      })
      .join('');

    return `
      <div class="modal-overlay" data-action="close-modal">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="コマンドパレット" data-stop-prop>
          <div class="palette-input-wrap">
            <span style="display:inline-flex;color:var(--text-tertiary);">${icons.search}</span>
            <input
              id="palette-input"
              class="palette-input"
              type="text"
              placeholder="コマンド検索、または予定・タスク名を入力…"
              value="${esc(ui.paletteQuery)}"
              autocomplete="off"
            />
            <kbd>Esc</kbd>
          </div>
          <div class="palette-list">
            ${listHtml || '<div style="padding:18px;text-align:center;color:var(--text-tertiary);">該当する項目がありません</div>'}
          </div>
        </div>
      </div>
    `;
  }

  if (ui.modal === 'review') {
    const item = getTask(ui.reviewModalTaskId);
    if (!item) return '';
    const d = ui.reviewDraft;
    return `
      <div class="modal-overlay" data-action="close-modal">
        <form class="modal-card" id="review-modal-form" role="dialog" aria-modal="true" aria-label="事後の自己評価" data-stop-prop style="width:min(460px,100%)">
          <div class="modal-header">
            <h2>事後の自己評価</h2>
            <button class="icon-btn sm" type="button" data-action="close-modal">${icons.close}</button>
          </div>
          <div class="modal-body">
            <div style="display:flex;align-items:center;gap:7px;">
              <span class="kind-badge ${item.kind === 'schedule' ? 'is-schedule' : 'is-task'}">${item.kind === 'schedule' ? '予定' : 'タスク'}</span>
              <strong style="font-size:14.5px;">${esc(item.title)}</strong>
            </div>

            <div>
              <span class="field-label">満足度・評価</span>
              <div class="star-picker">
                ${[1, 2, 3, 4, 5]
                  .map(
                    (n) => `
                      <button
                        type="button"
                        class="star-btn ${n <= d.rating ? 'active' : ''}"
                        data-action="modal-set-rating"
                        data-rating="${n}"
                      >
                        ${n <= d.rating ? icons.starFilled : icons.star}
                      </button>
                    `
                  )
                  .join('')}
              </div>
            </div>

            <div>
              <span class="field-label">達成度</span>
              <div class="range-row">
                <input id="modal-review-achievement" type="range" min="0" max="100" step="5" value="${d.achievement}" />
                <span class="range-val" id="modal-review-achievement-val">${d.achievement}%</span>
              </div>
            </div>

            <div>
              <span class="field-label">手応え</span>
              <div class="mood-picker">
                ${MOODS.map(
                  (m) => `
                    <button
                      type="button"
                      class="mood-btn ${d.mood === m.id ? 'active' : ''}"
                      data-action="modal-set-mood"
                      data-mood="${m.id}"
                    >
                      <span>${m.emoji}</span> ${m.label}
                    </button>
                  `
                ).join('')}
              </div>
            </div>

            <div>
              <label class="field-label" for="modal-review-note">振り返りメモ（良かった点・改善点）</label>
              <textarea id="modal-review-note" class="drawer-desc" placeholder="次回の自分に伝えたいことや反省点を記録…">${esc(d.note)}</textarea>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" data-action="close-modal">あとで</button>
            <button class="btn btn-primary" type="submit" id="save-review-btn">評価を保存</button>
          </div>
        </form>
      </div>
    `;
  }

  if (ui.modal === 'notifications') {
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    const permText =
      perm === 'granted'
        ? '許可済み'
        : perm === 'denied'
          ? 'ブロック中（ブラウザ設定で変更可）'
          : perm === 'default'
            ? '未許可'
            : '非対応（アプリ内通知のみ）';
    return `
      <div class="modal-overlay" data-action="close-modal">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="通知設定" data-stop-prop style="width:min(440px,100%)">
          <div class="modal-header">
            <h2>通知・リマインダー設定</h2>
            <button class="icon-btn sm" type="button" data-action="close-modal">${icons.close}</button>
          </div>
          <div class="modal-body">
            <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-app);border:1px solid var(--border);">
              <div>
                <div style="font-weight:600;font-size:13.5px;">リマインダー通知</div>
                <div style="font-size:12px;color:var(--text-tertiary);">ブラウザ権限: ${permText}</div>
              </div>
              <button
                type="button"
                id="toggle-notif-btn"
                class="btn ${state.settings.notificationsEnabled ? 'btn-schedule' : 'btn-outline'} btn-sm"
                data-action="toggle-notifications"
              >
                ${state.settings.notificationsEnabled ? 'ON（有効）' : 'OFF → 有効にする'}
              </button>
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-radius:var(--radius-sm);background:var(--bg-app);border:1px solid var(--border);">
              <div>
                <div style="font-weight:600;font-size:13.5px;">通知サウンド（チャイム）</div>
                <div style="font-size:12px;color:var(--text-tertiary);">通知時・タイマー終了時に軽い音を鳴らします</div>
              </div>
              <button
                type="button"
                class="btn ${state.settings.soundEnabled ? 'btn-primary' : 'btn-outline'} btn-sm"
                data-action="toggle-sound"
              >
                ${state.settings.soundEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div style="font-size:12px;color:var(--text-tertiary);line-height:1.6;">
              ※ 予定に開始時刻と通知タイミング（開始5分前・15分前など）を設定しておくと、アプリを開いている間に自動でお知らせします。
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline" type="button" id="test-notif-btn" data-action="test-notification">テスト通知を送る</button>
            <button class="btn btn-primary" type="button" data-action="close-modal">閉じる</button>
          </div>
        </div>
      </div>
    `;
  }

  if (ui.modal === 'new_project') {
    return `
      <div class="modal-overlay" data-action="close-modal">
        <form class="modal-card" id="new-project-form" role="dialog" aria-modal="true" aria-label="新しいプロジェクト" data-stop-prop style="width:min(420px,100%)">
          <div class="modal-header">
            <h2>新しいプロジェクト</h2>
            <button class="icon-btn sm" type="button" data-action="close-modal">${icons.close}</button>
          </div>
          <div class="modal-body">
            <div>
              <label class="field-label" for="new-project-name">プロジェクト名</label>
              <input id="new-project-name" class="text-input" type="text" placeholder="例: 副業・資格勉強" required autocomplete="off" />
            </div>
            <div>
              <span class="field-label">カラー</span>
              <div class="color-swatches">
                ${PROJECT_COLORS.map(
                  (c) => `
                    <button
                      type="button"
                      class="color-swatch ${ui.newProjectColor === c ? 'selected' : ''}"
                      style="background:${c}"
                      data-action="pick-project-color"
                      data-color="${c}"
                      aria-label="${c}"
                    ></button>
                  `
                ).join('')}
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" data-action="close-modal">キャンセル</button>
            <button class="btn btn-primary" type="submit">作成</button>
          </div>
        </form>
      </div>
    `;
  }

  if (ui.modal === 'shortcuts') {
    const shortcuts = [
      ['コマンドパレット', '⌘/Ctrl + K'],
      ['元に戻す', '⌘/Ctrl + Z'],
      ['新規登録にフォーカス', 'N'],
      ['検索にフォーカス', '/'],
      ['リスト / ボード / カレンダー / 振り返り', '1 / 2 / 3 / 4'],
      ['上下に移動', 'J / K'],
      ['完了を切り替え', 'Space'],
      ['詳細を開く', 'Enter'],
      ['閉じる / 解除', 'Esc'],
      ['このヘルプを表示', '?'],
    ];
    return `
      <div class="modal-overlay" data-action="close-modal">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="ショートカット一覧" data-stop-prop style="width:min(500px,100%)">
          <div class="modal-header">
            <h2>キーボードショートカット</h2>
            <button class="icon-btn sm" type="button" data-action="close-modal">${icons.close}</button>
          </div>
          <div class="modal-body">
            <div class="shortcuts-grid">
              ${shortcuts
                .map(
                  ([label, keys]) => `
                    <div class="shortcut-row">
                      <span>${esc(label)}</span>
                      <kbd>${esc(keys)}</kbd>
                    </div>
                  `
                )
                .join('')}
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-primary" type="button" data-action="close-modal">閉じる</button>
          </div>
        </div>
      </div>
    `;
  }

  return '';
}

// ---------- Event Delegation ----------
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-stop-prop]') && !e.target.closest('[data-action]')) {
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;

  const action = actionEl.dataset.action;

  if (action === 'close-modal' && e.target !== actionEl && !actionEl.closest('button')) {
    return;
  }

  switch (action) {
    case 'toggle-theme':
      toggleTheme();
      break;
    case 'toggle-mobile-menu':
      ui.mobileMenuOpen = !ui.mobileMenuOpen;
      render();
      break;
    case 'close-mobile-menu':
      ui.mobileMenuOpen = false;
      render();
      break;
    case 'open-palette':
      ui.modal = 'palette';
      ui.paletteQuery = '';
      ui.paletteIndex = 0;
      render();
      setTimeout(() => document.getElementById('palette-input')?.focus(), 20);
      break;
    case 'open-shortcuts':
      ui.modal = 'shortcuts';
      render();
      break;
    case 'open-notifications':
      ui.modal = 'notifications';
      render();
      break;
    case 'toggle-notifications':
      if (state.settings.notificationsEnabled) disableNotifications();
      else enableNotifications();
      break;
    case 'toggle-sound':
      state.settings.soundEnabled = !state.settings.soundEnabled;
      commit();
      if (state.settings.soundEnabled) playChime();
      break;
    case 'test-notification':
      sendBrowserNotification('Tact テスト通知', '予定のリマインダーはこのように表示されます。');
      showToast('🔔 テスト通知を送信しました');
      break;
    case 'open-new-project':
      ui.modal = 'new_project';
      ui.newProjectColor = PROJECT_COLORS[0];
      render();
      setTimeout(() => document.getElementById('new-project-name')?.focus(), 20);
      break;
    case 'pick-project-color':
      ui.newProjectColor = actionEl.dataset.color;
      render();
      break;
    case 'close-modal':
      closeModal();
      break;
    case 'palette-run': {
      const items = getPaletteItems();
      const item = items[Number(actionEl.dataset.index)];
      if (item) item.run();
      break;
    }
    case 'set-scope':
      state.scope = actionEl.dataset.scope;
      if (state.view === 'review') state.view = 'list';
      if (state.scope === 'schedules') ui.draftKind = 'schedule';
      if (state.scope === 'tasks') ui.draftKind = 'task';
      ui.mobileMenuOpen = false;
      ui.focusedTaskId = null;
      commit();
      break;
    case 'set-view':
      state.view = actionEl.dataset.view;
      ui.mobileMenuOpen = false;
      commit();
      break;
    case 'set-draft-kind':
      ui.draftKind = actionEl.dataset.kind;
      if (ui.draftKind === 'schedule' && !ui.draftDate) ui.draftDate = getTodayISO();
      render();
      setTimeout(() => document.getElementById('quick-add-input')?.focus(), 10);
      break;
    case 'clear-search':
      ui.search = '';
      render();
      document.getElementById('search-input')?.focus();
      break;
    case 'reset-filters':
      ui.search = '';
      ui.kindFilter = 'all';
      ui.priorityFilter = 'all';
      ui.tagFilter = 'all';
      render();
      break;
    case 'select-task': {
      if (e.target.closest('button') && e.target.closest('button') !== actionEl) return;
      const tid = actionEl.dataset.taskId || actionEl.dataset.id;
      if (tid) {
        ui.selectedTaskId = tid;
        ui.focusedTaskId = tid;
        render();
      }
      break;
    }
    case 'close-drawer':
      ui.selectedTaskId = null;
      render();
      break;
    case 'toggle-done':
      e.stopPropagation();
      toggleTaskDone(actionEl.dataset.id);
      break;
    case 'delete-task':
      e.stopPropagation();
      deleteTask(actionEl.dataset.id);
      break;
    case 'duplicate-task':
      duplicateTask(actionEl.dataset.id);
      break;
    case 'delete-project':
      e.stopPropagation();
      deleteProject(actionEl.dataset.id);
      break;
    case 'open-review-modal':
      e.stopPropagation();
      openReviewModal(actionEl.dataset.id);
      break;
    case 'modal-set-rating':
      ui.reviewDraft.rating = Number(actionEl.dataset.rating);
      render();
      break;
    case 'modal-set-mood':
      ui.reviewDraft.mood = actionEl.dataset.mood;
      render();
      break;
    case 'drawer-set-rating': {
      const item = getTask(actionEl.dataset.id);
      if (item) {
        item.review = {
          rating: Number(actionEl.dataset.rating),
          achievement: item.review?.achievement ?? 80,
          mood: item.review?.mood || 'good',
          note: item.review?.note || '',
          reviewedAt: Date.now(),
        };
        item.updatedAt = Date.now();
        commit();
      }
      break;
    }
    case 'drawer-set-mood': {
      const item = getTask(actionEl.dataset.id);
      if (item) {
        item.review = {
          rating: item.review?.rating || 4,
          achievement: item.review?.achievement ?? 80,
          mood: actionEl.dataset.mood,
          note: item.review?.note || '',
          reviewedAt: Date.now(),
        };
        item.updatedAt = Date.now();
        commit();
      }
      break;
    }
    case 'toggle-subtask': {
      const item = getTask(actionEl.dataset.taskId);
      const sub = item?.subtasks?.find((s) => s.id === actionEl.dataset.subtaskId);
      if (sub) {
        sub.done = !sub.done;
        item.updatedAt = Date.now();
        commit();
      }
      break;
    }
    case 'delete-subtask': {
      const item = getTask(actionEl.dataset.taskId);
      if (item) {
        item.subtasks = (item.subtasks || []).filter((s) => s.id !== actionEl.dataset.subtaskId);
        item.updatedAt = Date.now();
        commit();
      }
      break;
    }
    case 'board-quick-add': {
      const kind = actionEl.dataset.kind || 'task';
      const created = addItem({
        kind,
        title: kind === 'schedule' ? '新しい予定' : '新しいタスク',
        dueDate: kind === 'schedule' ? getTodayISO() : '',
        startTime: kind === 'schedule' ? '10:00' : '',
        endTime: kind === 'schedule' ? '11:00' : '',
        reminderMin: kind === 'schedule' ? 15 : null,
      });
      if (created) {
        ui.selectedTaskId = created.id;
        render();
        setTimeout(() => {
          const inp = document.getElementById('drawer-title-input');
          inp?.focus();
          inp?.select();
        }, 30);
      }
      break;
    }
    case 'cal-select-day':
      if (e.target.closest('button')) return;
      ui.calSelectedDate = actionEl.dataset.date;
      render();
      break;
    case 'cal-prev':
      if (ui.calMonth === 0) {
        ui.calMonth = 11;
        ui.calYear -= 1;
      } else ui.calMonth -= 1;
      render();
      break;
    case 'cal-next':
      if (ui.calMonth === 11) {
        ui.calMonth = 0;
        ui.calYear += 1;
      } else ui.calMonth += 1;
      render();
      break;
    case 'cal-today': {
      const now = new Date();
      ui.calYear = now.getFullYear();
      ui.calMonth = now.getMonth();
      ui.calSelectedDate = getTodayISO();
      render();
      break;
    }
    case 'cal-add-schedule': {
      e.stopPropagation();
      const date = actionEl.dataset.date || getTodayISO();
      ui.calSelectedDate = date;
      const created = addItem({
        kind: 'schedule',
        title: '新しい予定',
        dueDate: date,
        startTime: '10:00',
        endTime: '11:00',
        reminderMin: 15,
      });
      if (created) {
        ui.selectedTaskId = created.id;
        render();
        setTimeout(() => {
          const inp = document.getElementById('drawer-title-input');
          inp?.focus();
          inp?.select();
        }, 30);
      }
      break;
    }
    case 'start-timer':
      e.stopPropagation();
      startTimer(actionEl.dataset.id);
      break;
    case 'pause-timer':
      pauseTimer();
      break;
    case 'resume-timer':
      if (ui.timer.taskId) startTimer(ui.timer.taskId);
      break;
    case 'reset-timer':
      resetTimer();
      break;
    case 'stop-timer':
      stopTimer();
      break;
    case 'export-json':
      exportJSON();
      break;
    case 'import-json':
      triggerImportJSON();
      break;
    case 'undo':
      performUndo();
      break;
    case 'install-app':
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.then((choice) => {
          if (choice.outcome === 'accepted') {
            showToast('Tact をインストールしています…');
          }
          deferredInstallPrompt = null;
          render();
        });
      }
      break;
    default:
      break;
  }
});

document.addEventListener('submit', (e) => {
  if (e.target.id === 'quick-add-form') {
    e.preventDefault();
    const input = document.getElementById('quick-add-input');
    const raw = input?.value || '';
    const parsed = parseQuickInput(raw);
    if (!parsed.title) return;

    const dateEl = document.getElementById('draft-date');
    const startEl = document.getElementById('draft-start-time');
    const endEl = document.getElementById('draft-end-time');
    const remEl = document.getElementById('draft-reminder');
    const repEl = document.getElementById('draft-repeat');
    const prioEl = document.getElementById('draft-priority');
    const projEl = document.getElementById('draft-project');

    const startTime = parsed.startTime || startEl?.value || '';
    const endTime = parsed.endTime || endEl?.value || '';

    const created = addItem({
      kind: ui.draftKind,
      title: parsed.title,
      tags: parsed.tags,
      priority: parsed.priority || prioEl?.value || 'medium',
      projectId: projEl?.value ?? '',
      dueDate: parsed.dueDate || dateEl?.value || '',
      startTime: ui.draftKind === 'schedule' ? startTime : '',
      endTime: ui.draftKind === 'schedule' ? endTime : '',
      reminderMin: remEl?.value !== '' ? Number(remEl.value) : null,
      repeat: repEl?.value || 'none',
    });

    if (created) {
      showToast(`${created.kind === 'schedule' ? '予定' : 'タスク'}「${created.title}」を追加しました`);
      setTimeout(() => document.getElementById('quick-add-input')?.focus(), 10);
    }
  }

  if (e.target.id === 'review-modal-form') {
    e.preventDefault();
    const noteEl = document.getElementById('modal-review-note');
    const achEl = document.getElementById('modal-review-achievement');
    saveReview(ui.reviewModalTaskId, {
      rating: ui.reviewDraft.rating,
      achievement: achEl ? Number(achEl.value) : ui.reviewDraft.achievement,
      mood: ui.reviewDraft.mood,
      note: noteEl ? noteEl.value : ui.reviewDraft.note,
    });
    closeModal();
  }

  if (e.target.id === 'subtask-add-form') {
    e.preventDefault();
    const taskId = e.target.dataset.taskId;
    const input = document.getElementById('subtask-add-input');
    const text = (input?.value || '').trim();
    if (!text) return;
    const item = getTask(taskId);
    if (!item) return;
    if (!Array.isArray(item.subtasks)) item.subtasks = [];
    item.subtasks.push({ id: uid('sub'), title: text, done: false });
    item.updatedAt = Date.now();
    commit();
    setTimeout(() => document.getElementById('subtask-add-input')?.focus(), 10);
  }

  if (e.target.id === 'new-project-form') {
    e.preventDefault();
    const input = document.getElementById('new-project-name');
    const name = (input?.value || '').trim();
    if (!name) return;
    const proj = { id: uid('proj'), name, color: ui.newProjectColor };
    state.projects.push(proj);
    state.scope = proj.id;
    if (state.view === 'review') state.view = 'list';
    ui.modal = null;
    commit();
    showToast(`プロジェクト「${name}」を作成しました`);
  }
});

document.addEventListener('input', (e) => {
  const el = e.target;

  if (el.id === 'search-input') {
    ui.search = el.value;
    render();
    return;
  }

  if (el.id === 'palette-input') {
    ui.paletteQuery = el.value;
    ui.paletteIndex = 0;
    render();
    return;
  }

  if (el.id === 'modal-review-achievement') {
    ui.reviewDraft.achievement = Number(el.value);
    const label = document.getElementById('modal-review-achievement-val');
    if (label) label.textContent = `${el.value}%`;
    return;
  }

  if (el.id === 'modal-review-note') {
    ui.reviewDraft.note = el.value;
    return;
  }

  if (el.dataset.reviewField && el.dataset.id) {
    const item = getTask(el.dataset.id);
    if (!item) return;
    if (!item.review) {
      item.review = { rating: 4, achievement: 80, mood: 'good', note: '', reviewedAt: Date.now() };
    }
    if (el.dataset.reviewField === 'achievement') {
      item.review.achievement = Number(el.value);
      const valEl = document.getElementById('drawer-review-achievement-val');
      if (valEl) valEl.textContent = `${el.value}%`;
    } else if (el.dataset.reviewField === 'note') {
      item.review.note = el.value;
    }
    item.review.reviewedAt = Date.now();
    item.updatedAt = Date.now();
    saveState(state);
    return;
  }

  if (el.dataset.field && el.dataset.id) {
    const field = el.dataset.field;
    const id = el.dataset.id;
    if (field === 'title' || field === 'description' || field === 'location') {
      updateTaskField(id, field, el.value, { skipRender: true });
    } else if (field === 'tags') {
      const tags = el.value
        .split(/[,、]/)
        .map((s) => s.trim())
        .filter(Boolean);
      updateTaskField(id, 'tags', Array.from(new Set(tags)), { skipRender: true });
    }
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;

  if (el.id === 'import-file-input') {
    handleImportFile(el.files?.[0]);
    el.value = '';
    return;
  }
  if (el.id === 'kind-filter') {
    ui.kindFilter = el.value;
    render();
    return;
  }
  if (el.id === 'priority-filter') {
    ui.priorityFilter = el.value;
    render();
    return;
  }
  if (el.id === 'tag-filter') {
    ui.tagFilter = el.value;
    render();
    return;
  }
  if (el.id === 'sort-select') {
    ui.sortBy = el.value;
    render();
    return;
  }
  if (el.id === 'draft-date') {
    ui.draftDate = el.value;
    return;
  }
  if (el.id === 'draft-start-time') {
    ui.draftStartTime = el.value;
    return;
  }
  if (el.id === 'draft-end-time') {
    ui.draftEndTime = el.value;
    return;
  }
  if (el.id === 'draft-reminder') {
    ui.draftReminder = el.value;
    return;
  }
  if (el.id === 'draft-repeat') {
    ui.draftRepeat = el.value;
    return;
  }
  if (el.id === 'draft-priority') {
    ui.draftPriority = el.value;
    return;
  }
  if (el.id === 'draft-project') {
    ui.draftProjectId = el.value;
    return;
  }

  if (el.dataset.field && el.dataset.id) {
    const field = el.dataset.field;
    const id = el.dataset.id;
    if (field === 'reminderMin') {
      updateTaskField(id, 'reminderMin', el.value === '' ? null : Number(el.value));
    } else if (
      ['kind', 'status', 'priority', 'projectId', 'dueDate', 'startTime', 'endTime', 'repeat'].includes(
        field
      )
    ) {
      updateTaskField(id, field, el.value);
    } else if (['title', 'description', 'location', 'tags'].includes(field)) {
      render();
    }
  }
});

// Drag & Drop for 2-Column Board
document.addEventListener('dragstart', (e) => {
  const card = e.target.closest('.board-card');
  if (!card) return;
  ui.dragTaskId = card.dataset.taskId;
  card.classList.add('dragging');
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ui.dragTaskId);
  }
});

document.addEventListener('dragend', (e) => {
  const card = e.target.closest('.board-card');
  if (card) card.classList.remove('dragging');
  ui.dragTaskId = null;
  document.querySelectorAll('.board-col.drag-over').forEach((el) => el.classList.remove('drag-over'));
});

document.addEventListener('dragover', (e) => {
  const col = e.target.closest('.board-col');
  if (!col || !ui.dragTaskId) return;
  e.preventDefault();
  document.querySelectorAll('.board-col.drag-over').forEach((el) => {
    if (el !== col) el.classList.remove('drag-over');
  });
  col.classList.add('drag-over');
});

document.addEventListener('drop', (e) => {
  const col = e.target.closest('.board-col');
  if (!col) return;
  e.preventDefault();
  col.classList.remove('drag-over');
  const taskId = ui.dragTaskId || e.dataTransfer?.getData('text/plain');
  const newStatus = col.dataset.status;
  if (!taskId || !newStatus) return;
  const item = getTask(taskId);
  if (!item || item.status === newStatus) return;
  toggleTaskDone(taskId);
});

// Keyboard Shortcuts
document.addEventListener('keydown', (e) => {
  const isMod = e.metaKey || e.ctrlKey;
  const tag = document.activeElement?.tagName;
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  if (isMod && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (ui.modal === 'palette') closeModal();
    else {
      ui.modal = 'palette';
      ui.paletteQuery = '';
      ui.paletteIndex = 0;
      render();
      setTimeout(() => document.getElementById('palette-input')?.focus(), 20);
    }
    return;
  }

  if (isMod && e.key.toLowerCase() === 'z' && !isTyping) {
    e.preventDefault();
    performUndo();
    return;
  }

  if (e.key === 'Escape') {
    if (ui.modal) {
      closeModal();
      return;
    }
    if (ui.selectedTaskId) {
      ui.selectedTaskId = null;
      render();
      return;
    }
    if (ui.mobileMenuOpen) {
      ui.mobileMenuOpen = false;
      render();
      return;
    }
  }

  if (ui.modal === 'palette') {
    const items = getPaletteItems();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      ui.paletteIndex = (ui.paletteIndex + 1) % Math.max(items.length, 1);
      render();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      ui.paletteIndex = (ui.paletteIndex - 1 + Math.max(items.length, 1)) % Math.max(items.length, 1);
      render();
    } else if (e.key === 'Enter' && items[ui.paletteIndex]) {
      e.preventDefault();
      items[ui.paletteIndex].run();
    }
    return;
  }

  if (isTyping || isMod) return;

  if (e.key === '/') {
    e.preventDefault();
    document.getElementById('search-input')?.focus();
  } else if (e.key.toLowerCase() === 'n') {
    e.preventDefault();
    focusQuickAdd();
  } else if (e.key === '?') {
    e.preventDefault();
    ui.modal = 'shortcuts';
    render();
  } else if (e.key === '1') {
    state.view = 'list';
    commit();
  } else if (e.key === '2') {
    state.view = 'board';
    commit();
  } else if (e.key === '3') {
    state.view = 'calendar';
    commit();
  } else if (e.key === '4') {
    state.view = 'review';
    commit();
  } else if (e.key.toLowerCase() === 'j' || e.key.toLowerCase() === 'k') {
    const list = getVisibleTasks();
    if (!list.length) return;
    const idx = list.findIndex((t) => t.id === ui.focusedTaskId);
    const delta = e.key.toLowerCase() === 'j' ? 1 : -1;
    const nextIdx =
      idx === -1
        ? delta > 0
          ? 0
          : list.length - 1
        : (idx + delta + list.length) % list.length;
    ui.focusedTaskId = list[nextIdx].id;
    render();
    document.querySelector(`[data-task-id="${ui.focusedTaskId}"]`)?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === ' ' && ui.focusedTaskId) {
    e.preventDefault();
    toggleTaskDone(ui.focusedTaskId);
  } else if (e.key === 'Enter' && ui.focusedTaskId && !ui.selectedTaskId) {
    e.preventDefault();
    ui.selectedTaskId = ui.focusedTaskId;
    render();
  }
});

// PWA install prompt & Service Worker registration
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  render();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  render();
  showToast('Tact をインストールしました！');
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
}

// Reminder monitor (checks every 15 seconds)
setInterval(checkDueReminders, 15000);
setTimeout(checkDueReminders, 2000);

// Initial render
saveTheme(theme);
render();
