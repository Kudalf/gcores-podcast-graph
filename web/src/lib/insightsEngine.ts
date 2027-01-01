import type { CoreIndex, GraphSnapshot } from '../types';
import { dateIntToStr } from './graphEngine';

export interface EgoPersonality {
  densityPct: number; // % of partner pairs who also collaborated
  communitySpan: number; // number of distinct communities touched
  top2SharePct: number; // concentration in top 2 partners
  styleLabel: string;
  styleDesc: string;
}

export function computeEgoPersonality(
  snapshot: GraphSnapshot,
  personIdx: number,
  collaborators: Array<{ partnerIdx: number; raw: number }>,
): EgoPersonality {
  // Take up to top 20 partners for crisp density measurement
  const topPartners = collaborators.slice(0, 20).map((c) => c.partnerIdx);
  const partnerSet = new Set(topPartners);
  let internalEdges = 0;
  for (const e of snapshot.edges) {
    if (partnerSet.has(e.sourceIdx) && partnerSet.has(e.targetIdx)) {
      internalEdges++;
    }
  }
  const m = topPartners.length;
  const maxPossible = (m * (m - 1)) / 2;
  const densityPct = maxPossible > 0 ? Math.round((internalEdges / maxPossible) * 100) : 0;

  const commSet = new Set<number>();
  for (const pIdx of collaborators.map((c) => c.partnerIdx)) {
    const node = snapshot.nodeMap.get(pIdx);
    if (node) commSet.add(node.community);
  }
  const selfNode = snapshot.nodeMap.get(personIdx);
  if (selfNode) commSet.add(selfNode.community);
  const communitySpan = commSet.size;

  const totalPartnerMentions = collaborators.reduce((acc, c) => acc + c.raw, 0) || 1;
  const top2Sum = collaborators.slice(0, 2).reduce((acc, c) => acc + c.raw, 0);
  const top2SharePct = Math.round((top2Sum / totalPartnerMentions) * 100);

  let styleLabel = '均衡协作型';
  let styleDesc = '兼具固定搭档与适度跨圈联动';
  if (collaborators.length <= 2) {
    styleLabel = '限定搭档型';
    styleDesc = '出场较少或仅在特定小组合中出现';
  } else if (communitySpan >= 4 && densityPct < 45) {
    styleLabel = '跨圈破壁人';
    styleDesc = '连接多个不同节目圈子，搭档彼此未必熟识';
  } else if (densityPct >= 60) {
    styleLabel = '核心抱团型';
    styleDesc = '搭档之间也高频互录，处于紧密核心班底内';
  } else if (top2SharePct >= 55) {
    styleLabel = '固定王牌组合';
    styleDesc = '超过半数合作集中在最默契的 1-2 位老搭档';
  }

  return {
    densityPct,
    communitySpan,
    top2SharePct,
    styleLabel,
    styleDesc,
  };
}

export interface BridgePairItem {
  aIdx: number;
  bIdx: number;
  aComm: number;
  bComm: number;
  raw: number;
  newman: number;
}

export interface DreamPairItem {
  aIdx: number;
  bIdx: number;
  score: number;
  commonPartners: number[];
  commonCatNames: string[];
}

export interface ScoutItem {
  personIdx: number;
  newcomersBrought: number;
  retainedCount: number; // newcomers who later appeared >= 3 times
  retentionPct: number;
  sampleNewcomers: number[];
}

export interface LifecyclePairItem {
  aIdx: number;
  bIdx: number;
  raw: number;
  firstDate: string;
  lastDate: string;
  spanYears: number;
}

export interface BumpSeriesItem {
  personIdx: number;
  name: string;
  ranks: Array<{ year: string; rank: number | null; count: number }>;
}

export interface InsightsReport {
  bridges: BridgePairItem[];
  dreamPairs: DreamPairItem[];
  scouts: ScoutItem[];
  dormantPairs: LifecyclePairItem[];
  evergreenPairs: LifecyclePairItem[];
  bumpYears: string[];
  bumpSeries: BumpSeriesItem[];
}

export function computeInsightsReport(
  core: CoreIndex,
  snapshot: GraphSnapshot,
  includeGpass: boolean,
): InsightsReport {
  const episodes = snapshot.filteredEpisodes;

  // 1. Cross-community bridge pairs
  const bridges: BridgePairItem[] = [];
  for (const e of snapshot.edges) {
    const na = snapshot.nodeMap.get(e.sourceIdx);
    const nb = snapshot.nodeMap.get(e.targetIdx);
    if (!na || !nb) continue;
    if (na.community !== nb.community && e.raw >= 5) {
      bridges.push({
        aIdx: e.sourceIdx,
        bIdx: e.targetIdx,
        aComm: na.community,
        bComm: nb.community,
        raw: e.raw,
        newman: e.newman,
      });
    }
  }
  bridges.sort((x, y) => y.newman - x.newman || y.raw - x.raw);

  // 2. Dream Collaborations (Link Prediction: never co-appeared in window, high mutual partners + category overlap)
  const activeCounts = new Map<number, number>();
  const partnerSets = new Map<number, Set<number>>();
  const catMaps = new Map<number, Map<number, number>>();
  const pairFirstLast = new Map<string, { raw: number; first: number; last: number }>();

  for (const ep of episodes) {
    const dInt = ep[1];
    const catIdx = ep[2];
    const p = ep[5];
    for (const u of p) {
      activeCounts.set(u, (activeCounts.get(u) || 0) + 1);
      let cm = catMaps.get(u);
      if (!cm) {
        cm = new Map();
        catMaps.set(u, cm);
      }
      cm.set(catIdx, (cm.get(catIdx) || 0) + 1);
    }
    if (p.length >= 2) {
      for (let i = 0; i < p.length; i++) {
        for (let j = i + 1; j < p.length; j++) {
          const u = p[i];
          const v = p[j];
          let su = partnerSets.get(u);
          if (!su) {
            su = new Set();
            partnerSets.set(u, su);
          }
          su.add(v);
          let sv = partnerSets.get(v);
          if (!sv) {
            sv = new Set();
            partnerSets.set(v, sv);
          }
          sv.add(u);

          const key = u < v ? `${u}:${v}` : `${v}:${u}`;
          const prev = pairFirstLast.get(key);
          if (!prev) {
            pairFirstLast.set(key, { raw: 1, first: dInt, last: dInt });
          } else {
            prev.raw++;
            if (dInt < prev.first) prev.first = dInt;
            if (dInt > prev.last) prev.last = dInt;
          }
        }
      }
    }
  }

  // Candidate pool: top 70 active hosts with >= 12 episodes in window
  const candidates = [...activeCounts.entries()]
    .filter(([, cnt]) => cnt >= 12)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 70)
    .map(([idx]) => idx);

  const dreamPairs: DreamPairItem[] = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const u = candidates[i];
      const v = candidates[j];
      const su = partnerSets.get(u);
      const sv = partnerSets.get(v);
      if (!su || !sv || su.has(v)) continue; // Already collaborated

      // Adamic-Adar weighted common neighbors
      let aaScore = 0;
      const common: number[] = [];
      for (const w of su) {
        if (sv.has(w)) {
          common.push(w);
          const deg = Math.max(partnerSets.get(w)?.size || 2, 2);
          aaScore += 1 / Math.log(deg);
        }
      }
      if (common.length < 4) continue;

      // Category overlap
      const cu = catMaps.get(u)!;
      const cv = catMaps.get(v)!;
      const commonCats: Array<[number, number]> = [];
      for (const [cid, cntU] of cu.entries()) {
        const cntV = cv.get(cid);
        if (cntV) commonCats.push([cid, Math.min(cntU, cntV)]);
      }
      commonCats.sort((a, b) => b[1] - a[1]);
      const catOverlapBonus = Math.min(commonCats.length, 4) * 0.45;

      common.sort((a, b) => (activeCounts.get(b) || 0) - (activeCounts.get(a) || 0));

      dreamPairs.push({
        aIdx: u,
        bIdx: v,
        score: aaScore + catOverlapBonus,
        commonPartners: common.slice(0, 4),
        commonCatNames: commonCats.slice(0, 3).map(([cid]) => core.categories[cid]?.name || ''),
      });
    }
  }
  dreamPairs.sort((x, y) => y.score - x.score);

  // 3. Talent Scouts (calculated on full-history chronological episodes respecting GPASS toggle)
  const historyEps = core.episodes.filter((ep) => includeGpass || ep[3] === 0);
  const totalHistoryAppearances = new Map<number, number>();
  const firstSeen = new Set<number>();
  const scoutNewcomers = new Map<number, number[]>();

  for (const ep of historyEps) {
    const p = ep[5];
    for (const u of p) {
      totalHistoryAppearances.set(u, (totalHistoryAppearances.get(u) || 0) + 1);
    }
  }

  for (const ep of historyEps) {
    const p = ep[5];
    const veterans: number[] = [];
    const newcomers: number[] = [];
    for (const u of p) {
      if (firstSeen.has(u)) veterans.push(u);
      else newcomers.push(u);
    }
    if (veterans.length > 0 && newcomers.length > 0 && p.length <= 6) {
      // Credit veterans on this debut episode (avoid huge 14-person roundtables)
      for (const vet of veterans) {
        const list = scoutNewcomers.get(vet) || [];
        for (const nc of newcomers) {
          list.push(nc);
        }
        scoutNewcomers.set(vet, list);
      }
    }
    for (const u of p) firstSeen.add(u);
  }

  const scouts: ScoutItem[] = [];
  for (const [personIdx, list] of scoutNewcomers.entries()) {
    const uniqueNewcomers = [...new Set(list)];
    if (uniqueNewcomers.length < 3) continue;
    const retained = uniqueNewcomers.filter((nc) => (totalHistoryAppearances.get(nc) || 0) >= 3);
    scouts.push({
      personIdx,
      newcomersBrought: uniqueNewcomers.length,
      retainedCount: retained.length,
      retentionPct: Math.round((retained.length / uniqueNewcomers.length) * 100),
      sampleNewcomers: retained
        .sort((a, b) => (totalHistoryAppearances.get(b) || 0) - (totalHistoryAppearances.get(a) || 0))
        .slice(0, 4),
    });
  }
  scouts.sort((a, b) => b.newcomersBrought - a.newcomersBrought || b.retainedCount - a.retainedCount);

  // 4. Lifecycle: Dormant Duos (>=10 eps, last co-appearance >= 2 years before max_date) & Evergreen Pairs
  const maxYear = Number(core.meta.max_date.slice(0, 4));
  const dormantCutoffInt = Number(`${maxYear - 2}${core.meta.max_date.slice(5, 7)}${core.meta.max_date.slice(8, 10)}`);

  const dormantPairs: LifecyclePairItem[] = [];
  const evergreenPairs: LifecyclePairItem[] = [];

  for (const [key, info] of pairFirstLast.entries()) {
    const [aStr, bStr] = key.split(':');
    const aIdx = Number(aStr);
    const bIdx = Number(bStr);
    const firstY = Math.floor(info.first / 10000);
    const lastY = Math.floor(info.last / 10000);
    const spanYears = Math.max(1, lastY - firstY + 1);
    const item: LifecyclePairItem = {
      aIdx,
      bIdx,
      raw: info.raw,
      firstDate: dateIntToStr(info.first),
      lastDate: dateIntToStr(info.last),
      spanYears,
    };
    if (info.raw >= 10 && info.last <= dormantCutoffInt) {
      dormantPairs.push(item);
    }
    if (info.raw >= 20 && spanYears >= 6) {
      evergreenPairs.push(item);
    }
  }
  dormantPairs.sort((a, b) => b.raw - a.raw);
  evergreenPairs.sort((a, b) => b.spanYears - a.spanYears || b.raw - a.raw);

  // 5. Bump Chart: Yearly Top-10 core rank evolution (2016..maxYear)
  const bumpYears: string[] = [];
  for (let y = 2016; y <= maxYear; y++) {
    bumpYears.push(String(y));
  }
  const yearPersonCounts = new Map<string, Map<number, number>>();
  for (const y of bumpYears) yearPersonCounts.set(y, new Map());

  for (const ep of historyEps) {
    const y = String(Math.floor(ep[1] / 10000));
    const map = yearPersonCounts.get(y);
    if (!map) continue;
    for (const u of ep[5]) {
      map.set(u, (map.get(u) || 0) + 1);
    }
  }

  const everTop = new Set<number>();
  const yearRankMaps = new Map<string, Map<number, { rank: number; count: number }>>();
  const latestYear = bumpYears[bumpYears.length - 1];
  for (const y of bumpYears) {
    const sorted = [...yearPersonCounts.get(y)!.entries()].sort((a, b) => b[1] - a[1]);
    const rMap = new Map<number, { rank: number; count: number }>();
    sorted.forEach(([pIdx, cnt], i) => {
      const rank = i + 1;
      if (rank <= 10) {
        rMap.set(pIdx, { rank, count: cnt });
        if (rank <= 5 || (y === latestYear && rank <= 8)) {
          everTop.add(pIdx);
        }
      } else if (rank <= 15) {
        rMap.set(pIdx, { rank, count: cnt });
      }
    });
    yearRankMaps.set(y, rMap);
  }

  const bumpSeries: BumpSeriesItem[] = [...everTop]
    .sort((a, b) => {
      const ra = yearRankMaps.get(latestYear)?.get(a)?.rank ?? 99;
      const rb = yearRankMaps.get(latestYear)?.get(b)?.rank ?? 99;
      return ra - rb || core.people[b].n - core.people[a].n;
    })
    .slice(0, 10)
    .map((pIdx) => ({
      personIdx: pIdx,
      name: core.people[pIdx].name,
      ranks: bumpYears.map((y) => {
        const hit = yearRankMaps.get(y)?.get(pIdx);
        return {
          year: y,
          rank: hit && hit.rank <= 12 ? hit.rank : null,
          count: hit?.count ?? 0,
        };
      }),
    }));

  return {
    bridges: bridges.slice(0, 20),
    dreamPairs: dreamPairs.slice(0, 20),
    scouts: scouts.slice(0, 15),
    dormantPairs: dormantPairs.slice(0, 15),
    evergreenPairs: evergreenPairs.slice(0, 15),
    bumpYears,
    bumpSeries,
  };
}
