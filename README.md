# Gates of Goonis 1000

A 6x5 pay-anywhere tumble slot for a party, starring Goonar. Play money only: **no real money, no payments, no accounts.**

Live: https://nicolailo50-cmyk.github.io/gates-of-goonis/

## Party mode
- Each player opens the link, types a name and presses **START 10 MINUTES**.
- Everyone gets 10 000 kr of play money. Bets 2-100 kr.
- When the timer hits 0 the current round finishes, then the game locks and shows the final screen
  (balance, biggest win, spins, session id and a check code). Highest balance wins.
- Reloading keeps the same balance and timer. Dropping below the smallest bet ends the player's game.
- Host tools: `?host=GOONIS` checks a player's code, `?reset=GOONIS` gives that phone a fresh session.

## Bet modes
| Mode | Cost | Effect |
|---|---|---|
| Normal | 1x bet | |
| Ante Bet | 1.25x | free spins twice as often; Buy is off |
| Buy Free Spins | 100x | next spin lands 4-6 scatters |
| Gooni Spin | 20x | at least one multiplier orb every spin, no scatters |

Every mode is tuned to 96.5% RTP by simulation (our own math model).

## Code
- `src/engine.js`: pure math engine (no DOM). Resolves a whole round instantly and returns the steps.
- `src/config.js`: every number (pays, prices, timers, bets, art). `src/weights.js`: tuned weights, written by the tuner.
- `src/session.js`: balance, timer, anti-restart, check code. `src/ui.js`: animation and screens.
- `test/engine.test.js`: unit tests (`npm test`).
- `sim/simulate.js`: Monte Carlo report per mode (`npm run sim`). `sim/tune.js`: re-tunes weights to 96.5% (`npm run tune`, ~20 min; `node sim/tune.js --fast` for a quick pass).

## Run locally
ES modules need a web server (opening the file directly will not work):

```bash
python3 -m http.server 8731
```

Then open http://localhost:8731.

## Deploy
GitHub Pages serves the `main` branch. Commit and push:

```bash
git push origin main
```
