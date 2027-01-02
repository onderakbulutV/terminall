// The agents as the window reaches them (what Python's bridge did for them): the sheet's
// view, the header's summary, every call, the work after each refresh, and the notices. The worker owns one; tests
// drive it with fakes. Slow work (drafting, a supervisor's round, sending) runs in the background and is told by
// notices; a call returns at once.
import { commandsKey, projectCommands } from "../drivers/projectCommands";
import type { ProjectTrust } from "../drivers/projectTrust";
import { randomUUID } from "node:crypto";
import type { AgentNotice, AgentSummary, AgentTypeView, AgentView } from "@shared/agent";
import { MODEL_PROVIDERS, type ModelProvider, type ProviderModels } from "@shared/agentModels";
import { draftModel, type AgentSettings } from "../config/agentSettings";
import { PROVIDER_LABELS } from "./agentProviders";
import { AgentNotices, type Notify } from "./agentNotices";
import type { AgentChat } from "./chat";
import type { ModelCatalog } from "./modelCatalog";
import { shortPath } from "@shared/format";
import { ASKING, RUNNING, type Card } from "./drafts";
import { MAX_INSTRUCTIONS } from "./missions";
import type { Agents } from "./supervisor";
import type { Deliveries } from "./delivery/delivery";
import { basename } from "node:path";
import type { ProjectNotesRow } from "@shared/projectNotes";
import { repositoryOf, type ProjectNotes } from "./notes/projectNotes";
import { openNotes } from "./notes/suggestions";

export const OFF = "Agents are off — turn them on in Settings › Agents.";

export interface AgentServiceOptions {
  chat: AgentChat;
  agents: Agents;
  settings: AgentSettings;
  demo?: boolean;
  /** A macOS notification, when notifications are on. */
  notify?: Notify;
  /** The window's id for a request (random by default). */
  newId?: () => string;
  /** The models each CLI lists; missing: only each CLI's default. */
  models?: Pick<ModelCatalog, "lists">;
  /** Pushing an agent's branch and its pull request; missing: agents can't deliver. */
  deliveries?: Deliveries;
  /** The projects' own commands you allowed; missing: nothing is asked (the demo). */
  trust?: ProjectTrust;
}

const errorName = (e: unknown): string => (e instanceof Error ? e.name : typeof e);

export class AgentService {
  readonly chat: AgentChat;
  readonly agents: Agents;
  readonly notices: AgentNotices;
  readonly demo: boolean;
  readonly deliveries: Deliveries | null;
  private current: AgentSettings;
  private readonly work = new Set<Promise<unknown>>();
  private inboxTold = 0;

  constructor(private readonly options: AgentServiceOptions) {
    this.chat = options.chat;
    this.agents = options.agents;
    this.demo = options.demo ?? false;
    this.deliveries = options.deliveries ?? null;
    this.current = options.settings;
    this.notices = new AgentNotices(options.notify);
    for (const p of this.agents.types.problems) this.notices.say(p, "warning", 12, "Agent types");
    this.tellInboxProblems();
    // cards General Agent Chat left behind: there is no page for them any more, so they go
    const left = this.chat.cards.filter((c) => c.owner);
    if (left.length !== this.chat.cards.length) {
      this.chat.cards = left;
      this.chat.save();
    }
  }

  /** The agent settings from Settings › Ally; they apply to the next request, round and send. */
  updateSettings(settings: AgentSettings): void {
    this.current = settings;
  }

  /** The settings in effect (the demo always has agents on; it supervises with its scripted supervisor whoever is set). */
  settings(): AgentSettings {
    return this.demo ? { ...this.current, enabled: true } : this.current;
  }

  /** The models each agent's CLI lists, for Settings and the model menus (asked whether or not the chat is on). */
  async models(): Promise<Record<ModelProvider, ProviderModels>> {
    if (this.options.models) return this.options.models.lists();
    const only = (provider: ModelProvider): ProviderModels => ({ provider, status: "default-only", models: [], checkedAt: 0, problem: "" });
    return Object.fromEntries(MODEL_PROVIDERS.map((p) => [p, only(p)])) as Record<ModelProvider, ProviderModels>;
  }

  get enabled(): boolean {
    return this.settings().enabled;
  }

  newId(): string {
    return this.options.newId?.() ?? randomUUID().replace(/-/g, "").slice(0, 12);
  }

  /** Runs slow work in the background; a failure it doesn't record itself becomes a notice. */
  background(job: () => Promise<unknown>, failed: (e: unknown) => string): void {
    const p = job().catch((e: unknown) => this.notices.say(failed(e), "warning", 8));
    this.work.add(p);
    void p.finally(() => this.work.delete(p));
  }

  /** Resolves once the background work started so far has ended (tests and closing). */
  async idle(): Promise<void> {
    while (this.work.size) await Promise.all([...this.work]);
  }

  takeNotices(): AgentNotice[] {
    return this.notices.take();
  }

  // ---- what the window shows
  summary(): AgentSummary | null {
    return this.enabled ? { ...this.chat.summary(), waiting: this.agents.waiting(),
      notes: this.agents.notes ? this.agents.missions.reduce((n, m) => n + openNotes(m).length, 0) : 0 } : null;
  }

  /** The chat and its task cards, and the agents. Reads no key. */
  view(): AgentView {
    const s = this.settings();
    const base = { provider: s.provider, providerLabel: PROVIDER_LABELS[s.provider] ?? PROVIDER_LABELS.fake,
      model: Object.hasOwn(PROVIDER_LABELS, s.provider) ? draftModel(s) : "", demo: this.demo };
    if (!s.enabled) return { enabled: false, ...base };
    const { types } = this.agents;
    return {
      enabled: true, ...base, ...this.chat.view(),
      agents: this.agents.view().map((a) => {
        const m = this.deliveries ? this.agents.find(a.id) : undefined;
        return m && this.deliveries ? { ...a, deliverable: this.deliveries.deliverable(m), pullBusy: this.deliveries.isBusy(a.id) } : a;
      }),
      described: Object.fromEntries(this.agents.described),
      supervisor: this.demo ? "Built-in demo planner (no AI)" : s.provider !== "fake" && Object.hasOwn(PROVIDER_LABELS, s.provider) ? base.providerLabel : "",
      agentTypes: types.view() as unknown as AgentTypeView[],
      maxInstructions: MAX_INSTRUCTIONS,
      agentTypesSaved: Boolean(types.path),
      agentProjects: this.chat.known().map((p) => ({ root: p.root, name: p.name,
        label: `${p.name} — ${shortPath(p.root, this.chat.home)}` })),
      notes: this.noteRows(),
    };
  }

  /** The projects in Notes: those open, and those an agent has suggestions for. A repository's worktrees are one. */
  private noteRows(): ProjectNotesRow[] {
    const { notes, missions } = this.agents;
    if (!notes) return [];
    const rows = new Map<string, ProjectNotesRow>();
    const row = (folder: string): ProjectNotesRow => {
      const root = repositoryOf(folder);
      const found = rows.get(root);
      if (found) return found;
      const made: ProjectNotesRow = { root, name: basename(root), label: shortPath(root, this.chat.home), kept: notes.has(root), suggestions: [] };
      rows.set(root, made);
      return made;
    };
    for (const p of this.chat.known()) row(p.root);
    for (const m of missions) {
      for (const s of openNotes(m)) row(s.root).suggestions.push({ id: s.id, agent: m.id, agentName: m.name, section: s.section, text: s.text });
    }
    return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The notes, for a project that is in the list. */
  notesOf(root: string): ProjectNotes | null {
    return this.enabled && this.noteRows().some((r) => r.root === root) ? this.agents.notes : null;
  }

  // ---- sending
  /** Sends cards one after another in the background; each one's end is told (a run tells its own, and an agent's
   *  step is told by its agent). */
  send(cards: Card[]): void {
    if (!cards.length) return;
    this.background(async () => {
      for (const card of cards) {
        const state = await this.chat.send(card);
        if (state !== RUNNING && state !== ASKING && !card.owner) this.notices.sent(card, state);
      }
    }, (e) => `Sending stopped unexpectedly (${errorName(e)}).`);
  }

  // ---- after every refresh
  /** Confirms late deliveries, attaches finished steps' answers to the steps after them (an automatic chain's next
   *  step is sent; otherwise you are told it is ready), marks finished chains, and moves the agents on. */
  tick(): void {
    this.tellInboxProblems();
    for (const [kind, card] of this.chat.takeNotices()) if (this.tellsRun(kind, card)) this.notices.run(kind, card);
    if (!this.enabled) return;
    for (const card of this.chat.reconcile()) {
      if (!card.owner) this.notices.say(`[${card.project}] delivered: ${card.note}`, "information", 6);
    }
    for (const [card, auto] of this.chat.advance()) {
      if (auto) this.send([card]);
      else this.notices.stepReady(card);
    }
    this.chat.complete();
    const { think, send } = this.agents.tick();
    for (const [mid, token] of think) {
      this.background(async () => {
        await this.agents.think(mid, token);
        this.tellAgents();
      }, (e) => `Ally stopped unexpectedly (${errorName(e)}).`);
    }
    this.send(send);
    this.tellAgents();
    this.deliveries?.tick(this.agents.missions);
  }

  private tellAgents(): void {
    for (const [state, m] of this.agents.takeNotices()) this.notices.agent(state, m);
    for (const [m, text] of this.agents.takeTold()) this.notices.say(`[${m.name}] ${text}`, "information", 8);
    for (const h of this.agents.auto.takeHeld()) this.notices.held(h.mission, h.what, h.why);
  }

  /** A background run's question or end is told, except for an agent's step: its agent tells how the step went
   *  (finished, failed, ready to approve, needs you). Only what the step's run asks is told, when the agent doesn't
   *  answer it itself: one that asks each step, or one that is paused. */
  private tellsRun(kind: "approval" | "finished", card: Card): boolean {
    if (!card.owner) return true;
    if (kind !== "approval") return false;
    const m = this.agents.find(card.owner);
    return !m || !m.autoFor(card.slot) || m.paused;
  }

  /** What a project would make its agents run by itself, after allowing those of `allow` that are still the same. */
  project(root: string, allow: string[]): { key: string; agent: string; text: string }[] {
    const trust = this.options.trust;
    if (!trust || !this.chat.known().some((p) => p.root === root)) return [];
    return (["claude", "codex"] as const).flatMap((agent) => {
      const found = projectCommands(agent, root), key = found.length ? commandsKey(agent, root, found) : "";
      if (key && allow.includes(key) && !trust.has(key)) trust.add(key);
      return !key || trust.has(key) ? [] : [{ key, agent, text: found.map((c) => `${c.what}: ${c.runs}`).join("\n") }];
    });
  }

  private tellInboxProblems(): void {
    const problems = this.chat.inbox.problems;
    for (const p of problems.slice(this.inboxTold)) this.notices.say(p, "warning", 12);
    this.inboxTold = problems.length;
  }

  /** terminALL is closing: background runs end with it, as nobody would see what they ask. */
  async shutdown(wait?: number): Promise<void> {
    await Promise.all([this.chat.stopAll(wait), this.agents.helpers?.stopAll()]);
  }
}
