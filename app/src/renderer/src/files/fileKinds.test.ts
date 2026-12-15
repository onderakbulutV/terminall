import { describe, expect, it } from "vitest";
import { delimiterFor, parseCsv } from "./csv";
import { fileName, fileTabId, folderTrail, languageOf, previewOf } from "./fileKinds";

describe("file kinds", () => {
  it("picks the language and the preview from the file's extension", () => {
    expect(languageOf("src/App.TSX")).toBe("tsx");
    expect(languageOf("tools/run.py")).toBe("python");
    expect(languageOf("Makefile")).toBeNull();
    expect(previewOf("README.md")).toBe("markdown");
    expect(previewOf("data/orders.csv")).toBe("csv");
    expect(previewOf("app.py")).toBeNull();
  });

  it("names a file's tab after it", () => {
    expect(fileTabId({ workspace: "w", root: "/code/api", path: "src/app.py" })).toBe("file:w:/code/api:src/app.py");
    expect(fileName("src/app.py")).toBe("app.py");
    expect(folderTrail("/code/acme-api", "src/middleware/rate_limit.py")).toBe("acme-api › src › middleware");
    expect(folderTrail("/code/acme-api/", "README.md")).toBe("acme-api");
  });
});

describe("parseCsv", () => {
  it("reads quoted fields with commas, quotes and line breaks", () => {
    expect(parseCsv('id,note\r\n1,"a, b"\n2,"say ""hi"""\n3,"two\nlines"\n', ",").rows)
      .toEqual([["id", "note"], ["1", "a, b"], ["2", 'say "hi"'], ["3", "two\nlines"]]);
  });

  it("keeps at most the rows asked for and counts the rest", () => {
    expect(parseCsv("a\nb\nc\nd", ",", 2)).toEqual({ rows: [["a"], ["b"]], more: 2 });
  });

  it("guesses the delimiter", () => {
    expect(delimiterFor("x.csv", "a;b;c")).toBe(";");
    expect(delimiterFor("x.csv", "a,b")).toBe(",");
    expect(delimiterFor("x.tsv", "a,b")).toBe("\t");
  });
});
