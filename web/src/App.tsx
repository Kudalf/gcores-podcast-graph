import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  Grid3X3,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type {
  CoreIndex,
  EpisodeMetaMap,
  FilterState,
  MetricType,
  PairSelection,
} from './types';
import {
  METRIC_LABELS,
  computeGraphSnapshot,
  dateIntToStr,
  getCollaboratorsForPerson,
  getPairEpisodes,
} from './lib/graphEngine';
import { computeEgoPersonality } from './lib/insightsEngine';
import { NetworkGraph } from './components/NetworkGraph';
import { MatrixChart } from './components/MatrixChart';
import { SparklineChart } from './components/SparklineChart';
import { InsightsView } from './components/InsightsView';

function shiftYears(dateStr: string, years: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y - years, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

export default function App() {
  const [core, setCore] = useState<CoreIndex | null>(null);
  const [metaMap, setMetaMap] = useState<EpisodeMetaMap | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [viewMode, setViewMode] = useState<'network' | 'matrix' | 'insights'>('network');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPersonIdx, setSelectedPersonIdx] = useState<number | null>(null);
  const [selectedPair, setSelectedPair] = useState<PairSelection | null>(null);
  const [selectedCommunityId, setSelectedCommunityId] = useState<number | null>(null);

  const [filter, setFilter] = useState<FilterState>({
    startDate: '2010-05-10',
    endDate: '2026-12-29',
    includeGpass: true,
    categoryIdx: -1,
    metric: 'newman',
    minEpisodes: 10,
    minCoAppearances: 5,
    maxParticipants: 0,
    useTimeDecay: false,
    focusPersonIdx: null,
  });

  useEffect(() => {
    fetch('./data/core-index.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<CoreIndex>;
      })
      .then((data) => {
        setCore(data);
        setFilter((prev) => ({
          ...prev,
          startDate: data.meta.min_date,
          endDate: data.meta.max_date,
        }));
      })
      .catch((err) => setError(`加载数据失败：${String(err)}`));

    // Lazy load episode titles & albums in background
    fetch('./data/episode-meta.json')
      .then((res) => (res.ok ? (res.json() as Promise<EpisodeMetaMap>) : null))
      .then((m) => {
        if (m) setMetaMap(m);
      })
      .catch(() => {});
  }, []);

  const snapshot = useMemo(() => {
    if (!core) return null;
    return computeGraphSnapshot(core, filter);
  }, [core, filter]);

  const fuzzyMatchPeople = useCallback(
    (query: string) => {
      if (!core || !query.trim()) return [];
      const q = query.trim().toLowerCase();
      const isSubsequence = (target: string, pat: string) => {
        let qi = 0;
        for (let ti = 0; ti < target.length && qi < pat.length; ti++) {
          if (target[ti] === pat[qi]) qi++;
        }
        return qi === pat.length;
      };
      const scored: Array<{ p: CoreIndex['people'][number]; idx: number; score: number }> = [];
      core.people.forEach((p, idx) => {
        const name = p.name.toLowerCase();
        if (p.id === q || name === q) scored.push({ p, idx, score: 3 });
        else if (name.includes(q)) scored.push({ p, idx, score: 2 });
        else if (q.length >= 2 && isSubsequence(name, q)) scored.push({ p, idx, score: 1 });
      });
      scored.sort((a, b) => b.score - a.score || b.p.n - a.p.n);
      return scored.slice(0, 8);
    },
    [core],
  );

  const searchMatches = useMemo(() => fuzzyMatchPeople(searchQuery), [fuzzyMatchPeople, searchQuery]);

  const handleSelectPerson = useCallback((idx: number) => {
    setSelectedPersonIdx(idx);
    setSelectedPair(null);
    setSelectedCommunityId(null);
  }, []);

  const handleSelectPair = useCallback((pair: PairSelection) => {
    setSelectedPair(pair);
    setSelectedPersonIdx(null);
    setSelectedCommunityId(null);
  }, []);

  const handleFocusPerson = useCallback((idx: number | null) => {
    setFilter((prev) => ({
      ...prev,
      focusPersonIdx: idx,
      minCoAppearances: idx !== null ? Math.min(prev.minCoAppearances, 1) : Math.max(prev.minCoAppearances, 5),
    }));
    setSelectedPersonIdx(idx);
    setSelectedPair(null);
    setSelectedCommunityId(null);
    setSearchQuery('');
    if (idx !== null) setViewMode('network');
  }, []);

  const handleInspectPairInGraph = useCallback((pair: PairSelection) => {
    setFilter((prev) => ({ ...prev, focusPersonIdx: null }));
    setSelectedPair(pair);
    setSelectedPersonIdx(null);
    setSelectedCommunityId(null);
    setViewMode('network');
  }, []);

  const handleToggleCommunity = useCallback((commId: number) => {
    setSelectedCommunityId((prev) => (prev === commId ? null : commId));
    setSelectedPersonIdx(null);
    setSelectedPair(null);
  }, []);

  const applyPreset = (preset: 'all' | '1y' | '3y' | '2026' | '2025' | '2024') => {
    if (!core) return;
    const minD = core.meta.min_date;
    const maxD = core.meta.max_date;
    if (preset === 'all') {
      setFilter((p) => ({ ...p, startDate: minD, endDate: maxD, minEpisodes: 10, minCoAppearances: 5 }));
    } else if (preset === '1y') {
      setFilter((p) => ({ ...p, startDate: shiftYears(maxD, 1), endDate: maxD, minEpisodes: 3, minCoAppearances: 2 }));
    } else if (preset === '3y') {
      setFilter((p) => ({ ...p, startDate: shiftYears(maxD, 3), endDate: maxD, minEpisodes: 5, minCoAppearances: 2 }));
    } else {
      setFilter((p) => ({ ...p, startDate: `${preset}-01-01`, endDate: `${preset}-12-31`, minEpisodes: 3, minCoAppearances: 2 }));
    }
    setSelectedCommunityId(null);
  };

  const resetAll = () => {
    if (!core) return;
    setFilter({
      startDate: core.meta.min_date,
      endDate: core.meta.max_date,
      includeGpass: true,
      categoryIdx: -1,
      metric: 'newman',
      minEpisodes: 10,
      minCoAppearances: 5,
      maxParticipants: 0,
      useTimeDecay: false,
      focusPersonIdx: null,
    });
    setSelectedPersonIdx(null);
    setSelectedPair(null);
    setSelectedCommunityId(null);
  };

  // Detail drawer calculations
  const personDetail = useMemo(() => {
    if (!core || !snapshot || selectedPersonIdx === null) return null;
    const person = core.people[selectedPersonIdx];
    if (!person) return null;
    const collaborators = getCollaboratorsForPerson(snapshot.filteredEpisodes, selectedPersonIdx, filter.metric);
    const windowEpCount = snapshot.filteredEpisodes.filter((ep) => ep[5].includes(selectedPersonIdx)).length;
    const personality = computeEgoPersonality(snapshot, selectedPersonIdx, collaborators);
    return { person, windowEpCount, collaborators, personality };
  }, [core, snapshot, selectedPersonIdx, filter.metric]);

  const pairDetail = useMemo(() => {
    if (!core || !snapshot || !selectedPair) return null;
    const { aIdx, bIdx } = selectedPair;
    const a = core.people[aIdx];
    const b = core.people[bIdx];
    if (!a || !b) return null;
    const eps = getPairEpisodes(snapshot.filteredEpisodes, aIdx, bIdx);
    const na = snapshot.filteredEpisodes.filter((e) => e[5].includes(aIdx)).length || 1;
    const nb = snapshot.filteredEpisodes.filter((e) => e[5].includes(bIdx)).length || 1;
    const raw = eps.length;
    const newman = eps.reduce((acc, e) => acc + (e[5].length >= 2 ? 1 / (e[5].length - 1) : 0), 0);
    const jaccard = raw / (na + nb - raw || 1);
    const cosine = raw / Math.sqrt(na * nb);

    const byYear = new Map<string, number>();
    const byCat = new Map<string, number>();
    for (const e of eps) {
      const y = String(Math.floor(e[1] / 10000));
      byYear.set(y, (byYear.get(y) || 0) + 1);
      const cName = core.categories[e[2]]?.name || '未分类';
      byCat.set(cName, (byCat.get(cName) || 0) + 1);
    }
    const yearCounts = [...byYear.entries()]
      .sort((x, y) => x[0].localeCompare(y[0]))
      .map(([year, count]) => ({ year, count }));
    const categoryCounts = [...byCat.entries()]
      .sort((x, y) => y[1] - x[1])
      .map(([name, count]) => ({ name, count }));

    return { a, b, eps, raw, newman, jaccard, cosine, yearCounts, categoryCounts };
  }, [core, snapshot, selectedPair]);

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-red-400">
        {error}
      </div>
    );
  }

  if (!core || !snapshot) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 bg-slate-950 text-slate-300">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
        <div className="text-sm">正在加载机核官方播客关系数据…</div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Header */}
      <header className="flex shrink-0 items-center justify-between border-b border-slate-800/90 bg-slate-900/90 px-4 py-2.5 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-800/70 text-slate-300 transition hover:border-sky-500/50 hover:text-white"
            title={sidebarOpen ? '收起筛选栏' : '展开筛选栏'}
            aria-label={sidebarOpen ? '收起筛选栏' : '展开筛选栏'}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
          <div className="hidden h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400 ring-1 ring-sky-500/30 sm:flex">
            <Network className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-wide text-slate-100">
              机核网播客主播共同参与关系分析
            </h1>
            <p className="hidden text-[11px] text-slate-400 sm:block">
              定义域：机核官方自有播客（不含入驻播客、有声书及机构子账号）· {core.meta.min_date} ~ {core.meta.max_date}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <div className="hidden items-center gap-2 rounded-full border border-slate-700/80 bg-slate-800/70 px-3 py-1 text-slate-300 md:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span>
              数据覆盖 {core.meta.in_domain_with_dj}/{core.meta.in_domain_total} 期 (
              {((100 * core.meta.in_domain_with_dj) / core.meta.in_domain_total).toFixed(1)}%)
            </span>
          </div>
          <div className="flex rounded-lg border border-slate-700/80 bg-slate-800/70 p-0.5">
            <button
              onClick={() => setViewMode('network')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewMode === 'network' ? 'bg-sky-500/25 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Network className="h-3.5 w-3.5" />
              网络图
            </button>
            <button
              onClick={() => setViewMode('matrix')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewMode === 'matrix' ? 'bg-sky-500/25 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              邻接矩阵
            </button>
            <button
              onClick={() => setViewMode('insights')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewMode === 'insights' ? 'bg-sky-500/25 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              趣味洞察
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar Controls */}
        {sidebarOpen && (
          <aside className="absolute inset-y-0 left-0 z-30 flex w-72 shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-800/90 bg-slate-900/95 p-3.5 text-xs shadow-2xl backdrop-blur md:static md:bg-slate-900/60 md:shadow-none">
          {/* Search Host / Guest */}
          <div className="relative">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索主播或嘉宾（如：重轻、西蒙）"
                className="w-full rounded-lg border border-slate-700/80 bg-slate-950/80 py-2 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
            {searchMatches.length > 0 && (
              <div className="absolute left-0 right-0 top-9 z-30 max-h-60 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 shadow-xl">
                {searchMatches.map(({ p, idx }) => (
                  <button
                    key={p.id}
                    onClick={() => handleFocusPerson(idx)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-slate-800"
                  >
                    <span className="truncate font-medium text-slate-100">{p.name}</span>
                    <span className="ml-2 shrink-0 text-[11px] text-slate-400">{p.n} 期</span>
                  </button>
                ))}
              </div>
            )}
            {filter.focusPersonIdx !== null && (
              <div className="mt-2 flex items-center justify-between rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-sky-200">
                <span className="truncate">
                  聚焦：{core.people[filter.focusPersonIdx]?.name}
                </span>
                <button
                  onClick={() => handleFocusPerson(null)}
                  className="ml-2 rounded p-0.5 hover:bg-sky-500/30"
                  title="退出聚焦"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Time Window */}
          <div className="space-y-2">
            <div className="flex items-center justify-between font-medium text-slate-300">
              <span>时间范围</span>
              <button
                onClick={resetAll}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-sky-300"
              >
                <RotateCcw className="h-3 w-3" />
                重置
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['all', '累计至今'],
                  ['1y', '近 1 年'],
                  ['3y', '近 3 年'],
                  ['2026', '2026'],
                  ['2025', '2025'],
                  ['2024', '2024'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => applyPreset(k)}
                  className="rounded-md border border-slate-700/80 bg-slate-800/60 py-1 text-[11px] text-slate-200 transition hover:border-sky-500/50 hover:bg-sky-500/15"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <input
                type="date"
                value={filter.startDate}
                min={core.meta.min_date}
                max={filter.endDate}
                onChange={(e) => setFilter((p) => ({ ...p, startDate: e.target.value }))}
                className="rounded-md border border-slate-700/80 bg-slate-950/80 px-1.5 py-1 text-[11px] text-slate-200"
              />
              <input
                type="date"
                value={filter.endDate}
                min={filter.startDate}
                max={core.meta.max_date}
                onChange={(e) => setFilter((p) => ({ ...p, endDate: e.target.value }))}
                className="rounded-md border border-slate-700/80 bg-slate-950/80 px-1.5 py-1 text-[11px] text-slate-200"
              />
            </div>
          </div>

          {/* GPASS & Category */}
          <div className="space-y-2 border-t border-slate-800/80 pt-3">
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-slate-300">含会员限定 / 《录音笔》</span>
              <input
                type="checkbox"
                checked={filter.includeGpass}
                onChange={(e) => setFilter((p) => ({ ...p, includeGpass: e.target.checked }))}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
            <div className="space-y-1">
              <div className="text-slate-400">栏目分类</div>
              <select
                value={filter.categoryIdx}
                onChange={(e) => setFilter((p) => ({ ...p, categoryIdx: Number(e.target.value) }))}
                className="w-full rounded-md border border-slate-700/80 bg-slate-950/80 px-2 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
              >
                <option value={-1}>全部官方播客分类</option>
                {core.categories.map((c, idx) => (
                  <option key={c.id} value={idx}>
                    {c.name}（{c.count} 期）
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Strength Metric */}
          <div className="space-y-2 border-t border-slate-800/80 pt-3">
            <div className="font-medium text-slate-300">强度指标</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['newman', 'raw', 'jaccard', 'cosine'] as MetricType[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setFilter((p) => ({ ...p, metric: m }))}
                  className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition ${
                    filter.metric === m
                      ? 'border-sky-500/70 bg-sky-500/20 text-sky-300'
                      : 'border-slate-700/80 bg-slate-800/50 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {METRIC_LABELS[m].short}
                </button>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500">
              {METRIC_LABELS[filter.metric].desc}
            </p>
            {(filter.metric === 'newman' || filter.metric === 'raw') && (
              <label className="flex cursor-pointer items-center justify-between pt-0.5">
                <span className="flex items-center gap-1 text-slate-300">
                  <Sparkles className="h-3 w-3 text-amber-400" />
                  近期时间衰减 (半衰期 1 年)
                </span>
                <input
                  type="checkbox"
                  checked={filter.useTimeDecay}
                  onChange={(e) => setFilter((p) => ({ ...p, useTimeDecay: e.target.checked }))}
                  className="h-3.5 w-3.5 accent-amber-400"
                />
              </label>
            )}
          </div>

          {/* Threshold Sliders */}
          <div className="space-y-3 border-t border-slate-800/80 pt-3">
            <div className="space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>最少出场期数</span>
                <span className="font-mono text-sky-300">{filter.minEpisodes}</span>
              </div>
              <input
                type="range"
                min={1}
                max={40}
                value={filter.minEpisodes}
                disabled={filter.focusPersonIdx !== null}
                onChange={(e) => setFilter((p) => ({ ...p, minEpisodes: Number(e.target.value) }))}
                className="w-full accent-sky-500 disabled:opacity-40"
              />
              {filter.focusPersonIdx !== null && (
                <p className="text-[10px] text-amber-300/90">
                  聚焦合作圈时此项暂停生效，
                  <button
                    onClick={() => handleFocusPerson(null)}
                    className="underline hover:text-amber-200"
                  >
                    退出聚焦
                  </button>
                  后可调整
                </p>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>最少共同期数</span>
                <span className="font-mono text-sky-300">{filter.minCoAppearances}</span>
              </div>
              <input
                type="range"
                min={1}
                max={20}
                value={filter.minCoAppearances}
                onChange={(e) => setFilter((p) => ({ ...p, minCoAppearances: Number(e.target.value) }))}
                className="w-full accent-sky-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>单期人数上限</span>
                <span className="font-mono text-sky-300">
                  {filter.maxParticipants === 0 ? '不限' : `≤ ${filter.maxParticipants} 人`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                value={filter.maxParticipants}
                onChange={(e) => setFilter((p) => ({ ...p, maxParticipants: Number(e.target.value) }))}
                className="w-full accent-sky-500"
              />
              <p className="text-[10px] text-slate-500">设为 0 表示不限；设为 3~5 可剔除大型年终圆桌</p>
            </div>
          </div>

          {/* Window Stats & Community Legend */}
          <div className="space-y-2 border-t border-slate-800/80 pt-3">
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-md bg-slate-800/60 p-2">
                <div className="font-mono text-sm font-semibold text-slate-100">
                  {snapshot.episodeCountInWindow}
                </div>
                <div className="text-[10px] text-slate-400">当前期数</div>
              </div>
              <div className="rounded-md bg-slate-800/60 p-2">
                <div className="font-mono text-sm font-semibold text-slate-100">
                  {snapshot.nodes.length} / {snapshot.totalActivePeople}
                </div>
                <div className="text-[10px] text-slate-400">展示/活跃人数</div>
              </div>
            </div>

            {viewMode === 'network' && snapshot.communities.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span className="flex items-center gap-1">
                    <Users className="h-3 w-3" />
                    自动社群聚类 (Louvain · {snapshot.communities.length} 组)
                  </span>
                  {selectedCommunityId !== null && (
                    <button
                      onClick={() => setSelectedCommunityId(null)}
                      className="text-[10px] text-sky-400 hover:text-sky-300"
                    >
                      清除
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {snapshot.communities.slice(0, 6).map((c) => {
                    const isActive = selectedCommunityId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleToggleCommunity(c.id)}
                        className={`flex w-full items-start gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] transition ${
                          isActive
                            ? 'border-sky-400/70 bg-sky-500/15 ring-1 ring-sky-400/30'
                            : 'border-transparent hover:border-slate-700 hover:bg-slate-800/70'
                        }`}
                        title="点击高亮该社群节点及内部连线"
                      >
                        <span
                          className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: c.color }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate font-medium text-slate-100">{c.label}</span>
                            <span className="shrink-0 text-[10px] text-slate-400">{c.size}人</span>
                          </div>
                          <div className="truncate text-[10px] text-slate-400">
                            {c.topMembers.join('、')}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>
        )}

        {/* Center Visualization Canvas */}
        <main className="relative min-w-0 flex-1 bg-[radial-gradient(ellipse_at_top,_rgba(14,165,233,0.08),_transparent_55%)]">
          {viewMode === 'network' ? (
            <NetworkGraph
              snapshot={snapshot}
              metric={filter.metric}
              focusPersonIdx={filter.focusPersonIdx}
              selectedPersonIdx={selectedPersonIdx}
              selectedPair={selectedPair}
              selectedCommunityId={selectedCommunityId}
              onSelectPerson={handleSelectPerson}
              onSelectPair={handleSelectPair}
            />
          ) : viewMode === 'matrix' ? (
            <MatrixChart
              snapshot={snapshot}
              metric={filter.metric}
              maxSize={24}
              onSelectPair={handleSelectPair}
            />
          ) : (
            <InsightsView
              core={core}
              snapshot={snapshot}
              includeGpass={filter.includeGpass}
              onInspectPairInGraph={handleInspectPairInGraph}
              onFocusPersonInGraph={(idx) => handleFocusPerson(idx)}
            />
          )}

          {viewMode === 'network' && (
            <div className="pointer-events-none absolute bottom-3 left-4 rounded-full border border-slate-800/90 bg-slate-900/80 px-3 py-1 text-[11px] text-slate-400 backdrop-blur">
              节点 {snapshot.nodes.length} · 连线 {snapshot.edges.length} · 含会员限定 {snapshot.gpassEpisodeCountInWindow} 期 · 悬停高亮邻接 / 点击节点或连线查看详情
            </div>
          )}
        </main>

        {/* Right Detail Drawer */}
        {(personDetail || pairDetail) && (
          <aside className="flex w-80 shrink-0 flex-col overflow-hidden border-l border-slate-800/90 bg-slate-900/85 backdrop-blur">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="truncate text-sm font-semibold text-slate-100">
                {personDetail ? personDetail.person.name : pairDetail ? `${pairDetail.a.name} × ${pairDetail.b.name}` : ''}
              </div>
              <button
                onClick={() => {
                  setSelectedPersonIdx(null);
                  setSelectedPair(null);
                }}
                className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {personDetail && (
              <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
                <div className="flex items-center gap-3">
                  {personDetail.person.avatar && /^https?:\/\//.test(personDetail.person.avatar) ? (
                    <img
                      src={personDetail.person.avatar}
                      alt={personDetail.person.name}
                      className="h-12 w-12 rounded-full border border-slate-700 object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-500/20 text-base font-bold text-sky-300">
                      {personDetail.person.name.slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{personDetail.person.name}</div>
                    <div className="text-[11px] text-slate-400">
                      时间窗出场 {personDetail.windowEpCount} 期 · 历史共 {personDetail.person.n} 期
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {personDetail.person.first} ~ {personDetail.person.last}
                    </div>
                  </div>
                </div>

                {/* 社交圈性格标签 */}
                <div className="rounded-lg border border-slate-800/90 bg-slate-950/60 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-violet-500/20 px-2 py-0.5 text-[11px] font-medium text-violet-300">
                      {personDetail.personality.styleLabel}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      跨 {personDetail.personality.communitySpan} 圈 · 紧密度 {personDetail.personality.densityPct}%
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {personDetail.personality.styleDesc}（前2大搭档占 {personDetail.personality.top2SharePct}%）
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() =>
                      handleFocusPerson(
                        filter.focusPersonIdx === selectedPersonIdx ? null : selectedPersonIdx,
                      )
                    }
                    className="flex-1 rounded-md border border-sky-500/50 bg-sky-500/15 py-1.5 font-medium text-sky-300 hover:bg-sky-500/25"
                  >
                    {filter.focusPersonIdx === selectedPersonIdx ? '退出 Ta 的合作圈' : '聚焦 Ta 的合作圈'}
                  </button>
                  <a
                    href={`https://www.gcores.com/users/${personDetail.person.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-300 hover:text-white"
                  >
                    主页
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <div>
                  <div className="mb-2 font-medium text-slate-300">
                    Top 搭档（共 {personDetail.collaborators.length} 人）
                  </div>
                  <div className="space-y-1.5">
                    {personDetail.collaborators.slice(0, 25).map((row) => {
                      const partner = core.people[row.partnerIdx];
                      return (
                        <button
                          key={partner.id}
                          onClick={() => handleSelectPair({ aIdx: selectedPersonIdx!, bIdx: row.partnerIdx })}
                          className="flex w-full items-center justify-between rounded-md border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-left transition hover:border-sky-500/40 hover:bg-slate-800/70"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-200">{partner.name}</div>
                            <div className="text-[10px] text-slate-500">
                              Newman {row.newman.toFixed(2)} · J {(row.jaccard * 100).toFixed(0)}%
                            </div>
                          </div>
                          <span className="ml-2 shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[11px] text-sky-300">
                            {row.raw} 期
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {pairDetail && (
              <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-md bg-slate-950/70 p-2.5 text-center">
                    <div className="font-mono text-base font-semibold text-sky-300">{pairDetail.raw}</div>
                    <div className="text-[10px] text-slate-400">共同期数</div>
                  </div>
                  <div className="rounded-md bg-slate-950/70 p-2.5 text-center">
                    <div className="font-mono text-base font-semibold text-amber-300">
                      {pairDetail.newman.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-slate-400">Newman 权重</div>
                  </div>
                  <div className="rounded-md bg-slate-950/70 p-2 text-center">
                    <div className="font-mono text-sm font-medium text-slate-200">
                      {(pairDetail.jaccard * 100).toFixed(1)}%
                    </div>
                    <div className="text-[10px] text-slate-400">Jaccard 相似度</div>
                  </div>
                  <div className="rounded-md bg-slate-950/70 p-2 text-center">
                    <div className="font-mono text-sm font-medium text-slate-200">
                      {(pairDetail.cosine * 100).toFixed(1)}%
                    </div>
                    <div className="text-[10px] text-slate-400">Cosine 指数</div>
                  </div>
                </div>

                {pairDetail.categoryCounts.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      共同参与系列分布（{pairDetail.categoryCounts.length} 个分类）
                    </div>
                    <div className="space-y-1.5 rounded-md border border-slate-800/90 bg-slate-950/60 p-2.5">
                      {pairDetail.categoryCounts.map((cat) => {
                        const pct = Math.max(4, Math.round((cat.count / Math.max(pairDetail.raw, 1)) * 100));
                        return (
                          <div key={cat.name} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="truncate text-slate-200">{cat.name}</span>
                              <span className="ml-2 shrink-0 font-mono text-sky-300">
                                {cat.count} 期
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                              <div
                                className="h-full rounded-full bg-sky-400/85"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {pairDetail.yearCounts.length > 0 && (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-slate-400">合作时间分布（按年）</div>
                    <SparklineChart yearCounts={pairDetail.yearCounts} />
                  </div>
                )}

                <div>
                  <div className="mb-2 font-medium text-slate-300">
                    共同参与节目（{pairDetail.eps.length} 期）
                  </div>
                  <div className="space-y-2">
                    {pairDetail.eps.slice(0, 60).map((ep) => {
                      const eid = String(ep[0]);
                      const m = metaMap?.[eid];
                      const catName = core.categories[ep[2]]?.name || '';
                      return (
                        <a
                          key={ep[0]}
                          href={`https://www.gcores.com/radios/${ep[0]}`}
                          target="_blank"
                          rel="noreferrer"
                          className="block rounded-md border border-slate-800 bg-slate-950/60 p-2.5 transition hover:border-sky-500/50 hover:bg-slate-800/60"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-[12px] font-medium leading-snug text-slate-200">
                              {m ? m[0] : `节目 #${ep[0]}`}
                            </div>
                            <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                            <span className="font-mono">{dateIntToStr(ep[1])}</span>
                            {catName && (
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                                {catName}
                              </span>
                            )}
                            {ep[3] === 1 && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                                会员限定
                              </span>
                            )}
                            <span>{ep[5].length} 人同场</span>
                          </div>
                        </a>
                      );
                    })}
                    {pairDetail.eps.length > 60 && (
                      <div className="text-center text-[11px] text-slate-500">
                        仅显示最新 60 期，共 {pairDetail.eps.length} 期
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
