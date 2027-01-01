import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { BumpSeriesItem } from '../lib/insightsEngine';

interface BumpChartProps {
  years: string[];
  series: BumpSeriesItem[];
  onSelectPerson: (personIdx: number) => void;
}

const LINE_COLORS = [
  '#38bdf8',
  '#fb923c',
  '#a78bfa',
  '#34d399',
  '#f472b6',
  '#facc15',
  '#f87171',
  '#2dd4bf',
  '#818cf8',
  '#a3e635',
];

export function BumpChart({ years, series, onSelectPerson }: BumpChartProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: 'canvas' });

    const topSeries = series.slice(0, 10);

    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(15, 23, 42, 0.96)',
        borderColor: '#334155',
        textStyle: { color: '#f1f5f9', fontSize: 12 },
        formatter: (params: unknown) => {
          const p = params as {
            seriesName: string;
            name: string;
            data?: { value: number | null; count: number };
          };
          if (!p.data || p.data.value === null) return '';
          return `<b>${p.seriesName}</b><br/>${p.name} 年：第 <b>${p.data.value}</b> 名（${p.data.count} 期）`;
        },
      },
      grid: {
        top: 20,
        right: 112,
        bottom: 28,
        left: 44,
      },
      xAxis: {
        type: 'category',
        data: years,
        boundaryGap: false,
        axisLabel: { color: '#94a3b8', fontSize: 11 },
        axisLine: { lineStyle: { color: '#334155' } },
      },
      yAxis: {
        type: 'value',
        inverse: true,
        min: 1,
        max: 10,
        interval: 1,
        axisLabel: {
          color: '#94a3b8',
          fontSize: 11,
          formatter: (v: number) => `#${v}`,
        },
        splitLine: { lineStyle: { color: 'rgba(51, 65, 85, 0.35)' } },
      },
      series: topSeries.map((s, idx) => {
        const color = LINE_COLORS[idx % LINE_COLORS.length];
        const lastIdx = (() => {
          for (let i = s.ranks.length - 1; i >= 0; i--) {
            const rk = s.ranks[i].rank;
            if (rk !== null && rk <= 10) return i;
          }
          return -1;
        })();

        return {
          name: s.name,
          type: 'line',
          smooth: 0.25,
          symbolSize: 8,
          connectNulls: false,
          lineStyle: { width: 2.8, color },
          itemStyle: { color },
          endLabel: {
            show: true,
            formatter: (params: unknown) => {
              const p = params as { seriesName: string };
              return lastIdx === years.length - 1 ? p.seriesName : '';
            },
            color,
            fontSize: 11.5,
            fontWeight: 600,
            distance: 8,
          },
          emphasis: {
            focus: 'series',
            blurScope: 'coordinateSystem',
            lineStyle: { width: 4.5 },
            itemStyle: { borderColor: '#fff', borderWidth: 2 },
          },
          blur: {
            lineStyle: { opacity: 0.12 },
            itemStyle: { opacity: 0.12 },
            endLabel: { opacity: 0.15 },
          },
          data: s.ranks.map((r, rIdx) => {
            const showExitLabel = rIdx === lastIdx && lastIdx !== years.length - 1 && r.rank !== null;
            return {
              value: r.rank !== null && r.rank <= 10 ? r.rank : null,
              count: r.count,
              personIdx: s.personIdx,
              label: showExitLabel
                ? {
                    show: true,
                    position: 'right',
                    formatter: s.name,
                    color,
                    fontSize: 11,
                    fontWeight: 600,
                    distance: 6,
                  }
                : undefined,
            };
          }),
        };
      }),
    });

    chart.on('click', (params: unknown) => {
      const p = params as { data?: { personIdx?: number } };
      if (p.data?.personIdx !== undefined) {
        onSelectPerson(p.data.personIdx);
      }
    });

    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.dispose();
    };
  }, [years, series, onSelectPerson]);

  return <div ref={ref} className="h-96 w-full" />;
}
