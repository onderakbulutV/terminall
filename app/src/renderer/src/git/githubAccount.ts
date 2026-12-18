// Signing GitHub CLI in and out from terminALL: each opens a terminal here with GitHub CLI's own command (signing in
// happens on github.com in the browser), and GitHub's state is checked every few seconds until it changes.
import { useEffect } from "react";
import { create } from "zustand";
import { askToConfirm } from "../dialogs/confirm";
import { terminals } from "../terminal/sessions";
import { closeSettings } from "../settings/settingsOpen";
import { useReloadable } from "./useReload";

/** How long after signing in or out the state is checked every few seconds. */
const WAIT_MS = 5 * 60_000;
const CHECK_MS = 3000;
const EVERY_MS = 60_000;

const useWaiting = create<{ until: number; expect: "in" | "out" | null }>()(() => ({ until: 0, expect: null }));

export function signInToGitHub(): void {
  closeSettings();
  terminals.open({ launch: { task: "github-sign-in" }, name: "Connect GitHub" });
  useWaiting.setState({ until: Date.now() + WAIT_MS, expect: "in" });
}

/** Signs GitHub CLI out after you confirm: it is GitHub CLI's own sign-in, so other apps using it are signed out too. */
export async function signOutOfGitHub(account: string): Promise<void> {
  const yes = await askToConfirm({
    title: `Sign out of GitHub as ${account}?`,
    body: "This signs GitHub CLI out on this Mac, so other apps and terminals that use it are signed out too. Pull requests, pushing and merging stop until you sign in again.",
    confirm: "Sign Out", danger: true,
  });
  if (!yes) return;
  closeSettings();
  terminals.open({ launch: { task: "github-sign-out" }, name: "Sign out of GitHub" });
  useWaiting.setState({ until: Date.now() + WAIT_MS, expect: "out" });
}

/** GitHub CLI's state: read every minute, or every few seconds while a sign-in or sign-out is under way. */
export function useGitHubStatus() {
  const { until, expect } = useWaiting();
  const waiting = until > Date.now();
  const [loaded, reload] = useReloadable("githubStatus", { fresh: waiting }, waiting ? CHECK_MS : EVERY_MS);
  const status = loaded.state === "ready" ? loaded.value : null;
  const done = Boolean(status && ((expect === "in" && status.account) || (expect === "out" && !status.account)));
  useEffect(() => { if (done) useWaiting.setState({ until: 0, expect: null }); }, [done]);
  return { status, waiting: waiting && !done, reload };
}
