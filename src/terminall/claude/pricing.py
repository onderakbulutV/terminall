"""API-equivalent cost of Claude Code usage records.

Prices are $/MTok as (input, output, cache_read). Cache writes cost 1.25x input for the 5-minute TTL
and 2x input for the 1-hour TTL. These are estimates for comparison: a Max plan has no per-token charge.
"""
from __future__ import annotations


PRICES = {
    "claude-fable-5-2": (8, 40, 0.20), "claude-mythos-5-2": (8, 40, 0.20),
    "claude-fable-5-1": (10, 50, 0.25), "claude-mythos-5-1": (10, 50, 0.25),
    "claude-fable-5": (10, 50, 1.0), "claude-mythos-5": (10, 50, 1.0),
    "claude-opus-5-5": (4, 20, 0.20), "claude-opus-5": (5, 25, 0.50),
    "claude-opus-4-8": (5, 25, 0.50), "claude-opus-4-7": (5, 25, 0.50),
    "claude-opus-4-6": (5, 25, 0.50), "claude-opus-4-5": (5, 25, 0.50),
    "claude-opus-4-1": (15, 75, 1.50), "claude-opus-4": (15, 75, 1.50),
    "claude-sonnet-5-5": (2, 10, 0.10), "claude-sonnet-5": (2, 10, 0.20),
    "claude-sonnet-4-6": (3, 15, 0.30), "claude-sonnet-4-5": (3, 15, 0.30),
    "claude-sonnet-4": (3, 15, 0.30),
    "claude-haiku-5-5": (0.10, 0.50, 0.01), "claude-haiku-4-5": (1, 5, 0.10),
    "claude-3-5-haiku": (0.8, 4, 0.08),
}

_PRICE_KEYS = sorted(PRICES, key=len, reverse=True)


def set_price(model: str, price: tuple[float, float, float]) -> None:
    """Adds or replaces a model's price (from the config file's [prices] section)."""
    global _PRICE_KEYS
    PRICES[model] = price
    _PRICE_KEYS = sorted(PRICES, key=len, reverse=True)

def price_for(model: str):
    m = (model or "").split("[")[0]
    for k in _PRICE_KEYS:
        if m == k or m.startswith(k + "-"):
            return PRICES[k]
    return None

def usage_cost(model: str, u: dict, speed: str | None = None) -> float:
    p = price_for(model)
    if not p:
        return 0.0
    inp, out, cr = p
    cc = u.get("cache_creation") or {}
    w1 = cc.get("ephemeral_1h_input_tokens", 0) or 0
    w5 = cc.get("ephemeral_5m_input_tokens", 0) or 0
    if not cc:
        w5 = u.get("cache_creation_input_tokens", 0) or 0
    i = u.get("input_tokens", 0) or 0
    r = u.get("cache_read_input_tokens", 0) or 0
    o = u.get("output_tokens", 0) or 0
    if (model or "").startswith("claude-haiku-5-5") and i + r + w1 + w5 > 100_000:
        inp, out, cr = 0.50, 2.50, 0.05
    c = (i * inp + o * out + r * cr + w5 * inp * 1.25 + w1 * inp * 2.0) / 1e6
    return c * 2 if speed == "fast" else c

def message_cost(msg: dict) -> tuple[float, int, int]:
    """(cost, output tokens, total tokens) — advisor iterations included."""
    model = msg.get("model") or ""
    u = msg.get("usage") or {}
    speed = u.get("speed")
    its = u.get("iterations") or []
    parts = []
    if its:
        for it in its:
            parts.append((it.get("model") or model, it))
    else:
        parts.append((model, u))
    cost = out = tot = 0
    for m, x in parts:
        cost += usage_cost(m, x, speed)
        o = x.get("output_tokens", 0) or 0
        out += o
        tot += o + (x.get("input_tokens", 0) or 0) + (x.get("cache_read_input_tokens", 0) or 0) \
            + (x.get("cache_creation_input_tokens", 0) or 0)
    return cost, out, tot
