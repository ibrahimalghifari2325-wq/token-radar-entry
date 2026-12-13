# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ibrahimalghifari2325-wq/token-radar-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ibrahimalghifari2325-wq/token-radar-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Every protocol that records no token, priced three ways by an ensemble fitted on the snapshot's own launched tokens — with full accounting of all 758 protocols, the model's validation scores on the page, risk flags, and what farming each one pays per hour.

## How the value is worked out

Implied value is an ensemble of three readings of the snapshot's figures, each fitted at runtime on the 128 protocols whose token already trades with a recorded market cap, cross-validated in five deterministic folds, and combined by inverse cross-validation error:

- **TVL multiple** — TVL × a base share calibrated to the median launched token, bent by 7-day growth (clamped −60%…+120%), maturity (0.6 at listing, 1.0 after 18 months with no token), category weight, and chain breadth. Stablecoin issuers are discounted hard: their TVL is mostly pegged supply, and a launch token captures fees, not the pile.
- **Category record** — TVL × the median market-cap/TVL of launched protocols in the same category, bent by growth and maturity.
- **Log regression** — log market cap regressed on log TVL, growth, age, and chains.

The page shows each model's cross-validated typical miss, rank correlation, and AUC, plus the spread between the three readings per protocol — where they disagree by 4× or more, the row is flagged and the implied value should be read as a wide range.

## Full accounting

All 758 snapshot protocols are accounted for: 198 pre-token launch candidates ranked (all 40 watchlist protocols covered), 144 pre-token protocols excluded with their reason listed (centralised venues, bridges, liquid-staking and wrapped or staked products, versioned copies), and 416 whose token already trades, listed as the reference set. Nothing is silently dropped. “Records no token” means DefiLlama's record carries no token — not proof that it has none.

## How to farm it

Every ranked row carries six concrete steps — bridge in, the core action for its category, a weekly rhythm, tracking points or quests, staying safe, and the arithmetic: estimated dollars per hour if the launch airdrops 5% of the implied value pro-rata across all TVL over an eight-week campaign, plus the deposit that clears $10/hour on those assumptions. Amounts scale with the protocol's TVL tier ($25–$250). Most launches pay nothing; the estimate is there to rank by, not to promise.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

Reads the sealed snapshot, writes `board.json`, `data.js`, `dashboard/` and `screenshots/` to the output directory, and `dossier.json` with the vendored make.fun library. Node 22, standard library only, no network, deterministic — two runs write byte-identical output. Open `out/dashboard/index.html` in a browser (served, so `../data.js` loads) to use the radar: search, filter by category or chain, sort by value or farm $/hour, pin up to three protocols to compare, and open any protocol's detail view for its three readings, risk flags, and farm plan.
