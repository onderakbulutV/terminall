// Every key the window listens to, by where it works. Shown in Settings › Keyboard shortcuts; keep it in step
// with the menu (main/menu.ts) and the key handlers.

export interface ShortcutGroup {
  title: string;
  about: string;
  /** [keys, what they do]; "or" separates alternatives. */
  keys: [string, string][];
}

export const SHORTCUTS: ShortcutGroup[] = [
  { title: "Window", about: "Anywhere in the window.", keys: [
    ["⌘K", "Search sessions, terminals and actions"],
    ["⌘0", "Show the overview"],
    ["⌘T", "New terminal"],
    ["⌘W", "Close the tab"],
    ["⌘⇧] or ⌘⇧[", "Next or previous tab"],
    ["⌘1 to ⌘8", "The tab in that place"],
    ["⌘9", "The last tab"],
    ["⌘B", "Show or hide the sidebar"],
    ["⌥⌘B", "Show or hide the side panel"],
    ["⌘,", "Settings"],
  ] },
  { title: "Overview", about: "On the Overview tab, while the cursor isn't in a field.", keys: [
    ["y", "Replies of the selected session"],
    ["q", "Answer the selected session's question"],
    ["d", "Git changes of the selected session"],
    ["l", "Timeline of the selected session"],
    ["c", "Compare two sessions"],
    ["n", "Needs attention: only the sessions waiting for you or possibly stuck"],
    ["t", "Recently edited files: all or the selected session's"],
    ["f", "Live feed: all or the selected session's"],
    ["s", "Library"],
    ["p", "Project presets"],
    ["g", "General Agent Chat"],
  ] },
  { title: "Search", about: "In the search (⌘K).", keys: [
    ["↑ / ↓", "Choose"], ["Enter", "Open"], ["Esc", "Close"],
  ] },
  { title: "Voice input", about: "Anywhere in the window. The words go where the cursor was, for you to edit and send.", keys: [
    ["⌃⇧V", "Press to start listening and again to stop, or hold it while you talk (Settings › Voice)"],
    ["Esc", "While listening: cancel and drop what was heard"],
  ] },
];

/** All the shortcuts as one text, for Settings' filter. */
export const shortcutText = (): string => SHORTCUTS.flatMap((g) => g.keys.map(([k, what]) => `${k} ${what}`)).join(" ");
