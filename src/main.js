import './styles/index.css';
import { icons } from './icons.js';
import {
  STATUSES,
  PRIORITIES,
  PROJECT_COLORS,
  uid,
  getTodayISO,
  addDaysISO,
  formatDateISO,
  formatDateLabel,
  isOverdue,
  formatRelativeTime,
  getPriorityLabel,
  getStatusMeta,
  loadState,
  saveState,
  loadTheme,
  saveTheme,
  parseQuickInput,
  collectAllTags,
  filterAndSortTasks,
} from './store.js';

// ---------- App State ----------
const state = loadState();
let theme = loadTheme();

const ui = {
  search: '',
  priorityFilter: 'all',
  tagFilter: 'all',
  sortBy: 'smart',
  selectedTaskId: null,
  focusedTaskId: null,
  mobileMenuOpen: false,
  modal: null, // null | 'palette' | 'shortcuts' | 'new_project'
  paletteQuery: '',
  paletteIndex: 0,
  newProjectColor: PROJECT_COLORS[0],
  calYear: new Date().getFullYear(),
  calMonth: new Date().getMonth(), // 0-indexed
  dragTaskId: null,
  // Quick add draft
  draftDueDate: '',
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
  if (scope === 'all') return 'すべてのタスク';
  if (scope === 'today') return '今日・期限超過';
  if (scope === 'upcoming') return '今後の予定';
  if (scope === 'done') return '完了済み';
  const proj = getProject(scope);
  return proj ? proj.name : 'すべてのタスク';
}

function getVisibleTasks() {
  const includeDone = state.scope === 'done' || state.view === 'board' || state.view === 'calendar';
  return filterAndSortTasks(state.tasks, {
    scope: state.scope,
    search: ui.search,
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

function showToast(message, { undoable = false } = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  container.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(message)}</span>${
    undoable ? `<button class="toast-undo" type="button" data-action="undo">元に戻す</button>` : ''
  }`;
  container.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (el.parentNode) el.remove();
  }, undoable ? 4500 : 2600);
}

// ---------- Task Actions ----------
function addTask(overrides = {}) {
  const title = (overrides.title || '').trim();
  if (!title) return null;
  const now = Date.now();
  const defaultProject =
    overrides.projectId !== undefined
      ? overrides.projectId
      : state.scope.startsWith('proj_')
        ? state.scope
        : state.projects[0]?.id || '';
  const defaultDue =
    overrides.dueDate !== undefined
      ? overrides.dueDate
      : state.scope === 'today'
        ? getTodayISO()
        : '';

  const task = {
    id: uid('t'),
    title,
    description: overrides.description || '',
    status: overrides.status || 'todo',
    priority: overrides.priority || 'medium',
    projectId: defaultProject,
    tags: Array.isArray(overrides.tags) ? overrides.tags : [],
    dueDate: defaultDue,
    estimateMin: overrides.estimateMin || 0,
    subtasks: Array.isArray(overrides.subtasks) ? overrides.subtasks : [],
    createdAt: now,
    updatedAt: now,
  };
  state.tasks.unshift(task);
  commit();
  return task;
}

function toggleTaskDone(id) {
  const task = getTask(id);
  if (!task) return;
  const prev = structuredClone(state.tasks);
  const wasDone = task.status === 'done';
  task.status = wasDone ? 'todo' : 'done';
  task.updatedAt = Date.now();
  pushUndo(wasDone ? '未完了に戻す' : 'タスク完了', prev);
  commit();
  showToast(wasDone ? '未完了に戻しました' : 'タスクを完了しました', { undoable: true });
}

function updateTaskField(id, field, value, { skipRender = false } = {}) {
  const task = getTask(id);
  if (!task) return;
  task[field] = value;
  task.updatedAt = Date.now();
  commit(skipRender);
}

function deleteTask(id) {
  const task = getTask(id);
  if (!task) return;
  const prev = structuredClone(state.tasks);
  state.tasks = state.tasks.filter((t) => t.id !== id);
  if (ui.selectedTaskId === id) ui.selectedTaskId = null;
  if (ui.focusedTaskId === id) ui.focusedTaskId = null;
  if (ui.timer.taskId === id) stopTimer();
  pushUndo('タスク削除', prev);
  commit();
  showToast(`「${task.title}」を削除しました`, { undoable: true });
}

function duplicateTask(id) {
  const task = getTask(id);
  if (!task) return;
  const now = Date.now();
  const copy = {
    ...structuredClone(task),
    id: uid('t'),
    title: `${task.title} (コピー)`,
    status: task.status === 'done' ? 'todo' : task.status,
    subtasks: (task.subtasks || []).map((s) => ({ ...s, id: uid('s'), done: false })),
    createdAt: now,
    updatedAt: now,
  };
  state.tasks.unshift(copy);
  ui.selectedTaskId = copy.id;
  commit();
  showToast('タスクを複製しました');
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
    const task = getTask(taskId);
    const mins = task?.estimateMin && task.estimateMin > 0 ? task.estimateMin : 25;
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
      showToast(doneTask ? `集中タイマー終了：「${doneTask.title}」` : '集中タイマーが終了しました！');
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
  const task = getTask(ui.timer.taskId);
  const mins = task?.estimateMin && task.estimateMin > 0 ? task.estimateMin : 25;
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
      version: 1,
      exportedAt: new Date().toISOString(),
      projects: state.projects,
      tasks: state.tasks,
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
      state.tasks = parsed.tasks;
      state.scope = 'all';
      ui.selectedTaskId = null;
      commit();
      showToast(`${state.tasks.length}件のタスクを読み込みました`, { undoable: true });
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
      group: 'クイック操作',
      id: 'cmd_new_task',
      label: q ? `「${ui.paletteQuery.trim()}」を新規タスクに追加` : '新規タスクを追加',
      meta: 'N',
      icon: icons.plus,
      run: () => {
        if (q) {
          const parsed = parseQuickInput(ui.paletteQuery);
          const created = addTask({
            title: parsed.title || ui.paletteQuery.trim(),
            tags: parsed.tags,
            priority: parsed.priority || 'medium',
            dueDate: parsed.dueDate || undefined,
          });
          closeModal();
          if (created) showToast('タスクを追加しました');
        } else {
          closeModal();
          focusQuickAdd();
        }
      },
    },
    {
      group: 'クイック操作',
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
      group: 'クイック操作',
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
      group: 'クイック操作',
      id: 'cmd_export',
      label: 'データを JSON でエクスポート',
      meta: '',
      icon: icons.download,
      run: () => {
        exportJSON();
        closeModal();
      },
    },
    {
      group: 'クイック操作',
      id: 'cmd_shortcuts',
      label: 'キーボードショートカット一覧',
      meta: '?',
      icon: icons.keyboard,
      run: () => {
        ui.modal = 'shortcuts';
        render();
      },
    },
    {
      group: 'ビュー切替',
      id: 'view_list',
      label: 'リストビューに切り替え',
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
      label: 'カンバンボードに切り替え',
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
      label: 'カレンダービューに切り替え',
      meta: '3',
      icon: icons.calendar,
      run: () => {
        state.view = 'calendar';
        commit();
        closeModal();
      },
    },
    {
      group: 'ナビゲーション',
      id: 'scope_all',
      label: 'すべてのタスク',
      meta: '',
      icon: icons.inbox,
      run: () => {
        state.scope = 'all';
        commit();
        closeModal();
      },
    },
    {
      group: 'ナビゲーション',
      id: 'scope_today',
      label: '今日・期限超過',
      meta: '',
      icon: icons.sun,
      run: () => {
        state.scope = 'today';
        commit();
        closeModal();
      },
    },
    {
      group: 'ナビゲーション',
      id: 'scope_upcoming',
      label: '今後の予定',
      meta: '',
      icon: icons.upcoming,
      run: () => {
        state.scope = 'upcoming';
        commit();
        closeModal();
      },
    },
  ];

  for (const p of state.projects) {
    items.push({
      group: 'プロジェクト',
      id: `scope_${p.id}`,
      label: p.name,
      meta: 'プロジェクト',
      dot: p.color,
      run: () => {
        state.scope = p.id;
        commit();
        closeModal();
      },
    });
  }

  const matchedTasks = q
    ? state.tasks.filter((t) =>
        [t.title, t.description || '', ...(t.tags || [])].join(' ').toLowerCase().includes(q)
      )
    : state.tasks.slice(0, 6);

  for (const t of matchedTasks.slice(0, 8)) {
    items.push({
      group: 'タスク',
      id: `task_${t.id}`,
      label: t.title,
      meta: getStatusMeta(t.status).label,
      icon: t.status === 'done' ? icons.doneCircle : icons.flag,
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
  ui.paletteQuery = '';
  ui.paletteIndex = 0;
  render();
}

function focusQuickAdd() {
  const input = document.getElementById('quick-add-input');
  if (input) {
    input.focus();
    input.scrollIntoView({ block: 'nearest' });
  } else if (state.view !== 'list') {
    state.view = 'list';
    commit();
    setTimeout(() => document.getElementById('quick-add-input')?.focus(), 20);
  }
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
      (t) => t.status !== 'done' && (t.dueDate === getTodayISO() || isOverdue(t.dueDate))
    ).length,
    upcoming: state.tasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate >= getTodayISO())
      .length,
    done: doneCount,
  };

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
        <nav class="nav-section" aria-label="スマートビュー">
          <button class="nav-item ${state.scope === 'all' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="all">
            <span class="nav-icon">${icons.inbox}</span>
            <span class="nav-label">すべて</span>
            <span class="nav-count">${counts.all}</span>
          </button>
          <button class="nav-item ${state.scope === 'today' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="today">
            <span class="nav-icon">${icons.sun}</span>
            <span class="nav-label">今日</span>
            <span class="nav-count">${counts.today}</span>
          </button>
          <button class="nav-item ${state.scope === 'upcoming' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="upcoming">
            <span class="nav-icon">${icons.upcoming}</span>
            <span class="nav-label">今後の予定</span>
            <span class="nav-count">${counts.upcoming}</span>
          </button>
          <button class="nav-item ${state.scope === 'done' ? 'active' : ''}" type="button" data-action="set-scope" data-scope="done">
            <span class="nav-icon">${icons.doneCircle}</span>
            <span class="nav-label">完了済み</span>
            <span class="nav-count">${counts.done}</span>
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
                <div class="nav-item nav-item-project ${state.scope === p.id ? 'active' : ''}" role="button" tabindex="0" data-action="set-scope" data-scope="${esc(p.id)}">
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
            <span>全体進捗</span>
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
          <span class="page-subtitle">${visibleTasks.length}件</span>
        </div>

        <div class="topbar-right">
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
          </div>
          <button class="btn btn-primary" id="new-task-btn" type="button" data-action="focus-quick-add">
            ${icons.plus} <span>新規</span>
          </button>
        </div>
      </header>

      ${renderToolbar()}

      <section class="workspace ${state.view === 'board' ? 'workspace-board' : ''}" id="workspace">
        ${state.view === 'list' ? renderListView(visibleTasks) : ''}
        ${state.view === 'board' ? renderBoardView(visibleTasks) : ''}
        ${state.view === 'calendar' ? renderCalendarView(visibleTasks) : ''}
      </section>
    </main>

    ${renderDrawer()}
    ${renderFocusBar()}
    ${renderModal()}
    <div id="toast-container" class="toast-container" aria-live="polite"></div>
  `;

  // Restore focus & caret position for smooth live filtering / editing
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
    ui.search.trim() !== '' || ui.priorityFilter !== 'all' || ui.tagFilter !== 'all';

  return `
    <div class="toolbar">
      <div class="toolbar-left">
        <div class="search-box">
          <span class="search-icon">${icons.search}</span>
          <input
            id="search-input"
            type="text"
            placeholder="タスク・タグを検索 ( / )"
            value="${esc(ui.search)}"
            autocomplete="off"
          />
          ${
            ui.search
              ? `<button class="search-clear" type="button" data-action="clear-search" aria-label="検索をクリア">${icons.close}</button>`
              : ''
          }
        </div>

        <select id="priority-filter" class="select-pill ${ui.priorityFilter !== 'all' ? 'is-active' : ''}" aria-label="優先度フィルタ">
          <option value="all" ${ui.priorityFilter === 'all' ? 'selected' : ''}>すべての優先度</option>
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
          <option value="smart" ${ui.sortBy === 'smart' ? 'selected' : ''}>並び替え: スマート</option>
          <option value="due" ${ui.sortBy === 'due' ? 'selected' : ''}>並び替え: 期日順</option>
          <option value="priority" ${ui.sortBy === 'priority' ? 'selected' : ''}>並び替え: 優先度順</option>
          <option value="created" ${ui.sortBy === 'created' ? 'selected' : ''}>並び替え: 作成日順</option>
          <option value="title" ${ui.sortBy === 'title' ? 'selected' : ''}>並び替え: タイトル順</option>
        </select>
      </div>
    </div>
  `;
}

function renderQuickAdd() {
  const defaultProject = ui.draftProjectId || (state.scope.startsWith('proj_') ? state.scope : state.projects[0]?.id || '');
  return `
    <form class="quick-add" id="quick-add-form" autocomplete="off">
      <div class="quick-add-row">
        <span class="quick-add-plus">${icons.plus}</span>
        <input
          id="quick-add-input"
          class="quick-add-input"
          type="text"
          placeholder="タスクを追加… 例: 提案書を作成する 明日 !high #仕事"
        />
        <button class="btn btn-accent btn-sm" type="submit" id="quick-add-submit">追加</button>
      </div>
      <div class="quick-add-meta">
        <div class="quick-add-hints">
          <span>ヒント:</span>
          <kbd>!1</kbd>〜<kbd>!4</kbd> 優先度
          <kbd>#タグ</kbd>
          <kbd>今日</kbd> / <kbd>明日</kbd>
        </div>
        <div class="quick-add-controls">
          <select id="draft-project" class="mini-select" aria-label="プロジェクト">
            <option value="">プロジェクトなし</option>
            ${state.projects
              .map(
                (p) =>
                  `<option value="${esc(p.id)}" ${defaultProject === p.id ? 'selected' : ''}>${esc(p.name)}</option>`
              )
              .join('')}
          </select>
          <select id="draft-priority" class="mini-select" aria-label="優先度">
            ${PRIORITIES.map(
              (p) => `<option value="${p.id}" ${ui.draftPriority === p.id ? 'selected' : ''}>${p.label}</option>`
            ).join('')}
          </select>
          <input id="draft-due" class="mini-date" type="date" value="${esc(ui.draftDueDate)}" aria-label="期日" />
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
        <h3>表示するタスクがありません</h3>
        <p>上の入力欄または <kbd>N</kbd> キーから新しいタスクを追加できます。</p>
      </div>
    `;
  }

  const active = tasks.filter((t) => t.status !== 'done');
  const done = tasks.filter((t) => t.status === 'done');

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
    body = renderGroup('完了済み', 'var(--s-done)', done);
  } else {
    const overdue = active.filter((t) => isOverdue(t.dueDate));
    const inProgress = active.filter((t) => !isOverdue(t.dueDate) && t.status === 'in_progress');
    const review = active.filter((t) => !isOverdue(t.dueDate) && t.status === 'review');
    const todo = active.filter((t) => !isOverdue(t.dueDate) && t.status === 'todo');

    body = [
      renderGroup('期限超過', 'var(--p-urgent)', overdue),
      renderGroup('進行中', 'var(--s-progress)', inProgress),
      renderGroup('確認待ち', 'var(--s-review)', review),
      renderGroup('未着手', 'var(--s-todo)', todo),
      state.scope === 'all' ? renderGroup('完了済み', 'var(--s-done)', done) : '',
    ].join('');
  }

  return `
    ${renderQuickAdd()}
    <div class="task-list-container">
      ${body}
    </div>
  `;
}

function renderTaskRow(task) {
  const isDone = task.status === 'done';
  const proj = getProject(task.projectId);
  const subTotal = (task.subtasks || []).length;
  const subDone = (task.subtasks || []).filter((s) => s.done).length;
  const dueOverdue = !isDone && isOverdue(task.dueDate);
  const dueToday = !isDone && task.dueDate === getTodayISO();

  return `
    <div
      class="task-row ${isDone ? 'is-done' : ''} ${ui.selectedTaskId === task.id ? 'is-selected' : ''} ${
        ui.focusedTaskId === task.id ? 'is-focused' : ''
      }"
      data-task-id="${esc(task.id)}"
      data-action="select-task"
    >
      <button
        type="button"
        class="check-btn priority-${esc(task.priority)} ${isDone ? 'checked' : ''}"
        data-action="toggle-done"
        data-id="${esc(task.id)}"
        aria-label="${isDone ? '未完了に戻す' : '完了にする'}"
      >
        ${isDone ? icons.check : ''}
      </button>

      <div class="task-body">
        <div class="task-title-line">
          <span class="task-title">${esc(task.title)}</span>
          ${
            task.priority === 'urgent' || task.priority === 'high'
              ? `<span class="priority-badge p-${esc(task.priority)}">${getPriorityLabel(task.priority)}</span>`
              : ''
          }
        </div>
        <div class="task-meta">
          ${
            proj
              ? `<span class="task-meta-item"><span class="project-dot" style="background:${esc(proj.color)};width:7px;height:7px;"></span>${esc(proj.name)}</span>`
              : ''
          }
          ${
            task.dueDate
              ? `<span class="task-meta-item ${dueOverdue ? 'overdue' : dueToday ? 'today' : ''}">${icons.calendar}${esc(formatDateLabel(task.dueDate))}</span>`
              : ''
          }
          ${
            subTotal
              ? `<span class="task-meta-item">${icons.subtask}${subDone}/${subTotal}</span>`
              : ''
          }
          ${
            task.estimateMin
              ? `<span class="task-meta-item">${icons.timer}${task.estimateMin}分</span>`
              : ''
          }
          ${(task.tags || [])
            .map((tag) => `<span class="tag-chip">#${esc(tag)}</span>`)
            .join('')}
        </div>
      </div>

      <div class="task-row-actions">
        <button class="icon-btn sm" type="button" data-action="start-timer" data-id="${esc(task.id)}" title="フォーカス開始">
          ${icons.timer}
        </button>
        <button class="icon-btn sm danger" type="button" data-action="delete-task" data-id="${esc(task.id)}" title="削除">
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
              ${colTasks.map(renderBoardCard).join('')}
            </div>
            <button class="board-add-btn" type="button" data-action="board-quick-add" data-status="${col.id}">
              ${icons.plus} タスクを追加
            </button>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderBoardCard(task) {
  const isDone = task.status === 'done';
  const proj = getProject(task.projectId);
  const subTotal = (task.subtasks || []).length;
  const subDone = (task.subtasks || []).filter((s) => s.done).length;
  const dueOverdue = !isDone && isOverdue(task.dueDate);

  return `
    <div
      class="board-card ${isDone ? 'is-done' : ''}"
      draggable="true"
      data-task-id="${esc(task.id)}"
      data-action="select-task"
    >
      <div class="board-card-top">
        <button
          type="button"
          class="check-btn priority-${esc(task.priority)} ${isDone ? 'checked' : ''}"
          data-action="toggle-done"
          data-id="${esc(task.id)}"
          aria-label="完了切替"
          style="width:17px;height:17px;margin-top:2px;"
        >
          ${isDone ? icons.check : ''}
        </button>
        <div class="board-card-title">${esc(task.title)}</div>
      </div>

      <div class="board-card-meta">
        <span class="priority-badge p-${esc(task.priority)}">${getPriorityLabel(task.priority)}</span>
        ${
          proj
            ? `<span class="task-meta-item"><span class="project-dot" style="background:${esc(proj.color)};width:6px;height:6px;"></span>${esc(proj.name)}</span>`
            : ''
        }
        ${
          task.dueDate
            ? `<span class="task-meta-item ${dueOverdue ? 'overdue' : ''}">${esc(formatDateLabel(task.dueDate))}</span>`
            : ''
        }
        ${
          subTotal
            ? `<span class="task-meta-item">${icons.subtask}${subDone}/${subTotal}</span>`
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
  const startDow = firstDay.getDay(); // 0=Sun
  const startDate = new Date(year, month, 1 - startDow);
  const todayISO = getTodayISO();

  const tasksByDate = new Map();
  for (const t of tasks) {
    if (!t.dueDate) continue;
    if (!tasksByDate.has(t.dueDate)) tasksByDate.set(t.dueDate, []);
    tasksByDate.get(t.dueDate).push(t);
  }

  const dowLabels = ['日', '月', '火', '水', '木', '金', '土'];
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    const iso = formatDateISO(d);
    const isOutside = d.getMonth() !== month;
    const isToday = iso === todayISO;
    const dayTasks = tasksByDate.get(iso) || [];
    cells.push(`
      <div class="calendar-cell ${isOutside ? 'is-outside' : ''} ${isToday ? 'is-today' : ''}">
        <div class="calendar-cell-top">
          <span class="cal-day-num">${d.getDate()}</span>
          <button class="cal-add-day" type="button" data-action="cal-add-task" data-date="${iso}" title="この日にタスクを追加">
            ${icons.plus}
          </button>
        </div>
        ${dayTasks
          .slice(0, 4)
          .map(
            (t) => `
              <button
                type="button"
                class="cal-task-chip p-${esc(t.priority)} ${t.status === 'done' ? 'is-done' : ''}"
                data-action="select-task"
                data-task-id="${esc(t.id)}"
                title="${esc(t.title)}"
              >
                ${esc(t.title)}
              </button>
            `
          )
          .join('')}
        ${dayTasks.length > 4 ? `<span style="font-size:10.5px;color:var(--text-tertiary);padding-left:4px;">他 ${dayTasks.length - 4}件</span>` : ''}
      </div>
    `);
  }

  return `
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
  `;
}

function renderDrawer() {
  const task = ui.selectedTaskId ? getTask(ui.selectedTaskId) : null;
  const open = Boolean(task);
  if (!task) {
    return `
      <div class="drawer-backdrop" data-action="close-drawer"></div>
      <aside class="drawer" aria-hidden="true"></aside>
    `;
  }

  const subTotal = (task.subtasks || []).length;
  const subDone = (task.subtasks || []).filter((s) => s.done).length;
  const subPct = subTotal ? Math.round((subDone / subTotal) * 100) : 0;

  return `
    <div class="drawer-backdrop open" data-action="close-drawer"></div>
    <aside class="drawer open" aria-label="タスク詳細" data-task-id="${esc(task.id)}">
      <div class="drawer-header">
        <button class="btn btn-outline btn-sm" type="button" data-action="toggle-done" data-id="${esc(task.id)}">
          ${task.status === 'done' ? `${icons.check} 完了済み` : `${icons.doneCircle} 完了にする`}
        </button>
        <div class="drawer-header-actions">
          <button class="icon-btn sm" type="button" data-action="start-timer" data-id="${esc(task.id)}" title="フォーカスタイマー開始">
            ${icons.timer}
          </button>
          <button class="icon-btn sm" type="button" data-action="duplicate-task" data-id="${esc(task.id)}" title="複製">
            ${icons.copy}
          </button>
          <button class="icon-btn sm danger" type="button" data-action="delete-task" data-id="${esc(task.id)}" title="削除">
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
          placeholder="タスク名"
          data-field="title"
          data-id="${esc(task.id)}"
        >${esc(task.title)}</textarea>

        <div class="drawer-grid">
          <label class="drawer-label" for="drawer-status">ステータス</label>
          <select id="drawer-status" class="drawer-control" data-field="status" data-id="${esc(task.id)}">
            ${STATUSES.map(
              (s) => `<option value="${s.id}" ${task.status === s.id ? 'selected' : ''}>${s.label}</option>`
            ).join('')}
          </select>

          <label class="drawer-label" for="drawer-priority">優先度</label>
          <select id="drawer-priority" class="drawer-control" data-field="priority" data-id="${esc(task.id)}">
            ${PRIORITIES.map(
              (p) => `<option value="${p.id}" ${task.priority === p.id ? 'selected' : ''}>${p.label}</option>`
            ).join('')}
          </select>

          <label class="drawer-label" for="drawer-project">プロジェクト</label>
          <select id="drawer-project" class="drawer-control" data-field="projectId" data-id="${esc(task.id)}">
            <option value="">なし</option>
            ${state.projects
              .map(
                (p) => `<option value="${esc(p.id)}" ${task.projectId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`
              )
              .join('')}
          </select>

          <label class="drawer-label" for="drawer-due">期日</label>
          <input id="drawer-due" class="drawer-control" type="date" value="${esc(task.dueDate || '')}" data-field="dueDate" data-id="${esc(task.id)}" />

          <label class="drawer-label" for="drawer-estimate">見積時間 (分)</label>
          <input id="drawer-estimate" class="drawer-control" type="number" min="0" max="600" step="5" value="${esc(task.estimateMin || '')}" placeholder="例: 25" data-field="estimateMin" data-id="${esc(task.id)}" />

          <label class="drawer-label" for="drawer-tags">タグ</label>
          <input id="drawer-tags" class="drawer-control" type="text" value="${esc((task.tags || []).join(', '))}" placeholder="カンマ区切り (例: 開発, 優先)" data-field="tags" data-id="${esc(task.id)}" />
        </div>

        <div>
          <div class="drawer-section-title">
            <span>詳細メモ</span>
          </div>
          <textarea
            id="drawer-desc-input"
            class="drawer-desc"
            placeholder="背景・手順・関連リンクなど…"
            data-field="description"
            data-id="${esc(task.id)}"
          >${esc(task.description || '')}</textarea>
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
            ${(task.subtasks || [])
              .map(
                (s) => `
                  <div class="subtask-item ${s.done ? 'done' : ''}">
                    <button
                      type="button"
                      class="check-btn ${s.done ? 'checked' : ''}"
                      data-action="toggle-subtask"
                      data-task-id="${esc(task.id)}"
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
                      data-task-id="${esc(task.id)}"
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
          <form class="subtask-add-row" id="subtask-add-form" data-task-id="${esc(task.id)}">
            <input id="subtask-add-input" type="text" placeholder="サブタスクを追加…" autocomplete="off" />
            <button class="btn btn-outline btn-sm" type="submit">追加</button>
          </form>
        </div>
      </div>

      <div class="drawer-footer">
        <span>作成: ${formatRelativeTime(task.createdAt)}</span>
        <span>更新: ${formatRelativeTime(task.updatedAt)}</span>
      </div>
    </aside>
  `;
}

function renderFocusBar() {
  if (!ui.timer.taskId) return '<div id="focus-bar" style="display:none"></div>';
  const task = getTask(ui.timer.taskId);
  if (!task) return '<div id="focus-bar" style="display:none"></div>';
  return `
    <div id="focus-bar" class="focus-bar" role="region" aria-label="集中タイマー">
      <span style="display:inline-flex;opacity:0.8;">${icons.timer}</span>
      <span id="focus-time-display" class="focus-time">${formatMMSS(ui.timer.secondsLeft)}</span>
      <span class="focus-task-name">${esc(task.title)}</span>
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
            ${
              item.dot
                ? `<span class="project-dot" style="background:${esc(item.dot)}"></span>`
                : `<span style="display:inline-flex;color:var(--text-tertiary);">${item.icon || ''}</span>`
            }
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
              placeholder="コマンドを検索、またはタスク名を入力…"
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

  if (ui.modal === 'new_project') {
    return `
      <div class="modal-overlay" data-action="close-modal">
        <form class="modal-card" id="new-project-form" data-stop-prop style="width:min(420px,100%)">
          <div class="modal-header">
            <h2>新しいプロジェクト</h2>
            <button class="icon-btn sm" type="button" data-action="close-modal">${icons.close}</button>
          </div>
          <div class="modal-body">
            <div>
              <label class="field-label" for="new-project-name">プロジェクト名</label>
              <input id="new-project-name" class="text-input" type="text" placeholder="例: マーケティング施策" required autocomplete="off" />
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
      ['新規タスク', 'N'],
      ['検索にフォーカス', '/'],
      ['リスト / ボード / カレンダー', '1 / 2 / 3'],
      ['タスクを上下に移動', 'J / K'],
      ['完了を切り替え', 'Space'],
      ['タスク詳細を開く', 'Enter'],
      ['閉じる / 解除', 'Esc'],
      ['このヘルプを表示', '?'],
    ];
    return `
      <div class="modal-overlay" data-action="close-modal">
        <div class="modal-card" data-stop-prop style="width:min(480px,100%)">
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
      ui.mobileMenuOpen = false;
      ui.focusedTaskId = null;
      commit();
      break;
    case 'set-view':
      state.view = actionEl.dataset.view;
      commit();
      break;
    case 'focus-quick-add':
      focusQuickAdd();
      break;
    case 'clear-search':
      ui.search = '';
      render();
      document.getElementById('search-input')?.focus();
      break;
    case 'reset-filters':
      ui.search = '';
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
    case 'toggle-subtask': {
      const task = getTask(actionEl.dataset.taskId);
      const sub = task?.subtasks?.find((s) => s.id === actionEl.dataset.subtaskId);
      if (sub) {
        sub.done = !sub.done;
        task.updatedAt = Date.now();
        commit();
      }
      break;
    }
    case 'delete-subtask': {
      const task = getTask(actionEl.dataset.taskId);
      if (task) {
        task.subtasks = (task.subtasks || []).filter((s) => s.id !== actionEl.dataset.subtaskId);
        task.updatedAt = Date.now();
        commit();
      }
      break;
    }
    case 'board-quick-add': {
      const status = actionEl.dataset.status;
      const created = addTask({ title: '新しいタスク', status });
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
      render();
      break;
    }
    case 'cal-add-task': {
      const created = addTask({ title: '新しい予定', dueDate: actionEl.dataset.date });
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

    const projEl = document.getElementById('draft-project');
    const prioEl = document.getElementById('draft-priority');
    const dueEl = document.getElementById('draft-due');

    const created = addTask({
      title: parsed.title,
      tags: parsed.tags,
      priority: parsed.priority || prioEl?.value || 'medium',
      projectId: projEl?.value ?? '',
      dueDate: parsed.dueDate || dueEl?.value || '',
    });
    if (created) {
      showToast(`「${created.title}」を追加しました`);
      setTimeout(() => document.getElementById('quick-add-input')?.focus(), 10);
    }
  }

  if (e.target.id === 'subtask-add-form') {
    e.preventDefault();
    const taskId = e.target.dataset.taskId;
    const input = document.getElementById('subtask-add-input');
    const text = (input?.value || '').trim();
    if (!text) return;
    const task = getTask(taskId);
    if (!task) return;
    if (!Array.isArray(task.subtasks)) task.subtasks = [];
    task.subtasks.push({ id: uid('s'), title: text, done: false });
    task.updatedAt = Date.now();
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

  // Live drawer editing without losing focus
  if (el.dataset.field && el.dataset.id) {
    const field = el.dataset.field;
    const id = el.dataset.id;
    if (field === 'title' || field === 'description') {
      updateTaskField(id, field, el.value, { skipRender: true });
    } else if (field === 'estimateMin') {
      const n = Number(el.value);
      updateTaskField(id, field, Number.isFinite(n) && n >= 0 ? n : 0, { skipRender: true });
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
  if (el.id === 'draft-project') {
    ui.draftProjectId = el.value;
    return;
  }
  if (el.id === 'draft-priority') {
    ui.draftPriority = el.value;
    return;
  }
  if (el.id === 'draft-due') {
    ui.draftDueDate = el.value;
    return;
  }

  if (el.dataset.field && el.dataset.id) {
    const field = el.dataset.field;
    const id = el.dataset.id;
    if (['status', 'priority', 'projectId', 'dueDate'].includes(field)) {
      updateTaskField(id, field, el.value);
    } else if (field === 'title' || field === 'description' || field === 'tags' || field === 'estimateMin') {
      render();
    }
  }
});

// Drag & Drop for Kanban Board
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
  const task = getTask(taskId);
  if (!task || task.status === newStatus) return;
  const prev = structuredClone(state.tasks);
  task.status = newStatus;
  task.updatedAt = Date.now();
  pushUndo('ステータス変更', prev);
  commit();
  showToast(`「${getStatusMeta(newStatus).label}」へ移動しました`, { undoable: true });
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

// Initial render
saveTheme(theme);
render();
