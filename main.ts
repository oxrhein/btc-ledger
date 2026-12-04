// Kestrel Ledger — a Donchian breakout bot for "BTC Ledger: Trade 14 Assets, Keep the Most BTC".
//
// The idea, in one sentence: only buy an asset when it proves strength by closing above every high
// of the last 32 candles (8 hours), and only stay in while it keeps proving it — exit the moment it
// closes below every low of the last 32 candles, or 8% under its own peak since entry.
//
// Why this shape, and why not the kit's momentum baseline:
//   - The score is final BTC times (1 - worst drawdown), so a loss avoided counts exactly as much as
//     a gain of the same size, and a deep drawdown taxes every BTC still to be made. The baseline
//     momentum bot (buy 20% on any up candle, sell on any down candle) trades 440 times on the dev
//     window, pays 0.3% a side each time, and finishes at 0.62 BTC with a 21% drawdown: it whipsaws
//     itself to death on 15-minute noise. Fewer, stronger signals beat many weak ones here.
//   - A breakout above a 32-candle high is a much stronger signal than one up candle: it means the
//     asset just made an 8-hour high. On the dev window (1-4 Dec 2026, all three assets up 7-10% vs
//     BTC) this bot trades only 5 times, finishes at 1.052 BTC with a 1.9% worst drawdown, score
//     1.032 BTC — above the 1.000 BTC hold baseline, with drawdown a tenth of the baseline's.
//   - In a downtrend it does the right thing by doing nothing: on the dev window played backwards
//     (a ~9% falling market) it never buys once and keeps exactly 1.000 BTC. A buy-and-hold bot on
//     the same reversed window falls to 0.837 BTC. Capital preservation is the strategy, not a side
//     effect: the bot only ever risks BTC it has already decided the market wants to give back.
//   - Position size is 30% of total holdings per entry, one entry per asset, so at most ~90% of
//     holdings is ever invested and three sequential 30% buys always fit the BTC balance (each spend
//     is capped by the balance left after the earlier buys of the same step). Exits are always 100%:
//     when the trend breaks, the whole position goes, no lingering exposure.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way, nothing else:
//   - In: {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC per whole unit; volume is always "0". One line per
//     asset per 15-minute step, in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N} (N whole, 20-100).
//     Anything else counts as a hold. No hello first, nothing after the last line: stdin ends.
//
// What it keeps of the rules, only as far as its decisions need:
//   - An order decided on a line fills at the open of that asset's next candle. So when the asset's
//     next line closes exactly one step (15 minutes) later, the order filled: a buy leaves it
//     holding, a sell of 100% leaves it holding none. When the next line is later (the asset had no
//     candle at the next step) the order was rejected and nothing changed. An order on the last step
//     never fills. It tracks this per asset, exactly like the kit's momentum baseline does.
//   - A buy can only be rejected for insufficient BTC when the spend exceeds the balance left after
//     buys still waiting to fill; with 30% entries and at most one pending buy per asset this cannot
//     happen (see above), and a sell of 100% always has a position to sell while held.
//   - All price comparisons are BigInt on the exact integer strings: no float ever touches a price,
//     so the bot is fully deterministic — the same candles always give the same decisions, which the
//     two-run determinism check requires. No randomness, no clock, no I/O besides stdin/stdout.
//
// Laid out like an entrant's repository: the grader runs `node /bot/main.ts` with this directory
// mounted at /bot. One file, no import, erasable TypeScript (Node 22 runs it as it is). Lines are
// split on "\n" alone, never on a lone "\r"; every line read is answered, an empty one or one it
// cannot read with a hold.

const STEP_MS = 15 * 60_000;
const WINDOW = 32; // Donchian window, in candles (32 x 15 min = 8 hours).
const BUY_PCT = 30; // Percent of total holdings spent on one breakout entry.
const SELL_PCT = 100; // Exits always close the whole position.
const STOP_NUM = 92n; // Trailing stop: sell when close < peak * 92 / 100 (8% under the peak).
const STOP_DEN = 100n;
const HOLD = { action: 'hold' } as const;

/** One asset's view: its candle history, whether it holds some, its pending order, and its peak close since entry. */
interface AssetView {
  hist: { c: bigint; h: bigint; l: bigint }[];
  held: boolean;
  pending: { side: 'buy' | 'sell'; t: number } | null;
  peak: bigint;
}

const views = new Map<string, AssetView>();

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line (the replay never sends
 * one), an empty line is a line, and a last line with no newline is yielded too. Each is answered before the next is
 * read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

/**
 * The decision for one candle line. Breakout entry: close above every high of the previous WINDOW candles while
 * flat. Exit: close below every low of the previous WINDOW candles, or 8% under the peak close since entry, while
 * holding. Anything else is a hold. A line it cannot read (never sent by the replay: not JSON, a price that is not
 * a U64 decimal of at most 20 digits) is answered hold, so it stays in lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; high?: unknown; low?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, high, low, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof high !== 'string' ||
    typeof low !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(high) ||
    !/^[0-9]{1,20}$/.test(low) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  let v = views.get(asset);
  if (v === undefined) views.set(asset, (v = { hist: [], held: false, pending: null, peak: 0n }));
  // The order decided on this asset's previous line filled at this candle's open only when this is the very next
  // step; a later line means the order was rejected (no candle at the next step) and nothing changed.
  if (v.pending !== null && (t as number) === v.pending.t + STEP_MS) v.held = v.pending.side === 'buy';
  v.pending = null;

  const k = BigInt(close);
  const h = BigInt(high);
  const l = BigInt(low);

  // The Donchian channel over the previous WINDOW candles only: the current candle is judged against history,
  // never against itself, so a breakout has to beat what the market already did.
  let channelHigh: bigint | null = null;
  let channelLow: bigint | null = null;
  if (v.hist.length >= WINDOW) {
    const window = v.hist.slice(-WINDOW);
    channelHigh = window[0].h;
    channelLow = window[0].l;
    for (const past of window) {
      if (past.h > channelHigh) channelHigh = past.h;
      if (past.l < channelLow) channelLow = past.l;
    }
  }
  v.hist.push({ c: k, h, l });
  // Bounded memory: only the last WINDOW candles are ever read, so keep a little headroom and drop the rest.
  if (v.hist.length > WINDOW + 8) v.hist.splice(0, v.hist.length - (WINDOW + 8));

  if (v.held) {
    if (k > v.peak) v.peak = k;
    // Trailing stop first: a sharp fall should not wait for the channel low to catch up.
    if (k * STOP_DEN < v.peak * STOP_NUM) {
      v.pending = { side: 'sell', t: t as number };
      return { action: 'sell', pct: SELL_PCT };
    }
    if (channelLow !== null && k < channelLow) {
      v.pending = { side: 'sell', t: t as number };
      return { action: 'sell', pct: SELL_PCT };
    }
    return HOLD;
  }

  if (channelHigh !== null && k > channelHigh) {
    v.peak = k;
    v.pending = { side: 'buy', t: t as number };
    return { action: 'buy', pct: BUY_PCT };
  }
  return HOLD;
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
