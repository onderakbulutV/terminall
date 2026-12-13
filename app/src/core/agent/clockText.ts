// Times and numbers written as terminALL's Python window wrote them (time.strftime in local time, f"{n:,}").
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number): string => String(n).padStart(2, "0");

/** "14:05" (%H:%M). */
export function hm(ts: number): string {
  const d = new Date(ts * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "14:05:09" (%H:%M:%S). */
export function hms(ts: number): string {
  return `${hm(ts)}:${pad(new Date(ts * 1000).getSeconds())}`;
}

/** "13 Dec 14:05" (%d %b %H:%M). */
export function dayTime(ts: number): string {
  const d = new Date(ts * 1000);
  return `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${hm(ts)}`;
}

/** A whole number with thousands separated by commas ("4,000"). */
export const thousands = (n: number): string => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
