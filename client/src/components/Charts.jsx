import { useState } from 'react';
import { LEAD_STATUSES } from '../lib/constants.js';

// Donut chart. data: [{ key, label, value, color }]
export function Donut({ data, size = 168, thickness = 22, caption = 'total' }) {
  const [hover, setHover] = useState(null);
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const r = 50 - thickness / 4;
  const circumference = 2 * Math.PI * r;
  let offset = 0;
  const active = data.find((d) => d.key === hover);

  return (
    <svg className="donut" viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={`${total} ${caption}`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="#efebe6" strokeWidth={thickness / 2} />
      {total > 0 &&
        data
          .filter((d) => d.value > 0)
          .map((d) => {
            const length = (d.value / total) * circumference;
            const gap = data.filter((x) => x.value > 0).length > 1 ? 0.6 : 0;
            const el = (
              <circle
                key={d.key}
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={hover === d.key ? thickness / 2 + 2 : thickness / 2}
                strokeDasharray={`${Math.max(0, length - gap)} ${circumference}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 50 50)"
                onMouseEnter={() => setHover(d.key)}
                onMouseLeave={() => setHover(null)}
                style={{ transition: 'stroke-width .15s' }}
              >
                <title>{`${d.label}: ${d.value}`}</title>
              </circle>
            );
            offset += length;
            return el;
          })}
      <text x="50" y="49" textAnchor="middle" className="donut-value">
        {active ? active.value : total}
      </text>
      <text x="50" y="61" textAnchor="middle" className="donut-caption">
        {active ? active.label : caption}
      </text>
    </svg>
  );
}

// Lead pipeline as horizontal bars, one per stage.
export function StageBars({ byStatus }) {
  const max = Math.max(1, ...LEAD_STATUSES.map((s) => byStatus[s.key] || 0));
  return (
    <ul className="stage-bars">
      {LEAD_STATUSES.map((s) => {
        const count = byStatus[s.key] || 0;
        return (
          <li key={s.key}>
            <span className="stage-label">{s.label}</span>
            <span className="stage-track">
              <i style={{ width: `${(count / max) * 100}%`, background: s.color }} />
            </span>
            <strong>{count}</strong>
          </li>
        );
      })}
    </ul>
  );
}

// Orders per day for the next week, with the daily capacity marked.
export function DayBars({ days, capacity = 15, onSelect }) {
  const top = Math.max(capacity * 1.2, ...days.map((d) => d.count), 1);
  return (
    <div className="day-bars">
      <div className="day-bars-plot">
        <div className="capacity-line" style={{ bottom: `${(capacity / top) * 100}%` }}>
          <span>Capacity {capacity}</span>
        </div>
        {days.map((day) => (
          <button type="button" key={day.date} className="day-col" onClick={() => onSelect?.(day)} title={`${day.count} orders`}>
            <span
              className={`day-bar ${day.count > capacity ? 'over' : ''} ${day.count === 0 ? 'zero' : ''}`}
              style={{ height: day.count ? `${Math.max(4, (day.count / top) * 100)}%` : '2px' }}
            >
              {day.count > 0 && <em>{day.count}</em>}
            </span>
          </button>
        ))}
      </div>
      <div className="day-bars-labels">
        {days.map((day, i) => {
          const date = new Date(day.date);
          return (
            <span key={day.date} className={i === 0 ? 'today' : ''}>
              {i === 0 ? 'Today' : date.toLocaleDateString('en-IN', { weekday: 'short' })}
              <small>{date.getDate()}</small>
            </span>
          );
        })}
      </div>
    </div>
  );
}
