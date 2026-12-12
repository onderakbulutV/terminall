// API-equivalent cost of Claude Code usage records. Prices are $/MTok as [input, output, cache read]. Cache
// writes cost 1.25x input for the 5-minute TTL and 2x input for the 1-hour TTL. These are estimates for
// comparison: a Max plan has no per-token charge.

export type Price = readonly [input: number, output: number, cacheRead: number];
export type PriceTable = Readonly<Record<string, Price>>;

export const PRICES: PriceTable = {
  "claude-fable-5-2": [8, 40, 0.2], "claude-mythos-5-2": [8, 40, 0.2],
  "claude-fable-5-1": [10, 50, 0.25], "claude-mythos-5-1": [10, 50, 0.25],
  "claude-fable-5": [10, 50, 1.0], "claude-mythos-5": [10, 50, 1.0],
  "claude-opus-5-5": [4, 20, 0.2], "claude-opus-5": [5, 25, 0.5],
  "claude-opus-4-8": [5, 25, 0.5], "claude-opus-4-7": [5, 25, 0.5],
  "claude-opus-4-6": [5, 25, 0.5], "claude-opus-4-5": [5, 25, 0.5],
  "claude-opus-4-1": [15, 75, 1.5], "claude-opus-4": [15, 75, 1.5],
  "claude-sonnet-5-5": [2, 10, 0.1], "claude-sonnet-5": [2, 10, 0.2],
  "claude-sonnet-4-6": [3, 15, 0.3], "claude-sonnet-4-5": [3, 15, 0.3],
  "claude-sonnet-4": [3, 15, 0.3],
  "claude-haiku-5-5": [0.1, 0.5, 0.01], "claude-haiku-4-5": [1, 5, 0.1],
  "claude-3-5-haiku": [0.8, 4, 0.08],
};

/** The usage fields of one message (or one iteration of it), as Claude Code writes them. */
export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_1h_input_tokens?: number; ephemeral_5m_input_tokens?: number };
  iterations?: (Usage & { type?: string; model?: string })[];
  speed?: string;
}

export interface MessageCost {
  cost: number;
  output: number;
  total: number;
}

/** A model's price: an exact name, or a dated or suffixed version of one ("claude-opus-5-5[1m]"). */
export function priceFor(model: string, prices: PriceTable = PRICES): Price | null {
  const name = (model || "").split("[")[0];
  const keys = Object.keys(prices).sort((a, b) => b.length - a.length);
  const key = keys.find((k) => name === k || name.startsWith(k + "-"));
  return key ? prices[key] : null;
}

const n = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

export function usageCost(model: string, usage: Usage, speed?: string, prices: PriceTable = PRICES): number {
  const price = priceFor(model, prices);
  if (!price) return 0;
  let [input, output, cacheRead] = price;
  const created = usage.cache_creation;
  const write1h = created ? n(created.ephemeral_1h_input_tokens) : 0;
  const write5m = created ? n(created.ephemeral_5m_input_tokens) : n(usage.cache_creation_input_tokens);
  const fresh = n(usage.input_tokens);
  const read = n(usage.cache_read_input_tokens);
  if ((model || "").startsWith("claude-haiku-5-5") && fresh + read + write1h + write5m > 100_000) {
    [input, output, cacheRead] = [0.5, 2.5, 0.05];          // the long-context price
  }
  const cost =
    (fresh * input + n(usage.output_tokens) * output + read * cacheRead + write5m * input * 1.25 + write1h * input * 2) / 1e6;
  return speed === "fast" ? cost * 2 : cost;
}

/** Cost, output tokens and total tokens of one assistant message, advisor iterations included. */
export function messageCost(message: { model?: string; usage?: Usage }, prices: PriceTable = PRICES): MessageCost {
  const model = message.model || "";
  const usage = message.usage || {};
  const parts = usage.iterations?.length ? usage.iterations.map((it) => [it.model || model, it] as const) : [[model, usage] as const];
  let cost = 0, output = 0, total = 0;
  for (const [m, u] of parts) {
    cost += usageCost(m, u, usage.speed, prices);
    const out = n(u.output_tokens);
    output += out;
    total += out + n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens);
  }
  return { cost, output, total };
}
