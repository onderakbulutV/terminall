// Every terminal's output arrives on one channel. One listener hands each piece to its own terminal, instead of
// every terminal listening and dropping the pieces that aren't its own. DOM-free, tested in node.
import type { TerminalApi } from "@shared/terminal";

type Routes = { handlers: Map<string, (data: string) => void>; stop: () => void };
const routes = new WeakMap<Pick<TerminalApi, "onData">, Routes>();

/** Hands the output of terminal `id` to `handler` until the returned function is called. */
export function routeOutput(api: Pick<TerminalApi, "onData">, id: string, handler: (data: string) => void): () => void {
  let r = routes.get(api);
  if (!r) {
    const handlers = new Map<string, (data: string) => void>();
    r = { handlers, stop: api.onData((from, data) => handlers.get(from)?.(data)) };
    routes.set(api, r);
  }
  const own = r;
  own.handlers.set(id, handler);
  return () => {
    if (own.handlers.get(id) !== handler) return;
    own.handlers.delete(id);
    if (!own.handlers.size) {                       // the last terminal closed: nothing listens any more
      own.stop();
      routes.delete(api);
    }
  };
}
