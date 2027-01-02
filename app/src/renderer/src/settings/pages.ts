// Settings' pages, in groups (as in macOS's settings), and the filter over them (DOM-free).
import type { SettingsView } from "@shared/settings";
import { shortcutText } from "./shortcuts";

export type PageId = "appearance" | "columns" | "tags" | "notifications" | "alerts" | "agents" | "supervisor" | "providers" | "github" | "voice" | "shortcuts";

export interface SettingsPage {
  id: PageId;
  title: string;
  about: string;
  /** More words the filter finds it by. */
  keywords: string;
}

export const SETTINGS_PAGES: [string, SettingsPage[]][] = [
  ["terminALL", [
    { id: "appearance", title: "General", about: "Theme, accent colour, text size, the font for data, and updates.",
      keywords: "appearance look theme dark light dimmed colour color accent font size update updates version newer download automatic" },
    { id: "columns", title: "Columns", about: "Which columns the sessions table shows.", keywords: "table sessions hide" },
    { id: "tags", title: "Tags", about: "Create tags, then choose which sessions have them.",
      keywords: "tag tags label labels role roles session release developer rename delete create assign" },
  ]],
  ["Attention", [
    { id: "notifications", title: "Notifications", about: "Get notified when a session needs you.",
      keywords: "sound banner notify" },
    { id: "alerts", title: "Alerts", about: "When the sessions table warns about a session.", keywords: "context stuck warning threshold" },
  ]],
  ["Automation", [
    { id: "agents", title: "Agents", about: "Turn agents on, and choose their limits, their models and how their pull requests are checked.",
      keywords: "agent agents turn on off enable step steps prompt length limit characters long short file model models claude codex sonnet opus haiku time minutes hours side by side helpers" },
    { id: "supervisor", title: "Ally", about: "Ally plans every agent's work, hands it out and checks it. Choose what it thinks with and what it is told.",
      keywords: "ally ai agents supervisor claude codex subscription plan model instructions prompt provider language rules check checks" },
  ]],
  ["Accounts", [
    { id: "providers", title: "Providers", about: "Install your coding agents, and sign in to each with your own subscription.",
      keywords: "install download update claude code codex grok coding agent agents account sign in sign out log in login logout subscription plan chatgpt max pro" },
    { id: "github", title: "GitHub", about: "Your GitHub connection: sign in or out.",
      keywords: "github gh cli account sign in sign out log in logout connect disconnect pull request token" },
  ]],
  ["Input", [
    { id: "voice", title: "Voice", about: "Dictate with a field's microphone or ⌃⇧V.",
      keywords: "voice microphone dictation dictate speech speak talk language english turkish push hold toggle" },
  ]],
  ["Help", [
    { id: "shortcuts", title: "Keyboard shortcuts", about: "Every key terminALL listens to, by where it works.",
      keywords: "keys keyboard shortcuts hotkeys" },
  ]],
];

export const DEFAULT_PAGE: PageId = "appearance";

export function findPage(id: unknown): SettingsPage {
  for (const [, pages] of SETTINGS_PAGES) for (const p of pages) if (p.id === id) return p;
  return findPage(DEFAULT_PAGE);
}

/** The text a page is found by: its title, about, keywords, and its settings' names and help. */
function pageText(page: SettingsPage, view: SettingsView | null): string {
  const rows = page.id === "shortcuts" ? shortcutText()
    : page.id === "notifications" || page.id === "alerts" ? (view?.options[page.id] ?? []).map((r) => `${r.label} ${r.help}`).join(" ")
    : "";
  return `${page.title} ${page.about} ${page.keywords} ${rows}`.toLowerCase();
}

/** The groups and pages that have every word of `filter`. */
export function filterPages(filter: string, view: SettingsView | null): [string, SettingsPage[]][] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  return SETTINGS_PAGES
    .map(([group, pages]): [string, SettingsPage[]] => [group, pages.filter((p) => words.every((w) => pageText(p, view).includes(w)))])
    .filter(([, pages]) => pages.length > 0);
}
