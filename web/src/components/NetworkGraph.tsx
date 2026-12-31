import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import type { ComputedNode, GraphSnapshot, MetricType, PairSelection } from '../types';
import { COMMUNITY_PALETTE, METRIC_LABELS } from '../lib/graphEngine';

interface NetworkGraphProps {
  snapshot: GraphSnapshot;
  metric: MetricType;
  focusPersonIdx: number | null;
  selectedPersonIdx: number | null;
  selectedPair: PairSelection | null;
  selectedCommunityId: number | null;
  onSelectPerson: (personIdx: number) => void;
  onSelectPair: (pair: PairSelection) => void;
}

function formatWeight(v: number, metric: MetricType): string {
  if (metric === 'raw') return `${Math.round(v)}期`;
  if (metric === 'newman') return v.toFixed(1);
  return `${(v * 100).toFixed(0)}%`;
}

function nodeDiameter(episodes: number, maxEp: number): number {
  return 10 + Math.sqrt(episodes / maxEp) * 24;
}

/**
 * Deterministic spring layout normalized to ~1:1 canvas pixel space before
 * exact circle-collision resolution, so ECharts's fit-to-viewport scaling
 * never crushes central circles together and clicking NEVER reshuffles.
 */
function computeStableLayout(
  snapshot: GraphSnapshot,
  focusPersonIdx: number | null,
): Map<number, [number, number]> {
  const pos = new Map<number, [number, number]>();
  const nodes = snapshot.nodes;
  const n = nodes.length;
  if (n === 0) return pos;

  if (n === 1) {
    pos.set(nodes[0].idx, [0, 0]);
    return pos;
  }

  const maxEp = Math.max(...nodes.map((x) => x.episodes), 1);
  // Match rendered pixel diameter 1:1 (plus breathing margin for labels)
  const radii = nodes.map((x) => nodeDiameter(x.episodes, maxEp) / 2);

  // Target canvas box in px (matches typical 960x640 viewport)
  const canvasW = 960;
  const canvasH = 640;

  // Ego-network radial layout: focus in center, radius inversely proportional to edge weight
  if (focusPersonIdx !== null && snapshot.nodeMap.has(focusPersonIdx)) {
    const weightByNeighbor = new Map<number, number>();
    for (const e of snapshot.edges) {
      if (e.sourceIdx === focusPersonIdx) {
        weightByNeighbor.set(e.targetIdx, e.weight);
      } else if (e.targetIdx === focusPersonIdx) {
        weightByNeighbor.set(e.sourceIdx, e.weight);
      }
    }
    const others = nodes
      .filter((x) => x.idx !== focusPersonIdx)
      .sort((a, b) => (weightByNeighbor.get(b.idx) || 0) - (weightByNeighbor.get(a.idx) || 0));
    const maxW = Math.max(...others.map((o) => weightByNeighbor.get(o.idx) || 0), 0.0001);

    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    const idxToArr = new Map<number, number>();
    nodes.forEach((node, i) => idxToArr.set(node.idx, i));

    const focusArr = idxToArr.get(focusPersonIdx)!;
    xs[focusArr] = 0;
    ys[focusArr] = 0;

    others.forEach((o, i) => {
      const w = weightByNeighbor.get(o.idx) || 0;
      const strengthRatio = Math.pow(w / maxW, 0.55);
      // Give strong partners comfortable clearance so edge labels fit cleanly
      const r = 115 + (1 - strengthRatio) * 195 + Math.floor(i / 14) * 28;
      const angle = i * 2.399963229728653;
      const ai = idxToArr.get(o.idx)!;
      xs[ai] = Math.cos(angle) * r * 1.18;
      ys[ai] = Math.sin(angle) * r * 0.86;
    });

    // De-overlap passes in 1:1 px space
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          let dx = xs[j] - xs[i];
          let dy = ys[j] - ys[i];
          let dist = Math.sqrt(dx * dx + dy * dy);
          const minDist = radii[i] + radii[j] + (i === focusArr || j === focusArr ? 60 : 28);
          if (dist < minDist) {
            moved = true;
            if (dist < 0.01) {
              dx = 1;
              dy = 0;
              dist = 1;
            }
            const push = (minDist - dist) * 0.55;
            const ux = dx / dist;
            const uy = dy / dist;
            if (i === focusArr) {
              xs[j] += ux * push * 2;
              ys[j] += uy * push * 2;
            } else if (j === focusArr) {
              xs[i] -= ux * push * 2;
              ys[i] -= uy * push * 2;
            } else {
              xs[i] -= ux * push;
              ys[i] -= uy * push;
              xs[j] += ux * push;
              ys[j] += uy * push;
            }
          }
        }
      }
      if (!moved) break;
    }

    nodes.forEach((node, i) => pos.set(node.idx, [xs[i], ys[i]]));
    return pos;
  }

  // Global view: community-seeded ellipse initialization
  const commOrder = new Map<number, number>();
  snapshot.communities.forEach((c, rank) => commOrder.set(c.id, rank));
  const totalComms = Math.max(snapshot.communities.length, 1);

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const dxs = new Float64Array(n);
  const dys = new Float64Array(n);
  const idxToArr = new Map<number, number>();

  nodes.forEach((node, i) => {
    idxToArr.set(node.idx, i);
    const cRank = commOrder.get(node.community) ?? 0;
    const baseAngle = (cRank / totalComms) * Math.PI * 2;
    const jitter = (((node.idx * 2654435761) >>> 0) % 1000) / 1000;
    const angle = baseAngle + (jitter - 0.5) * (Math.PI * 2 / totalComms) * 0.9;
    const r = 0.22 + 0.78 * Math.sqrt((i + 1) / n);
    xs[i] = Math.cos(angle) * r * (canvasW * 0.44);
    ys[i] = Math.sin(angle) * r * (canvasH * 0.44);
  });

  const maxW = Math.max(...snapshot.edges.map((e) => e.weight), 0.0001);
  const edgeA: number[] = [];
  const edgeB: number[] = [];
  const edgeW: number[] = [];
  for (const e of snapshot.edges) {
    const a = idxToArr.get(e.sourceIdx);
    const b = idxToArr.get(e.targetIdx);
    if (a !== undefined && b !== undefined) {
      edgeA.push(a);
      edgeB.push(b);
      edgeW.push(Math.pow(e.weight / maxW, 0.5));
    }
  }

  // Phase 1: Soft topology layout to group communities together
  const ideal = 95;
  const k2 = ideal * ideal;
  let temp = 45;
  for (let iter = 0; iter < 55; iter++) {
    dxs.fill(0);
    dys.fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = xs[i] - xs[j];
        let dy = ys[i] - ys[j];
        let dist2 = dx * dx + dy * dy;
        if (dist2 < 1) {
          dx = 0.8;
          dy = 0.6;
          dist2 = 1;
        }
        const dist = Math.sqrt(dist2);
        const rep = (k2 * 0.55) / dist;
        const fx = (dx / dist) * rep;
        const fy = (dy / dist) * rep;
        dxs[i] += fx;
        dys[i] += fy;
        dxs[j] -= fx;
        dys[j] -= fy;
      }
    }
    for (let m = 0; m < edgeA.length; m++) {
      const i = edgeA[m];
      const j = edgeB[m];
      const dx = xs[j] - xs[i];
      const dy = ys[j] - ys[i];
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetLen = 65 + (1 - edgeW[m]) * 140;
      const pull = (dist - targetLen) * (0.015 + edgeW[m] * 0.045);
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      dxs[i] += fx;
      dys[i] += fy;
      dxs[j] -= fx;
      dys[j] -= fy;
    }
    for (let i = 0; i < n; i++) {
      const disp = Math.sqrt(dxs[i] * dxs[i] + dys[i] * dys[i]) || 1;
      const step = Math.min(disp, temp);
      xs[i] += (dxs[i] / disp) * step;
      ys[i] += (dys[i] / disp) * step;
    }
    temp *= 0.96;
  }

  // Phase 2: Normalize bounding box to exact target canvas pixel space
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (xs[i] < minX) minX = xs[i];
    if (xs[i] > maxX) maxX = xs[i];
    if (ys[i] < minY) minY = ys[i];
    if (ys[i] > maxY) maxY = ys[i];
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  for (let i = 0; i < n; i++) {
    xs[i] = ((xs[i] - cx) / spanX) * (canvasW * 0.88);
    ys[i] = ((ys[i] - cy) / spanY) * (canvasH * 0.86);
  }

  // Phase 3: Compute minimum allowed scale so ECharts never shrinks circles below minDist!
  // We run collision resolution with generous pixel gap directly in ~960x640 coordinates.
  for (let pass = 0; pass < 80; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = xs[j] - xs[i];
        let dy = ys[j] - ys[i];
        let dist = Math.sqrt(dx * dx + dy * dy);
        // Require extra breathing room for large core hubs
        const pad = radii[i] > 12 || radii[j] > 12 ? 30 : 16;
        const minDist = radii[i] + radii[j] + pad;
        if (dist < minDist) {
          moved = true;
          if (dist < 0.01) {
            const ang = ((i * 73 + j * 37) % 360) * (Math.PI / 180);
            dx = Math.cos(ang);
            dy = Math.sin(ang);
            dist = 1;
          }
          const push = (minDist - dist) * 0.54;
          const ux = dx / dist;
          const uy = dy / dist;
          xs[i] -= ux * push;
          ys[i] -= uy * push;
          xs[j] += ux * push;
          ys[j] += uy * push;
        }
      }
    }
    if (!moved) break;
  }

  // Final re-center at (0, 0)
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  for (let i = 0; i < n; i++) {
    pos.set(nodes[i].idx, [xs[i] - mx, ys[i] - my]);
  }
  return pos;
}

function strengthColor(ratio: number): string {
  // Smooth high-contrast ramp: dim slate -> sky -> bright amber
  if (ratio >= 0.65) return '#f59e0b'; // strong top tier (amber)
  if (ratio >= 0.35) return '#38bdf8'; // medium-strong (sky)
  if (ratio >= 0.15) return '#60a5fa'; // moderate (blue)
  return '#64748b'; // weak tie (slate)
}

export function NetworkGraph({
  snapshot,
  metric,
  focusPersonIdx,
  selectedPersonIdx,
  selectedPair,
  selectedCommunityId,
  onSelectPerson,
  onSelectPair,
}: NetworkGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const [hoveredPersonIdx, setHoveredPersonIdx] = useState<number | null>(null);

  // Only recompute layout when snapshot/focus changes — NEVER on click/selection!
  const layoutPos = useMemo(
    () => computeStableLayout(snapshot, focusPersonIdx),
    [snapshot, focusPersonIdx],
  );

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = echarts.init(containerRef.current, undefined, { renderer: 'canvas' });
    chartRef.current = chart;

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  // Active highlight anchor: hovered node takes quick preview, otherwise selected/focused node
  const activeAnchorIdx = hoveredPersonIdx ?? selectedPersonIdx ?? focusPersonIdx;

  // Bind stable event handlers once per snapshot
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    chart.off('click');
    chart.off('mouseover');
    chart.off('mouseout');

    chart.on('click', (params: unknown) => {
      const p = params as { dataType?: string; data?: { _raw?: Record<string, unknown> } };
      if (p.dataType === 'node' && p.data?._raw) {
        const n = p.data._raw as unknown as ComputedNode;
        onSelectPerson(n.idx);
      } else if (p.dataType === 'edge' && p.data?._raw) {
        const e = p.data._raw as unknown as GraphSnapshot['edges'][number];
        onSelectPair({ aIdx: e.sourceIdx, bIdx: e.targetIdx });
      }
    });

    chart.on('mouseover', (params: unknown) => {
      const p = params as { dataType?: string; data?: { _raw?: Record<string, unknown> } };
      if (p.dataType === 'node' && p.data?._raw) {
        const n = p.data._raw as unknown as ComputedNode;
        setHoveredPersonIdx(n.idx);
      }
    });

    chart.on('mouseout', (params: unknown) => {
      const p = params as { dataType?: string };
      if (p.dataType === 'node') {
        setHoveredPersonIdx(null);
      }
    });
  }, [onSelectPerson, onSelectPair]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const maxEp = Math.max(...snapshot.nodes.map((n) => n.episodes), 1);
    const maxGlobalW = Math.max(...snapshot.edges.map((e) => e.weight), 0.0001);
    const isDense = snapshot.nodes.length > 80;

    // Build neighbor weight map for the active anchor node so edges scale RELATIVE to that person
    const neighborWeights = new Map<number, number>();
    let maxAnchorW = 0.0001;
    if (activeAnchorIdx !== null) {
      for (const e of snapshot.edges) {
        if (e.sourceIdx === activeAnchorIdx) {
          neighborWeights.set(e.targetIdx, e.weight);
          if (e.weight > maxAnchorW) maxAnchorW = e.weight;
        } else if (e.targetIdx === activeAnchorIdx) {
          neighborWeights.set(e.sourceIdx, e.weight);
          if (e.weight > maxAnchorW) maxAnchorW = e.weight;
        }
      }
    }

    // Identify top edge weights for the active anchor to selectively label directly on lines
    const topNeighborCutoff = (() => {
      if (activeAnchorIdx === null || neighborWeights.size === 0) return Infinity;
      const sorted = [...neighborWeights.values()].sort((a, b) => b - a);
      return sorted[Math.min(11, sorted.length - 1)] ?? Infinity;
    })();

    // Determine whether community highlight mode is active (when no person hover/selection overrides it)
    const commActive = activeAnchorIdx === null && selectedCommunityId !== null;
    let maxCommW = 0.0001;
    if (commActive) {
      for (const e of snapshot.edges) {
        const sn = snapshot.nodeMap.get(e.sourceIdx);
        const tn = snapshot.nodeMap.get(e.targetIdx);
        if (sn && tn && sn.community === selectedCommunityId && tn.community === selectedCommunityId) {
          if (e.weight > maxCommW) maxCommW = e.weight;
        }
      }
    }

    const nodes = snapshot.nodes.map((n) => {
      const [x, y] = layoutPos.get(n.idx) || [0, 0];
      const ratio = Math.sqrt(n.episodes / maxEp);
      const isFocus = n.idx === focusPersonIdx;
      const isSelected = n.idx === selectedPersonIdx;
      const isAnchor = n.idx === activeAnchorIdx;
      const isNeighbor = activeAnchorIdx !== null && neighborWeights.has(n.idx);
      const relStrength = isNeighbor ? (neighborWeights.get(n.idx) || 0) / maxAnchorW : 0;
      const inSelectedComm = commActive && n.community === selectedCommunityId;

      const baseSize = nodeDiameter(n.episodes, maxEp);
      const color = COMMUNITY_PALETTE[n.community] || '#94a3b8';

      const dimmed = (activeAnchorIdx !== null && !isAnchor && !isNeighbor) || (commActive && !inSelectedComm);
      const showLabel =
        activeAnchorIdx !== null
          ? isAnchor || (isNeighbor && (relStrength >= 0.16 || snapshot.nodes.length <= 40))
          : commActive
            ? inSelectedComm
            : !isDense || ratio > 0.36;

      return {
        id: String(n.idx),
        name: n.name,
        x,
        y,
        value: n.episodes,
        symbolSize: isAnchor ? Math.max(baseSize, 28) : baseSize,
        itemStyle: {
          color,
          opacity: dimmed ? 0.1 : isAnchor || inSelectedComm ? 1 : isNeighbor ? 0.55 + relStrength * 0.45 : 0.92,
          borderColor:
            isAnchor || isSelected || isFocus || inSelectedComm ? '#ffffff' : 'rgba(15, 23, 42, 0.85)',
          borderWidth: isAnchor || isSelected || isFocus ? 2.5 : inSelectedComm ? 1.8 : 1,
        },
        label: {
          show: showLabel,
          position: 'right' as const,
          color: isAnchor || inSelectedComm ? '#f8fafc' : isNeighbor ? '#e2e8f0' : '#cbd5e1',
          fontSize: isAnchor ? 13 : inSelectedComm ? 11.5 : 11,
          fontWeight: isAnchor || (isNeighbor && relStrength >= 0.5) || (inSelectedComm && ratio > 0.45) ? 600 : 400,
        },
        _raw: n,
      };
    });

    const links = snapshot.edges.map((e) => {
      const isPairSelected =
        selectedPair !== null &&
        ((selectedPair.aIdx === e.sourceIdx && selectedPair.bIdx === e.targetIdx) ||
          (selectedPair.aIdx === e.targetIdx && selectedPair.bIdx === e.sourceIdx));
      const isIncident =
        activeAnchorIdx !== null &&
        (e.sourceIdx === activeAnchorIdx || e.targetIdx === activeAnchorIdx);

      if (isPairSelected) {
        return {
          source: String(e.sourceIdx),
          target: String(e.targetIdx),
          value: e.weight,
          lineStyle: {
            width: 5.5,
            opacity: 1,
            color: '#f8fafc',
          },
          label: {
            show: true,
            formatter: formatWeight(e.weight, metric),
            fontSize: 10.5,
            color: '#f8fafc',
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            padding: [1, 4],
            borderRadius: 3,
          },
          _raw: e,
        };
      }

      if (activeAnchorIdx !== null) {
        if (isIncident) {
          const rel = e.weight / maxAnchorW;
          const showEdgeLabel = e.weight >= topNeighborCutoff && rel >= 0.2;
          return {
            source: String(e.sourceIdx),
            target: String(e.targetIdx),
            value: e.weight,
            lineStyle: {
              width: 1 + Math.pow(rel, 0.7) * 7.2,
              opacity: 0.2 + Math.pow(rel, 0.65) * 0.8,
              color: strengthColor(rel),
            },
            label: {
              show: showEdgeLabel,
              formatter: formatWeight(e.weight, metric),
              fontSize: 10,
              color: rel >= 0.65 ? '#fde68a' : '#e0f2fe',
              backgroundColor: 'rgba(2, 6, 23, 0.78)',
              padding: [1, 3],
              borderRadius: 3,
            },
            _raw: e,
          };
        }
        return {
          source: String(e.sourceIdx),
          target: String(e.targetIdx),
          value: e.weight,
          lineStyle: {
            width: 0.6,
            opacity: 0.03,
            color: '#475569',
          },
          label: { show: false },
          _raw: e,
        };
      }

      if (commActive) {
        const sn = snapshot.nodeMap.get(e.sourceIdx);
        const tn = snapshot.nodeMap.get(e.targetIdx);
        const bothIn = Boolean(sn && tn && sn.community === selectedCommunityId && tn.community === selectedCommunityId);
        if (bothIn) {
          const rel = e.weight / maxCommW;
          return {
            source: String(e.sourceIdx),
            target: String(e.targetIdx),
            value: e.weight,
            lineStyle: {
              width: 1 + Math.pow(rel, 0.75) * 5.8,
              opacity: 0.28 + Math.pow(rel, 0.65) * 0.68,
              color: COMMUNITY_PALETTE[selectedCommunityId] || '#38bdf8',
            },
            label: { show: false },
            _raw: e,
          };
        }
        return {
          source: String(e.sourceIdx),
          target: String(e.targetIdx),
          value: e.weight,
          lineStyle: {
            width: 0.5,
            opacity: 0.025,
            color: '#334155',
          },
          label: { show: false },
          _raw: e,
        };
      }

      // Default overview (no anchor active): straight clean weighted lines, zero blur
      const norm = e.weight / maxGlobalW;
      const srcNode = snapshot.nodeMap.get(e.sourceIdx);
      const dstNode = snapshot.nodeMap.get(e.targetIdx);
      return {
        source: String(e.sourceIdx),
        target: String(e.targetIdx),
        value: e.weight,
        lineStyle: {
          width: 0.7 + Math.pow(norm, 0.75) * 5.2,
          opacity: 0.09 + Math.pow(norm, 0.7) * 0.56,
          color:
            srcNode && dstNode && srcNode.community === dstNode.community
              ? COMMUNITY_PALETTE[srcNode.community]
              : '#64748b',
        },
        label: { show: false },
        _raw: e,
      };
    });

    const metricInfo = METRIC_LABELS[metric];

    chart.setOption(
      {
        backgroundColor: 'transparent',
        animation: false,
        tooltip: {
          trigger: 'item',
          backgroundColor: 'rgba(15, 23, 42, 0.96)',
          borderColor: 'rgba(51, 65, 85, 0.9)',
          borderWidth: 1,
          textStyle: {
            color: '#f1f5f9',
            fontSize: 12,
          },
          formatter: (params: unknown) => {
            const p = params as { dataType?: string; data?: { _raw?: Record<string, unknown> } };
            if (p.dataType === 'node' && p.data?._raw) {
              const n = p.data._raw as unknown as ComputedNode;
              return [
                `<div style="font-weight:600;font-size:13px;margin-bottom:4px">${n.name}</div>`,
                `<div>时间窗出场：<b>${n.episodes}</b> 期</div>`,
                `<div>当前连接搭档：<b>${n.degree}</b> 人</div>`,
                `<div>活跃跨度：${n.firstDate} ~ ${n.lastDate}</div>`,
                `<div style="color:#94a3b8;margin-top:4px;font-size:11px">悬停/点击按强弱着色连线 · 不会打乱布局</div>`,
              ].join('');
            }
            if (p.dataType === 'edge' && p.data?._raw) {
              const e = p.data._raw as unknown as GraphSnapshot['edges'][number];
              const a = snapshot.nodeMap.get(e.sourceIdx)?.name ?? '';
              const b = snapshot.nodeMap.get(e.targetIdx)?.name ?? '';
              return [
                `<div style="font-weight:600;font-size:13px;margin-bottom:4px">${a} × ${b}</div>`,
                `<div>共同期数：<b>${e.raw}</b> 期</div>`,
                `<div>Newman 权重：<b>${e.newman.toFixed(2)}</b></div>`,
                `<div>Jaccard：${(e.jaccard * 100).toFixed(1)}% · Cosine：${(e.cosine * 100).toFixed(1)}%</div>`,
                `<div style="color:#38bdf8;margin-top:4px;font-size:11px">当前权重 (${metricInfo.short})：${formatWeight(e.weight, metric)} · 点击查看共同节目</div>`,
              ].join('');
            }
            return '';
          },
        },
        series: [
          {
            type: 'graph',
            layout: 'none',
            roam: true,
            draggable: true,
            scaleLimit: { min: 0.35, max: 4.5 },
            // Disable ECharts blunt adjacency override so our custom strength-gradient colors stay visible
            emphasis: {
              disabled: true,
            },
            data: nodes,
            links,
          },
        ],
      },
      { notMerge: false, lazyUpdate: true },
    );
  }, [
    snapshot,
    layoutPos,
    metric,
    focusPersonIdx,
    selectedPersonIdx,
    selectedPair,
    selectedCommunityId,
    activeAnchorIdx,
  ]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {activeAnchorIdx !== null ? (
        <div className="pointer-events-none absolute right-4 top-3 flex items-center gap-2.5 rounded-full border border-slate-700/80 bg-slate-900/85 px-3 py-1 text-[11px] text-slate-300 backdrop-blur">
          <span className="text-slate-400">关系强弱：</span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-3 rounded bg-slate-500" />弱
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-3 rounded bg-sky-400" />中
          </span>
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-3 rounded bg-amber-400" />强
          </span>
        </div>
      ) : (
        selectedCommunityId !== null && (
          <div className="pointer-events-none absolute right-4 top-3 flex items-center gap-2 rounded-full border border-slate-700/80 bg-slate-900/85 px-3 py-1 text-[11px] text-slate-300 backdrop-blur">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: COMMUNITY_PALETTE[selectedCommunityId] || '#94a3b8' }}
            />
            <span>
              已高亮「
              {snapshot.communities.find((c) => c.id === selectedCommunityId)?.label || '该社群'}
              」（再次点击左侧取消）
            </span>
          </div>
        )
      )}
      {snapshot.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
          当前筛选条件下没有可展示的节点，请调低最少出场期数或放宽时间范围。
        </div>
      )}
    </div>
  );
}
