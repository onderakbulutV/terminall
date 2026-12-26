import { expect, it } from "vitest";

const SMALLEST = 14;
const code = import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.ts"], { query: "?raw", import: "default", eager: true });

it("the page has no text smaller than 14px at the default text size", () => {
  expect(code["../App.tsx"]).toContain("function App");
  // a class without a number is text-xs, which is 12px
  const small = Object.entries(code).flatMap(([file, text]) => [...text.matchAll(/\btext-(?:xs\b|\[([\d.]+)px\])/g)]
    .filter(([, px]) => px === undefined || Number(px) < SMALLEST)
    .map(([found]) => `${file}: ${found}`));
  expect(small).toEqual([]);
});
