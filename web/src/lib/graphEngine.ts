import Graph from 'graphology';
import louvain from 'graphology-communities-louvain';
import type {
  CompactEpisode,
  ComputedEdge,
  ComputedNode,
  CoreIndex,
  FilterState,
  GraphSnapshot,
  MetricType,
} from '../types';

export const COMMUNITY_PALETTE = [
  '#38bdf8', // sky
  '#fb923c', // orange
  '#a78bfa', // violet
  '#34d399', // emerald
  '#f472b6', // pink
  '#facc15', // yellow
  '#f87171', // red
  '#2dd4bf', // teal
  '#818cf8', // indigo
  '#a3e635', // lime
  '#e879f9', // fuchsia
  '#94a3b8', // slate (small/unclustered)
];

export const METRIC_LABELS: Record<MetricType, { label: string; short: string; desc: string }> = {
  newman: {
    label: '小局优先 (Newman)',
    short: '小局优先 (Newman)',
    desc: '按 1/(当期人数-1) 计分：两人局记 1 分，10 人大圆桌仅记 0.11 分，避免多人拼盘撑大关系',
  },
  raw: {
    label: '共同期数 (Raw)',
    short: '共同期数 (Raw)',
    desc: '两人同台录制过的绝对总期数，最直白，但出镜多的人天然占优',
  },
  jaccard: {
    label: '专属搭档 (Jaccard)',
    short: '专属搭档 (Jaccard)',
    desc: '共同期数 / 两人各自期数并集：突出“平时很少跟别人录、主要跟彼此录”的固定搭档',
  },
  cosine: {
    label: '去劳模偏差 (Cosine)',
    short: '去劳模偏差 (Cosine)',
    desc: '按两人各自总期数做几何平均归一化，避免千期劳模在所有连线里天然碾压',
  },
};

export function dateStrToInt(d: string): number {
  return Number(d.replace(/-/g, '')) || 0;
}

export function dateIntToStr(n: number): string {
  const s = String(n);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

function daysBetween(dateIntA: number, dateIntB: number): number {
  const y1 = Math.floor(dateIntA / 10000);
  const m1 = Math.floor((dateIntA % 10000) / 100) - 1;
  const d1 = dateIntA % 100;
  const y2 = Math.floor(dateIntB / 10000);
  const m2 = Math.floor((dateIntB % 10000) / 100) - 1;
  const d2 = dateIntB % 100;
  const t1 = Date.UTC(y1, m1, d1);
  const t2 = Date.UTC(y2, m2, d2);
  return Math.max(0, (t2 - t1) / 86400000);
}

function pairKey(a: number, b: number): number {
  return a < b ? a * 4096 + b : b * 4096 + a;
}

export function computeGraphSnapshot(core: CoreIndex, filter: FilterState): GraphSnapshot {
  const startInt = dateStrToInt(filter.startDate);
  const endInt = dateStrToInt(filter.endDate);
  const halfLifeDays = 365;

  const filteredEpisodes: CompactEpisode[] = [];
  const personCounts = new Map<number, number>();
  const personFirst = new Map<number, number>();
  const personLast = new Map<number, number>();

  const pairRaw = new Map<number, number>();
  const pairNewman = new Map<number, number>();
  const pairRawDecay = new Map<number, number>();
  const pairNewmanDecay = new Map<number, number>();

  let multiEpisodeCount = 0;
  let gpassEpisodeCount = 0;

  for (const ep of core.episodes) {
    const dInt = ep[1];
    if (dInt < startInt || dInt > endInt) continue;
    if (!filter.includeGpass && ep[3] === 1) continue;
    if (filter.categoryIdx >= 0 && ep[2] !== filter.categoryIdx) continue;
    const pIdxs = ep[5];
    const k = pIdxs.length;
    if (filter.maxParticipants > 0 && k > filter.maxParticipants) continue;

    filteredEpisodes.push(ep);
    if (ep[3] === 1) gpassEpisodeCount++;
    if (k >= 2) multiEpisodeCount++;

    const decay = filter.useTimeDecay ? Math.pow(2, -daysBetween(dInt, endInt) / halfLifeDays) : 1;

    for (let i = 0; i < k; i++) {
      const p = pIdxs[i];
      personCounts.set(p, (personCounts.get(p) || 0) + 1);
      const prevF = personFirst.get(p);
      if (prevF === undefined || dInt < prevF) personFirst.set(p, dInt);
      const prevL = personLast.get(p);
      if (prevL === undefined || dInt > prevL) personLast.set(p, dInt);
    }

    if (k >= 2) {
      const nw = 1 / (k - 1);
      for (let i = 0; i < k; i++) {
        for (let j = i + 1; j < k; j++) {
          const pk = pairKey(pIdxs[i], pIdxs[j]);
          pairRaw.set(pk, (pairRaw.get(pk) || 0) + 1);
          pairNewman.set(pk, (pairNewman.get(pk) || 0) + nw);
          if (filter.useTimeDecay) {
            pairRawDecay.set(pk, (pairRawDecay.get(pk) || 0) + decay);
            pairNewmanDecay.set(pk, (pairNewmanDecay.get(pk) || 0) + nw * decay);
          }
        }
      }
    }
  }

  // Decide visible nodes
  const visibleSet = new Set<number>();
  if (filter.focusPersonIdx !== null && personCounts.has(filter.focusPersonIdx)) {
    visibleSet.add(filter.focusPersonIdx);
    const focus = filter.focusPersonIdx;
    for (const [pk, raw] of pairRaw.entries()) {
      const a = Math.floor(pk / 4096);
      const b = pk % 4096;
      if (a === focus || b === focus) {
        if (raw >= Math.max(1, filter.minCoAppearances)) {
          visibleSet.add(a);
          visibleSet.add(b);
        }
      }
    }
    // Always keep top neighbors even if minCoAppearances > actual
    if (visibleSet.size === 1) {
      for (const pk of pairRaw.keys()) {
        const a = Math.floor(pk / 4096);
        const b = pk % 4096;
        if (a === focus || b === focus) {
          visibleSet.add(a);
          visibleSet.add(b);
        }
      }
    }
  } else {
    for (const [pIdx, cnt] of personCounts.entries()) {
      if (cnt >= filter.minEpisodes) {
        visibleSet.add(pIdx);
      }
    }
  }

  // Build edges between visible nodes
  const edges: ComputedEdge[] = [];
  const degMap = new Map<number, number>();
  const strengthMap = new Map<number, number>();

  for (const [pk, raw] of pairRaw.entries()) {
    const a = Math.floor(pk / 4096);
    const b = pk % 4096;
    if (!visibleSet.has(a) || !visibleSet.has(b)) continue;
    const minCo = filter.focusPersonIdx !== null && visibleSet.size <= 3 ? 1 : filter.minCoAppearances;
    if (raw < minCo) continue;

    const na = personCounts.get(a) || 1;
    const nb = personCounts.get(b) || 1;
    const newman = pairNewman.get(pk) || 0;
    const jaccard = raw / (na + nb - raw);
    const cosine = raw / Math.sqrt(na * nb);

    const effRaw = filter.useTimeDecay ? pairRawDecay.get(pk) || 0 : raw;
    const effNewman = filter.useTimeDecay ? pairNewmanDecay.get(pk) || 0 : newman;

    let weight = effNewman;
    if (filter.metric === 'raw') weight = effRaw;
    else if (filter.metric === 'jaccard') weight = jaccard;
    else if (filter.metric === 'cosine') weight = cosine;

    edges.push({
      sourceIdx: a,
      targetIdx: b,
      raw,
      newman,
      jaccard,
      cosine,
      weight,
    });
    degMap.set(a, (degMap.get(a) || 0) + 1);
    degMap.set(b, (degMap.get(b) || 0) + 1);
    strengthMap.set(a, (strengthMap.get(a) || 0) + weight);
    strengthMap.set(b, (strengthMap.get(b) || 0) + weight);
  }

  // Run deterministic Louvain community detection
  const g = new Graph({ type: 'undirected', multi: false });
  for (const pIdx of visibleSet) {
    g.addNode(String(pIdx));
  }
  for (const e of edges) {
    if (e.weight > 0 && g.hasNode(String(e.sourceIdx)) && g.hasNode(String(e.targetIdx))) {
      g.addEdge(String(e.sourceIdx), String(e.targetIdx), { weight: e.weight });
    }
  }

  let communityByNode: Record<string, number> = {};
  if (g.order >= 3 && g.size >= 2) {
    try {
      communityByNode = louvain(g, {
        resolution: 1.05,
        rng: () => 0.42,
      });
    } catch {
      communityByNode = {};
    }
  }

  // Sort communities by size so palette assignment is stable & legible
  const commMembers = new Map<number, number[]>();
  for (const pIdx of visibleSet) {
    const rawComm = communityByNode[String(pIdx)] ?? -1;
    const list = commMembers.get(rawComm) || [];
    list.push(pIdx);
    commMembers.set(rawComm, list);
  }
  const sortedComms = [...commMembers.entries()].sort((a, b) => b[1].length - a[1].length);
  const commRemap = new Map<number, number>();
  sortedComms.forEach(([rawComm, members], rank) => {
    commRemap.set(rawComm, members.length < 2 ? COMMUNITY_PALETTE.length - 1 : Math.min(rank, COMMUNITY_PALETTE.length - 1));
  });

  const nodes: ComputedNode[] = [];
  const nodeMap = new Map<number, ComputedNode>();
  for (const pIdx of visibleSet) {
    const p = core.people[pIdx];
    const rawComm = communityByNode[String(pIdx)] ?? -1;
    const comm = commRemap.get(rawComm) ?? COMMUNITY_PALETTE.length - 1;
    const node: ComputedNode = {
      idx: pIdx,
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      episodes: personCounts.get(pIdx) || 0,
      degree: degMap.get(pIdx) || 0,
      weightedStrength: strengthMap.get(pIdx) || 0,
      community: comm,
      firstDate: personFirst.get(pIdx) ? dateIntToStr(personFirst.get(pIdx)!) : p.first,
      lastDate: personLast.get(pIdx) ? dateIntToStr(personLast.get(pIdx)!) : p.last,
    };
    nodes.push(node);
    nodeMap.set(pIdx, node);
  }
  nodes.sort((a, b) => b.episodes - a.episodes);

function inferCommunityLabel(memberNames: string[]): string {
  const s = new Set(memberNames);
  if (s.has('西蒙') && (s.has('Ryoma') || s.has('Nadya'))) {
    return '主站铁三角 & 知识线';
  }
  if (s.has('annann') && (s.has('困鼠') || s.has('搞搞就是hustle的意思'))) {
    return '核市奇谭 & 新生代';
  }
  if (s.has('四十二') && s.has('白广大')) {
    return '老登整活 & 专题线';
  }
  if (s.has('雪豆') && (s.has('日天嗷') || s.has('大巴车司机') || s.has('猫牧师'))) {
    return '天天ACG & 二次元线';
  }
  if (memberNames.length <= 4) {
    return '独立小分队';
  }
  return '其他聚合圈';
}

  const groupedComms = new Map<number, ComputedNode[]>();
  for (const n of nodes) {
    const arr = groupedComms.get(n.community) || [];
    arr.push(n);
    groupedComms.set(n.community, arr);
  }
  const communities = [...groupedComms.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([id, members]) => {
      const sortedNames = [...members].sort((a, b) => b.episodes - a.episodes).map((m) => m.name);
      return {
        id,
        label: inferCommunityLabel(sortedNames),
        color: COMMUNITY_PALETTE[id] || COMMUNITY_PALETTE[COMMUNITY_PALETTE.length - 1],
        size: members.length,
        topMembers: sortedNames.slice(0, 4),
      };
    });

  return {
    nodes,
    edges,
    nodeMap,
    episodeCountInWindow: filteredEpisodes.length,
    multiEpisodeCountInWindow: multiEpisodeCount,
    gpassEpisodeCountInWindow: gpassEpisodeCount,
    totalActivePeople: personCounts.size,
    communities,
    filteredEpisodes,
  };
}

export function getPairEpisodes(episodes: CompactEpisode[], aIdx: number, bIdx: number): CompactEpisode[] {
  const out: CompactEpisode[] = [];
  for (const ep of episodes) {
    const p = ep[5];
    if (p.includes(aIdx) && p.includes(bIdx)) {
      out.push(ep);
    }
  }
  out.sort((x, y) => y[1] - x[1] || y[0] - x[0]);
  return out;
}

export function getCollaboratorsForPerson(
  episodes: CompactEpisode[],
  personIdx: number,
  metric: MetricType,
): Array<{
  partnerIdx: number;
  raw: number;
  newman: number;
  jaccard: number;
  cosine: number;
  weight: number;
}> {
  const nMap = new Map<number, number>();
  const pairRaw = new Map<number, number>();
  const pairNewman = new Map<number, number>();

  for (const ep of episodes) {
    const p = ep[5];
    for (const u of p) {
      nMap.set(u, (nMap.get(u) || 0) + 1);
    }
    if (!p.includes(personIdx) || p.length < 2) continue;
    const nw = 1 / (p.length - 1);
    for (const u of p) {
      if (u === personIdx) continue;
      pairRaw.set(u, (pairRaw.get(u) || 0) + 1);
      pairNewman.set(u, (pairNewman.get(u) || 0) + nw);
    }
  }

  const nSelf = nMap.get(personIdx) || 1;
  const rows = [...pairRaw.entries()].map(([partnerIdx, raw]) => {
    const nOther = nMap.get(partnerIdx) || 1;
    const newman = pairNewman.get(partnerIdx) || 0;
    const jaccard = raw / (nSelf + nOther - raw);
    const cosine = raw / Math.sqrt(nSelf * nOther);
    let weight = newman;
    if (metric === 'raw') weight = raw;
    else if (metric === 'jaccard') weight = jaccard;
    else if (metric === 'cosine') weight = cosine;
    return { partnerIdx, raw, newman, jaccard, cosine, weight };
  });

  rows.sort((a, b) => b.weight - a.weight || b.raw - a.raw);
  return rows;
}
