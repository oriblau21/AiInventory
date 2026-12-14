import { isNaN as isNaNumber, upperFirst } from 'lodash-es';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const count = new Intl.NumberFormat();

/** "Dec 14, 2026, 4:55 PM" in the viewer's locale; "—" for a bad value. */
export function formatDateTime(iso: string): string {
  const ms = Date.parse(iso);
  return isNaNumber(ms) ? '—' : dateTime.format(ms);
}

export const formatCount = (n: number): string => count.format(n);

export const label = (value: string): string => upperFirst(value);
