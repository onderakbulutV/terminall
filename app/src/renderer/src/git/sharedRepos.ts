import { useEffect } from "react";
import { create } from "zustand";
import type { GitRepoRow } from "@shared/git";
import { useGitRound } from "./refresh";

export const useGitRepos = create<{ repos: GitRepoRow[]; at: number; take(repos: GitRepoRow[]): void }>()((set) => ({
  repos: [],
  at: 0,
  take: (repos) => set({ repos, at: Date.now() }),
}));

// Source Control's own reads land here too, so this asks git only when nothing read it lately.
export function useSharedGitRepos(everyMs: number): GitRepoRow[] {
  const round = useGitRound((s) => s.round);
  useEffect(() => {
    let asking = false;
    const ask = async (force: boolean) => {
      if (asking || (!force && Date.now() - useGitRepos.getState().at < everyMs - 1000)) return;
      asking = true;
      const reply = await window.terminall.queries.query("gitRepos", {});
      asking = false;
      if (reply.ok) useGitRepos.getState().take(reply.result.repos);
    };
    void ask(round > 0);
    const timer = setInterval(() => void ask(false), everyMs);
    return () => clearInterval(timer);
  }, [everyMs, round]);
  return useGitRepos((s) => s.repos);
}

export async function refreshGitRepos(): Promise<void> {
  const reply = await window.terminall.queries.query("gitRepos", {});
  if (reply.ok) useGitRepos.getState().take(reply.result.repos);
}
