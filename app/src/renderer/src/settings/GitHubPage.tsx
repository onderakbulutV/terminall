import { signInToGitHub, signOutOfGitHub, useGitHubStatus } from "../git/githubAccount";
import { Button, Field, Group, Note } from "./controls";

/** Settings › GitHub: GitHub CLI's connection (its state, the account) with signing in, checking again and signing
 *  out. terminALL has no GitHub sign-in of its own and never sees the token. */
export function GitHubPage() {
  const { status, waiting, reload } = useGitHubStatus();
  const state = !status ? "Checking…" : !status.cli ? "GitHub CLI isn't installed" : status.account ? "Connected" : waiting ? "Signing in…" : "Not signed in";
  const dot = !status ? "bg-faint" : status.account ? "bg-ok2" : status.cli ? "bg-warn" : "bg-err";
  return (
    <>
      <Group title="GitHub" about="Pull requests, checks, pushing and merging, through GitHub CLI (gh).">
        <Field name="Status" help={status?.problem || undefined}>
          <span className="flex items-center gap-2 text-body text-text">
            <span aria-hidden className={`size-2 rounded-full ${dot}`} />{state}
          </span>
        </Field>
        {status?.account && (
          <Field name="Account">
            <span className="text-body text-text">{status.account}</span>
          </Field>
        )}
        <Field name={status?.account ? "Sign out" : "Sign in"}
          help={status?.account ? "Signs GitHub CLI out on this Mac (for every app using it)." : "Opens a terminal here; you sign in on github.com in your browser."}>
          <Button onClick={reload}>Check again</Button>
          {status?.cli && (status.account
            ? <Button tone="danger" onClick={() => void signOutOfGitHub(status.account ?? "")}>Sign out…</Button>
            : <Button tone="primary" onClick={signInToGitHub}>{waiting ? "Open the sign-in again" : "Sign in"}</Button>)}
          {status && !status.cli && (
            <a href="https://cli.github.com" target="_blank" rel="noreferrer" className="cursor-pointer text-body text-accent hover:underline">Install GitHub CLI</a>
          )}
        </Field>
      </Group>
      <Note>
        GitHub CLI keeps its token in your keychain; terminALL never reads it. If GH_TOKEN or GITHUB_TOKEN is set in your
        shell, GitHub CLI uses that instead, and signing out doesn't remove it.
      </Note>
    </>
  );
}
