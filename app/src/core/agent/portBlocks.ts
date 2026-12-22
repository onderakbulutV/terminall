// A range of ports for each step that runs beside another, so their servers and tests don't meet on one port.
import { createServer } from "node:net";

export const PORTS_EACH = 10;
const FIRST = 42_000, BLOCKS = 200;

export class PortBlocks {
  private readonly taken = new Set<number>();

  constructor(private readonly open: (port: number) => Promise<boolean> = canListen) {}

  /** The first port of a free range, held until release(); 0 when there is none. */
  async take(): Promise<number> {
    for (let i = 0; i < BLOCKS; i++) {
      const first = FIRST + i * PORTS_EACH;
      if (this.taken.has(first)) continue;
      this.taken.add(first);                                // held while it is looked at: two steps ask at once
      const free = await Promise.all(Array.from({ length: PORTS_EACH }, (_, n) => this.open(first + n)));
      if (free.every(Boolean)) return first;
      this.taken.delete(first);
    }
    return 0;
  }

  /** Holds a range handed out before a restart. */
  hold(first: number): void {
    if (first) this.taken.add(first);
  }

  release(first: number): void {
    this.taken.delete(first);
  }
}

export const lastPort = (first: number): number => first + PORTS_EACH - 1;

export function portEnv(first: number): Record<string, string> {
  return first ? { TERMINALL_PORT: String(first), TERMINALL_PORT_LAST: String(lastPort(first)) } : {};
}

function canListen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen({ port, host: "127.0.0.1", exclusive: true }, () => server.close(() => resolve(true)));
  });
}
