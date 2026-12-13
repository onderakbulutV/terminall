import { useEffect, useState } from "react";
import { notify } from "../store/toasts";
import { Button, inputClass } from "./controls";

type Status = { saved: boolean; available: boolean } | null;

/** The Anthropic API key: saved in the macOS Keychain, never shown again. */
export function AgentKey() {
  const [status, setStatus] = useState<Status>(null);
  const [key, setKey] = useState("");
  const refresh = () => window.terminall.agentSetup.keyStatus().then(setStatus);
  useEffect(() => void refresh(), []);

  if (!status) return <span className="text-[11px] text-muted">Checking…</span>;
  if (!status.available) return <span className="text-[11px] text-muted">Keys can't be saved here.</span>;
  if (status.saved) {
    return (
      <>
        <span className="rounded-full bg-ok/15 px-2 text-[11px] text-ok">Saved in your Keychain</span>
        <Button onClick={() => void window.terminall.agentSetup.deleteKey().then(refresh)}>Remove</Button>
      </>
    );
  }
  const save = async () => {
    const typed = key;
    setKey("");
    const r = await window.terminall.agentSetup.saveKey(typed);
    if (r.error) notify(r.error, "warning", 5);
    else notify("Saved in your Keychain", "information", 3);
    void refresh();
  };
  return (
    <>
      <input type="password" autoComplete="off" placeholder="sk-ant-…" aria-label="Anthropic API key" value={key}
        onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void save()} className={`${inputClass} w-56`} />
      <Button onClick={() => void save()}>Save in Keychain</Button>
    </>
  );
}
