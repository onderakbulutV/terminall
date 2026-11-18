import time

from terminall.claude.pricing import message_cost, price_for, usage_cost
from terminall.formatting import ago, fmt_dur, fmt_tok, one_line, spark_counts


def test_durations_and_ages():
    assert fmt_dur(12) == "12s"
    assert fmt_dur(185) == "3m 5s"
    assert fmt_dur(7 * 3600 + 42 * 60) == "7h 42m"
    now = time.time()
    assert ago(now - 30, now) == "30s"
    assert ago(now - 2 * 86400, now) == "2d"
    assert ago(0) == "-"


def test_token_counts_and_text():
    assert fmt_tok(950) == "950"
    assert fmt_tok(12_300) == "12.3K"
    assert fmt_tok(1_700_000) == "1.7M"
    assert one_line("a\n  b   c", 20) == "a b c"
    assert one_line("x" * 30, 10) == "x" * 9 + "…"


def test_spark_counts_buckets_oldest_first():
    now = 1000.0
    assert spark_counts([now - 10, now - 10, now - 1790], now, n=3, span=1800) == [1, 0, 2]


def test_price_lookup_handles_suffixes():
    assert price_for("claude-opus-5-5") == price_for("claude-opus-5-5[1m]")
    assert price_for("unknown-model") is None


def test_usage_cost_includes_cache_writes():
    u = {"input_tokens": 1_000_000, "output_tokens": 0, "cache_read_input_tokens": 0,
         "cache_creation": {"ephemeral_1h_input_tokens": 1_000_000, "ephemeral_5m_input_tokens": 0}}
    inp = price_for("claude-opus-5-5")[0]
    assert usage_cost("claude-opus-5-5", u) == inp + 2 * inp   # input + 1h write at 2x


def test_message_cost_counts_advisor_iterations():
    msg = {"model": "claude-opus-5-5", "usage": {"iterations": [
        {"type": "message", "input_tokens": 0, "output_tokens": 1_000_000},
        {"type": "advisor_message", "model": "claude-fable-5-2", "input_tokens": 0, "output_tokens": 1_000_000},
    ]}}
    cost, out, _ = message_cost(msg)
    assert out == 2_000_000
    assert cost == price_for("claude-opus-5-5")[1] + price_for("claude-fable-5-2")[1]


def test_usage_window_opens_with_the_first_message_after_a_gap():
    from terminall.claude.usage import current_window, floor_hour
    H = 3600
    base = floor_hour(1_800_000_000) + 600          # 10 past some hour
    msgs = [base, base + H, base + 2 * H]
    assert current_window(msgs, base + 3 * H, 5 * H) == (base - 600, base - 600 + 5 * H)
    assert current_window(msgs, base + 5 * H, 5 * H) is None       # ended: the next message opens one
    later = msgs + [base + 6 * H]                                  # first message after the window ended
    assert current_window(later, base + 6 * H + 60, 5 * H)[0] == base - 600 + 6 * H
    assert current_window([], base, 5 * H) is None
