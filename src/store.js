const STORAGE_KEY = 'tact_workspace_v2';
const LEGACY_STORAGE_KEY = 'tact_workspace_v1';
const THEME_KEY = 'tact_theme_v1';

export const STATUSES = [
  { id: 'open', label: '予定・未完了', color: 'var(--accent)' },
  { id: 'done', label: '完了済み', color: 'var(--s-done)' },
];

export const KINDS = [
  { id: 'schedule', label: '予定' },
  { id: 'task', label: 'タスク' },
];

export const PRIORITIES = [
  { id: 'urgent', label: '緊急', rank: 4 },
  { id: 'high', label: '高', rank: 3 },
  { id: 'medium', label: '中', rank: 2 },
  { id: 'low', label: '低', rank: 1 },
];

export const REMINDER_OPTIONS = [
  { value: '', label: '通知なし' },
  { value: '0', label: '開始時刻' },
  { value: '5', label: '5分前' },
  { value: '15', label: '15分前' },
  { value: '30', label: '30分前' },
  { value: '60', label: '1時間前' },
];

export const REPEAT_OPTIONS = [
  { value: 'none', label: '繰り返しなし' },
  { value: 'daily', label: '毎日' },
  { value: 'weekdays', label: '平日（月〜金）' },
  { value: 'weekly', label: '毎週' },
  { value: 'monthly', label: '毎月' },
];

export const MOODS = [
  { id: 'great', label: '最高', emoji: '◎' },
  { id: 'good', label: '順調', emoji: '○' },
  { id: 'ok', label: '普通', emoji: '△' },
  { id: 'tough', label: '大変', emoji: '×' },
];

export const PROJECT_COLORS = [
  '#2563eb',
  '#1c7c54',
  '#b86416',
  '#c83532',
  '#0f766e',
  '#475569',
  '#a16207',
  '#334155',
];

export function uid(prefix = 't') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function formatDateISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysISO(offsetDays, baseISO = null) {
  const d = baseISO ? new Date(`${baseISO}T00:00:00`) : new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return formatDateISO(d);
}

export function getNextRepeatDate(baseISO, repeat) {
  const start = baseISO || getTodayISO();
  const d = new Date(`${start}T00:00:00`);
  if (repeat === 'daily') {
    d.setDate(d.getDate() + 1);
  } else if (repeat === 'weekdays') {
    do {
      d.setDate(d.getDate() + 1);
    } while (d.getDay() === 0 || d.getDay() === 6);
  } else if (repeat === 'weekly') {
    d.setDate(d.getDate() + 7);
  } else if (repeat === 'monthly') {
    d.setMonth(d.getMonth() + 1);
  } else {
    return null;
  }
  return formatDateISO(d);
}

export function getTodayISO() {
  return formatDateISO(new Date());
}

export function formatDateLabel(iso) {
  if (!iso) return '';
  const today = getTodayISO();
  const tomorrow = addDaysISO(1);
  const yesterday = addDaysISO(-1);
  if (iso === today) return '今日';
  if (iso === tomorrow) return '明日';
  if (iso === yesterday) return '昨日';
  const [y, m, d] = iso.split('-').map(Number);
  const currentYear = new Date().getFullYear();
  return y === currentYear ? `${m}月${d}日` : `${y}/${m}/${d}`;
}

export function formatTimeRange(startTime, endTime) {
  if (!startTime && !endTime) return '';
  if (startTime && endTime) return `${startTime}–${endTime}`;
  return startTime || endTime;
}

export function isOverdue(iso, startTime = '') {
  if (!iso) return false;
  const today = getTodayISO();
  if (iso < today) return true;
  if (iso === today && startTime) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return startTime < `${hh}:${mm}`;
  }
  return false;
}

export function getReminderLabel(reminderMin) {
  if (reminderMin === null || reminderMin === undefined || reminderMin === '') return '';
  const found = REMINDER_OPTIONS.find((o) => o.value === String(reminderMin));
  return found ? found.label : `${reminderMin}分前`;
}

export function getRepeatLabel(repeat) {
  if (!repeat || repeat === 'none') return '';
  return REPEAT_OPTIONS.find((o) => o.value === repeat)?.label || '';
}

export function getMoodMeta(id) {
  return MOODS.find((m) => m.id === id) || null;
}

export function formatRelativeTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
}

export function getPriorityRank(id) {
  return PRIORITIES.find((p) => p.id === id)?.rank ?? 1;
}

export function getPriorityLabel(id) {
  return PRIORITIES.find((p) => p.id === id)?.label ?? '低';
}

export function getStatusMeta(id) {
  return STATUSES.find((s) => s.id === id) ?? STATUSES[0];
}

export function normalizeItem(raw) {
  const status = raw.status === 'done' ? 'done' : 'open';
  const kind = raw.kind === 'schedule' || raw.kind === 'task'
    ? raw.kind
    : raw.startTime
      ? 'schedule'
      : 'task';
  return {
    id: raw.id || uid('t'),
    kind,
    title: raw.title || '',
    description: raw.description || '',
    status,
    priority: ['urgent', 'high', 'medium', 'low'].includes(raw.priority) ? raw.priority : 'medium',
    projectId: raw.projectId || '',
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    dueDate: raw.dueDate || '',
    startTime: raw.startTime || '',
    endTime: raw.endTime || '',
    location: raw.location || '',
    reminderMin:
      raw.reminderMin === 0 || (typeof raw.reminderMin === 'number' && Number.isFinite(raw.reminderMin))
        ? raw.reminderMin
        : null,
    notifiedAt: raw.notifiedAt || null,
    repeat: REPEAT_OPTIONS.some((r) => r.value === raw.repeat) ? raw.repeat : 'none',
    estimateMin: Number(raw.estimateMin) || 0,
    subtasks: Array.isArray(raw.subtasks) ? raw.subtasks : [],
    review: raw.review
      ? {
          rating: Number(raw.review.rating) || 0,
          achievement:
            typeof raw.review.achievement === 'number' ? raw.review.achievement : 80,
          mood: raw.review.mood || 'good',
          note: raw.review.note || '',
          reviewedAt: raw.review.reviewedAt || Date.now(),
        }
      : null,
    completedAt: raw.completedAt || (status === 'done' ? raw.updatedAt || Date.now() : null),
    createdAt: raw.createdAt || Date.now(),
    updatedAt: raw.updatedAt || Date.now(),
  };
}

export function createSeedData() {
  const now = Date.now();
  const projects = [
    { id: 'proj_work', name: '仕事・プロジェクト', color: '#2563eb' },
    { id: 'proj_life', name: '生活・予定', color: '#0f766e' },
    { id: 'proj_study', name: '学習・スキル', color: '#b86416' },
  ];

  const tasks = [
    normalizeItem({
      id: uid('s'),
      kind: 'schedule',
      title: '週次定例ミーティング',
      description: '今週の進捗共有と来週のマイルストーン確認。資料リンクを事前に開いておく。',
      status: 'open',
      priority: 'high',
      projectId: 'proj_work',
      tags: ['MTG', '定例'],
      dueDate: getTodayISO(),
      startTime: '14:00',
      endTime: '15:00',
      location: 'オンライン（Meet）',
      reminderMin: 15,
      repeat: 'weekly',
      subtasks: [
        { id: uid('sub'), title: 'アジェンダを整理する', done: true },
        { id: uid('sub'), title: '懸念事項を3点ピックアップ', done: false },
      ],
      createdAt: now - 3600 * 1000 * 6,
      updatedAt: now - 3600 * 1000 * 2,
    }),
    normalizeItem({
      id: uid('s'),
      kind: 'schedule',
      title: '集中作業ブロック：設計ドキュメント作成',
      description: '通知をオフにして一気に構成案まで書き切る。',
      status: 'open',
      priority: 'urgent',
      projectId: 'proj_work',
      tags: ['集中'],
      dueDate: getTodayISO(),
      startTime: '16:00',
      endTime: '17:30',
      reminderMin: 10,
      estimateMin: 90,
      createdAt: now - 3600 * 1000 * 8,
      updatedAt: now - 3600 * 1000 * 3,
    }),
    normalizeItem({
      id: uid('t'),
      kind: 'task',
      title: '経費精算の領収書をまとめて提出する',
      description: '今月分の交通費・書籍購入費を申請フォームへ入力。',
      status: 'open',
      priority: 'medium',
      projectId: 'proj_work',
      tags: ['事務'],
      dueDate: addDaysISO(1),
      estimateMin: 20,
      subtasks: [
        { id: uid('sub'), title: 'PDF領収書を集める', done: true },
        { id: uid('sub'), title: '申請ボタンを押す', done: false },
      ],
      createdAt: now - 3600 * 1000 * 12,
      updatedAt: now - 3600 * 1000 * 5,
    }),
    normalizeItem({
      id: uid('s'),
      kind: 'schedule',
      title: '歯医者の定期検診',
      description: '診察券とマイナ保険証を持参。',
      status: 'open',
      priority: 'medium',
      projectId: 'proj_life',
      tags: ['健康'],
      dueDate: addDaysISO(2),
      startTime: '10:30',
      endTime: '11:30',
      location: '駅前クリニック',
      reminderMin: 30,
      createdAt: now - 3600 * 1000 * 24,
      updatedAt: now - 3600 * 1000 * 20,
    }),
    normalizeItem({
      id: uid('t'),
      kind: 'task',
      title: '英語の技術記事を1本読んで要点をメモする',
      description: 'UIパフォーマンスやWeb標準に関する記事を読む。',
      status: 'open',
      priority: 'low',
      projectId: 'proj_study',
      tags: ['学習'],
      dueDate: addDaysISO(3),
      estimateMin: 35,
      createdAt: now - 3600 * 1000 * 36,
      updatedAt: now - 3600 * 1000 * 36,
    }),
    normalizeItem({
      id: uid('s'),
      kind: 'schedule',
      title: '朝の計画レビュー＆優先順位整理',
      description: '今日やるべき予定とタスクを棚卸しして時間配分を決めた。',
      status: 'done',
      priority: 'high',
      projectId: 'proj_work',
      tags: ['習慣'],
      dueDate: getTodayISO(),
      startTime: '09:00',
      endTime: '09:30',
      repeat: 'weekdays',
      completedAt: now - 3600 * 1000 * 4,
      review: {
        rating: 5,
        achievement: 100,
        mood: 'great',
        note: '15分で主要タスクを絞り込めた。午後ブロックの確保もできたので満足度が高い。',
        reviewedAt: now - 3600 * 1000 * 3.5,
      },
      createdAt: now - 3600 * 1000 * 18,
      updatedAt: now - 3600 * 1000 * 3.5,
    }),
    normalizeItem({
      id: uid('t'),
      kind: 'task',
      title: 'バックアップJSONの保存先を整理',
      description: 'クラウドドライブに月次フォルダを作成。',
      status: 'done',
      priority: 'low',
      projectId: 'proj_life',
      tags: ['整理'],
      dueDate: addDaysISO(-1),
      completedAt: now - 3600 * 1000 * 22,
      review: {
        rating: 4,
        achievement: 85,
        mood: 'good',
        note: 'ほぼ片付いた。古いスクショの整理は来週に回す。',
        reviewedAt: now - 3600 * 1000 * 21,
      },
      createdAt: now - 3600 * 1000 * 48,
      updatedAt: now - 3600 * 1000 * 21,
    }),
  ];

  return {
    projects,
    tasks,
    view: 'list', // 'list' | 'board' | 'calendar' | 'review'
    scope: 'all', // 'all' | 'today' | 'schedules' | 'tasks' | 'done' | projectId
    settings: {
      notificationsEnabled: false,
      soundEnabled: true,
    },
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return createSeedData();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.tasks) || !Array.isArray(parsed.projects)) {
      return createSeedData();
    }
    const validViews = ['list', 'board', 'calendar', 'review'];
    const validScopes = ['all', 'today', 'schedules', 'tasks', 'done'];
    const scope =
      validScopes.includes(parsed.scope) ||
      (typeof parsed.scope === 'string' && parsed.scope.startsWith('proj_'))
        ? parsed.scope
        : 'all';

    return {
      projects: parsed.projects,
      tasks: parsed.tasks.map(normalizeItem),
      view: validViews.includes(parsed.view) ? parsed.view : 'list',
      scope,
      settings: {
        notificationsEnabled: Boolean(parsed.settings?.notificationsEnabled),
        soundEnabled: parsed.settings?.soundEnabled !== false,
      },
    };
  } catch {
    return createSeedData();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        projects: state.projects,
        tasks: state.tasks,
        view: state.view,
        scope: state.scope,
        settings: state.settings,
      })
    );
  } catch (err) {
    console.warn('Failed to save state:', err);
  }
}

export function loadTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {}
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function saveTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {}
}

/**
 * Parses inline tokens from quick-add input.
 * Supports:
 *  - HH:MM-HH:MM or HH:MM~HH:MM or HH:MM (start/end time)
 *  - #タグ (multiple)
 *  - !urgent / !high / !medium / !low or !1..!4
 *  - 今日 / 明日 / 明後日
 */
export function parseQuickInput(rawText) {
  let text = rawText.trim();
  const tags = [];
  let priority = null;
  let dueDate = null;
  let startTime = '';
  let endTime = '';

  // Time range: 14:00-15:30 or 14:00~15:30 or 9:30〜10:30
  text = text.replace(
    /(^|\s)(\d{1,2}:\d{2})\s*[-~〜–]\s*(\d{1,2}:\d{2})(?=\s|$)/,
    (_, lead, s, e) => {
      const [sh, sm] = s.split(':').map(Number);
      const [eh, em] = e.split(':').map(Number);
      if (sh <= 23 && sm <= 59 && eh <= 23 && em <= 59) {
        startTime = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
        endTime = `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
        return lead;
      }
      return `${lead}${s}-${e}`;
    }
  );

  // Single start time: 14:00
  if (!startTime) {
    text = text.replace(/(^|\s)(\d{1,2}:\d{2})(?=\s|$)/, (_, lead, s) => {
      const [sh, sm] = s.split(':').map(Number);
      if (sh <= 23 && sm <= 59) {
        startTime = `${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
        return lead;
      }
      return `${lead}${s}`;
    });
  }

  text = text.replace(/#([^\s#]+)/g, (_, tag) => {
    const clean = tag.trim();
    if (clean && !tags.includes(clean)) tags.push(clean);
    return ' ';
  });

  text = text.replace(/!(urgent|high|medium|low|1|2|3|4)\b/gi, (_, token) => {
    const map = {
      urgent: 'urgent',
      '1': 'urgent',
      high: 'high',
      '2': 'high',
      medium: 'medium',
      '3': 'medium',
      low: 'low',
      '4': 'low',
    };
    priority = map[token.toLowerCase()] ?? priority;
    return ' ';
  });

  if (/(^|\s)(今日|きょう)(\s|$)/.test(text)) {
    dueDate = getTodayISO();
    text = text.replace(/(^|\s)(今日|きょう)(\s|$)/g, ' ');
  } else if (/(^|\s)(明日|あした)(\s|$)/.test(text)) {
    dueDate = addDaysISO(1);
    text = text.replace(/(^|\s)(明日|あした)(\s|$)/g, ' ');
  } else if (/(^|\s)(明後日|あさって)(\s|$)/.test(text)) {
    dueDate = addDaysISO(2);
    text = text.replace(/(^|\s)(明後日|あさって)(\s|$)/g, ' ');
  }

  return {
    title: text.replace(/\s+/g, ' ').trim(),
    tags,
    priority,
    dueDate,
    startTime,
    endTime,
  };
}

export function collectAllTags(tasks) {
  const set = new Set();
  for (const t of tasks) {
    if (Array.isArray(t.tags)) {
      for (const tag of t.tags) set.add(tag);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
}

export function filterAndSortTasks(tasks, options) {
  const {
    scope = 'all',
    search = '',
    kindFilter = 'all',
    priorityFilter = 'all',
    tagFilter = 'all',
    sortBy = 'smart',
    includeDone = false,
  } = options;

  const today = getTodayISO();
  const q = search.trim().toLowerCase();

  const list = tasks.filter((item) => {
    if (scope === 'done') {
      if (item.status !== 'done') return false;
    } else if (scope === 'today') {
      if (item.status === 'done' && !includeDone) return false;
      if (item.dueDate !== today && !isOverdue(item.dueDate, item.startTime)) return false;
    } else if (scope === 'schedules') {
      if (item.kind !== 'schedule') return false;
      if (item.status === 'done' && !includeDone && !q) return true;
    } else if (scope === 'tasks') {
      if (item.kind !== 'task') return false;
      if (item.status === 'done' && !includeDone && !q) return true;
    } else if (scope.startsWith('proj_')) {
      if (item.projectId !== scope) return false;
    }

    if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
    if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
    if (tagFilter !== 'all' && !(item.tags || []).includes(tagFilter)) return false;

    if (q) {
      const hay = [
        item.title,
        item.description || '',
        item.location || '',
        item.review?.note || '',
        ...(item.tags || []),
        ...(item.subtasks || []).map((s) => s.title),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  const sorted = [...list];
  sorted.sort((a, b) => {
    const aKey = `${a.dueDate || '9999-12-31'}T${a.startTime || '99:99'}`;
    const bKey = `${b.dueDate || '9999-12-31'}T${b.startTime || '99:99'}`;

    if (sortBy === 'due') {
      if (aKey !== bKey) return aKey.localeCompare(bKey);
      return getPriorityRank(b.priority) - getPriorityRank(a.priority);
    }
    if (sortBy === 'priority') {
      const diff = getPriorityRank(b.priority) - getPriorityRank(a.priority);
      if (diff !== 0) return diff;
      return aKey.localeCompare(bKey);
    }
    if (sortBy === 'rating') {
      return (b.review?.rating || 0) - (a.review?.rating || 0);
    }
    if (sortBy === 'created') {
      return (b.createdAt || 0) - (a.createdAt || 0);
    }
    // 'smart': open first, then by date+time ascending, then priority desc
    const aDone = a.status === 'done' ? 1 : 0;
    const bDone = b.status === 'done' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;

    if (aDone === 1) {
      return (b.completedAt || b.updatedAt || 0) - (a.completedAt || a.updatedAt || 0);
    }

    if (aKey !== bKey) return aKey.localeCompare(bKey);
    const pDiff = getPriorityRank(b.priority) - getPriorityRank(a.priority);
    if (pDiff !== 0) return pDiff;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  return sorted;
}

export function computeReviewStats(tasks) {
  const done = tasks.filter((t) => t.status === 'done');
  const reviewed = done.filter((t) => t.review && t.review.rating > 0);
  const unreviewed = done.filter((t) => !t.review || !t.review.rating);

  const avgRating = reviewed.length
    ? reviewed.reduce((sum, t) => sum + t.review.rating, 0) / reviewed.length
    : 0;
  const avgAchievement = reviewed.length
    ? Math.round(
        reviewed.reduce((sum, t) => sum + (t.review.achievement ?? 0), 0) / reviewed.length
      )
    : 0;

  const doneSchedules = done.filter((t) => t.kind === 'schedule').length;
  const doneTasks = done.filter((t) => t.kind === 'task').length;

  return {
    totalDone: done.length,
    reviewedCount: reviewed.length,
    unreviewed,
    reviewed: [...reviewed].sort(
      (a, b) => (b.review?.reviewedAt || 0) - (a.review?.reviewedAt || 0)
    ),
    avgRating,
    avgAchievement,
    doneSchedules,
    doneTasks,
  };
}
