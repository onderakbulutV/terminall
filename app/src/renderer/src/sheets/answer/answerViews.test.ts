import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { QuestionView } from "@shared/questions";
import { QuestionLine } from "../../dashboard/QuestionLine";
import { QuestionForm } from "./QuestionForm";

const view: QuestionView = {
  title: "Claude is asking · demo", agent: "claude", kind: "", fingerprint: "f1", cursor: 0,
  context: ["Bash command", "touch hello.txt", "Do you want to proceed?"],
  rows: [
    { title: "1. Yes", detail: "", text: false, available: true, note: "" },
    { title: "2. Type something.", detail: "", text: true, available: true, note: "" },
    { title: "3. Always", detail: "", text: false, available: false, note: "it isn't on screen" },
  ],
};

const text = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&quot;", "\"").replaceAll("&#x27;", "'");

describe("the answer view", () => {
  it("shows the question, its choices and why a choice can't be picked", () => {
    const html = renderToStaticMarkup(createElement(QuestionForm, { sid: "s1", view, onAnswered: () => {} }));
    const shown = text(html);
    expect(shown).toContain("Claude is asking · demo");
    expect(shown).toContain("↑/↓ or 1–9: choose · Enter: pick · Enter again: answer · Esc: close");
    expect(shown).toContain("Do you want to proceed?");
    expect(shown).toContain("✎ with your text");
    expect(shown).toContain("in its window (/focus): it isn't on screen");
    expect(html).toMatch(/<input[^>]*hidden=""[^>]*placeholder="Your answer — Enter, then Enter again to send"/);
  });

  it("puts the question in the Details panel, with the way to answer it", () => {
    const can = text(renderToStaticMarkup(createElement(QuestionLine,
      { agent: "claude", question: { prompt: "Do you want to proceed?", choices: 3, answerable: true } })));
    expect(can).toBe("? Claude is asking: Do you want to proceed?  (3 choices · q: answer)");
    const cannot = text(renderToStaticMarkup(createElement(QuestionLine,
      { agent: "codex", question: { prompt: "Allow?", choices: 2, answerable: false } })));
    expect(cannot).toBe("? Codex is asking: Allow?  (2 choices · answer it in its window: /focus)");
  });
});
