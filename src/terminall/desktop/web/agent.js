// terminALL desktop page: General Agent Chat (g) and Settings › Agent. Cards, chains and their approvals; Python decides, this only draws and asks.
// Text from sessions and terminals is untrusted: it is only ever inserted with textContent.

import { api, button, closePalette, closeSheet, config, drawSettings, el, field, group, growField, micButton, notify, openSettings, openSheet, palette, saveSettings, select, setSettingsTab, setSheetTitle, sheet, sheetBody, state, toggle } from "./app.js";
import { CHAIN_TABS, gateApprovals, groupChains, shownIn, tabCounts } from "./chains.js";
import { counter, draftSettlement, insertText, oneAtATime, projectChoices, requestProblem } from "./composer.js";
import { openPicker } from "./picker.js";
import { splitCards, waitingCount } from "./agentlog.js";
import { drawAgents, resetAgents, submitAgentForm } from "./agents.js";
import { showTimeline } from "./timeline.js";

let agentTools = null;          // which of claude and codex are installed: asked once per opening of Settings
const resetAgentTools = () => { agentTools = null; };

// ------------------------------------------------------------------ general agent chat
// One request becomes a task card per project. Cards are drafted, edited and approved here; only an
// approved card is typed into its session, by the same two-step path as a message typed by hand.
const agent = { data: null, signature: "", nodes: new Map(), sending: new Set(),
                retargeting: new Set(),   // cards whose new session is being saved: their approvals wait
                redraw: new Set(),        // cards to draw again even while focused (after a session change)
                refocus: null,            // the card whose Session field gets the focus back after that
                latest: new Map(),        // card id -> its newest data, for a selector left open during a refresh
                tab: "ongoing",           // the chains shown: "ongoing" or "completed" (Ongoing each time the chat opens)
                expanded: new Set(),      // chains opened by the user (all closed each time the chat opens)
                chains: new Map(),        // chain id -> {details, body, look}: one accordion per chain
                opened: new Set(),        // agents' steps whose "Review and edit" the user opened (kept across redraws)
                pending: null,            // the request being drafted: {id (null until handed over), text, area, since}
                view: "requests" };       // the tab shown: "requests" (cards and chains) or "agents" (kept between openings)
const CARD_SECTIONS = [["goal", "Goal", false], ["changes", "Requested changes", true], ["constraints", "Constraints", true],
                       ["acceptance", "Acceptance criteria", true]];

async function showAgent() {
  if (palette.open) closePalette();
  openSheet("agent");
  agent.signature = "";
  agent.nodes.clear();
  agent.chains.clear();
  agent.expanded.clear();
  agent.tab = "ongoing";
  agent.pending = null;
  resetAgents();
  sheetBody().replaceChildren(el("div", "agent"));
  await loadAgent(true);
}

async function loadAgent(first = false) {
  const data = await api.agent_view();
  if (sheet.mode !== "agent") return;
  const signature = JSON.stringify(data);
  if (signature === agent.signature) {
    if (agent.pending && sheetBody().querySelector(".agent-composer")) updateComposer(sheetBody(), data);
    return;
  }
  agent.signature = signature;
  agent.data = data;
  drawAgent(first);
}

function drawAgent(first) {
  const data = agent.data;
  const box = sheetBody().querySelector(".agent");
  setSheetTitle("General Agent Chat", data.enabled
    ? `${data.providerLabel}${data.model ? " · " + data.model : ""}${data.demo ? " · demo" : ""} · ⌘Enter: ${agent.view === "agents" ? "start or send" : "draft"} · Esc: close`
    : "off · Esc: close");
  if (!data.enabled) {
    const off = el("div", "agent-off");
    off.append(el("p", "", "General Agent Chat turns one request into a separate coding prompt for each project, which you review, approve and send to a live Claude Code or Codex session."),
      el("p", "muted", "It is off. Turn it on in Settings › Agent, where you also choose who drafts the prompts."),
      button("Open Settings › Agent", () => { setSettingsTab("agent"); openSettings(); }, "primary"));
    box.replaceChildren(off);
    return;
  }
  if (!box.querySelector(".agent-compose")) {
    // what was drafted, the chains and the cards scroll above; the composer stays docked below them. The
    // Agents tab has its own scroll, and no composer (an agent is created from its form).
    const compose = el("div", "agent-compose");
    const scroll = el("div", "agent-scroll agent-requests-view");
    scroll.append(el("div", "agent-requests"), el("div", "agent-bulk"), chainArea(), el("div", "agent-cards"));
    const agentsScroll = el("div", "agent-scroll agents-view");
    agentsScroll.append(el("div", "agents"));
    compose.append(viewTabs(), scroll, agentsScroll, composer(data));
    box.replaceChildren(compose);
    if (first && agent.view === "requests") box.querySelector(".agent-request").focus();
  }
  showView(box);
  updateComposer(box, data);
  const requests = box.querySelector(".agent-requests");
  requests.replaceChildren(...data.requests.slice(-3).reverse().filter((r) => r.error || r.questions.length).map((r) => {
    const item = el("div", "agent-note" + (r.error ? " error" : ""));
    item.append(el("span", "muted", r.time + " · " + r.text.slice(0, 80) + (r.text.length > 80 ? "…" : "") + " — "));
    item.append(el("span", "", r.error || r.questions.join(" · ")));
    return item;
  }));
  const bulk = box.querySelector(".agent-bulk");
  bulk.replaceChildren();
  if (data.paused) bulk.append(el("div", "agent-note agent-paused", data.paused.reason));
  const chatCards = splitCards(data.cards).chat;         // an agent's steps are approved in the Agents tab
  const ready = chatCards.filter((c) => c.approvable && c.state === "awaiting approval" && c.target);
  if (ready.length > 1) {
    bulk.append(approval(button(`Approve and send all ${ready.length} ready cards`, async () => {
      if (pausedNow()) return;
      if (agent.retargeting.size) { notify("A session change is still being saved — approve after it", "warning", 3); return; }
      const shown = ready.map((c) => [c.id, c.prompt, c.target.sid]);
      const r = await api.agent_approve_ready(shown);
      if (r.error && !r.approved) notify(r.error, "warning", 5);
      else notify(`${r.approved} card(s) approved — sending one after another`, "information", 3);
      loadAgent();
    })));
  }
  for (const card of data.cards) {
    if (card.chain) {                                 // the whole chain, for the approval on its first step
      card.chainSteps = data.cards.filter((c) => c.chain === card.chain).sort((a, b) => a.step - b.step)
        .map((c) => ({ id: c.id, step: c.step, project: c.project, agent: c.agent, target: c.target, state: c.state,
                       sent: Boolean(c.sent) }));
    }
  }
  const groups = groupChains(chatCards, data.chains);
  const seen = new Set();
  const list = box.querySelector(".agent-cards");
  placeCards(list, groups.standalone, seen);
  drawChains(box, groups.chains, seen);
  drawAgents(box.querySelector(".agents"), data, { placeCards, seen, reload: () => { agent.signature = ""; loadAgent(); } });
  for (const [id, node] of agent.nodes) if (!seen.has(id)) { node.li.remove(); agent.nodes.delete(id); }
  drawViewTabs(box, data);
  let empty = list.querySelector(".empty");
  if (!chatCards.length) {
    if (!empty) { empty = el("div", "empty"); list.append(empty); }
    empty.textContent = "No task cards yet — write a request above.";
  } else if (empty) empty.remove();
  gateAgentApprovals();
}

// ------------------------------------------------------------------ Requests and Agents
const VIEWS = [["requests", "Requests"], ["agents", "Agents"]];

function viewTabs() {
  // a segmented control, centred in a bar of its own above the scroll (a hairline under it), as in a macOS toolbar
  const bar = el("div", "agent-views-bar");
  const tabs = el("div", "agent-views");
  bar.append(tabs);
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "General Agent Chat");
  for (const [view, label] of VIEWS) {
    const b = el("button", "agent-view-tab");
    b.type = "button";
    b.dataset.view = view;
    b.setAttribute("role", "tab");
    b.append(el("span", "", label), el("span", "agent-chain-count", ""));
    b.addEventListener("click", () => {
      agent.view = view;
      const box = sheetBody().querySelector(".agent");
      showView(box);
      if (agent.data) drawAgent(false);               // the title's key hint follows the tab
      if (view === "requests") box.querySelector(".agent-request").focus();
    });
    b.addEventListener("keydown", (e) => {          // arrows move between the two tabs
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const to = VIEWS.find(([v]) => v !== view)[0];
      agent.view = to;
      showView(sheetBody().querySelector(".agent"));
      if (agent.data) drawAgent(false);
      tabs.querySelector(`[data-view="${to}"]`).focus();
    });
    tabs.append(b);
  }
  return bar;
}

/** Shows the chosen tab's scroll; the request composer belongs to Requests only. */
function showView(box) {
  if (!box) return;
  box.querySelector(".agent-requests-view").hidden = agent.view !== "requests";
  box.querySelector(".agents-view").hidden = agent.view !== "agents";
  box.querySelector(".agent-composer").hidden = agent.view !== "requests";
  for (const b of box.querySelectorAll(".agent-view-tab")) {
    const on = b.dataset.view === agent.view;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  }
}

/** The tabs' counts: agents in all, and how many of them need you. */
function drawViewTabs(box, data) {
  const tab = box.querySelector('.agent-view-tab[data-view="agents"]');
  const agents = data.agents || [];
  const waiting = waitingCount(agents, data.cards);
  const count = tab.querySelector(".agent-chain-count");
  count.textContent = waiting ? `${waiting} need${waiting === 1 ? "s" : ""} you` : String(agents.length);
  count.classList.toggle("warn", waiting > 0);
  box.querySelector('.agent-view-tab[data-view="requests"] .agent-chain-count').textContent = String(splitCards(data.cards).chat.length);
}

/** Marks a button as an approval (approve, approve again, retry, the chain's two approvals, approve all):
 *  those wait while a chain is under way. Stop, Allow, Deny, Timeline and Remove are never marked. */
function approval(b, card = null) {
  b.dataset.approval = "1";
  if (card) b.dataset.card = card.id;
  return b;
}

/** Applies the server's pause to every approval button on every refresh, cards whose redraw waits for a
 *  focused field included; when it lifts, a button keeps waiting while its card's session change is saved. */
function gateAgentApprovals() {
  const buttons = sheetBody().querySelectorAll("button[data-approval]");
  gateApprovals(buttons, agent.data && agent.data.paused, (b) => {
    const card = b.dataset.card && agent.latest.get(b.dataset.card);
    return b.dataset.card ? Boolean(card && approvalsWait(card)) : agent.retargeting.size > 0;
  });
}

/** True, with the reason shown, when a click on an approval comes while a chain is under way. */
function pausedNow() {
  const paused = agent.data && agent.data.paused;
  if (paused) notify(paused.reason, "warning", 5);
  return Boolean(paused);
}

/** Puts the cards' nodes into `parent` in the given order, drawing a card again only when it changed and
 *  none of its fields has the focus (then only its sessions are brought up to date). */
function placeCards(parent, cards, seen) {
  let previous = null;
  for (const card of cards) {
    seen.add(card.id);
    agent.latest.set(card.id, card);
    let node = agent.nodes.get(card.id);
    const look = JSON.stringify(card);
    // only a card that can still be edited waits for the focus to leave it: one on its way (a background run
    // asking something, say) is drawn at once, whatever was focused in it before
    const editing = node && card.editable && node.li.contains(document.activeElement) && !agent.redraw.has(card.id);
    if (!node || (node.look !== look && !editing)) {
      const li = agentCard(card);
      if (node) node.li.replaceWith(li);
      node = { li, look };
      agent.nodes.set(card.id, node);
      if (agent.refocus === card.id) {            // back to the Session field it was changed with
        agent.refocus = null;
        const field = li.querySelector(".agent-session select");
        if (field && !field.disabled) field.focus();
      }
    } else if (node.look !== look && editing) {
      // a field of this card is being edited: only its sessions are brought up to date (the typing stays),
      // and not while its selector itself has the focus (that waits until the user leaves it)
      const route = node.li.querySelector(".agent-route");
      if (route && !route.contains(document.activeElement)) route.replaceWith(routeSection(card));
    }
    agent.redraw.delete(card.id);
    const expected = previous ? previous.nextSibling : parent.firstChild;
    if (node.li !== expected) parent.insertBefore(node.li, expected);
    previous = node.li;
  }
}

// ------------------------------------------------------------------ chains: Ongoing and Completed tabs
// Each chain is one accordion, closed until the user opens it; its steps are the usual cards. Python says
// whether a chain is ongoing or completed. Opening or closing one, or switching tabs, sends nothing.

/** The tabs and the panel the accordions go in (made once per opening of the chat). */
function chainArea() {
  const area = el("section", "agent-chains");
  area.hidden = true;
  area.setAttribute("aria-label", "Chains");
  const tabs = el("div", "agent-chain-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Chains");
  const panel = el("div", "agent-chain-panel");
  panel.id = "agent-chain-panel";
  panel.setAttribute("role", "tabpanel");
  for (const [tab, label] of CHAIN_TABS) {
    const b = el("button", "btn agent-chain-tab");
    b.type = "button";
    b.id = "agent-chain-tab-" + tab;
    b.dataset.tab = tab;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", panel.id);
    b.append(el("span", "", label), el("span", "agent-chain-count", "0"));
    b.addEventListener("click", () => showChainTab(tab));
    b.addEventListener("keydown", (e) => {          // arrows, Home and End move between the tabs
      const order = CHAIN_TABS.map(([t]) => t);
      const i = order.indexOf(tab);
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: order.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      const to = order[(next + order.length) % order.length];
      showChainTab(to);
      tabs.querySelector(`[data-tab="${to}"]`).focus();
    });
    tabs.append(b);
  }
  panel.append(el("div", "agent-chain-list"), el("div", "empty"));
  area.append(tabs, panel);
  return area;
}

function showChainTab(tab) {
  if (agent.tab === tab) return;
  agent.tab = tab;
  if (agent.data) drawAgent(false);
}

/** One accordion per chain, in the order Python lists them; those of the other tab are kept, hidden, so
 *  their open state and any edit in them stay. */
function drawChains(box, chains, seen) {
  const area = box.querySelector(".agent-chains");
  area.hidden = !chains.length;
  const counts = tabCounts(chains);
  for (const b of area.querySelectorAll(".agent-chain-tab")) {
    const on = b.dataset.tab === agent.tab;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    b.querySelector(".agent-chain-count").textContent = String(counts[b.dataset.tab]);
  }
  const panel = area.querySelector(".agent-chain-panel");
  panel.setAttribute("aria-labelledby", "agent-chain-tab-" + agent.tab);
  const list = panel.querySelector(".agent-chain-list");
  const ids = new Set();
  let previous = null;
  for (const chain of chains) {
    ids.add(chain.id);
    let node = agent.chains.get(chain.id);
    if (!node) {
      node = chainGroup(chain.id);
      agent.chains.set(chain.id, node);
    }
    const look = JSON.stringify([chain.title, chain.route, chain.steps, chain.status, chain.reason, chain.step, chain.removable]);
    if (node.look !== look) { drawChainSummary(node.summary, chain); node.look = look; }
    node.details.classList.toggle("completed", chain.status === "completed");
    node.details.hidden = !shownIn(chain, agent.tab);
    placeCards(node.body, chain.members, seen);
    const expected = previous ? previous.nextSibling : list.firstChild;
    if (node.details !== expected) list.insertBefore(node.details, expected);
    previous = node.details;
  }
  for (const [id, node] of agent.chains) {
    if (!ids.has(id)) { node.details.remove(); agent.chains.delete(id); agent.expanded.delete(id); }
  }
  panel.querySelector(".empty").textContent = counts[agent.tab] ? ""
    : agent.tab === "completed" ? "No completed chains yet — a chain is listed here once its last step's session has finished."
      : "No chains under way.";
  panel.querySelector(".empty").hidden = Boolean(counts[agent.tab]);
}

function chainGroup(id) {
  const details = el("details", "agent-chain-group");
  details.dataset.chain = id;
  details.open = agent.expanded.has(id);
  const summary = el("summary", "agent-chain-summary");
  const body = el("div", "agent-chain-cards");
  details.append(summary, body);
  details.addEventListener("toggle", () => {
    if (details.open) agent.expanded.add(id);
    else agent.expanded.delete(id);
  });
  return { details, summary, body, look: "" };
}

function drawChainSummary(summary, chain) {
  const head = el("span", "agent-chain-head");
  head.append(el("span", "agent-chain-title", chain.title),
    el("span", "agent-step", `${chain.steps} step${chain.steps === 1 ? "" : "s"}`),
    el("span", "agent-chain-status", chain.status === "completed" ? "completed" : "ongoing"));
  if (chain.removable) head.append(removeChainButton(chain));
  summary.replaceChildren(head, el("span", "agent-chain-route muted", chain.route), el("span", "agent-chain-reason", chain.reason));
}

/** Takes the whole chain off the list, in two clicks: the first asks, the second removes. Clicking it
 *  doesn't open or close the chain. What was sent stays in its sessions. */
function removeChainButton(chain) {
  const b = el("button", "btn small agent-chain-remove", "Remove chain");
  b.type = "button";
  let armed = null;
  b.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!armed) {
      b.textContent = `Remove all ${chain.steps} step${chain.steps === 1 ? "" : "s"}?`;
      b.classList.add("armed");
      armed = setTimeout(() => { armed = null; b.textContent = "Remove chain"; b.classList.remove("armed"); }, 4000);
      return;
    }
    clearTimeout(armed);
    b.disabled = true;
    const r = await api.agent_remove_chain(chain.id);
    if (r && r.error) notify(r.error, "warning", 5);
    else notify(`Chain removed from the list (${r.removed} card${r.removed === 1 ? "" : "s"})`, "information", 3);
    agent.signature = "";
    loadAgent();
  });
  b.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); });
  return b;
}

// ------------------------------------------------------------------ the composer
// One bordered field docked under the cards: it grows with the request up to a cap, then scrolls inside.
// Enter is a new line, ⌘Enter (or Draft tasks) drafts. Drafting only makes cards; sending still waits for
// each card's approval. A refresh updates its toolbar, never the field itself (the typing and the cursor stay).

const SENDS = { anthropic: "the Anthropic API with your key", "claude-code": "Claude Code, with your plan",
                codex: "Codex, with your plan" };

function composer(data) {
  const box = el("div", "agent-composer");
  const area = el("textarea", "agent-request");
  area.rows = 1;
  area.placeholder = data.demo
    ? "Try a chain: In acme-api have Codex review the rate limiter, then in mobile-app have Claude add the retry it recommends."
    : "Describe the work, e.g. add a command palette to terminall and improve draft search in paperbell";
  area.spellcheck = true;
  area.setAttribute("aria-label", "Request for General Agent Chat");
  const privacy = el("div", "agent-privacy");
  privacy.id = "agent-privacy";
  privacy.hidden = true;
  area.setAttribute("aria-describedby", privacy.id);
  const bar = el("div", "agent-composer-bar");
  const provider = el("button", "btn agent-provider");
  provider.type = "button";
  provider.setAttribute("aria-expanded", "false");
  provider.setAttribute("aria-controls", privacy.id);
  provider.title = "What drafting sends, and to whom";
  provider.addEventListener("click", () => {
    privacy.hidden = !privacy.hidden;
    provider.setAttribute("aria-expanded", String(!privacy.hidden));
  });
  const project = button("Project…", () => pickProject(area, box), "small");
  project.classList.add("agent-pick-project");
  project.title = "Insert a project into the request (you can still edit it)";
  project.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") e.stopPropagation(); });
  const count = el("span", "agent-count muted");
  const hint = el("span", "agent-hint muted", "Enter: new line · ⌘Enter: draft");
  const draftButton = button("Draft tasks", () => draftAgent(), "primary");
  draftButton.classList.add("agent-draft");
  bar.append(provider, project, hint, count, micButton(area), draftButton);
  const grow = () => growField(area);
  const recount = () => {
    const c = counter(area.value, Number(area.dataset.max) || 4000);
    count.textContent = c.text;
    count.classList.toggle("over", c.over);
  };
  area.addEventListener("input", () => { grow(); recount(); });
  box.append(area, bar, privacy);
  box.refit = () => { grow(); recount(); };
  requestAnimationFrame(grow);
  return box;
}

/** The Project picker: the known repositories (two with one name told apart by their folder); the one
 *  picked is put into the request where the cursor was, as plain text the user can still edit. Routing
 *  works as always: a name two repositories share still asks which one is meant. */
async function pickProject(area, box) {
  const at = [area.selectionStart, area.selectionEnd];
  const data = await api.library_view();
  openPicker({
    anchor: box, title: "Project", restore: area, empty: "No project known yet — open a session in one first",
    items: projectChoices(data.projects || []),
    onPick: (p) => {
      const r = insertText(area.value, at[0], at[1], p.reference);
      area.value = r.value;
      area.focus();
      area.setSelectionRange(r.cursor, r.cursor);
      box.refit();
    },
  });
}

/** The composer's toolbar from the latest data: who drafts, the limit, whether a draft is under way. */
function updateComposer(box, data) {
  if (!data) return;
  const composerBox = box.querySelector(".agent-composer");
  const area = composerBox.querySelector(".agent-request");
  area.dataset.max = String(data.maxRequest || 4000);
  const sends = SENDS[data.provider];
  composerBox.querySelector(".agent-provider").textContent = `${data.providerLabel}${data.model ? " · " + data.model : ""} ⓘ`;
  composerBox.querySelector(".agent-privacy").textContent = sends
    ? `Drafting sends your request, your instructions and the names of the open projects to ${sends}. Transcripts, terminal output and code aren't sent. Drafting types nothing anywhere: each card is sent only once you approve it.`
    : "Drafted on this Mac by splitting the request by project name — nothing leaves it. Drafting types nothing anywhere: each card is sent only once you approve it.";
  settleDraft(data);
  const busy = data.drafting || Boolean(agent.pending);
  const draftButton = composerBox.querySelector(".agent-draft");
  draftButton.disabled = busy;
  draftButton.textContent = busy ? "Drafting…" : "Draft tasks";
  composerBox.classList.toggle("busy", busy);
  composerBox.refit();
}

// A request is drafted in the background: the field keeps it until the chat says how that went (emptied
// only if it worked and still holds what was sent), and no other request is let through meanwhile. A
// request is known by the id the bridge gave it, so the same text sent twice is still two, and another
// request's outcome is never taken for its own.
const submitDraft = oneAtATime(async (area) => {
  const text = area.value.trim();
  const problem = requestProblem(text, Number(area.dataset.max) || 4000);
  if (problem) { notify(problem, "warning", text ? 6 : 2); return; }
  const pending = agent.pending = { id: null, text, area, since: Date.now() };
  updateComposer(sheetBody(), agent.data);
  let r;
  try {
    r = await api.agent_draft(text);
  } catch (e) {
    r = { error: "The request couldn't be handed over — try again." };
  }
  if (r.error) {
    agent.pending = null;                            // it never started: the request stays to be fixed
    notify(r.error, "warning", 5);
    if (agent.data) updateComposer(sheetBody(), agent.data);
    return;
  }
  pending.id = r.id || "";
  agent.signature = "";
  loadAgent();
});

/** Settles a request being drafted once the chat has finished it: emptied when it worked, kept when not. */
function settleDraft(data) {
  const p = agent.pending;
  if (!p) return;
  const how = draftSettlement(p, data, p.area.value, Date.now());
  if (how === "wait") return;
  agent.pending = null;
  if (how === "clear") {
    p.area.value = "";
    const box = p.area.closest(".agent-composer");
    if (box) box.refit();
  }
}

async function draftAgent() {
  if (agent.view === "agents") { submitAgentForm(); return; }
  const area = sheetBody().querySelector(".agent-request");
  if (!area || agent.pending || (agent.data && agent.data.drafting)) return;
  await submitDraft(area);
}

function agentCard(card) {
  // an agent's step is compact: where it goes, the note and its goal show; the editable sections and the exact text
  // are one click away ("Review and edit the step"), open by itself when the step needs something from you
  const compact = Boolean(card.owner);
  const box = el("article", "agent-card state-" + card.state.replace(/\s+/g, "-") + (compact ? " compact" : ""));
  // a refresh that came while one of its fields had the focus is drawn once the focus leaves the card
  box.addEventListener("focusout", (e) => { if (!box.contains(e.relatedTarget)) agent.signature = ""; });
  const head = el("div", "agent-card-head");
  head.append(el("span", "agent-project", card.project || "no project"), el("span", "muted", card.root || ""),
    el("span", "agent-state", card.state));
  if (card.target) head.append(el("span", "tl-provider p-" + card.target.provider.toLowerCase(), card.target.provider));
  if (card.chain) head.prepend(el("span", "agent-step", `Step ${card.step} of ${card.steps}`));
  if (card.slot) head.prepend(el("span", "agent-step", card.slot.replace(/^./, (c) => c.toUpperCase()).replace("-", " ")));
  let shell = box;                                    // where the details go: the card itself, or its disclosure
  if (compact) {
    // one line says who takes it and where, with the session picker in it; the note that needs you, the goal
    // and the actions follow, so everything you act on is together. The fields and the exact text are behind
    // "Review and edit the step", which opens only when you open it, and scrolls inside itself.
    head.replaceChildren(el("span", "agent-project", card.slotLabel || card.project || "Step"));
    const route = routeSection(card);
    if (route.childElementCount) head.append(route);
    else head.append(el("span", "muted", card.target ? card.target.label : "no session yet"));
    head.append(el("span", "agent-state", card.state));
    box.append(head);
    const needs = !card.target || ["needs input", "blocked", "failed", "delivery uncertain"].includes(card.state);
    if (card.note && needs) box.append(el("div", "agent-card-note", card.note));
    box.append(el("div", "agent-card-goal", card.goal));
    const more = el("details", "agent-card-more");
    more.open = agent.opened.has(card.id);
    more.addEventListener("toggle", () => { if (more.open) agent.opened.add(card.id); else agent.opened.delete(card.id); });
    const body = el("div", "agent-card-more-body");
    more.append(el("summary", "", card.editable ? "Review and edit the step" : "The step as it was sent"), body);
    box.append(more);
    shell = body;
    if (card.note && !needs) shell.append(el("div", "agent-card-note", card.note));
  } else {
    box.append(head);
    if (card.note) box.append(el("div", "agent-card-note", card.note));
  }
  // the chain's approval sits on its first step, and again on the first unsent step if an edit took it back
  const firstUnsent = card.chain && (card.chainSteps || []).find((s) => !s.sent);
  if (card.chain && (card.step === 1 || (!card.chainMode && firstUnsent && firstUnsent.id === card.id))) box.append(chainApproval(card));

  // where it goes
  if (!compact) {
    const route = routeSection(card);
    if (route.childElementCount) box.append(route);
  }

  // what it says
  for (const [key, label, list] of CARD_SECTIONS) {
    const field = el("label", "agent-field");
    field.append(el("span", "agent-label", label + (list ? " (one per line)" : "")));
    const input = el(list ? "textarea" : "input", "agent-input");
    input.dataset.key = key;
    if (!list) input.type = "text";
    input.value = list ? card[key].join("\n") : card[key];
    if (list) input.rows = Math.max(2, card[key].length);
    input.disabled = !card.editable;
    input.addEventListener("change", async () => {
      const value = list ? input.value.split("\n") : input.value;
      const r = await api.agent_edit(card.id, { [key]: value });
      if (r.error) notify(r.error, "warning", 4);
      agent.signature = "";
      loadAgent();
    });
    field.append(input);
    shell.append(field);
  }
  if (card.assumptions.length) {
    const a = el("div", "agent-assumptions");
    a.append(el("span", "agent-label", "Assumptions — check them before approving"));
    const ul = el("ul");
    for (const x of card.assumptions) ul.append(el("li", "", x));
    a.append(ul);
    shell.append(a);
  }
  if (card.source && !compact) box.append(el("div", "agent-source muted", "From your request: “" + card.source + "”"));
  if (card.input) {                                   // shown in full: approving it means having seen it
    const answer = el("div", "agent-answer");
    answer.append(el("div", "agent-label", `Answer of step ${card.step - 1}, from ${card.inputFrom}: attached in full`
      + (card.inputCut ? ` (its first ${card.inputCut} characters didn't fit)` : "")), el("pre", "agent-prompt", card.input));
    shell.append(answer);
  }
  const done = !card.editable;                        // on its way or delivered: only what was sent matters
  if (!done) {
    shell.append(el("div", "agent-label", card.background
      ? "Exactly what the background run gets (it starts only after you approve it)"
      : "Exactly what will be typed (one line; Enter submits it after a check)"));
    shell.append(el("pre", "agent-prompt", card.prompt));
  }
  if (card.sent) {
    shell.append(el("div", "agent-label", done ? "Sent exactly this" : "Typed into the session earlier"));
    shell.append(el("pre", "agent-prompt" + (done ? "" : " earlier"), card.sent));
  }

  if (card.approvals.length) box.append(runApprovals(card));
  if (card.progress && card.background) box.append(runProgress(card));
  else if (card.progress) {
    const p = card.progress;
    const prog = el("div", "agent-progress");
    prog.append(el("span", "agent-label", "Task progress "),
      el("span", "", `${p.status}${p.doing ? " · " + p.doing : ""} · ${p.replies} repl${p.replies === 1 ? "y" : "ies"} since it was sent`));
    if (p.last) prog.append(el("div", "muted", "Latest: " + p.last));
    box.append(prog);
  }

  const actions = el("div", "agent-actions");
  box.dataset.chain = card.chain || "";
  if (card.approvable) {
    const again = card.state !== "awaiting approval";
    actions.append(approval(button(card.background ? (again ? "Approve again and run in the background" : "Approve and run in the background")
      : (again ? "Approve again and send" : "Approve and send"), (e) => approveCard(card, false, e.target), "primary"), card));
  }
  if (card.retry) actions.append(approval(button(card.background ? "Retry (I checked the project)" : "Retry (I checked the session)",
    (e) => approveCard(card, true, e.target)), card));
  if (card.stopping) { const b = button("Stopping…", () => {}); b.disabled = true; actions.append(b); }
  else if (card.running) actions.append(button("Stop the run", async (e) => {
    e.target.disabled = true;
    const r = await api.agent_run_stop(card.id);
    if (r.error) notify(r.error, "warning", 4);
    agent.signature = "";
    loadAgent();
  }));
  if (card.target && !card.background) actions.append(button("Timeline", () => { const key = card.target.sid; closeSheet(); select(key); setTimeout(() => showTimeline(false), 300); }));
  if (!compact && (card.editable || card.removable)) actions.append(button("Remove", async () => {
    const r = await api.agent_remove(card.id);
    if (r && r.error) notify(r.error, "warning", 4);
    loadAgent();
  }));
  box.append(actions);
  if (approvalsWait(card)) for (const b of box.querySelectorAll(".agent-actions button, .agent-chain button")) b.disabled = true;
  if (card.log.length && !compact) {
    const log = el("details", "agent-log");
    log.append(el("summary", "muted", "History"));
    for (const x of card.log) log.append(el("div", "muted", `${x.time} · ${x.state}${x.note ? " — " + x.note : ""}`));
    box.append(log);
  }
  return box;
}

/** What a background run asks to do, each with the full command or change, to allow or deny. */
function runApprovals(card) {
  const box = el("div", "agent-asks");
  for (const a of card.approvals) {
    const item = el("div", "agent-ask");
    item.append(el("div", "agent-label", `${card.target.provider} asks to ${a.title}`));
    if (a.detail) item.append(el("pre", "agent-prompt", a.detail));
    const decide = (allow) => async (e) => {
      for (const b of item.querySelectorAll("button")) b.disabled = true;
      const r = await api.agent_run_answer(card.id, a.id, allow);
      if (r.error) notify(r.error, "warning", 4);
      agent.signature = "";
      loadAgent();
    };
    const actions = el("div", "agent-actions");
    actions.append(button("Allow", decide(true), "primary"), button("Deny", decide(false)));
    item.append(actions);
    box.append(item);
  }
  return box;
}

/** A background run as it goes: what it does and writes, and its final answer once it is done. */
function runProgress(card) {
  const box = el("div", "agent-progress agent-run");
  const p = card.progress;
  const status = card.stopping ? "Stopping… (waiting for its processes to end)"
    : (p.status === "delivered" ? "finished" : p.status) + (p.doing && card.running ? " · " + p.doing : "");
  box.append(el("span", "agent-label", card.running ? "In the background " : "Background run "), el("span", "", status));
  if (card.cleanupUnverified) box.append(el("div", "agent-cleanup", "Cleanup unverified: terminALL couldn't list the processes it started, so this folder stays reserved while terminALL runs."));
  else if (card.cleanupIncomplete) box.append(el("div", "agent-cleanup", "Cleanup incomplete: some of its processes are still running, so this folder stays reserved until they end."));
  if (card.runLog.length) {
    const log = el("details", "agent-run-log");
    log.open = card.running;
    log.append(el("summary", "muted", `What it did (${card.runLog.length})`));
    for (const x of card.runLog) log.append(el("div", "run-" + x.kind, `${x.time} · ${x.kind} · ${x.text}`));
    box.append(log);
  }
  if (card.answer) box.append(el("div", "agent-label", "Its answer"), el("pre", "agent-prompt", card.answer));
  if (card.runChanges) box.append(runChanges(card.runChanges));
  return box;
}

/** What the worktree showed changed between the start and the end of the run: read-only, for review. */
function runChanges(c) {
  const box = el("div", "agent-run-changes");
  box.append(el("div", "agent-label", "Changes from this run"));
  if (c.state !== "complete") {
    box.append(el("div", "muted", (c.state === "incomplete" ? "Incomplete: " : "Unavailable: ") + c.reason));
    return box;
  }
  box.append(el("div", "muted", "Observed in the worktree between the start and the end of the run."));
  if (c.mixed && c.mixed.length) {
    const warn = el("div", "agent-run-mixed");
    warn.append(el("strong", "", "May include other changes. "), document.createTextNode(c.mixed.join(" ")));
    box.append(warn);
  }
  if (c.ambiguous) box.append(el("div", "agent-run-mixed", c.ambiguous));
  if (c.partial) box.append(el("div", "muted", "Not every uncommitted file could be compared exactly (too many of them, or git couldn't read them): the list may miss or add a file."));
  if (!c.commits.length && !c.files.length) {
    box.append(el("div", "muted", "No changes were observed."));
    return box;
  }
  if (c.commits.length) {
    const list = el("ul", "agent-run-commits");
    for (const x of c.commits) list.append(el("li", "", `${x.hash} ${x.subject}`));
    if (c.moreCommits) list.append(el("li", "muted", `and ${c.moreCommits} more`));
    box.append(el("div", "muted", `${c.commits.length + c.moreCommits} new commit${c.commits.length + c.moreCommits === 1 ? "" : "s"}`
      + (c.endBranch ? ` on ${c.endBranch}` : "")), list);
  }
  if (c.files.length) {
    const list = el("ul", "agent-run-files");
    for (const f of c.files) {
      const where = f.committed && f.uncommitted ? "committed, then changed again" : f.committed ? "committed" : "uncommitted";
      list.append(el("li", "", `${f.status} · ${f.old ? f.old + " → " : ""}${f.path} · ${where}`));
    }
    if (c.moreFiles) list.append(el("li", "muted", `and ${c.moreFiles} more`));
    box.append(el("div", "muted", `${c.files.length + c.moreFiles} file${c.files.length + c.moreFiles === 1 ? "" : "s"}`), list);
  }
  return box;
}

/** The chain's steps and where each goes, with its two approvals (on the first step's card). */
function chainApproval(card) {
  const box = el("div", "agent-chain");
  const ol = el("ol", "agent-chain-steps");
  const steps = card.chainSteps || [];
  for (const s of steps) {
    const li = el("li");
    const before = steps.find((x) => x.step === s.step - 1);
    const from = before && before.target ? before.target.label : `step ${s.step - 1}`;
    li.append(el("span", "", `${s.project}: `), el("span", s.target ? "" : "warn", s.target ? s.target.label : "choose a session"),
      el("span", "muted", s.step > 1 ? ` — receives the answer of ${from}` : ""));
    ol.append(li);
  }
  box.append(el("div", "agent-label", "A chain: each step's answer is attached to the next step"), ol);
  if (card.chainMode) {
    box.append(el("div", "agent-chain-mode", card.chainMode === "auto"
      ? "Approved to run automatically: each step is sent as soon as the one before it has answered."
      : "Approved: each step's prompt is sent after you approve it."));
    return box;
  }
  const approve = (mode) => async () => {
    if (pausedNow()) return;
    if (approvalsWait(card)) { notify("A session change is still being saved — approve after it", "warning", 3); return; }
    const r = await api.agent_approve_chain(card.chain, mode, card.chainRevision);
    if (r.error) notify(r.error, "warning", 5);
    else notify(mode === "auto" ? "Chain approved — step 1 is on its way" : "Chain approved — approve step 1 to send it", "information", 4);
    agent.signature = "";
    loadAgent();
  };
  const actions = el("div", "agent-actions");
  actions.append(approval(button("Approve chain", approve("steps"), "primary"), card),
    approval(button("Approve all and run automatically", approve("auto")), card));
  const forwards = steps.filter((s) => s.step > 1).map((s) => {
    const before = steps.find((x) => x.step === s.step - 1);
    return `${before && before.target ? before.target.label : "step " + (s.step - 1)}'s answer goes to ${s.target ? s.target.label : "step " + s.step}`;
  });
  box.append(actions, el("div", "muted", "Approve chain: you approve each step's prompt before it is sent. Run automatically: "
    + "every later step is sent without asking again — " + forwards.join("; ") + ". An answer that is too long and cut "
    + "still waits for your approval, and every send checks its session first. Editing a step takes this approval back."));
  return box;
}

/** Approves exactly what the card shows. An edit still in a field is saved first, and the new prompt
 *  shown for review instead of being sent unseen. */
async function approveCard(card, retry, buttonNode) {
  const node = agent.nodes.get(card.id);
  const dirty = {};
  for (const [key, , list] of CARD_SECTIONS) {
    const input = node && node.li.querySelector(`.agent-input[data-key="${key}"]`);
    if (!input) continue;
    const shown = list ? card[key].join("\n") : card[key];
    if (input.value !== shown) dirty[key] = list ? input.value.split("\n") : input.value;
  }
  if (Object.keys(dirty).length) {
    await api.agent_edit(card.id, dirty);
    agent.signature = "";
    await loadAgent();
    notify("Your edit is saved — check the new prompt, then approve it", "information", 4);
    return;
  }
  if (!card.target) { notify("Choose a session first", "warning", 3); return; }
  if (pausedNow()) return;
  if (approvalsWait(card)) { notify("A session change is still being saved — approve after it", "warning", 3); return; }
  if (buttonNode) buttonNode.disabled = true;
  const r = await api.agent_approve(card.id, card.prompt, card.target.sid, retry);
  if (r.error) notify(r.error, "warning", 5);
  agent.signature = "";
  loadAgent();
}

/** The project (when it has to be chosen) and the Session field: on every editable card, with the session
 *  routing chose selected, the other sessions that can take the card, and the chosen one marked
 *  Unavailable when it closed or changed. With no session to choose, it says what would make one. */
function routeSection(card) {
  const route = el("div", "agent-route");
  if (card.projects.length) {
    route.append(el("span", "muted", "Project "), choiceSelect(card.projects.map((p) => [p.root, p.label]), "", "Choose a project…",
      card.editable, (v) => {
        agent.redraw.add(card.id);                 // its Session field follows the project at once
        agent.refocus = card.id;
        return api.agent_project(card.id, v);
      }));
  }
  if (!card.editable && !card.target) return route;
  const label = el("label", "agent-session");
  const select = el("select", "agent-select");
  select.setAttribute("aria-label", "Session");
  const add = (value, text, disabled = false) => {
    const o = el("option", "", text);
    o.value = value;
    o.disabled = disabled;
    select.append(o);
    return o;
  };
  const target = card.target;
  if (!target) add("", card.choices.length ? "Choose a session…" : card.sessionHint || "No session can take it", true);
  else if (!target.available) add("", `Unavailable — ${target.label}`, true);
  else if (!card.choices.some((c) => c.sid === target.sid)) add(target.sid, target.label);   // on its way or delivered
  for (const c of card.choices) add(c.sid, c.label);
  select.value = target && target.available ? target.sid : "";
  select.disabled = !card.retargetable || !card.choices.length || agent.retargeting.has(card.id);
  select.addEventListener("change", () => { if (select.value) chooseSession(card, select.value, select); });
  select.addEventListener("blur", () => {          // options that changed while it was open come in now
    const fresh = agent.latest.get(card.id);
    const old = select.closest(".agent-route");
    if (fresh && old && !agent.retargeting.has(card.id) && JSON.stringify([fresh.choices, fresh.target, fresh.projects])
        !== JSON.stringify([card.choices, card.target, card.projects])) {
      old.replaceWith(routeSection(fresh));
      agent.signature = "";                         // and the rest of the card at the next refresh
    }
  });
  label.append(el("span", "muted", "Session "), select);
  route.append(label);
  const why = target && !target.available ? target.lost : (!card.choices.length && card.editable ? card.sessionHint : "");
  if (why) route.append(el("span", "agent-session-hint", why));
  return route;
}

/** A card's approval, or its chain's, waits while a session change of the card (or of a step of its
 *  chain) is being saved: it could otherwise approve the old destination. */
function approvalsWait(card) {
  if (agent.retargeting.has(card.id)) return true;
  return Boolean(card.chain) && (card.chainSteps || []).some((s) => agent.retargeting.has(s.id));
}

async function chooseSession(card, sid, select) {
  agent.retargeting.add(card.id);
  select.disabled = true;
  const box = select.closest(".agent-card");
  const locked = [...document.querySelectorAll(".agent-bulk button")];
  if (box) locked.push(...box.querySelectorAll(".agent-actions button, .agent-chain button"));
  if (card.chain) {
    for (const other of document.querySelectorAll(".agent-card")) {
      if (other.dataset.chain === card.chain) locked.push(...other.querySelectorAll(".agent-chain button, .agent-actions button"));
    }
  }
  for (const b of locked) b.disabled = true;
  let r;
  try {
    r = await api.agent_target(card.id, sid);
  } catch (e) {
    r = { error: "The session couldn't be changed: " + e };
  }
  agent.retargeting.delete(card.id);
  if (r && r.error) notify(r.error, "warning", 5);
  agent.signature = "";
  agent.redraw.add(card.id);                       // drawn again from the server, with its new options
  if (card.chain) for (const s of card.chainSteps || []) agent.redraw.add(s.id);
  agent.refocus = card.id;
  await loadAgent();
}

function choiceSelect(options, value, placeholder, enabled, onChange) {
  const select = el("select", "agent-select");
  if (!value) { const o = el("option", "", placeholder); o.value = ""; select.append(o); }
  for (const [v, label] of options) { const o = el("option", "", label); o.value = v; o.selected = v === value; select.append(o); }
  select.disabled = !enabled;
  select.addEventListener("change", async () => {
    if (!select.value) return;
    const r = await onChange(select.value);
    if (r && r.error) notify(r.error, "warning", 4);
    agent.signature = "";
    loadAgent();
  });
  return select;
}

function agentKey(e) {
  if (e.key === "Escape") { closeSheet(); return true; }
  return false;                                      // typing, Tab and the fields keep their keys
}

const MODELS = [["claude-opus-5-5", "Claude Opus 5.5 (default)"], ["claude-sonnet-5-5", "Claude Sonnet 5.5"],
                ["claude-haiku-5-5", "Claude Haiku 5.5"]];

// Who drafts the prompts. The two plan-based ones run the official claude and codex commands the user is
// already signed in to; the API one uses a key the user saves. None of them uses anyone else's account.
const PROVIDER_CHOICES = [
  ["claude-code", "Claude Code", "Your Claude plan, through the claude command you're signed in to. Each draft counts toward your plan's usage limits. No API key."],
  ["codex", "Codex", "Your ChatGPT plan, through the codex command you're signed in to. Each draft counts toward your plan's usage limits. No API key."],
  ["anthropic", "Claude API", "An Anthropic API key you add below. Each draft is billed to your Anthropic account."],
  ["fake", "Built-in splitter", "Splits the request by the project names it mentions. No AI, and nothing leaves this Mac."],
];
let agentInstructionsDraft = null;      // unsaved text in the instructions field survives a redraw
let agentRulesDraft = null;

/** The line added to the end of every prompt that is sent (by default: how to write commits). */
function rulesEditor(s, builtin, demo, save) {
  const saved = s.rules ?? builtin.defaultRules;
  const box = el("div", "group-wide");
  const area = el("textarea", "agent-instructions");
  area.maxLength = builtin.maxRules;
  area.rows = 3;
  area.disabled = demo;
  area.placeholder = "Nothing is added";
  area.setAttribute("aria-label", "Added to every prompt");
  area.value = agentRulesDraft ?? saved;
  const count = el("span", "pref-value");
  const saveButton = button("Save", async () => {
    agentRulesDraft = null;
    await save({ rules: area.value });
    notify("Saved: new cards end with it", "information", 3);
  }, "small primary");
  const back = button("Use the default", () => { area.value = builtin.defaultRules; update(); }, "link-button");
  const update = () => {
    const dirty = area.value !== saved;
    agentRulesDraft = dirty ? area.value : null;
    saveButton.disabled = !dirty;
    back.hidden = area.value === builtin.defaultRules;
    count.textContent = `${area.value.length} / ${builtin.maxRules}`;
  };
  area.addEventListener("input", update);
  update();
  const foot = el("div", "settings-actions");
  foot.append(saveButton, back, count);
  box.append(el("p", "pref-help", "Typed at the end of every card as \"Rules: …\", so each session reads it with its task. You see it in the card before you approve. Clear it to add nothing."), area, foot);
  return box;
}

async function agentSettings(page) {
  const s = config.settings.agent || { enabled: false, provider: "fake", model: "claude-opus-5-5", instructions: "" };
  const save = (change) => saveSettings({ ...config.settings, agent: { ...s, ...change } }).then(drawSettings);
  const demo = !config.savedTo;
  const [tools, builtin] = await Promise.all([agentTools || api.agent_tools(), api.agent_instructions()]);
  agentTools = tools;
  if (demo) page.append(el("p", "settings-callout", "In the demo it is always on and drafts with the built-in splitter. Two demo sessions (Codex in acme-api, Claude in mobile-app) play along, so you can try a chain; nothing is sent to a real terminal."));

  page.append(group("", field("Turn on", "Opens with g, or from the command palette.", toggle(demo || s.enabled, (on) => save({ enabled: on }), demo))));

  const choices = el("div", "providers");
  choices.setAttribute("role", "radiogroup");
  choices.setAttribute("aria-label", "Drafted by");
  for (const [id, title, about] of PROVIDER_CHOICES) {
    const installed = (id === "claude-code" || id === "codex") && !tools.demo ? tools[id] : true;
    const chosen = demo ? id === "fake" : s.provider === id;        // the demo always uses the splitter
    const option = el("label", "provider" + (chosen ? " chosen" : "") + (installed ? "" : " missing"));
    const radio = el("input");
    radio.type = "radio";
    radio.name = "agent-provider";
    radio.checked = chosen;
    radio.disabled = demo || !installed;
    radio.addEventListener("change", () => save({ provider: id }));
    const text = el("span", "provider-text");
    const head = el("span", "provider-head");
    head.append(el("span", "provider-name", title));
    if ((id === "claude-code" || id === "codex") && !tools.demo) {
      head.append(el("span", "pill" + (installed ? " ok" : " warn"), installed ? installed : "Not installed"));
    }
    text.append(head, el("span", "provider-about", about));
    if (!installed && !demo) {
      text.append(el("span", "provider-about", `Install it, sign in once by running ${id === "codex" ? "codex" : "claude"} in a terminal, then open Settings again.`));
    }
    option.append(radio, text);
    choices.append(option);
  }
  const wide = el("div", "group-wide bare");          // the choices are boxes of their own
  wide.append(choices);
  page.append(group("Drafted by", wide));

  const modelPicker = () => {
    const model = el("select");
    model.setAttribute("aria-label", "Model");
    for (const [m, name] of MODELS) {
      const o = el("option", "", name); o.value = m; o.selected = m === s.model; model.append(o);
    }
    model.addEventListener("change", () => save({ model: model.value }));
    return model;
  };
  if (s.provider === "claude-code" && !demo) {
    page.append(group("Claude Code", field("Model", "The model that drafts the task cards and supervises your agents. "
      + "It is set for every run, so it doesn't depend on Claude Code's own settings. Each run counts toward your plan.",
      modelPicker())));
  }
  if (s.provider === "anthropic" && !demo) {
    const model = modelPicker();
    const status = await api.agent_key_status();
    const keyRow = el("span", "agent-key");
    if (!status.available) {
      keyRow.append(el("span", "muted", "Keys can't be saved here."));
    } else if (status.saved) {
      keyRow.append(el("span", "pill ok", "Saved in your Keychain"), button("Remove", async () => { await api.agent_delete_key(); drawSettings(); }, "small"));
    } else {
      const input = el("input", "agent-key-input");
      input.type = "password";
      input.autocomplete = "off";
      input.placeholder = "sk-ant-…";
      input.setAttribute("aria-label", "Anthropic API key");
      keyRow.append(input, button("Save in Keychain", async () => {
        const r = await api.agent_save_key(input.value);
        input.value = "";
        if (r.error) notify(r.error, "warning", 5); else notify("Saved in your Keychain", "information", 3);
        drawSettings();
      }, "small"));
    }
    page.append(group("Claude API", field("Model", "", model),
      field("API key", "Kept in the macOS Keychain. It isn't written to the settings file or shown again.", keyRow)));
  }

  const language = el("select");
  language.setAttribute("aria-label", "Draft language");
  language.disabled = demo;
  for (const l of builtin.languages) {
    const o = el("option", "", l === "same" ? "The request's own language" : l);
    o.value = l; o.selected = l === builtin.language; language.append(o);
  }
  language.addEventListener("change", () => save({ language: language.value }));
  page.append(group("Drafts", field("Language", "The language task cards are written in. The built-in splitter keeps your words as they are.", language)));

  page.append(group("Added to every prompt", rulesEditor(s, builtin, demo, save)));

  const area = el("textarea", "agent-instructions");
  area.maxLength = builtin.max;
  area.rows = 4;
  area.spellcheck = false;
  area.disabled = demo;
  area.placeholder = "For example: Add or update tests for every change. Keep code comments in English.";
  area.setAttribute("aria-label", "Your instructions");
  area.value = agentInstructionsDraft ?? s.instructions ?? "";
  const count = el("span", "pref-value");
  const saveButton = button("Save instructions", async () => {
    agentInstructionsDraft = null;
    await save({ instructions: area.value });
    notify("Instructions saved", "information", 3);
  }, "small primary");
  const update = () => {
    const dirty = area.value !== (s.instructions || "");
    agentInstructionsDraft = dirty ? area.value : null;
    saveButton.disabled = !dirty;
    count.textContent = `${area.value.length} / ${builtin.max}`;
  };
  area.addEventListener("input", update);
  update();
  const own = el("div", "group-wide");
  const foot = el("div", "settings-actions");
  foot.append(saveButton, count);
  own.append(el("p", "pref-help", "Added after the built-in instructions in every draft, whoever drafts it. They shape the prompts; they aren't typed into your sessions on their own."), area, foot);
  const shownBuiltin = el("details", "builtin");
  shownBuiltin.append(el("summary", "", "Built-in instructions"), el("pre", "", builtin.builtin));
  const builtinRow = el("div", "group-wide");
  builtinRow.append(shownBuiltin);
  page.append(group("Instructions", own, builtinRow));

  page.append(el("p", "settings-note", "terminALL sends only your request, your instructions and the names of the open projects (Claude Code and Codex add their usual context of their own). Transcripts, terminal output and code aren't sent to whoever drafts; in a chain, a session's answer goes only to the next session. Nothing is typed into a session until you approve its card or its chain."));
}

export { agentKey, agentSettings, draftAgent, loadAgent, resetAgentTools, showAgent };
