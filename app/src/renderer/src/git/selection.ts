import { create } from "zustand";

const KEY = "terminall.git";

/** The repository the source control view shows (by its id in the Git panel), kept between launches. */
export const useGitSelection = create<{ repo: string | null; choose(repo: string): void }>()((set) => ({
  repo: (() => {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { repo?: unknown };
      return typeof raw.repo === "string" ? raw.repo : null;
    } catch {
      return null;
    }
  })(),
  choose: (repo) => {
    set({ repo });
    localStorage.setItem(KEY, JSON.stringify({ repo }));
  },
}));
