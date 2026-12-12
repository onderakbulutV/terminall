// The examples a new library starts with (until its first change is saved).
import type { ChainStep, EntryKind } from "./entry";

export const REVIEW_CHAIN: readonly ChainStep[] = [
  { agent: "codex", after: -1, text: "Review {{area:the uncommitted changes}} in this repository and list "
    + "concrete improvements, most important first. Don't change any files." },
  { agent: "claude", after: 0, text: "Implement the improvements in the review attached below, one at a time, "
    + "and run the tests." },
  { agent: "codex", after: 1, text: "Check the changes described in the answer attached below against this "
    + "repository: say what was done, what is missing and any new problems. Don't change any files." },
];

interface Starter {
  name: string;
  kind: EntryKind;
  text: string;
  description: string;
}

const starter = (name: string, kind: EntryKind, text: string, description = ""): Starter => ({ name, kind, text, description });

export const STARTERS: readonly Starter[] = [
  starter("Review the uncommitted changes", "prompt",
    "Review the uncommitted changes in this repository. List bugs and risky spots first, then smaller issues. "
    + "Don't change any files.", "A read-only review"),
  starter("Run the tests and fix failures", "prompt",
    "Run {{command:the test suite}} and fix what fails. Keep the fixes small and explain each one."),
  starter("Explain a part of the code", "prompt",
    "Explain how {{topic}} works in this repository, pointing to the files and functions involved."),
  starter("Write a commit message", "prompt",
    "Write a one-sentence commit message for the staged changes. Don't commit."),
  starter("git status", "command", "git status --short --branch", "Branch and changed files"),
  starter("Codex reviews → Claude implements → Codex verifies", "chain", "", "A review, its implementation and a check"),
  starter("Recent commits", "command", "git log --oneline -{{count:10}}"),
];

/** The starters as library.json would hold them. */
export function starterEntries(): object[] {
  return STARTERS.map((s) => ({ ...s, steps: s.kind === "chain" ? REVIEW_CHAIN.map((step) => ({ ...step })) : [] }));
}
