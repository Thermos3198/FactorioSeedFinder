import React from 'react';
import type { AxisSubscores } from '../../shared/types/telemetry';

export interface RadarSeries {
  label: string;
  color: string;
  axes: AxisSubscores;
}

const AXIS_LABELS: Array<{ key: keyof AxisSubscores; label: string }> = [
  { key: 'nauvisDefense', label: 'N.Defense' },
  { key: 'nauvisEconomy', label: 'N.Oil/Ore' },
  { key: 'vulcanus', label: 'Vulcanus' },
  { key: 'fulgora', label: 'Fulgora' },
  { key: 'gleba', label: 'Gleba' },
  { key: 'aquilo', label: 'Aquilo' }
];

export const RadarChart: React.FC<{
  series: RadarSeries[];
  size?: number;
}> = ({ series, size = 240 }) => {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.34;
  const rings = [0.25, 0.5, 0.75, 1];

  const polar = (idx: number, ratio: number): [number, number] => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / AXIS_LABELS.length;
    return [cx + Math.cos(angle) * radius * ratio, cy + Math.sin(angle) * radius * ratio];
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="Multi-planet 6-axis seed radar chart"
      style={{ display: 'block', margin: '0 auto' }}
    >
      {rings.map((r) => {
        const pts = AXIS_LABELS.map((_, i) => polar(i, r).join(',')).join(' ');
        return (
          <polygon
            key={r}
            points={pts}
            fill="none"
            stroke="rgba(208, 196, 168, 0.16)"
            strokeWidth={1}
          />
        );
      })}

      {AXIS_LABELS.map((ax, i) => {
        const [x2, y2] = polar(i, 1);
        const [lx, ly] = polar(i, 1.24);
        return (
          <g key={ax.key}>
            <line
              x1={cx}
              y1={cy}
              x2={x2}
              y2={y2}
              stroke="rgba(208, 196, 168, 0.22)"
              strokeWidth={1}
            />
            <text
              x={lx}
              y={ly}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="#d0c4a8"
              fontSize={10}
              fontWeight={600}
            >
              {ax.label}
            </text>
          </g>
        );
      })}

      {series.map((s) => {
        const pts = AXIS_LABELS.map((ax, i) => {
          const val = Math.max(0, Math.min(100, s.axes[ax.key] ?? 0)) / 100;
          return polar(i, val).join(',');
        }).join(' ');
        return (
          <g key={s.label}>
            <polygon
              points={pts}
              fill={s.color}
              fillOpacity={0.22}
              stroke={s.color}
              strokeWidth={2}
            />
            {AXIS_LABELS.map((ax, i) => {
              const val = Math.max(0, Math.min(100, s.axes[ax.key] ?? 0)) / 100;
              const [px, py] = polar(i, val);
              return <circle key={ax.key} cx={px} cy={py} r={2.8} fill={s.color} />;
            })}
          </g>
        );
      })}
    </svg>
  );
};
