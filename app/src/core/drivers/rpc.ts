// A JSON-RPC connection over lines of text, as Codex's server speaks it on its standard input and output: requests
// both ways (each answered by its id) and notifications. The lines come and go through a wire, so tests use a fake.

/** Where the lines go and come from. */
export interface LineWire {
  send(line: string): void;
  onLine(listener: (line: string) => void): void;
  /** The other end went away (`why`: what it said last, if anything). */
  onClose(listener: (why: string) => void): void;
  close(): void;
}

/** What the other end sends that isn't an answer. */
export interface RpcHandlers {
  notification(method: string, params: unknown): void;
  /** A request; what it resolves to is the answer, a rejection becomes an error answer. */
  request(method: string, params: unknown, id: string | number): Promise<unknown>;
  closed(why: string): void;
}

type Message = { id?: string | number; method?: string; params?: unknown; result?: unknown; error?: { message?: string; code?: unknown; data?: unknown } };

/** An error answer, with its code and data kept so what it means can be read from them (whether a sign-in is
 *  needed); only the message is ever shown, and only after it was made safe. */
export class RpcError extends Error {
  override name = "RpcError";
  constructor(message: string, readonly code?: number, readonly data?: unknown) {
    super(message);
  }
}

export class RpcConnection {
  private next = 1;
  private readonly waiting = new Map<string | number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private ended = false;

  /** `agent`: who is at the other end, as its errors name it. */
  constructor(private readonly wire: LineWire, private readonly handlers: RpcHandlers, private readonly agent = "Codex") {
    wire.onLine((line) => this.take(line));
    wire.onClose((why) => this.end(why));
  }

  request(method: string, params: unknown): Promise<unknown> {
    if (this.ended) return Promise.reject(new Error(`${this.agent} isn't running.`));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.wire.send(JSON.stringify({ id, method, params }));
    });
  }

  notify(method: string, params?: unknown): void {
    if (!this.ended) this.wire.send(JSON.stringify(params === undefined ? { method } : { method, params }));
  }

  close(): void {
    this.wire.close();
    this.end("");
  }

  private take(line: string): void {
    let m: Message;
    try { m = JSON.parse(line) as Message; } catch { return; }          // not a message: ignored
    if (typeof m !== "object" || m === null) return;
    if (m.method && m.id !== undefined) { this.answer(m.id, m.method, m.params); return; }
    if (m.method) { this.handlers.notification(m.method, m.params); return; }
    if (m.id === undefined) return;
    const waiting = this.waiting.get(m.id);
    if (!waiting) return;
    this.waiting.delete(m.id);
    if (m.error) {
      const { message, code, data } = m.error;
      waiting.reject(new RpcError(typeof message === "string" && message ? message : `${this.agent} refused it.`,
        typeof code === "number" ? code : undefined, data));
    }
    else waiting.resolve(m.result);
  }

  private answer(id: string | number, method: string, params: unknown): void {
    this.handlers.request(method, params, id).then(
      (result) => { if (!this.ended) this.wire.send(JSON.stringify({ id, result: result ?? {} })); },
      (e: unknown) => { if (!this.ended) this.wire.send(JSON.stringify({ id, error: { code: -32601, message: e instanceof Error ? e.message : String(e) } })); },
    );
  }

  private end(why: string): void {
    if (this.ended) return;
    this.ended = true;
    for (const { reject } of this.waiting.values()) reject(new Error(why || `${this.agent} stopped.`));
    this.waiting.clear();
    this.handlers.closed(why);
  }
}
