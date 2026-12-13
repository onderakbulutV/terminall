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
    ["⌘K", "Command palette: sessions, terminals and actions"],
    ["⌘0", "Dashboard"],
    ["⌘T", "New terminal"],
    ["⌘W", "Close the terminal tab"],
    ["⌘⇧] or ⌘⇧[", "Next or previous terminal tab"],
    ["⌘,", "Settings"],
  ] },
  { title: "Dashboard", about: "The sessions table and the message field.", keys: [
    ["Enter", "Type the message into the selected session"],
    ["Enter on an empty field", "Submit the text waiting in the session"],
    ["/", "Terminall command"],
    ["Tab", "Terminall command: complete the command or folder"],
    ["Enter on an empty command field", "Confirm a /close"],
    ["← / →", "On the mode tabs: switch between Write to session and Terminall command"],
    ["y", "Replies of the selected session"],
    ["q", "Answer the selected session's question"],
    ["d", "Git diff"],
    ["l", "Timeline of the selected row"],
    ["n", "Needs attention: only the rows waiting for you or possibly stuck"],
    ["c", "Compare two sessions"],
    ["s", "Library of prompts and commands"],
    ["p", "Project presets"],
    ["g", "General Agent Chat"],
    ["t", "Recently edited files: all or the selected row's"],
    ["f", "Live feed: all or the selected row's"],
  ] },
  { title: "Lists and pickers", about: "The command palette.", keys: [
    ["↑ / ↓", "Choose"], ["Enter", "Pick"], ["Esc", "Close"],
  ] },
  { title: "Views", about: "Settings, replies and the other views over the dashboard.", keys: [
    ["Esc", "Close the view"],
    ["⌘Enter", "Replies: send the reply (Enter starts a new line)"],
  ] },
  { title: "Voice input", about: "Anywhere in the window. The words go where the cursor was, for you to edit and send.", keys: [
    ["⌃⇧V", "Press to start listening and again to stop, or hold it while you talk (Settings › Voice)"],
    ["Esc", "While listening: cancel and drop what was heard"],
  ] },
];

/** All the shortcuts as one text, for Settings' filter. */
export const shortcutText = (): string => SHORTCUTS.flatMap((g) => g.keys.map(([k, what]) => `${k} ${what}`)).join(" ");
