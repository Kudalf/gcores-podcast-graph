import { useMemo } from 'react';
import {
  Clock,
  Compass,
  GitBranch,
  History,
  Sparkles,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import type { CoreIndex, GraphSnapshot, PairSelection } from '../types';
import { COMMUNITY_PALETTE } from '../lib/graphEngine';
import { computeInsightsReport } from '../lib/insightsEngine';
import { BumpChart } from './BumpChart';

interface InsightsViewProps {
  core: CoreIndex;
  snapshot: GraphSnapshot;
  includeGpass: boolean;
  onInspectPairInGraph: (pair: PairSelection) => void;
  onFocusPersonInGraph: (personIdx: number) => void;
}

export function InsightsView({
  core,
  snapshot,
  includeGpass,
  onInspectPairInGraph,
  onFocusPersonInGraph,
}: InsightsViewProps) {
  const report = useMemo(
    () => computeInsightsReport(core, snapshot, includeGpass),
    [core, snapshot, includeGpass],
  );

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Row: Bump Chart */}
        <section className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <TrendingUp className="h-4 w-4 text-sky-400" />
                核心班底年度出场排位变迁（2016–{core.meta.max_date.slice(0, 4)}）
              </h2>
              <p className="text-[11px] text-slate-400">
                展示历年进入前 6 的核心主播年度排名走势（受左侧“含会员限定”开关控制；点击折线点可跳转至网络图聚焦）
              </p>
            </div>
          </div>
          <BumpChart
            years={report.bumpYears}
            series={report.bumpSeries}
            onSelectPerson={onFocusPersonInGraph}
          />
        </section>

        {/* Middle Row: Cross-Community Bridges + Dream Collaborations */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* 1. 跨圈铁哥们 */}
          <section className="flex flex-col rounded-xl border border-slate-800/90 bg-slate-900/70 p-4">
            <div className="mb-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <GitBranch className="h-4 w-4 text-amber-400" />
                跨圈铁哥们（Bridge Pairs）
              </h2>
              <p className="text-[11px] text-slate-400">
                分别属于不同 Louvain 社群、但在当前时间窗合作最密切的反差组合
              </p>
            </div>

            {report.bridges.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                当前筛选条件下暂无跨社群高频组合，可尝试放宽时间范围或降低最少共同期数。
              </div>
            ) : (
              <div className="space-y-2">
                {report.bridges.slice(0, 10).map((b, i) => {
                  const pa = core.people[b.aIdx];
                  const pb = core.people[b.bIdx];
                  return (
                    <div
                      key={`${b.aIdx}-${b.bIdx}`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800/90 bg-slate-950/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-medium text-slate-100">
                          <span className="w-4 text-[11px] text-slate-500">#{i + 1}</span>
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: COMMUNITY_PALETTE[b.aComm] }}
                          />
                          <span className="truncate">{pa.name}</span>
                          <span className="text-slate-500">×</span>
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: COMMUNITY_PALETTE[b.bComm] }}
                          />
                          <span className="truncate">{pb.name}</span>
                        </div>
                        <div className="mt-0.5 pl-5 text-[11px] text-slate-400">
                          共同 <b className="text-slate-200">{b.raw}</b> 期 · Newman{' '}
                          <b className="text-amber-300">{b.newman.toFixed(1)}</b>
                        </div>
                      </div>
                      <button
                        onClick={() => onInspectPairInGraph({ aIdx: b.aIdx, bIdx: b.bIdx })}
                        className="shrink-0 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] text-sky-300 transition hover:border-sky-500/60 hover:bg-sky-500/15"
                      >
                        在图中查看
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2. 梦幻联动预测 */}
          <section className="flex flex-col rounded-xl border border-slate-800/90 bg-slate-900/70 p-4">
            <div className="mb-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Sparkles className="h-4 w-4 text-violet-400" />
                梦幻联动预测（从未同台过的隐藏组合）
              </h2>
              <p className="text-[11px] text-slate-400">
                当前时间窗内 0 次同台，但拥有最多共同搭档与相似节目分类的活跃主播（Adamic-Adar 推荐）
              </p>
            </div>

            {report.dreamPairs.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                当前时间窗内活跃主播几乎已全部打通联动！可尝试切换更窄的时间范围（如某一年）。
              </div>
            ) : (
              <div className="space-y-2">
                {report.dreamPairs.slice(0, 10).map((d, i) => {
                  const pa = core.people[d.aIdx];
                  const pb = core.people[d.bIdx];
                  const mutualNames = d.commonPartners.map((idx) => core.people[idx].name).join('、');
                  return (
                    <div
                      key={`${d.aIdx}-${d.bIdx}`}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800/90 bg-slate-950/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 font-medium text-slate-100">
                          <span className="w-4 text-[11px] text-slate-500">#{i + 1}</span>
                          <span className="truncate">{pa.name}</span>
                          <span className="text-violet-400">⚡</span>
                          <span className="truncate">{pb.name}</span>
                        </div>
                        <div className="mt-0.5 truncate pl-5 text-[11px] text-slate-400">
                          共同搭档：{mutualNames}
                          {d.commonCatNames.length > 0 && ` · 同在 ${d.commonCatNames.join('/')}`}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          onClick={() => onFocusPersonInGraph(d.aIdx)}
                          className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] text-sky-300 transition hover:border-sky-500/60 hover:bg-sky-500/15"
                          title={`聚焦 ${pa.name} 的合作圈`}
                        >
                          看 {pa.name}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Bottom Row: Talent Scouts + Dormant/Evergreen */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* 3. 星探引路榜 */}
          <section className="flex flex-col rounded-xl border border-slate-800/90 bg-slate-900/70 p-4">
            <div className="mb-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <UserPlus className="h-4 w-4 text-emerald-400" />
                星探引路榜（带入最多新面孔）
              </h2>
              <p className="text-[11px] text-slate-400">
                统计每位新嘉宾“机核官方首秀（≤6人局）”时的老主播搭档，及后续留存率（≥3期）
              </p>
            </div>

            <div className="space-y-2">
              {report.scouts.slice(0, 10).map((s, i) => {
                const p = core.people[s.personIdx];
                const sample = s.sampleNewcomers.map((idx) => core.people[idx].name).join('、');
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-800/90 bg-slate-950/60 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="w-4 text-[11px] text-slate-500">#{i + 1}</span>
                        <span className="font-medium text-slate-100">{p.name}</span>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                          带新 {s.newcomersBrought} 人
                        </span>
                        <span className="text-[11px] text-slate-400">
                          留存 {s.retainedCount} 人 ({s.retentionPct}%)
                        </span>
                      </div>
                      {sample && (
                        <div className="mt-0.5 truncate pl-6 text-[11px] text-slate-500">
                          代表新人：{sample}
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => onFocusPersonInGraph(s.personIdx)}
                      className="shrink-0 rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] text-sky-300 transition hover:border-sky-500/60 hover:bg-sky-500/15"
                    >
                      聚焦合作圈
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4. 回忆杀断联榜 & 常青树 */}
          <section className="flex flex-col rounded-xl border border-slate-800/90 bg-slate-900/70 p-4">
            <div className="mb-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <History className="h-4 w-4 text-rose-400" />
                黄金组合生命周期：回忆杀 vs 常青树
              </h2>
              <p className="text-[11px] text-slate-400">
                曾经高频合作（≥10期）但近两年未再同框的“断联回忆杀”，以及跨度最长（≥6年）的常青搭档
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-rose-300">
                  <Clock className="h-3.5 w-3.5" />
                  回忆杀断联组合（近 2 年未再同台）
                </div>
                {report.dormantPairs.length === 0 ? (
                  <div className="py-3 text-xs text-slate-500">当前时间窗内暂无符合条件的断联组合。</div>
                ) : (
                  <div className="space-y-1.5">
                    {report.dormantPairs.slice(0, 5).map((item) => (
                      <div
                        key={`d-${item.aIdx}-${item.bIdx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-slate-950/60 px-3 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-100">
                            {core.people[item.aIdx].name} × {core.people[item.bIdx].name}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            曾合作 <b>{item.raw}</b> 期 · 最后同台 {item.lastDate}
                          </div>
                        </div>
                        <button
                          onClick={() => onInspectPairInGraph({ aIdx: item.aIdx, bIdx: item.bIdx })}
                          className="shrink-0 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] text-sky-300 hover:border-sky-500/60"
                        >
                          回顾
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-sky-300">
                  <Compass className="h-3.5 w-3.5" />
                  多年常青搭档（跨度 ≥ 6 年且 ≥ 20 期）
                </div>
                {report.evergreenPairs.length === 0 ? (
                  <div className="py-3 text-xs text-slate-500">当前时间窗跨度不足 6 年，切换“累计至今”可查看。</div>
                ) : (
                  <div className="space-y-1.5">
                    {report.evergreenPairs.slice(0, 5).map((item) => (
                      <div
                        key={`e-${item.aIdx}-${item.bIdx}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-slate-950/60 px-3 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-100">
                            {core.people[item.aIdx].name} × {core.people[item.bIdx].name}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            跨越 <b>{item.spanYears}</b> 年（{item.firstDate.slice(0, 4)}–{item.lastDate.slice(0, 4)}）· 共 {item.raw} 期
                          </div>
                        </div>
                        <button
                          onClick={() => onInspectPairInGraph({ aIdx: item.aIdx, bIdx: item.bIdx })}
                          className="shrink-0 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] text-sky-300 hover:border-sky-500/60"
                        >
                          查看
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
