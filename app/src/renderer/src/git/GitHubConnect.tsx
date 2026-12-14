import { useEffect, useState } from "react";
import { Button } from "../components/Button";
import { terminals } from "../terminal/sessions";
import { useReloadable } from "./useReload";

/** How long after "Connect GitHub" the sign-in is checked every few seconds, waiting for the browser to finish. */
const WAIT_MS = 5 * 60_000;
const CHECK_MS = 3000;

/** GitHub, at the top of the source control view, in one of three states, each with its one fix: GitHub CLI isn't
 *  installed (how to install it), it isn't signed in (Connect GitHub: a terminal here signs it in in the browser and
 *  lets Git use that sign-in to push and pull), or it is (the account). terminALL never sees the token. */
export function GitHubConnect() {
  const [waitingSince, setWaitingSince] = useState(0);
  const waiting = waitingSince > 0 && Date.now() - waitingSince < WAIT_MS;
  const [loaded, reload] = useReloadable("githubStatus", { fresh: waiting }, waiting ? CHECK_MS : 60_000);
  const status = loaded.state === "ready" ? loaded.value : null;
  useEffect(() => { if (status?.account && waitingSince) setWaitingSince(0); }, [status?.account, waitingSince]);
  if (!status) return null;

  const connect = () => {
    terminals.open({ launch: { task: "github-sign-in" }, name: "Connect GitHub" });
    setWaitingSince(Date.now());
  };

  if (status.account) {
    return (
      <p className="flex items-center gap-2 px-3 pb-2 text-body text-muted" title="Through GitHub CLI (gh)">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-ok2" />
        <span className="min-w-0 truncate">GitHub: <span className="text-text">{status.account}</span></span>
      </p>
    );
  }
  return (
    <div className="mx-2 mb-2 flex flex-col gap-2 rounded-lg border border-border bg-bar px-3 py-2.5 text-body">
      <p className="font-semibold text-bright">{status.cli ? "Connect GitHub" : "GitHub CLI isn't installed"}</p>
      <p className="text-muted">
        {status.cli
          ? waiting
            ? "Finish signing in in your browser. This updates on its own."
            : "Pull requests, pushing and merging use your GitHub CLI sign-in. terminALL never sees your token."
          : "terminALL uses GitHub CLI (gh) for GitHub. Install it, then connect."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {status.cli
          ? <Button variant="primary" size="sm" onClick={connect}>{waiting ? "Open the sign-in again" : "Connect GitHub"}</Button>
          : <a href="https://cli.github.com" target="_blank" rel="noreferrer" className="cursor-pointer text-accent hover:underline">How to install gh</a>}
        <Button variant="ghost" size="sm" onClick={reload}>Check again</Button>
      </div>
    </div>
  );
}
