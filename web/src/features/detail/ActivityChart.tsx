import { sumBy, toString } from 'lodash-es';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { AppDetail } from '../../api/apps';
import { formatCount } from '../inventory/format';

const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const dayLabel = (day: string, format: Intl.DateTimeFormat): string => format.format(Date.parse(`${day}T00:00:00Z`));

/** Events per UTC day for the last 30 days: one series, so no legend. */
export function ActivityChart({ daily }: { daily: AppDetail['daily'] }) {
  const total = sumBy(daily, 'events');
  return (
    <figure className="chart">
      <figcaption>
        <strong>Events per day, last 30 days</strong>
        <span className="muted"> · {formatCount(total)} total</span>
      </figcaption>
      <div className="chart-plot" role="img" aria-label={`Bar chart of events per day; ${total} events in 30 days`}>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={daily} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="day"
              tickFormatter={(day: string) => dayLabel(day, shortDay)}
              tick={{ fontSize: 11, fill: 'var(--muted)' }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fontSize: 11, fill: 'var(--muted)' }}
              tickLine={false}
              axisLine={false}
              width={48}
            />
            <Tooltip
              cursor={{ fill: 'rgba(29, 35, 48, 0.06)' }}
              labelFormatter={(day) => dayLabel(toString(day), longDay)}
              formatter={(value) => [formatCount(Number(value)), 'Events']}
              itemStyle={{ color: 'var(--text)' }}
              contentStyle={{ borderRadius: 6, borderColor: 'var(--border)', fontSize: 13 }}
            />
            <Bar dataKey="events" fill="var(--chart)" radius={[4, 4, 0, 0]} maxBarSize={18} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
