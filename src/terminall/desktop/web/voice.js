// Voice input on the page, without the page: the ⌃⇧V key in its two modes, one recording at a time through
// the bridge (voice_start, voice_state, voice_stop, voice_cancel), and where the finished text may go.
// Also what the dictation bar inside the field shows (dictationView, wordsTail), where it sits in the field
// (barPlacement) and where a problem shows (problemPlacement), as data.
// Tested by tests/js/voice.test.mjs; app.js draws them and puts the text in a field.
//
// The text is only ever put into a field, for the user to edit and send: nothing here sends, types or
// drafts. A recording belongs to the field that had the cursor when it started; when that field is gone,
// or the composer now writes to another session, the text is offered back instead of going elsewhere.

export const POLL_MS = 150;            // ms between two questions about a running recording (the level the bar shows)
export const START_FAILED = "Voice input couldn't start. Try again.";
export const NOTHING_HEARD = "Nothing was heard.";

// The page's phases: "ready" (nothing running), "starting" (the bridge's idle: permissions, language and
// microphone are being checked), "listening", "transcribing", and the problems that stay until the next try.
export const PROBLEMS = ["error", "denied", "unavailable"];
const RUNNING = ["starting", "listening", "transcribing"];

/** ⌃⇧V, by the key's place (the letter Control and Shift give varies). */
export const isVoiceKey = (e) => e.code === "KeyV" && Boolean(e.ctrlKey && e.shiftKey) && !e.metaKey && !e.altKey;

/** An input method is composing: its keys are its own. */
export const composing = (e) => Boolean(e.isComposing || e.keyCode === 229);

const releases = (e) => e.code === "KeyV" || e.key === "Control" || e.key === "Shift";

/** What a key event does to voice input. `type`: "keydown" or "keyup"; `s`: { mode ("toggle" | "push"),
 *  phase, held (push mode: the key that started the recording is still down) }.
 *  Returns { action: "start" | "stop" | "cancel" | null, consume } (consume: the event is voice input's own). */
export function voiceKey(type, e, s) {
  const none = { action: null, consume: false };
  if (composing(e)) return none;
  const running = RUNNING.includes(s.phase);
  if (type === "keydown") {
    if (e.key === "Escape") return running ? { action: "cancel", consume: true } : none;
    if (isVoiceKey(e)) {
      if (e.repeat) return { action: null, consume: true };         // held down: macOS would repeat it into the field
      if (!running) return { action: "start", consume: true };
      if (s.mode === "toggle" && s.phase !== "transcribing") return { action: "stop", consume: true };
      return { action: null, consume: true };
    }
    // a key pressed while holding to talk, with Control or Shift already let go: the release was missed
    if (s.mode === "push" && s.held && running && !(e.ctrlKey && e.shiftKey)) return { action: "stop", consume: false };
    return none;
  }
  if (type === "keyup" && s.mode === "push" && s.held && running && releases(e)) return { action: "stop", consume: true };
  return none;
}

/** Which field a recording starting now writes into: `focused` (the field whose microphone was clicked, or the
 *  one with the cursor for ⌃⇧V) when it is the reply, General Agent Chat's request or another field that names
 *  itself for voice input (data-voice-name, and data-voice-key for whom it writes to, such as an agent's
 *  message field), else the message field of the selected row. `now`: { selected, selectedName, message,
 *  reply: {node, key, name} or null, agent (node or null) }. */
export function pinTarget(focused, now) {
  if (focused && now.reply && focused === now.reply.node) {
    return { kind: "reply", key: now.reply.key, node: focused, name: now.reply.name || "this session" };
  }
  if (focused && now.agent && focused === now.agent) {
    return { kind: "agent", key: null, node: focused, name: "General Agent Chat" };
  }
  const own = focused && focused.dataset;
  if (own && own.voiceName) return { kind: "field", key: own.voiceKey ?? null, node: focused, name: own.voiceName };
  return { kind: "message", key: now.selected ?? null, node: now.message, name: now.selectedName || "the selected row" };
}

const connected = (node) => Boolean(node) && node.isConnected !== false;

/** "insert" when `target` (pinned at the start) is still there and still writes to the same session;
 *  "offer" otherwise. The message field is shared by every row, so it takes the text only while the row it
 *  was pinned with is selected; a reply only while its view (the same field, the same session) is open. A field
 *  of its own (one agent's message field) only ever writes to its own, so it takes the text also while another
 *  agent is shown, until it says it is gone (data-voice-gone: the agent was removed or the chat closed). */
export function placement(target, now) {
  if (target && target.kind === "field") return target.node && target.node.dataset && !target.node.dataset.voiceGone ? "insert" : "offer";
  if (!target || !connected(target.node)) return "offer";
  if (target.kind === "message") {
    return now.message === target.node && (now.selected ?? null) === target.key ? "insert" : "offer";
  }
  if (target.kind === "reply") {
    return now.reply && now.reply.node === target.node && now.reply.key === target.key ? "insert" : "offer";
  }
  if (target.kind === "agent") return now.agent === target.node ? "insert" : "offer";
  return "offer";
}

/** A microphone level as the bar takes it: a number from 0 to 1, whatever the bridge sent. */
export function clampLevel(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

/** What dictation shows for a snapshot. Inside the field: a bar while a recording runs (starting: the
 *  bridge's idle; listening; transcribing), with the level (only while listening), the words heard so far,
 *  Cancel, and Done while it still listens. Above the field: a problem, with the bridge's own words and its
 *  two actions. Nothing once no recording runs (nothing started yet, done or cancelled). */
export function dictationView(s) {
  const phase = s && s.phase;
  const running = RUNNING.includes(phase);
  const problem = PROBLEMS.includes(phase);
  return {
    bar: running,
    problem,
    state: running || problem ? phase : "hidden",
    level: phase === "listening" ? clampLevel(s.level) : 0,
    partial: phase === "listening" || phase === "transcribing" ? String(s.partial || "") : "",
    message: problem ? String(s.message || START_FAILED) : "",
    done: phase === "listening" || phase === "starting",
    actions: problem ? ["retry", "dismiss"] : [],
  };
}

/** The newest words heard, at most `max` characters, cut at a word with "…" in front: the bar shows the
 *  end of what is being said, as it is said. */
export function wordsTail(text, max = 48) {
  const words = String(text || "").trim().replace(/\s+/g, " ");
  if (words.length <= max) return words;
  const tail = words.slice(words.length - max + 1);
  const space = tail.indexOf(" ");
  return "…" + (space > 0 && space < tail.length - 1 ? tail.slice(space + 1) : tail);
}

export const BAR_INSET = 6;            // px between the bar and the field's edges
export const EDGE = 12;                // px kept from the window's edges

/** Where the dictation bar (`bar`: {width, height}) sits: inside the field (`field`: its rect), at its
 *  right end: centred in a one-line field, at the bottom of a taller one, as a send button would be.
 *  The field keeps `room` px on its right for it, so the text never runs under it. With no field shown,
 *  at the bottom centre of the window. Returns { left, top, room, where: "inside" | "free" }. */
export function barPlacement(field, view, bar, inset = BAR_INSET) {
  if (!field) {
    return { left: Math.max(EDGE, (view.width - bar.width) / 2), top: view.height - EDGE - bar.height, room: 0, where: "free" };
  }
  const height = field.bottom - field.top;
  const tall = height >= bar.height * 2 + inset;
  const top = tall ? field.bottom - inset - bar.height : field.top + (height - bar.height) / 2;
  const left = Math.max(field.left + inset, field.right - inset - bar.width);
  return { left, top, room: Math.round(field.right - left + inset), where: "inside" };
}

/** Where a problem (`box`: {width, height}) shows: just above the field, its right edge with the field's,
 *  or below it when there is no room above (under the header, `view.top`); kept inside the window. */
export function problemPlacement(field, view, box, gap = 8) {
  if (!field) return { left: Math.max(EDGE, (view.width - box.width) / 2), top: view.height - EDGE - box.height, where: "free" };
  const roomAbove = field.top - gap - box.height >= (view.top || 0) + EDGE;
  const top = roomAbove ? field.top - gap - box.height : Math.min(field.bottom + gap, view.height - EDGE - box.height);
  const left = Math.min(Math.max(EDGE, field.right - box.width), view.width - EDGE - box.width);
  return { left: Math.max(EDGE, left), top, where: roomAbove ? "above" : "below" };
}

/** The recording controller. `opts`:
 *  - api: the bridge (or a function returning it); only its voice_* calls are used;
 *  - locale(), mode(): the settings when a recording starts; pin(field): its target, taken at that moment
 *    (field: the one whose microphone was clicked; none for ⌃⇧V);
 *  - onChange(snapshot): redraw dictation; onText(text, target): the finished words, once per recording;
 *  - wait(ms): the pause between polls (tests pass their own clock). */
export function createVoice(opts) {
  const bridge = () => (typeof opts.api === "function" ? opts.api() : opts.api);
  const wait = opts.wait || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const pollMs = opts.pollMs ?? POLL_MS;
  const onChange = opts.onChange || (() => {});
  const onText = opts.onText || (() => {});
  const locale = opts.locale || (() => "en-US");
  const mode = opts.mode || (() => "toggle");
  const pin = opts.pin || (() => null);

  let cur = null;          // the recording under way: { id (null until voice_start answers), locale, mode, target, stopWanted, stopped }
  let held = false;        // push to talk: the key is down
  let shown = { phase: "ready", level: 0, partial: "", message: "", locale: "" };

  const snapshot = () => ({ ...shown, mode: cur ? cur.mode : mode(), held, target: cur ? cur.target : null, recording: cur ? cur.id : null });
  const show = (change) => { shown = { ...shown, ...change }; onChange(snapshot()); };
  const end = () => { cur = null; held = false; };
  const quiet = (call) => { try { Promise.resolve(call()).catch(() => {}); } catch (e) { /* the bridge is gone: nothing to release */ } };

  async function start(field) {
    if (cur) return false;
    const rec = cur = { id: null, locale: locale(), mode: mode(), target: pin(field), stopWanted: false, stopped: false };
    show({ phase: "starting", level: 0, partial: "", message: "", locale: rec.locale });
    let r;
    try {
      r = await bridge().voice_start(rec.locale);
    } catch (e) {
      r = { error: START_FAILED };
    }
    if (cur !== rec) {                                  // cancelled while it was starting: let its microphone go
      if (r && r.id) quiet(() => bridge().voice_cancel(r.id));
      return false;
    }
    if (!r || r.error || !r.id) {
      end();
      show({ phase: "error", level: 0, partial: "", message: (r && r.error) || START_FAILED });
      return false;
    }
    rec.id = r.id;
    apply(rec, r);
    if (cur === rec && rec.stopWanted) await stop();    // let go before the bridge answered
    if (cur === rec) poll(rec);
    return true;
  }

  async function poll(rec) {
    while (cur === rec) {
      await wait(pollMs);
      if (cur !== rec) return;
      let r;
      try {
        r = await bridge().voice_state(rec.id);
      } catch (e) {
        continue;                                       // a lost answer: ask again
      }
      apply(rec, r);
    }
  }

  async function stop() {
    const rec = cur;
    held = false;
    if (!rec) return;
    if (!rec.id) { rec.stopWanted = true; return; }
    if (rec.stopped) return;
    rec.stopped = true;
    show({ phase: "transcribing", level: 0 });
    let r;
    try {
      r = await bridge().voice_stop(rec.id);
    } catch (e) {
      return;                                           // the next poll says how it went
    }
    apply(rec, r);
  }

  function cancel() {
    const rec = cur;
    end();
    if (!rec) return false;
    if (rec.id) quiet(() => bridge().voice_cancel(rec.id));
    show({ phase: "ready", level: 0, partial: "", message: "" });
    return true;
  }

  /** A state from the bridge, applied only to the recording it is about. */
  function apply(rec, r) {
    if (cur !== rec || !r) return;
    if (r.error) {                                      // the bridge no longer knows it
      end();
      show({ phase: "error", level: 0, partial: "", message: r.error });
      return;
    }
    if (r.id !== rec.id) return;
    const state = r.state;
    if (state === "idle") show({ phase: rec.stopped ? "transcribing" : "starting" });
    else if (state === "listening") {
      if (!rec.stopped) show({ phase: "listening", level: Number(r.level) || 0, partial: r.partial || "" });
    } else if (state === "transcribing") {
      rec.stopped = true;                               // also when it stopped by itself after the longest wait
      show({ phase: "transcribing", level: 0, partial: r.partial || "", message: r.message || "" });
    } else if (state === "done") {
      end();
      const text = String(r.text || "").trim();
      show({ phase: "ready", level: 0, partial: "", message: text ? r.message || "" : r.message || NOTHING_HEARD });
      if (text) onText(text, rec.target);
    } else if (state === "cancelled") {
      end();
      show({ phase: "ready", level: 0, partial: "", message: "" });
    } else if (PROBLEMS.includes(state)) {
      end();
      show({ phase: state, level: 0, partial: "", message: r.message || START_FAILED });
    }
  }

  return {
    snapshot,
    start,
    stop,
    cancel,
    running: () => cur !== null,
    /** A keydown or keyup; true when the event is voice input's (the caller stops it there). */
    key(type, e) {
      const k = voiceKey(type, e, { mode: cur ? cur.mode : mode(), phase: shown.phase, held });
      if (k.action === "start") {
        held = mode() === "push";                       // before start(), so its first redraw knows
        start();
      } else if (k.action === "stop") stop();
      else if (k.action === "cancel") cancel();
      return k.consume;
    },
    /** The window lost the focus or was hidden: a key release may never come, so a recording is dropped. */
    blur() { return cancel(); },
    /** A field's microphone was clicked: start dictating into `field`, stop (toggle-like in either mode), or try
     *  again after a problem. */
    click(field) {
      if (!cur) return start(field);
      if (!cur.stopped) return stop();
      return null;
    },
    /** Forgets a problem or a note once it has been read. */
    dismiss() { if (!cur && (shown.message || PROBLEMS.includes(shown.phase))) show({ phase: "ready", message: "" }); },
  };
}
