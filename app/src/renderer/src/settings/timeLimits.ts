// Settings › Agents' time limits as the page names them. DOM-free.

/** "No limit", "30 minutes", "1 hour", "8 hours". */
export function minutesLabel(minutes: number): string {
  if (!minutes) return "No limit";
  if (minutes % 60) return `${minutes} minutes`;
  return minutes === 60 ? "1 hour" : `${minutes / 60} hours`;
}
