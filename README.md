# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ibrahimalghifari2325-wq/token-radar-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ibrahimalghifari2325-wq/token-radar-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Every protocol that records no token, ranked by what its launch would be worth — and how to farm it.

## How the value is worked out

Implied value = TVL × 0.30 × growth × maturity × category × chain breadth, where:

- **growth** is the protocol's 7-day TVL change (clamped to −60%…+120%), so a growing protocol is worth more than a shrinking one at the same size;
- **maturity** rises from 0.6 at listing to 1.0 after 18 months running with no token — a launch that has been a long time coming is worth more than a fresh listing;
- **category** weights the kind of protocol (lending, exchanges and derivatives above 1; bridges, liquid staking and centralised venues below 1);
- **chain breadth** adds 2% per chain, up to 6 chains.

The board ranks the 200 strongest pre-token protocols: all 40 on the snapshot's watchlist plus the 160 best below the $50,000,000 floor. Protocols whose token already trades are listed separately as a reference strip, never ranked. “Records no token” means DefiLlama's record carries no token — not proof that it has none. Implied values are this radar's own claim, never a promise of a launch or a price.

## How to farm it

Every row carries five concrete steps — bridge in, the core action for its category, a weekly rhythm, tracking points or quests, and staying safe — each with what it costs and how long it takes. Amounts scale with the protocol's TVL tier ($25–$250).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

Reads the sealed snapshot, writes `board.json`, `data.js`, `dashboard/` and `screenshots/` to the output directory, and `dossier.json` with the vendored make.fun library. Node 22, standard library only, no network. Open `out/dashboard/index.html` in a browser (served, so `../data.js` loads) to use the radar: search, filter by category or chain, sort, and open any protocol's detail view for its value breakdown and farm plan.
