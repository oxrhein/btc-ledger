# Kestrel Ledger — Donchian breakout bot for the make.fun BTC Ledger bounty

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/oxrhein/btc-ledger/rank.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/oxrhein/btc-ledger/reward.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trading bot for the [make.fun BTC Ledger bounty](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4): it starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, judged on the BTC it keeps times (1 − worst drawdown).

## Strategy

Donchian breakout, one file, no dependencies (see [STRATEGY.md](STRATEGY.md) for the full reasoning):

- **Buy 30% of total holdings** when an asset closes above every high of its previous 32 candles (an 8-hour high).
- **Sell 100%** when it closes below every low of the previous 32 candles, or 8% under its peak close since entry (trailing stop).
- Otherwise hold — including in a falling market, where doing nothing keeps the full 1 BTC.

## Results on the dev window (1–4 Dec 2026, kit's own data)

| | Score | Final BTC | Worst drawdown | Trades |
|---|---|---|---|---|
| Kestrel Ledger | **1.0323 BTC** | 1.0521 | 1.89% | 5 |
| Hold (never trades) | 1.0000 BTC | 1.0000 | 0.00% | 0 |
| Momentum baseline (kit) | 0.6209 BTC | 0.7880 | 21.20% | 440 |

On the same window played backwards (a falling market) the bot never trades and keeps exactly 1.000 BTC, where buy-and-hold falls to 0.837 BTC.

## Run it

```sh
node main.ts
```

It reads one JSON candle per line on stdin (`{"asset":"ETH","t":…,"open":"…","high":"…","low":"…","close":"…","volume":"0"}`, prices in pBTC) and answers each line with one JSON decision (`{"action":"hold"}` or `{"action":"buy","pct":30}` / `{"action":"sell","pct":100}`) before the next line arrives. Node 22 stdlib only, no imports, no network, fully deterministic.
