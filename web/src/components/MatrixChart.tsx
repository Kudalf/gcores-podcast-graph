import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { GraphSnapshot, MetricType, PairSelection } from '../types';
import { METRIC_LABELS } from '../lib/graphEngine';

interface MatrixChartProps {
  snapshot: GraphSnapshot;
  metric: MetricType;
  maxSize?: number;
  onSelectPair: (pair: PairSelection) => void;
}

export function MatrixChart({ snapshot, metric, maxSize = 24, onSelectPair }: MatrixChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = echarts.init(containerRef.current, undefined, { renderer: 'canvas' });
    chartRef.current = chart;
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const topNodes = snapshot.nodes.slice(0, maxSize);
    const pos = new Map<number, number>();
    topNodes.forEach((n, i) => pos.set(n.idx, i));
    const labels = topNodes.map((n) => n.name);

    const data: Array<[number, number, number, number]> = [];
    let maxVal = 0;
    for (const e of snapshot.edges) {
      const i = pos.get(e.sourceIdx);
      const j = pos.get(e.targetIdx);
      if (i === undefined || j === undefined) continue;
      const val = Number(e.weight.toFixed(metric === 'raw' ? 0 : 3));
      if (val > maxVal) maxVal = val;
      data.push([i, j, val, e.raw]);
      data.push([j, i, val, e.raw]);
    }

    const metricInfo = METRIC_LABELS[metric];

    chart.setOption(
      {
        backgroundColor: 'transparent',
        tooltip: {
          position: 'top',
          backgroundColor: 'rgba(15, 23, 42, 0.96)',
          borderColor: 'rgba(51, 65, 85, 0.9)',
          textStyle: { color: '#f1f5f9', fontSize: 12 },
          formatter: (params: unknown) => {
            const p = params as { value: [number, number, number, number] };
            const [i, j, v, raw] = p.value;
            const formatted = metric === 'raw' ? `${v} 期` : metric === 'newman' ? v.toFixed(2) : `${(v * 100).toFixed(1)}%`;
            return [
              `<div style="font-weight:600;margin-bottom:4px">${labels[i]} × ${labels[j]}</div>`,
              `<div>${metricInfo.label}：<b>${formatted}</b></div>`,
              `<div>共同期数：${raw} 期</div>`,
              `<div style="color:#38bdf8;font-size:11px;margin-top:3px">点击格子查看共同节目</div>`,
            ].join('');
          },
        },
        grid: {
          top: 32,
          right: 28,
          bottom: 92,
          left: 112,
        },
        xAxis: {
          type: 'category',
          data: labels,
          splitArea: { show: false },
          axisLabel: {
            color: '#cbd5e1',
            fontSize: 11,
            rotate: 42,
            interval: 0,
          },
          axisLine: { lineStyle: { color: '#334155' } },
        },
        yAxis: {
          type: 'category',
          data: labels,
          inverse: true,
          splitArea: { show: false },
          axisLabel: {
            color: '#cbd5e1',
            fontSize: 11,
            interval: 0,
          },
          axisLine: { lineStyle: { color: '#334155' } },
        },
        visualMap: {
          min: 0,
          max: maxVal || 1,
          calculable: true,
          orient: 'horizontal',
          left: 'center',
          bottom: 10,
          itemWidth: 12,
          itemHeight: 160,
          textStyle: { color: '#94a3b8', fontSize: 11 },
          inRange: {
            color: ['#0f172a', '#1e3a5f', '#0284c7', '#38bdf8', '#facc15', '#fb923c'],
          },
        },
        series: [
          {
            name: metricInfo.short,
            type: 'heatmap',
            data,
            emphasis: {
              itemStyle: {
                borderColor: '#ffffff',
                borderWidth: 1.5,
              },
            },
          },
        ],
      },
      true,
    );

    chart.off('click');
    chart.on('click', (params: unknown) => {
      const p = params as { value?: [number, number, number, number] };
      if (!p.value) return;
      const [i, j] = p.value;
      if (i === j || !topNodes[i] || !topNodes[j]) return;
      onSelectPair({ aIdx: topNodes[i].idx, bIdx: topNodes[j].idx });
    });
  }, [snapshot, metric, maxSize, onSelectPair]);

  return (
    <div className="relative h-full w-full">
      <div className="absolute left-4 top-2 z-10 text-xs text-slate-400">
        展示当前时间窗出场最多的前 {Math.min(maxSize, snapshot.nodes.length)} 位主播（按 {METRIC_LABELS[metric].label} 着色，点击格子展开共同节目）
      </div>
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
