const STORAGE_KEY = 'tact_workspace_v1';
const THEME_KEY = 'tact_theme_v1';

export const STATUSES = [
  { id: 'todo', label: '未着手', color: 'var(--s-todo)' },
  { id: 'in_progress', label: '進行中', color: 'var(--s-progress)' },
  { id: 'review', label: '確認待ち', color: 'var(--s-review)' },
  { id: 'done', label: '完了', color: 'var(--s-done)' },
];

export const PRIORITIES = [
  { id: 'urgent', label: '緊急', rank: 4 },
  { id: 'high', label: '高', rank: 3 },
  { id: 'medium', label: '中', rank: 2 },
  { id: 'low', label: '低', rank: 1 },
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

export function addDaysISO(offsetDays) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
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

export function isOverdue(iso) {
  if (!iso) return false;
  return iso < getTodayISO();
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

export function createSeedData() {
  const now = Date.now();
  const projects = [
    { id: 'proj_product', name: 'プロダクト開発', color: '#2563eb' },
    { id: 'proj_ops', name: '運用・改善', color: '#0f766e' },
    { id: 'proj_personal', name: '個人・学習', color: '#b86416' },
  ];

  const tasks = [
    {
      id: uid('t'),
      title: 'Cloudflare Pages の自動デプロイ設定を完了する',
      description: 'GitHub リポジトリを連携して、main ブランチへの push で自動ビルドされる構成を確認する。ビルドコマンド: `npm run build` / 出力: `dist`',
      status: 'in_progress',
      priority: 'urgent',
      projectId: 'proj_product',
      tags: ['インフラ', '公開'],
      dueDate: getTodayISO(),
      estimateMin: 25,
      subtasks: [
        { id: uid('s'), title: 'GitHub リポジトリを作成・push', done: true },
        { id: uid('s'), title: 'Pages 側でビルド設定を入力', done: false },
        { id: uid('s'), title: 'プレビューURLで動作確認', done: false },
      ],
      createdAt: now - 3600 * 1000 * 6,
      updatedAt: now - 3600 * 1000 * 2,
    },
    {
      id: uid('t'),
      title: 'キーボードショートカットの操作性をレビュー',
      description: 'J/K移動・Space完了・Cmd+K コマンドパレットのレスポンスとフォーカス表示をチェックする。',
      status: 'todo',
      priority: 'high',
      projectId: 'proj_product',
      tags: ['UX', '品質'],
      dueDate: getTodayISO(),
      estimateMin: 30,
      subtasks: [
        { id: uid('s'), title: 'モバイル幅での表示崩れ確認', done: false },
        { id: uid('s'), title: 'ダークテーマのコントラスト確認', done: false },
      ],
      createdAt: now - 3600 * 1000 * 10,
      updatedAt: now - 3600 * 1000 * 5,
    },
    {
      id: uid('t'),
      title: '週次の振り返りと来週の優先順位付け',
      description: '完了タスクを棚卸しして、来週の最重要タスク3件を決定する。',
      status: 'todo',
      priority: 'medium',
      projectId: 'proj_ops',
      tags: ['定例'],
      dueDate: addDaysISO(1),
      estimateMin: 20,
      subtasks: [],
      createdAt: now - 3600 * 1000 * 24,
      updatedAt: now - 3600 * 1000 * 20,
    },
    {
      id: uid('t'),
      title: 'タスクJSONバックアップの復元テスト',
      description: 'エクスポートしたファイルが別ブラウザ・別プロファイルで欠損なく読み込めるか検証する。',
      status: 'review',
      priority: 'medium',
      projectId: 'proj_ops',
      tags: ['品質', 'データ'],
      dueDate: addDaysISO(2),
      estimateMin: 15,
      subtasks: [
        { id: uid('s'), title: 'エクスポートを実行', done: true },
        { id: uid('s'), title: 'インポート後の件数一致を確認', done: false },
      ],
      createdAt: now - 3600 * 1000 * 30,
      updatedAt: now - 3600 * 1000 * 4,
    },
    {
      id: uid('t'),
      title: '英語の技術記事を1本読んでメモをまとめる',
      description: 'UIパフォーマンス最適化やアクセシビリティに関する記事をピックアップする。',
      status: 'todo',
      priority: 'low',
      projectId: 'proj_personal',
      tags: ['学習'],
      dueDate: addDaysISO(4),
      estimateMin: 40,
      subtasks: [],
      createdAt: now - 3600 * 1000 * 48,
      updatedAt: now - 3600 * 1000 * 48,
    },
    {
      id: uid('t'),
      title: '初期デザインシステムとカラー設計を策定',
      description: 'ライト・ダーク両対応のニュートラルトークンと余白ルールを定義。',
      status: 'done',
      priority: 'high',
      projectId: 'proj_product',
      tags: ['デザイン'],
      dueDate: addDaysISO(-1),
      estimateMin: 45,
      subtasks: [
        { id: uid('s'), title: 'タイポグラフィと行間の決定', done: true },
        { id: uid('s'), title: 'ステータス・優先度色の定義', done: true },
      ],
      createdAt: now - 3600 * 1000 * 72,
      updatedAt: now - 3600 * 1000 * 12,
    },
  ];

  return {
    projects,
    tasks,
    view: 'list', // 'list' | 'board' | 'calendar'
    scope: 'all', // 'all' | 'today' | 'upcoming' | 'done' | projectId
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedData();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.tasks) || !Array.isArray(parsed.projects)) {
      return createSeedData();
    }
    return {
      projects: parsed.projects,
      tasks: parsed.tasks,
      view: ['list', 'board', 'calendar'].includes(parsed.view) ? parsed.view : 'list',
      scope: typeof parsed.scope === 'string' ? parsed.scope : 'all',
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
 * Parses lightweight inline tokens from quick-add input.
 * Supports:
 *  - #タグ (multiple)
 *  - !urgent / !high / !medium / !low or !1..!4
 *  - 今日 / 明日 / 明後日
 */
export function parseQuickInput(rawText) {
  let text = rawText.trim();
  const tags = [];
  let priority = null;
  let dueDate = null;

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
    priorityFilter = 'all',
    tagFilter = 'all',
    sortBy = 'smart',
    includeDone = false,
  } = options;

  const today = getTodayISO();
  const q = search.trim().toLowerCase();

  let list = tasks.filter((task) => {
    if (scope === 'done') {
      if (task.status !== 'done') return false;
    } else if (scope === 'today') {
      if (task.status === 'done' && !includeDone) return false;
      if (task.dueDate !== today && !isOverdue(task.dueDate)) return false;
    } else if (scope === 'upcoming') {
      if (task.status === 'done' && !includeDone) return false;
      if (!task.dueDate || task.dueDate < today) return false;
    } else if (scope.startsWith('proj_')) {
      if (task.projectId !== scope) return false;
      if (!includeDone && task.status === 'done') return false;
    } else {
      // 'all'
      if (!includeDone && task.status === 'done' && !q) return true;
    }

    if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
    if (tagFilter !== 'all' && !(task.tags || []).includes(tagFilter)) return false;

    if (q) {
      const hay = [
        task.title,
        task.description || '',
        ...(task.tags || []),
        ...(task.subtasks || []).map((s) => s.title),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  const sorted = [...list];
  sorted.sort((a, b) => {
    if (sortBy === 'due') {
      const da = a.dueDate || '9999-12-31';
      const db = b.dueDate || '9999-12-31';
      if (da !== db) return da.localeCompare(db);
      return getPriorityRank(b.priority) - getPriorityRank(a.priority);
    }
    if (sortBy === 'priority') {
      const diff = getPriorityRank(b.priority) - getPriorityRank(a.priority);
      if (diff !== 0) return diff;
      const da = a.dueDate || '9999-12-31';
      const db = b.dueDate || '9999-12-31';
      return da.localeCompare(db);
    }
    if (sortBy === 'created') {
      return (b.createdAt || 0) - (a.createdAt || 0);
    }
    if (sortBy === 'title') {
      return a.title.localeCompare(b.title, 'ja');
    }
    // 'smart': incomplete first, overdue/today first, priority desc, updatedAt desc
    const aDone = a.status === 'done' ? 1 : 0;
    const bDone = b.status === 'done' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;

    const pDiff = getPriorityRank(b.priority) - getPriorityRank(a.priority);
    if (pDiff !== 0) return pDiff;

    const da = a.dueDate || '9999-12-31';
    const db = b.dueDate || '9999-12-31';
    if (da !== db) return da.localeCompare(db);

    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });

  return sorted;
}
