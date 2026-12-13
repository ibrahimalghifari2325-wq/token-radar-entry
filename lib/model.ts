// Token Radar's own model, version 3 (Node 22, standard library only).
//
// It reads the sealed DefiLlama snapshot, scores every protocol that records no
// token with an ensemble value model built from the snapshot's own figures, and
// writes the ranked board plus the dashboard's data. Nothing here is copied from
// the kit's starter: the model, the farm plans and the data shape are this
// entry's own.
//
// The ensemble, in one line: three different readings of the same snapshot
// figures — a TVL multiple, the category's own launched-token record, and a
// log-linear regression — each fitted on the snapshot's 128 protocols whose
// token already trades with a recorded market cap, cross-validated in five
// deterministic folds, and combined by inverse-error weights. A launch is
// worth a share of the value the protocol already holds; the ensemble prices
// that share three ways and says how far apart the three readings sit.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface SubModelValues {
  multiple: number;
  category: number;
  regression: number;
  spread: number; // max/min of the three readings: 1 = they agree
}

export interface RiskFlag {
  code: string;
  label: string;
  detail: string;
}

export interface RadarRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  ageDays: number | null;
  implied_value_usd: number;
  rank: number;
  watchlist: boolean;
  sub: SubModelValues;
  flags: RiskFlag[];
  farm_usd_per_hour: number;
  farm_deposit_usd: number;
  farm_steps: string[];
}

export interface LaunchedRow {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number | null;
  symbol: string | null;
}

export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

export interface ModelScore {
  name: string;
  weight: number;
  medianMiss: number; // median |log10(pred/actual)| in CV, as a factor: 10^that
  spearman: number;
  auc: number;
}

export interface RadarData {
  meta: {
    as_of: string;
    floor_usd: number;
    protocols: number;
    watchlist: number;
    rows: number;
    model: string;
    modelVersion: string;
    labelled: number;
    scores: ModelScore[];
    accounting: {
      total: number;
      ranked: number;
      excludedPreToken: number;
      launched: number;
      rankedTvl: number;
      excludedTvl: number;
      launchedTvl: number;
      watchlistCovered: number;
    };
  };
  rows: RadarRow[];
  launched: LaunchedRow[];
  excluded: ExcludedRow[];
  categories: string[];
  chains: string[];
}

export const MODEL_VERSION = 'radar-3-ensemble';

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** Days between two YYYY-MM-DD dates (asOf minus listedAt); null when listedAt is null. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / 86_400_000));
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/**
 * What kind of protocol this is, as a weight on its launch multiple. Categories
 * that normally launch their own token (lending, exchanges, derivatives, yield)
 * score above 1; infrastructure that usually stays tokenless or belongs to
 * someone else's token (bridges, liquid staking) scores below 1. Stablecoin
 * issuers score well below 1: their TVL is mostly collateral behind a pegged
 * coin, and a governance token captures fees on that pile, not the pile itself
 * — the snapshot's own launched CDPs trade at a median 0.17x TVL, under the
 * 0.21x global median. The weight reads the snapshot's category field, never
 * a name.
 */
export function categoryMult(category: string | null): number {
  const weights: Record<string, number> = {
    Lending: 1.15,
    Dexs: 1.15,
    Derivatives: 1.15,
    Perpetuals: 1.15,
    Yield: 1.12,
    'Yield Aggregator': 1.12,
    Restaking: 1.12,
    RWA: 1.1,
    'Basis Trading': 1.08,
    'Risk Curators': 1.08,
    Gaming: 1.05,
    'NFT Marketplace': 1.05,
    'Prediction Market': 1.05,
    Options: 1.05,
    'Options Vault': 1.05,
    Synthetics: 1.05,
    Launchpad: 1.05,
    'AI Agents': 1.05,
    'Decentralized AI': 1.05,
    'Uncollateralized Lending': 1.05,
    'Interest Rate Derivatives': 1.05,
    Social: 1.0,
    Insurance: 1.0,
    'Onchain Capital Allocator': 1.0,
    'Liquidity Manager': 1.0,
    'Leveraged Farming': 1.0,
    Chain: 1.0,
    Privacy: 1.0,
    'Collateral Markets': 1.0,
    Payments: 0.95,
    'OTC Marketplace': 0.95,
    Farm: 0.9,
    Indexes: 0.9,
    'Collateral Management': 0.9,
    'Crypto Card Issuer': 0.9,
    DOR: 0.9,
    'Cross Chain': 0.85,
    Oracle: 0.8,
    Wallet: 0.8,
    CeDeFi: 0.8,
    'Staking Pool': 0.8,
    'CDP Manager': 0.8,
    'Governance Incentives': 0.8,
    'Liquid Staking': 0.7,
    'Liquid Restaking': 0.7,
    'Restaked BTC': 0.7,
    'Token Locker': 0.7,
    'Anchor BTC': 0.7,
    'Decentralized BTC': 0.7,
    Bridge: 0.6,
    'Canonical Bridge': 0.6,
    'Cross Chain Bridge': 0.6,
    CEX: 0.6,
    'Reserve Currency': 0.6,
    CDP: 0.45,
    'Dual-Token Stablecoin': 0.4,
    'Stablecoin Issuer': 0.4,
    'Algo-Stables': 0.35,
    'Stablecoin Wrapper': 0.3,
  };
  if (category === null) return 1.0;
  return weights[category] ?? 1.0;
}

/** Categories whose TVL is mostly pegged stablecoin supply or its collateral. */
const PEGGED_CATEGORIES = new Set(['CDP', 'Algo-Stables', 'Dual-Token Stablecoin', 'Stablecoin Issuer', 'Stablecoin Wrapper']);

/** A protocol records no token: both gecko_id and symbol are null. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const NON_LAUNCH_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * Why a pre-token protocol is not a launch candidate, or null when it is one.
 * This is the watchlist's own exclusion rule, applied to the whole snapshot: a
 * centralised venue, a bridge, a liquid-staking product, a wrapped or staked
 * product of a token that already trades, or a versioned copy (Name V2) is not
 * a protocol still waiting on a launch of its own, however large its TVL is.
 * Every excluded protocol is still accounted for on the page, with its reason.
 */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && NON_LAUNCH_CATEGORIES.has(p.category)) {
    return p.category === 'CEX'
      ? 'centralised venue — its token, if any, is the exchange’s, not a protocol launch'
      : `${p.category.toLowerCase()} product of a token that already trades`;
  }
  if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) return 'versioned copy of an earlier protocol';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped or staked product of a token that already trades';
  for (const exchange of EXCHANGE_NAMES) {
    if (p.name.startsWith(exchange)) return 'centralised exchange product';
  }
  return null;
}

export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  return exclusionReason(p) === null;
}

// ---------------------------------------------------------------------------
// The ensemble. Three sub-models, each fitted on the snapshot's labelled set:
// protocols whose token already trades with a recorded market cap. Features
// are the snapshot's own figures only — TVL, 7-day growth, time running,
// chains, category. No name is ever an input.
// ---------------------------------------------------------------------------

interface Features {
  logTvl: number;
  growth: number; // clamped 7-day change as a fraction, -0.6..1.2
  ageYears: number;
  chains: number; // capped at 6
  category: string | null;
  tvl: number;
}

interface Labelled {
  p: SnapshotProtocol;
  f: Features;
  mcap: number;
}

function features(p: SnapshotProtocol, asOf: string, medianAgeDays: number): Features {
  const age = ageDays(asOf, p.listed_at);
  return {
    logTvl: Math.log10(Math.max(1, p.tvl_usd)),
    growth: clamp(p.change_7d ?? 0, -60, 120) / 100,
    ageYears: (age === null ? medianAgeDays : age) / 365.25,
    chains: Math.min(p.chains.length, 6),
    category: p.category,
    tvl: p.tvl_usd,
  };
}

function growthMult(f: Features): number {
  return 1 + f.growth;
}

function maturityMult(f: Features): number {
  return 0.6 + 0.4 * Math.min(f.ageYears / 1.5, 1);
}

function chainMult(f: Features): number {
  return 1 + 0.02 * f.chains;
}

/** Sub-model A: TVL times a calibrated base share, bent by growth, maturity, category, chains. */
function fitMultiple(train: Labelled[]): (f: Features) => number {
  const shape = (f: Features) => f.tvl * growthMult(f) * maturityMult(f) * categoryMult(f.category) * chainMult(f);
  // Calibrate the base share on the training fold: the median launched token
  // trades at this fraction of its shaped TVL. (Minimising median log error
  // instead is a trap — that objective is nearly flat and drifts to a base
  // that inflates every large protocol.)
  const base = median(train.map((t) => t.mcap / shape(t.f)));
  return (f) => shape(f) * base;
}

/** Sub-model B: the category's own launched-token record — median mcap/TVL, bent by growth and maturity. */
function fitCategory(train: Labelled[]): (f: Features) => number {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const t of train) {
    const ratio = t.mcap / t.f.tvl;
    all.push(ratio);
    const key = t.f.category ?? '(none)';
    const list = byCat.get(key) ?? [];
    list.push(ratio);
    byCat.set(key, list);
  }
  const globalMedian = median(all);
  const catMedian = new Map<string, number>();
  for (const [key, ratios] of byCat) {
    if (ratios.length >= 3) catMedian.set(key, median(ratios));
  }
  return (f) => {
    const ratio = catMedian.get(f.category ?? '(none)') ?? globalMedian;
    return f.tvl * ratio * Math.sqrt(growthMult(f)) * maturityMult(f);
  };
}

/** Solve a small linear system by Gaussian elimination with partial pivoting. */
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[pivot]![col]!)) pivot = r;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    const d = m[col]![col]!;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r]![col]! / d;
      for (let c = col; c <= n; c++) m[r]![c]! -= factor * m[col]![c]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

/** Sub-model C: log-linear regression of market cap on the snapshot figures. */
function fitRegression(train: Labelled[]): (f: Features) => number {
  const x = (f: Features) => [1, f.logTvl, f.growth, f.ageYears, f.chains];
  const k = 5;
  const ata = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const atb = new Array<number>(k).fill(0);
  for (const t of train) {
    const row = x(t.f);
    const y = Math.log10(t.mcap);
    for (let i = 0; i < k; i++) {
      atb[i]! += row[i]! * y;
      for (let j = 0; j < k; j++) ata[i]![j]! += row[i]! * row[j]!;
    }
  }
  for (let i = 0; i < k; i++) ata[i]![i]! += 1e-9;
  const beta = solveLinear(ata, atb);
  return (f) => {
    const row = x(f);
    let logPred = 0;
    for (let i = 0; i < k; i++) logPred += beta[i]! * row[i]!;
    return Math.pow(10, logPred);
  };
}

const SUB_MODELS = [
  { name: 'TVL multiple', fit: fitMultiple },
  { name: 'Category record', fit: fitCategory },
  { name: 'Log regression', fit: fitRegression },
] as const;

/** Deterministic fold for a slug: FNV-1a hash mod 5. Same snapshot, same folds. */
function foldOf(slug: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % 5;
}

/** Spearman rank correlation, average ranks for ties. */
function spearman(pred: number[], actual: number[]): number {
  const ranks = (xs: number[]) => {
    const order = xs.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const out = new Array<number>(xs.length);
    let i = 0;
    while (i < order.length) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let t = i; t <= j; t++) out[order[t]![1]] = avg;
      i = j + 1;
    }
    return out;
  };
  const rp = ranks(pred);
  const ra = ranks(actual);
  const n = pred.length;
  const mp = rp.reduce((a, b) => a + b, 0) / n;
  const ma = ra.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dp = 0;
  let da = 0;
  for (let i = 0; i < n; i++) {
    num += (rp[i]! - mp) * (ra[i]! - ma);
    dp += (rp[i]! - mp) ** 2;
    da += (ra[i]! - ma) ** 2;
  }
  return num / Math.sqrt(dp * da);
}

/** AUC for "market cap at or above $100M", Mann-Whitney form. */
function auc(pred: number[], actual: number[]): number {
  const pos = pred.filter((_, i) => actual[i]! >= 100_000_000);
  const neg = pred.filter((_, i) => actual[i]! < 100_000_000);
  if (pos.length === 0 || neg.length === 0) return 0.5;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}

export interface Ensemble {
  predict: (f: Features) => { implied: number; sub: SubModelValues };
  scores: ModelScore[];
  labelled: number;
  medianAgeDays: number;
}

/**
 * Fit the ensemble: five-fold cross-validation on the labelled set prices each
 * sub-model honestly (median miss, rank correlation, AUC), inverse-error
 * weights combine them, and the final sub-models refit on every labelled
 * protocol. Everything is a deterministic function of the snapshot.
 */
export function fitEnsemble(snapshot: Snapshot): Ensemble {
  const ages = snapshot.protocols
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null);
  const medianAgeDays = median(ages);
  const labelled: Labelled[] = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .map((p) => ({ p, f: features(p, snapshot.as_of, medianAgeDays), mcap: p.mcap_usd! }));

  // Cross-validated predictions for every labelled protocol, per sub-model.
  const cvPred: number[][] = SUB_MODELS.map(() => new Array<number>(labelled.length).fill(0));
  for (let fold = 0; fold < 5; fold++) {
    const train = labelled.filter((t) => foldOf(t.p.slug) !== fold);
    const testIdx = labelled.map((t, i) => (foldOf(t.p.slug) === fold ? i : -1)).filter((i) => i >= 0);
    SUB_MODELS.forEach((model, mi) => {
      const predict = model.fit(train);
      for (const i of testIdx) cvPred[mi]![i] = Math.max(1, predict(labelled[i]!.f));
    });
  }
  const actual = labelled.map((t) => t.mcap);
  const errors = cvPred.map((pred) => median(pred.map((v, i) => Math.abs(Math.log10(v / actual[i]!)))));
  const rawWeights = errors.map((e) => 1 / (e * e));
  const weightSum = rawWeights.reduce((a, b) => a + b, 0);
  const weights = rawWeights.map((w) => w / weightSum);

  const combine = (values: number[]) =>
    Math.pow(10, values.reduce((acc, v, i) => acc + weights[i]! * Math.log10(Math.max(1, v)), 0));
  const cvEnsemble = labelled.map((_, i) => combine(cvPred.map((pred) => pred[i]!)));

  const score = (name: string, weight: number, pred: number[]): ModelScore => ({
    name,
    weight,
    medianMiss: Math.pow(10, median(pred.map((v, i) => Math.abs(Math.log10(v / actual[i]!))))),
    spearman: spearman(pred, actual),
    auc: auc(pred, actual),
  });
  const scores = [
    ...SUB_MODELS.map((model, mi) => score(model.name, weights[mi]!, cvPred[mi]!)),
    score('Ensemble', 1, cvEnsemble),
  ];

  const fitted = SUB_MODELS.map((model) => model.fit(labelled));
  return {
    labelled: labelled.length,
    medianAgeDays,
    scores,
    predict: (f) => {
      const values = fitted.map((predict) => Math.max(1, predict(f)));
      return {
        implied: Math.max(1, Math.round(combine(values))),
        sub: {
          multiple: Math.round(values[0]!),
          category: Math.round(values[1]!),
          regression: Math.round(values[2]!),
          spread: Math.max(...values) / Math.min(...values),
        },
      };
    },
  };
}

/** Risk flags read straight off the snapshot figures — warnings, not verdicts. */
export function riskFlags(p: SnapshotProtocol, asOf: string, spread: number): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const age = ageDays(asOf, p.listed_at);
  if (p.category !== null && PEGGED_CATEGORIES.has(p.category)) {
    flags.push({
      code: 'pegged',
      label: 'Pegged-supply TVL',
      detail: 'Most of this TVL is collateral behind a pegged coin; a launch token captures fees, not the pile. The model already discounts it.',
    });
  }
  if (p.change_7d !== null && p.change_7d <= -15) {
    flags.push({
      code: 'falling',
      label: 'TVL falling fast',
      detail: `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in seven days. Capital is leaving; a launch into outflows usually prices lower.`,
    });
  }
  if (p.change_7d !== null && p.change_7d >= 50) {
    flags.push({
      code: 'spiking',
      label: 'TVL spiking',
      detail: `TVL rose ${p.change_7d.toFixed(0)}% in seven days. Spikes are often incentive-driven and can unwind as fast as they came.`,
    });
  }
  if (p.change_7d === null) {
    flags.push({ code: 'no-growth', label: 'No growth data', detail: 'The snapshot reports no seven-day change, so the model treats growth as flat.' });
  }
  if (age !== null && age < 90) {
    flags.push({
      code: 'new',
      label: 'Very new',
      detail: `Tracked for only ${age} days. New protocols have no track record and launch timelines slip.`,
    });
  }
  if (age === null) {
    flags.push({ code: 'age-unknown', label: 'Age unreported', detail: 'No listing date in the snapshot; the model assumes the median age.' });
  }
  if (p.chains.length === 1) {
    flags.push({
      code: 'single-chain',
      label: 'Single chain',
      detail: `Runs only on ${p.chains[0]}. One chain's outage or fee spike is this protocol's whole world.`,
    });
  }
  if (p.tvl_usd < 15_000_000) {
    flags.push({
      code: 'thin',
      label: 'Thin TVL',
      detail: 'Under $15M held. Small protocols can fold or be drained before any launch.',
    });
  }
  if (spread >= 4) {
    flags.push({
      code: 'model-split',
      label: 'Models disagree',
      detail: `The three sub-models span ${spread.toFixed(1)}x on this protocol. Treat the implied value as a wide range, not a point.`,
    });
  }
  return flags;
}

/** A sized farming amount for a protocol, from its TVL tier. */
function farmAmountUsd(tvlUsd: number): number {
  if (tvlUsd < 20_000_000) return 25;
  if (tvlUsd < 100_000_000) return 50;
  if (tvlUsd < 500_000_000) return 100;
  return 250;
}

/**
 * What farming this protocol pays per hour, on stated assumptions: the launch
 * airdrops 5% of the implied value, shared pro-rata across all TVL (a
 * conservative share — points programmes usually reward active farmers more),
 * for a deposit at the plan's tier held through an eight-week campaign of
 * about six and a half hours of actual work. An estimate to rank by, never a
 * promise: most launches pay nothing at all.
 */
export function farmUsdPerHour(implied: number, tvl: number, deposit: number): number {
  const reward = implied * 0.05 * (deposit / Math.max(tvl, deposit));
  return reward / 6.5;
}

/** The protocol's main chain, or Ethereum when it names none. */
function mainChain(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'Ethereum';
}

/**
 * The core farming action for a protocol, from its category. Every step is
 * concrete — what to do, what it costs, how long it takes — and every amount
 * scales with the protocol's TVL tier. Categories the table does not name get
 * the generic action.
 */
function coreAction(p: SnapshotProtocol, amount: string): string {
  const chain = mainChain(p);
  const name = p.name;
  switch (p.category) {
    case 'Risk Curators':
      return `Deposit ${amount} into one of ${name}'s curated vaults (about $1–3 in fees, 15 minutes); pick the vault with the highest TVL and leave the deposit for at least 4 weeks.`;
    case 'Onchain Capital Allocator':
      return `Allocate ${amount} to ${name}'s highest-TVL strategy vault (about $1–3 in fees, 15 minutes); hold the allocation for at least one full monthly cycle.`;
    case 'Basis Trading':
      return `Deposit ${amount} into ${name}'s basis-trading vault (about $1–3 in fees, 15 minutes); the strategy earns the funding-rate spread, so leave it for 4–6 weeks.`;
    case 'Chain':
      return `Bridge ${amount} to the chain ${name} runs and use its native app once (about $1–3 in fees, 20 minutes); repeat with a different app on the chain each week.`;
    case 'Staking Pool':
      return `Stake ${amount} in ${name}'s staking pool (about $1–3 in fees, 10 minutes) and keep it staked for 6–8 weeks; claim the rewards once.`;
    case 'Liquidity Manager':
      return `Deposit ${amount} into a ${name}-managed liquidity position (about $2–5 in fees, 15 minutes); let the manager rebalance it and hold for at least 4 weeks.`;
    case 'CeDeFi':
      return `Deposit ${amount} into ${name}'s centralised-DeFi product (about $1–3 in fees, 15 minutes); keep the position for 4–6 weeks and track the yield weekly.`;
    case 'Farm':
      return `Deposit ${amount} into ${name}'s highest-yield farm (about $1–3 in fees, 10 minutes); harvest the rewards once a week and restake them.`;
    case 'Leveraged Farming':
      return `Open a leveraged farming position of ${amount} on ${name} at 2x at most (about $2–5 in fees, 15 minutes); watch the health factor daily and close within 2 weeks.`;
    case 'Indexes':
      return `Buy ${amount} of ${name}'s index token (about $1–3 in fees, 10 minutes) and hold it for at least a month.`;
    case 'Payments':
      return `Pay for one real purchase of ${amount} through ${name} (about $1–2 in fees, 10 minutes); repeat the payment once a week for a month.`;
    case 'Lending':
      return `Supply ${amount} USDC to ${name}'s lending market and borrow a small amount against it (about ${amount} supplied, 10 minutes); keep the health factor above 2.0 so a dip cannot liquidate you.`;
    case 'Dexs':
      return `Swap ${amount} across two pools on ${name} and add ${amount} to one liquidity pool (about $2–5 in fees, 15 minutes); hold the LP position for at least 4 weeks.`;
    case 'Derivatives':
    case 'Perpetuals':
      return `Open a small perpetual position of ${amount} on ${name} with 2x leverage at most (about ${amount} margin, 10 minutes); close it within a few days and repeat with a different pair.`;
    case 'Yield':
    case 'Yield Aggregator':
      return `Deposit ${amount} into ${name}'s highest-TVL yield vault (about $1–3 in fees, 10 minutes); leave it earning for at least 4 weeks and harvest the yield once.`;
    case 'RWA':
      return `Buy ${amount} of the tokenised asset ${name} issues (about $2–4 in fees, 15 minutes) and hold it through one full monthly cycle.`;
    case 'Restaking':
      return `Restake ${amount} of liquid-staked ETH through ${name} (about $2–4 in fees, 15 minutes) and keep the position for 6–8 weeks.`;
    case 'Bridge':
    case 'Canonical Bridge':
      return `Bridge ${amount} through ${name} to ${chain} and back once a week (about $1–3 per round trip, 20 minutes); vary the amount slightly each time.`;
    case 'CDP':
      return `Mint ${amount} of ${name}'s stablecoin against ${amount} of collateral (about $1–3 in fees, 15 minutes); keep the collateral ratio above 200%.`;
    case 'Gaming':
      return `Play ${name} for 20–30 minutes, 3 times a week, and finish the daily quest each session (free to play; in-game purchases optional, $0–10).`;
    case 'NFT Marketplace':
      return `List one item and buy one low-cost item on ${name} (about ${amount} total, 15 minutes); repeat once a week for a month.`;
    case 'Insurance':
      return `Buy ${amount} of cover on ${name} for a protocol you already use (about $2–5 premium, 10 minutes) and hold it to expiry.`;
    case 'Social':
      return `Create a profile on ${name}, post twice a week and follow three creators (free, 20 minutes a week); keep the account active for 6–8 weeks.`;
    case 'Prediction Market':
      return `Place ${amount} on two different markets on ${name} and hold to resolution (about ${amount} staked, 10 minutes); vary the markets and never chase a loss.`;
    case 'Options':
      return `Buy one small call or put on ${name} with ${amount} premium, 2–4 weeks to expiry (about ${amount}, 10 minutes); let it expire or close it early.`;
    default:
      return `Use ${name}'s main feature with ${amount} (about $1–4 in fees, 15 minutes) and repeat the action 2–3 times a week for 6–8 weeks.`;
  }
}

function money(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
}

/**
 * Six concrete farm steps: fund, act, repeat, track, stay safe, and the
 * arithmetic — what the plan is estimated to pay per hour, with its
 * assumptions stated so the reader can disagree with them.
 */
export function farmSteps(p: SnapshotProtocol, implied: number): string[] {
  const deposit = farmAmountUsd(p.tvl_usd);
  const amount = `$${deposit}`;
  const chain = mainChain(p);
  const perHour = farmUsdPerHour(implied, p.tvl_usd, deposit);
  const hurdle = (10 * 6.5 * Math.max(p.tvl_usd, deposit)) / (0.05 * implied);
  return [
    `Bridge ${amount} USDC to ${chain} with the official bridge or a trusted aggregator (about $1–4 in fees, 10–20 minutes), and keep a small ${chain} gas balance aside.`,
    coreAction(p, amount),
    `Repeat the core action 2–3 times a week for 6–8 weeks, ${amount} per visit, so the activity reads as real usage rather than one burst (about 30 minutes a week).`,
    `Open ${p.name}'s points or quests page once a week, finish every task it lists, and save a screenshot of each completed task (about 15 minutes a week).`,
    `Never deposit more than you can lose, keep the position inside the protocol's safe limits, and write down every transaction hash so you can prove the activity if the launch asks for it.`,
    `The arithmetic: if the launch airdrops 5% of the ${money(implied)} implied value pro-rata across all TVL, a ${amount} deposit held 8 weeks earns about ${money(perHour * 6.5)} for roughly 6.5 hours of work — about $${perHour.toFixed(2)} an hour. Clearing $10 an hour on those assumptions takes about ${money(hurdle)} deposited. Most launches pay nothing; size accordingly.`,
  ];
}

interface Scored {
  p: SnapshotProtocol;
  implied: number;
  sub: SubModelValues;
}

/** Every pre-token launch candidate, scored by the ensemble and ranked. */
function scoreCandidates(snapshot: Snapshot, ensemble: Ensemble): Scored[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && isLaunchCandidate(p))
    .map((p) => {
      const { implied, sub } = ensemble.predict(features(p, snapshot.as_of, ensemble.medianAgeDays));
      return { p, implied, sub };
    })
    .sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
}

/** The ranked board: every launch candidate, implied values strictly falling. */
export function buildBoard(snapshot: Snapshot, ensemble: Ensemble): BoardRow[] {
  const scored = scoreCandidates(snapshot, ensemble);
  let prev = Number.POSITIVE_INFINITY;
  return scored.map((s, i) => {
    const implied = Math.max(1, Math.min(s.implied, prev - 1));
    prev = implied;
    return { slug: s.p.slug, name: s.p.name, rank: i + 1, implied_value_usd: implied, farm_steps: farmSteps(s.p, implied) };
  });
}

/** The protocols whose token already trades, by TVL — the board's reference strip. */
export function launchedRows(snapshot: Snapshot): LaunchedRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 12)
    .map((p) => ({ slug: p.slug, name: p.name, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, symbol: p.symbol }));
}

/** Every pre-token protocol left off the board, with the reason — full accounting. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && !isLaunchCandidate(p))
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: exclusionReason(p)! }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
}

/** The whole radar: board rows with ensemble detail, accounting, and the page's lists. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const ensemble = fitEnsemble(snapshot);
  const board = buildBoard(snapshot, ensemble);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const scored = new Map(scoreCandidates(snapshot, ensemble).map((s) => [s.p.slug, s]));
  const rows: RadarRow[] = board.map((row) => {
    const p = bySlug.get(row.slug)!;
    const s = scored.get(row.slug)!;
    const deposit = farmAmountUsd(p.tvl_usd);
    return {
      slug: row.slug,
      name: row.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      ageDays: ageDays(snapshot.as_of, p.listed_at),
      implied_value_usd: row.implied_value_usd,
      rank: row.rank,
      watchlist: watch.has(row.slug),
      sub: s.sub,
      flags: riskFlags(p, snapshot.as_of, s.sub.spread),
      farm_usd_per_hour: farmUsdPerHour(row.implied_value_usd, p.tvl_usd, deposit),
      farm_deposit_usd: deposit,
      farm_steps: row.farm_steps,
    };
  });
  const excluded = excludedRows(snapshot);
  const launched = snapshot.protocols.filter((p) => !isPreToken(p));
  const tvlSum = (ps: SnapshotProtocol[]) => ps.reduce((acc, p) => acc + p.tvl_usd, 0);
  const categories = [...new Set(rows.map((r) => r.category).filter((c): c is string => c !== null))].sort();
  const chains = [...new Set(rows.flatMap((r) => r.chains))].sort();
  return {
    board,
    radar: {
      meta: {
        as_of: snapshot.as_of,
        floor_usd: snapshot.floor_usd,
        protocols: snapshot.protocols.length,
        watchlist: snapshot.watchlist.length,
        rows: rows.length,
        model:
          'Three readings of the snapshot figures — a TVL multiple (base share calibrated on launched protocols, bent by 7-day growth, maturity, category, chains), the category record (median market-cap/TVL of launched protocols in the category), and a log-linear regression — fitted on the snapshot’s launched protocols with a recorded market cap, combined by inverse cross-validation error. Stablecoin issuers are discounted: their TVL is mostly pegged supply.',
        modelVersion: MODEL_VERSION,
        labelled: ensemble.labelled,
        scores: ensemble.scores,
        accounting: {
          total: snapshot.protocols.length,
          ranked: rows.length,
          excludedPreToken: excluded.length,
          launched: launched.length,
          rankedTvl: tvlSum(rows.map((r) => bySlug.get(r.slug)!)),
          excludedTvl: tvlSum(excluded.map((r) => bySlug.get(r.slug)!)),
          launchedTvl: tvlSum(launched),
          watchlistCovered: rows.filter((r) => r.watchlist).length,
        },
      },
      rows,
      launched: launchedRows(snapshot),
      excluded,
      categories,
      chains,
    },
  };
}

/** Parse and lightly validate the sealed snapshot. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot is not JSON');
  }
  const s = raw as Partial<Snapshot>;
  if (typeof s.as_of !== 'string' || typeof s.floor_usd !== 'number' || !Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) {
    throw new SnapshotError('snapshot is missing as_of, floor_usd, protocols or watchlist');
  }
  for (const p of s.protocols as SnapshotProtocol[]) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Array.isArray(p.chains)) {
      throw new SnapshotError(`protocol ${String(p.slug)} is missing slug, name, tvl_usd or chains`);
    }
  }
  return s as Snapshot;
}

/** The gate's board checks, run before writing: returns the first refusal, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, not 100 to 4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (!slugs.has(row.slug)) return `row ${i + 1} names ${row.slug}, not one of the snapshot's protocols`;
    if (seen.has(row.slug)) return `row ${i + 1} repeats slug ${row.slug}`;
    seen.add(row.slug);
    if (row.name.trim().length === 0) return `row ${i + 1} has an empty name`;
    if (row.rank !== i + 1) return `row ${i + 1} carries rank ${row.rank}, not ${i + 1}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${i + 1} has implied value ${row.implied_value_usd}, not a positive whole number of dollars`;
    }
    if (i > 0 && row.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1}'s implied value rises above row ${i}'s`;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${i + 1} has ${row.farm_steps.length} farm steps, not 3 to 12`;
    for (const step of row.farm_steps) {
      const n = step.trim().length;
      if (n < 20 || n > 600) return `row ${i + 1} has a farm step of ${n} characters, not 20 to 600`;
    }
  }
  if (board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) return 'every implied value is the same: the board ranks nothing';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  const outsideWatchlist = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  if (outsideWatchlist < 60) return `only ${outsideWatchlist} rows sit outside the watchlist, not 60`;
  return null;
}

/** The dashboard's data file: window.RADAR, written beside dashboard/ by main.ts. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
