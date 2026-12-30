# Synthetic PA Radar

## Deployment model

This repository has two separate runtime paths:

- **Browser dashboard:** static site in `index.html`; it connects directly to Deriv public market-data WebSockets. Publish the repository with GitHub Pages (Settings → Pages → Deploy from branch → `main` → `/ (root)`) after merging the reviewed PR.
- **Scheduled Telegram scanner:** `scan.js` runs from GitHub Actions every 10 minutes and reads market data through the cTrader Open API. It is independent of the browser data feed. A signal seen in the dashboard may therefore differ from a server alert until feed parity is deliberately implemented.

## Required GitHub Actions secrets

Configure these under Settings → Secrets and variables → Actions → Repository secrets:

- `TG_TOKEN`: Telegram bot token.
- `TG_CHAT`: destination chat/channel ID.
- `CTRADER_CLIENT_ID`: cTrader Open API application client ID.
- `CTRADER_CLIENT_SECRET`: cTrader Open API application secret.
- `CTRADER_ACCESS_TOKEN`: valid cTrader OAuth access token.
- `CTRADER_ACCOUNT_ID`: numeric cTrader account ID authorized by that token.

The cTrader endpoint defaults to the **demo** environment (`wss://demo.ctraderapi.com:5036`). Do not change to a live endpoint until the account, symbol mapping, market data and alert outcomes have been verified in demo. Access tokens expire; refresh and replace the repository secret when required. Never put credentials in source files, commits, browser code, or issue comments.

Optional Actions variables:
- `ALERT_STAGES`: defaults to `TRIGGERED`.
- `ENTRY_ZONE`: entry zone half-width in R; defaults to `0.25`.

## First deployment checklist

1. Merge the reviewed PR only after all CI checks pass.
2. Add the required secrets above.
3. Enable GitHub Actions and allow workflow write access if the scanner is expected to commit `results.json`.
4. Run **Actions → PA Radar scan → Run workflow** with `test=true` to test Telegram delivery.
5. Run a normal scan with `DRY_RUN=1` locally only if using a trusted environment; never add secrets to a phone screenshot or public log.
6. Confirm the scheduled scanner completes, discovers the expected cTrader symbols, and writes results without API/auth errors.
7. Enable GitHub Pages for the dashboard and verify it on mobile.

## Validation and limitations

CI validates Node syntax, the embedded browser JavaScript syntax, and unit tests. Passing CI does **not** prove profitable performance, correct broker symbol coverage, real-time feed parity, Telegram delivery, or cTrader credentials. Run demo observation and out-of-sample performance validation before relying on alerts.

The radar is an analysis/alerting tool. It does not place orders. Scores are confluence ranks, not win probabilities or guarantees.


## CRT engine (H1 reference / M5 confirmation)

The active setup engine uses the last fully closed H1 candle as the reference range. A valid setup requires an H1 range raid and reclaim, M5 directional displacement, M5 BOS/CHoCH, and a subsequent POI retest/rejection. Signals below 70/100 are rejected. Wick and standalone Sweep setup generators have been removed; a reference-range raid is only an internal prerequisite of CRT and is never emitted as a standalone signal.

The scheduled cTrader scanner and browser dashboard use the same CRT sequence on their respective market-data feeds. The daily-pattern panel no longer generates legacy daily Wick/Sweep/Inside signals. This is a strategy change, not evidence of profitability; validate with out-of-sample data and demo observation.


## Strict pattern and AMD engine

The shared `pattern-engine.js` module is used by the browser dashboard and scheduled Node scanner. It adds confirmed-fractal wick anchors, three-touch line validation, an intermediate-candle body zero-cut check, ATR-buffered double-top/bottom and head-and-shoulders zones, rejection and breakout/retest entries, and a momentum-displacement override. The AMD state machine exposes `ACCUMULATION`, `MANIPULATION`, and `DISTRIBUTION`; distribution requires a subsequent opposite-side displacement after a sweep.

Default inputs:
- `Swing_Lookback = 3`
- `ATR_Buffer_Multiplier = 0.25`
- `Momentum_ATR_Factor = 1.5`
- `AMD_Min_Bars = 8`
- `Range_Multiplier = 1.2`
- `Sweep_Buffer = 0.15`

The browser chart exposes the four requested primary inputs in **Pattern / AMD inputs**. The scheduled scanner can override them with Actions environment variables `PA_SWING_LOOKBACK`, `PA_ATR_BUFFER_MULTIPLIER`, `PA_MOMENTUM_ATR_FACTOR`, and `PA_AMD_MIN_BARS`. These are pattern/structure rules, not validated probabilities. Confirmed fractals are only available after the right-side lookback bars have closed; no forming candle is used for signal generation.
