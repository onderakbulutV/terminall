// Grok's sessions on this Mac: a row per window it runs in, with what its open session does, and the recent sessions no
// window has open. Whether it waits for you
// it tells only its terminal: a window outside the app that asks for a permission still says it works.
import { RAW_BUSY, RAW_IDLE, Session } from "../claude/session";
import type { Owner } from "../codex/owners";
import { AgentWindows, windowOwner, windowRow, toldBy, type ProgramOf, type SessionReader, type SessionScan } from "../sessionReader";
import type { CoreSettings } from "../settings";
import type { TtyProcessTable, WorkingDirs } from "../system/processes";
import type { GrokMeta, GrokStore } from "./store";
import { GrokTranscript } from "./transcript";

const SETTLED = 3;                 // seconds its terminal and its records may differ
const LOOK_EVERY = 10;             // seconds between looks for sessions no window has open

export interface GrokDeps {
  store: GrokStore;
  processes: TtyProcessTable;
  workingDirs: WorkingDirs;
  /** What the program in a terminal says of itself. */
  program: ProgramOf;
  home: string;
  settings: CoreSettings;
  trim?: boolean;
}

export class GrokSessions implements SessionReader {
  private readonly windows: AgentWindows;
  private readonly transcripts = new Map<string, GrokTranscript>();
  private recent: GrokMeta[] = [];
  private looked = -Infinity;

  constructor(private readonly deps: GrokDeps) {
    // `grok agent`, its background service and one-off questions are no windows
    this.windows = new AgentWindows("grok", deps.processes, deps.workingDirs, (args) => /^\S+ +(?:agent|agent-host|host-server|-p)\b/.test(args));
  }

  rescan(): void {
    this.windows.rescan();
    this.looked = -Infinity;
  }

  scan(now: number): SessionScan {
    const { store, settings } = this.deps;
    if (now - this.looked > LOOK_EVERY) {
      this.recent = store.recent(now - settings.historyHours * 3600);
      this.looked = now;
    }
    const open = store.open();
    const sessions: Session[] = [];
    const owners = new Map<string, Owner>();
    const shown = new Set<string>();
    for (const w of this.windows.now(now)) {
      const id = open.get(w.pid) ?? "", told = toldBy("grok", this.deps.program(w.tty));
      if (!id || shown.has(id)) {
        const row = windowRow("grok", w, settings, told);
        sessions.push(row);
        owners.set(row.sid, windowOwner("grok", w));
        continue;
      }
      shown.add(id);
      const meta = store.meta(id), tr = this.read(id, meta, now), row = windowRow("grok", w, settings);
      // a turn you stopped: Grok rests, though its records still say it runs (they may be ahead of its word by a moment)
      if (told.status === RAW_IDLE && now - tr.lastTs > SETTLED) tr.rest();
      sessions.push(new Session({ sid: `grok:${id}`, name: nameOf(meta?.title ?? "", tr.lastPrompt) || row.name, cwd: w.cwd || meta?.cwd || "", live: true,
        status: told.status || (tr.busy ? RAW_BUSY : RAW_IDLE), saying: told.saying, pid: w.pid, tty: w.tty, started: w.started,
        statusSince: tr.busy ? tr.busySince : tr.lastTs, main: tr, agents: [], agent: "grok", resumeId: id }, settings));
      owners.set(`grok:${id}`, { owner: `grok:${id}`, durable: true });
    }
    for (const m of this.recent) {
      if (shown.has(m.id)) continue;
      const tr = this.read(m.id, m, now);
      if (!tr.turns.length) continue;
      shown.add(m.id);
      sessions.push(new Session({ sid: `grok:${m.id}`, name: nameOf(m.title, tr.lastPrompt) || "grok", cwd: m.cwd, live: false, status: "", pid: null,
        tty: "-", started: 0, statusSince: 0, main: tr, agents: [], agent: "grok", resumeId: m.id }, settings));
      owners.set(`grok:${m.id}`, { owner: `grok:${m.id}`, durable: true });
    }
    for (const id of this.transcripts.keys()) if (!shown.has(id)) this.transcripts.delete(id);
    return { sessions, owners };
  }

  private read(id: string, meta: GrokMeta | null, now: number): GrokTranscript {
    let tr = this.transcripts.get(id);
    if (!tr) this.transcripts.set(id, tr = new GrokTranscript(id, { home: this.deps.home, trim: this.deps.trim }));
    tr.refresh(this.deps.store, now);
    tr.title = meta?.title || tr.title;
    return tr;
  }
}

/** A row's name: the session's title, or what was first asked, as a short slug like the other agents' names. */
export const nameOf = (title: string, prompt: string): string =>
  ((title || prompt).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join("-").slice(0, 32).replace(/-+$/, "");
