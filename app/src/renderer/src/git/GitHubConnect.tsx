import { Button } from "../components/Button";
import { openSettings } from "../settings/openSettings";
import { signInToGitHub, useGitHubStatus } from "./githubAccount";

/** At the top of source control while GitHub isn't connected: what is missing and its one fix (install GitHub CLI,
 *  or connect: sign it in on github.com). Connected, it shows nothing; the account is in Settings › GitHub. */
export function GitHubConnect() {
  const { status, waiting, reload } = useGitHubStatus();
  if (!status || status.account) return null;
  return (
    <div className="mx-3 mb-3 flex flex-col gap-2 rounded-lg border border-border bg-panel px-3 py-2.5 text-body">
      <p className="font-semibold text-bright">{status.cli ? "Connect GitHub" : "GitHub CLI isn't installed"}</p>
      <p className="text-muted">
        {!status.cli
          ? "terminALL works with GitHub through GitHub CLI (gh). Install it, then connect."
          : waiting
            ? "Finish signing in on github.com in your browser. This updates on its own."
            : "See, open and merge pull requests, and push and pull, with your GitHub account. You sign in on github.com."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {status.cli
          ? <Button variant="primary" size="sm" onClick={signInToGitHub}>{waiting ? "Open the sign-in again" : "Connect GitHub"}</Button>
          : <a href="https://cli.github.com" target="_blank" rel="noreferrer" className="cursor-pointer text-accent hover:underline">Install GitHub CLI</a>}
        <Button variant="ghost" size="sm" onClick={reload}>Check again</Button>
        <Button variant="ghost" size="sm" onClick={() => openSettings("github")}>Settings</Button>
      </div>
    </div>
  );
}
