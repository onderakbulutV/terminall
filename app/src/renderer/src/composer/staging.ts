// Library text in the message field, as in the Python window: it is checked for the row selected when it was
// asked for (not whichever is selected once the check comes back), and goes only to that row while it is still
// in the field as it was put there. DOM-free, so it is tested in node.

/** Text staged from the Library: the row (`key`) it was checked for, and that row's name. */
export interface Staged {
  key: string | null;
  text: string;
  target: string;
}

/** Stages an entry for the row `key` and binds what comes back to that same row. */
export async function stageFor<R extends { error: string } | { text: string; target: string }>(
  key: string | null, stage: (key: string | null) => Promise<R>,
): Promise<{ error: string } | Staged> {
  const r = await stage(key);
  return "error" in r ? { error: r.error } : { key, text: r.text, target: r.target };
}

/** Why the message field can't be sent to `selected` ("" when it can). */
export function stagedProblem(staged: Staged | null, value: string, selected: string | null): string {
  if (staged && value === staged.text && selected !== staged.key) {
    return `This was prepared for ${staged.target} — select that row again, or clear the field`;
  }
  return "";
}

export interface StagedNotice {
  message: string;
  severity: "information" | "warning";
  seconds: number;
}

/** What to say once Library text is in the field: `selected` is the row selected now, `before` what the field held. */
export function stagedNotice(staged: Staged, selected: string | null, before: string): StagedNotice {
  const moved = selected !== staged.key;            // another row was selected while it was being checked
  const replaced = Boolean(before.trim()) && before !== staged.text;
  if (moved) {
    return { message: `In the message field for ${staged.target}, but another row is selected now — select ${staged.target} `
      + "again to send it", severity: "warning", seconds: 7 };
  }
  return { message: `In the message field for ${staged.target} — Enter, then Enter again, sends it`
    + (replaced ? " (it replaced the text that was there)" : ""), severity: replaced ? "warning" : "information", seconds: 5 };
}
