# STRATEGY.md — Kestrel Ledger

## The bot in one paragraph

A Donchian breakout bot. Per asset (ETH, SOL, RAY quoted in BTC) it keeps the last 32
15-minute candles (8 hours). It **buys 30% of total holdings** when a candle **closes above
every high of the previous 32 candles** — an 8-hour high — and it **sells 100%** when a candle
**closes below every low of the previous 32 candles**, or when the close falls **8% under the
highest close since entry** (trailing stop). Otherwise it holds. That is the whole strategy:
no other indicator, no randomness, no clock.

## Why this shape

The score is `final BTC × (1 − worst drawdown)`. A loss avoided counts exactly as much as a
gain of the same size, and a deep drawdown taxes every BTC still to be made. So the strategy
is built around two facts, both measured on the dev window (1–4 Dec 2026, 288 steps):

1. **Few strong signals beat many weak ones.** The kit's momentum baseline (buy 20% on any up
   candle, sell on any down candle) trades **440 times**, pays 0.3% a side each time, and
   finishes at **0.62 BTC with a 21% drawdown** — it whipsaws itself to death on 15-minute
   noise. This bot trades **5 times** on the same window.
2. **Capital preservation is the strategy.** On the dev window played backwards (a ~9% falling
   market) this bot never buys once and keeps exactly **1.000 BTC**; a buy-and-hold bot on the
   same reversed window falls to **0.837 BTC**. In a market with no breakout, staying in BTC
   is the winning move.

## Parameters (chosen, not fitted to the decimal)

| Parameter | Value | Reason |
|---|---|---|
| Donchian window | 32 candles (8 h) | Long enough that a breakout means something; N=20–24 fired on noise and lost ~2% in the choppy first half of dev, N=40–48 entered too late and gave back upside. 32 sits in the flat middle of that range. |
| Entry size | 30% of total holdings | Three sequential 30% buys always fit the BTC balance; larger sizes (35–40%) added drawdown faster than they added final BTC. |
| Exit | 100% on channel-low break | When the trend breaks, the whole position goes — no lingering exposure. |
| Trailing stop | 8% under peak close since entry | Crash insurance for the unseen final window. It never fired on dev (exits there came from the channel low first); it exists so a gap-down cannot turn a winner into a deep drawdown. |

## Validation (offline simulator replicating the kit engine's exact integer math)

The simulator was validated against the kit's own grading of the momentum baseline:
simulator 0.620929 BTC / 440 trades vs kit 0.620892 BTC / 440 trades (same drawdown 21.20%).

| Window | Score | Final BTC | Worst DD | Trades |
|---|---|---|---|---|
| Dev full (1–4 Dec) | **1.0323 BTC** | 1.0521 | 1.89% | 5 |
| Dev first half | 0.9853 BTC | — | — | 3 |
| Dev second half | 1.0152 BTC | — | — | 2 |
| Dev reversed (falling market) | 1.0000 BTC | 1.0000 | 0.00% | 0 |
| Hold baseline (any window) | 1.0000 BTC | 1.0000 | 0.00% | 0 |
| Momentum baseline (dev full) | 0.6209 BTC | 0.7880 | 21.20% | 440 |
| Buy-and-hold 30% × 3 (dev full) | 1.0496 BTC | 1.0735 | 2.23% | 3 |
| Buy-and-hold 30% × 3 (reversed) | 0.8371 BTC | 0.9214 | 9.15% | 3 |

Buy-and-hold beats this bot on the dev window's strong uptrend (1.0496 vs 1.0323) — and
collapses on the reversed window (0.8371 vs 1.0000). The final window (11–14 Dec) is
unrecorded; this bot gives up ~1.7% of upside in a strong rally to avoid losing ~16% in a
fall. That trade is the point.

## Mechanics the bot relies on

- **Fill lag:** an order decided on a line fills at the *next* candle's open, so the bot
  tracks each pending order per asset and only counts itself as holding once the next line
  arrives exactly one step (15 min) later; a later line means the order was rejected.
- **Sizing safety:** a buy spends `floor(E × 30 / 100)`; with at most one pending buy per asset
  and three assets, three sequential buys always fit the BTC balance.
- **Determinism:** all comparisons are BigInt on the exact integer price strings; no floats,
  no randomness, no clock, no I/O besides stdin/stdout — the same candles always give the
  same decisions, as the two-run determinism check requires.
- **Warm-up:** the bot needs 32 candles of history before its first trade, so it cannot trade
  in the first 8 hours of the window. That is intentional: it has no evidence yet.
