import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';

interface SparklineChartProps {
  yearCounts: Array<{ year: string; count: number }>;
}

export function SparklineChart({ yearCounts }: SparklineChartProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    chart.setOption({
      backgroundColor: 'transparent',
      grid: { top: 8, right: 8, bottom: 20, left: 26 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(15, 23, 42, 0.96)',
        borderColor: '#334155',
        textStyle: { color: '#f1f5f9', fontSize: 11 },
        formatter: (params: unknown) => {
          const arr = params as Array<{ name: string; value: number }>;
          const item = arr[0];
          return `${item.name} 年：<b>${item.value}</b> 期`;
        },
      },
      xAxis: {
        type: 'category',
        data: yearCounts.map((x) => x.year),
        axisLabel: { color: '#94a3b8', fontSize: 10 },
        axisLine: { lineStyle: { color: '#334155' } },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: { color: '#64748b', fontSize: 10 },
        splitLine: { lineStyle: { color: 'rgba(51, 65, 85, 0.4)' } },
      },
      series: [
        {
          type: 'bar',
          data: yearCounts.map((x) => x.count),
          itemStyle: { color: '#38bdf8', borderRadius: [3, 3, 0, 0] },
          barMaxWidth: 22,
        },
      ],
    });
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.dispose();
    };
  }, [yearCounts]);

  return <div ref={ref} className="h-28 w-full" />;
}
