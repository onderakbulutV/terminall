import { describe, expect, it } from "vitest";
import { commitProblems, messageStyle, pullProblems, sensitiveIn, type GateWho, type PushedCommit } from "./textGate";

// made up at run time, so nothing shaped like a real home folder or secret is written in the source
const home = ["", "Users", "pat"].join("/");
const who: GateWho = { home, user: "pat", names: ["Pat Example", "pat" + "@" + "example.org"], slug: "patx/tool" };
const commit = (over: Partial<PushedCommit> = {}): PushedCommit =>
  ({ sha: "a1b2c3d4e5", message: "Show the pull request of an agent under its card.", added: [], files: [], links: [], ...over });

describe("the sensitive scan", () => {
  it("finds the home folder, the user name and the git name", () => {
    expect(sensitiveIn(`open ${home}/code/app`, who)).toContain("this Mac's home folder");
    expect(sensitiveIn("look in /home/pat/x", who)).toContain("your user name on this Mac");
    expect(sensitiveIn("mail pat@host.example", who)).toContain("your user name on this Mac");
    expect(sensitiveIn("made by pat today", who)).toEqual([]);            // a word, not a place or an address
    expect(sensitiveIn("Pat Example wrote it", who)).toContain("your git name or email");
  });

  it("leaves the user name inside a longer word and the repository's own name alone", () => {
    expect(sensitiveIn("the path is patched", who)).toEqual([]);
    expect(sensitiveIn("see github.com/patx/tool", who)).toEqual([]);
  });

  it("finds keys and tokens", () => {
    expect(sensitiveIn("token=" + "ghp_" + "a".repeat(36), who)).toEqual(["a GitHub token"]);
    expect(sensitiveIn("key: " + "sk-" + "ant-" + "b".repeat(30), who)).toEqual(["an API key"]);
    expect(sensitiveIn("-----BEGIN " + "RSA PRIV" + "ATE KEY-----", who)).toEqual(["a private key"]);
    expect(sensitiveIn("ask the task-runner", who)).toEqual([]);
  });
});

describe("the commit message rules", () => {
  it("passes one English sentence", () => {
    expect(messageStyle("Let an agent's pull request be merged from its card.")).toEqual([]);
  });

  it("names what breaks them", () => {
    expect(messageStyle("Add it\n\nCo-Authored-By: someone")).toEqual(expect.arrayContaining(["it has a trailer line",
      "it doesn't end as a sentence"]));
    expect(messageStyle("Add the gate. Fix the row.")).toContain("it is more than one sentence");
    expect(messageStyle("Add the gate, tested locally.")).toContain("it says where or how the change was tried");
    expect(messageStyle("Kapıyı ekle.")).toContain("it isn't in English");
    expect(messageStyle("Add the gate.\nMore words.")).toContain("it is longer than one line");
  });

  it("counts a version number as part of the sentence", () => {
    expect(messageStyle("Move to version 2.1.0 of the reader.")).toEqual([]);
  });
});

describe("what stops a push", () => {
  it("names the commit and what it adds", () => {
    const problems = commitProblems([commit({ added: [`const root = "${home}/x";`], links: ["app/node_modules"],
      files: ["app/.env", "app/.env.example"] })], who, true);
    expect(problems).toEqual([
      "a1b2c3d: it adds this Mac's home folder",
      "a1b2c3d: it adds a link (symlink): app/node_modules",
      "a1b2c3d: it adds a file that holds secrets: app/.env",
    ]);
  });

  it("checks the message style only when the rules are on", () => {
    const loose = commit({ message: "wip\n\nSigned-off-by: Someone Else" });
    expect(commitProblems([loose], who, true).length).toBeGreaterThan(0);
    expect(commitProblems([loose], who, false)).toEqual([]);
  });

  it("checks a pull request's title and description", () => {
    expect(pullProblems("Show the agent's pull request.", "It shows the checks.", who, true)).toEqual([]);
    expect(pullProblems("Add it", `Built in ${home}/code. Generated with a tool.`, who, true)).toEqual(
      ["the title or description holds this Mac's home folder", "the title or description credits a tool or a review"]);
    expect(pullProblems("", "", who, false)).toEqual([]);
  });
});
