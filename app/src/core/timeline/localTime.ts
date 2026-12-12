// Times written in the local time zone, as Python's time.strftime() writes them.

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const local = (ts: number) => new Date(ts * 1000);

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14:05" */
export function hm(ts: number): string {
  const d = local(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "14:05:09" */
export function hms(ts: number): string {
  return `${hm(ts)}:${pad(local(ts).getSeconds())}`;
}

/** "13.12 14:05" */
export function dayMonthHm(ts: number): string {
  const d = local(ts);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${hm(ts)}`;
}

/** "2026-12-13 14:05:09" */
export function stamp(ts: number): string {
  const d = local(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hms(ts)}`;
}

/** "Sun 13 Dec 2026" */
export function longDate(ts: number): string {
  const d = local(ts);
  return `${DAYS[d.getDay()]} ${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Are both times on the same local calendar day? */
export function sameDay(a: number, b: number): boolean {
  const x = local(a), y = local(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}
