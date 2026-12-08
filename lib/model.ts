// Token Radar's own model (Node 22, standard library only).
//
// It reads the sealed DefiLlama snapshot, scores every protocol that records no
// token with a value model built from the snapshot's own figures, and writes the
// ranked board plus the dashboard's data. Nothing here is copied from the kit's
// starter: the model, the farm plans and the data shape are this entry's own.
//
// The model, in one line: a launch is worth a share of the value the protocol
// already holds, and that share grows with real growth, with time running and
// no token, and with the kind of protocol it is — never with its name.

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

export interface ValueBreakdown {
  growthMult: number;
  maturityMult: number;
  categoryMult: number;
  chainMult: number;
  multiple: number;
  ageDays: number | null;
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
  breakdown: ValueBreakdown;
  farm_steps: string[];
}

export interface LaunchedRow {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number | null;
  symbol: string | null;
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
  };
  rows: RadarRow[];
  launched: LaunchedRow[];
  categories: string[];
  chains: string[];
}

export const MODEL_VERSION = 'radar-2';
export const BOARD_ROWS = 200;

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

/**
 * What kind of protocol this is, as a weight on its launch multiple. Categories
 * that normally launch their own token (lending, exchanges, derivatives, yield)
 * score above 1; infrastructure that usually stays tokenless or belongs to
 * someone else's token (exchanges' own venues, bridges, liquid staking) scores
 * below 1. The weight reads the snapshot's category field, never a name.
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
    CDP: 1.1,
    'Basis Trading': 1.08,
    'Risk Curators': 1.08,
    Gaming: 1.05,
    'NFT Marketplace': 1.05,
    Social: 1.0,
    Insurance: 1.0,
    'Prediction Market': 1.05,
    Options: 1.05,
    'Onchain Capital Allocator': 1.0,
    'Cross Chain': 0.85,
    Oracle: 0.8,
    Wallet: 0.8,
    'Liquid Staking': 0.7,
    'Liquid Restaking': 0.7,
    'Restaked BTC': 0.7,
    Bridge: 0.6,
    'Canonical Bridge': 0.6,
    CEX: 0.6,
  };
  if (category === null) return 1.0;
  return weights[category] ?? 1.0;
}

/**
 * The implied value: what the protocol's token would be worth if its record
 * stayed as it is. A share of its TVL — the value it already holds — where the
 * share rises with real 7-day growth, with months running and no token, and
 * with the kind of protocol it is. Every input is a snapshot figure.
 */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
): { implied: number; breakdown: ValueBreakdown } {
  const age = ageDays(asOf, p.listed_at);
  const growth = clamp(p.change_7d ?? 0, -60, 120);
  const growthMult = 1 + growth / 100;
  const ageMonths = age === null ? 12 : age / 30.44;
  const maturityMult = 0.6 + 0.4 * Math.min(ageMonths / 18, 1);
  const catMult = categoryMult(p.category);
  const chainMult = 1 + 0.02 * Math.min(p.chains.length, 6);
  const multiple = 0.3 * growthMult * maturityMult * catMult * chainMult;
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple));
  return {
    implied,
    breakdown: { growthMult, maturityMult, categoryMult: catMult, chainMult, multiple, ageDays: age },
  };
}

/** A protocol records no token: both gecko_id and symbol are null. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const NON_LAUNCH_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * A protocol that can plausibly launch a token of its own. This is the
 * watchlist's own exclusion rule, applied to the whole board: a centralised
 * venue, a bridge, a liquid-staking product, a wrapped or staked product of a
 * token that already trades, or a versioned copy (Name V2) is not a protocol
 * still waiting on a launch of its own, however large its TVL is. Without
 * this, exchanges and staked products sit at the top of the board on TVL
 * alone, and the board stops being a launch radar.
 */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (p.category !== null && NON_LAUNCH_CATEGORIES.has(p.category)) return false;
  if (/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  for (const exchange of EXCHANGE_NAMES) {
    if (p.name.startsWith(exchange)) return false;
  }
  return true;
}

/** A sized farming amount for a protocol, from its TVL tier. */
function farmAmount(tvlUsd: number): string {
  if (tvlUsd < 20_000_000) return '$25';
  if (tvlUsd < 100_000_000) return '$50';
  if (tvlUsd < 500_000_000) return '$100';
  return '$250';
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

/** Five concrete farm steps for a protocol: fund, act, repeat, track, stay safe. */
export function farmSteps(p: SnapshotProtocol): string[] {
  const amount = farmAmount(p.tvl_usd);
  const chain = mainChain(p);
  return [
    `Bridge ${amount} USDC to ${chain} with the official bridge or a trusted aggregator (about $1–4 in fees, 10–20 minutes), and keep a small ${chain} gas balance aside.`,
    coreAction(p, amount),
    `Repeat the core action 2–3 times a week for 6–8 weeks, ${amount} per visit, so the activity reads as real usage rather than one burst (about 30 minutes a week).`,
    `Open ${p.name}'s points or quests page once a week, finish every task it lists, and save a screenshot of each completed task (about 15 minutes a week).`,
    `Never deposit more than you can lose, keep the position inside the protocol's safe limits, and write down every transaction hash so you can prove the activity if the launch asks for it.`,
  ];
}

/** Build the ranked board: every watchlist protocol plus the strongest other pre-token ones. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter((p) => isPreToken(p) && isLaunchCandidate(p))
    .map((p) => ({ p, value: impliedValue(p, snapshot.as_of) }))
    .sort((a, b) => b.value.implied - a.value.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  const picked: { p: SnapshotProtocol; value: { implied: number; breakdown: ValueBreakdown } }[] = [];
  const seen = new Set<string>();
  for (const s of scored) {
    if (watch.has(s.p.slug)) {
      picked.push(s);
      seen.add(s.p.slug);
    }
  }
  for (const s of scored) {
    if (picked.length >= BOARD_ROWS) break;
    if (seen.has(s.p.slug)) continue;
    picked.push(s);
    seen.add(s.p.slug);
  }
  picked.sort((a, b) => b.value.implied - a.value.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  // Ranks 1..N with implied values strictly falling, so the board is a ranking.
  let prev = Number.POSITIVE_INFINITY;
  return picked.map((s, i) => {
    const implied = Math.min(s.value.implied, prev - 1);
    prev = implied;
    return { slug: s.p.slug, name: s.p.name, rank: i + 1, implied_value_usd: Math.max(1, implied), farm_steps: farmSteps(s.p) };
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

/** The whole radar: board rows with their value breakdowns, plus the page's lists. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const rows: RadarRow[] = board.map((row) => {
    const p = bySlug.get(row.slug)!;
    const value = impliedValue(p, snapshot.as_of);
    return {
      slug: row.slug,
      name: row.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      ageDays: value.breakdown.ageDays,
      implied_value_usd: row.implied_value_usd,
      rank: row.rank,
      watchlist: watch.has(row.slug),
      breakdown: value.breakdown,
      farm_steps: row.farm_steps,
    };
  });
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
          'Implied value = TVL x 0.30 x growth (7-day change, clamped -60%..+120%) x maturity (0.6 at listing, 1.0 after 18 months with no token) x category weight x chain breadth (1 + 0.02 per chain, max 6). Only launch candidates rank: centralised venues, bridges, liquid-staking and wrapped or staked products of a token that already trades are left out, however large their TVL is. Pre-token protocols only; a token that already trades is listed separately, never ranked.',
        modelVersion: MODEL_VERSION,
      },
      rows,
      launched: launchedRows(snapshot),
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
  return null;
}

/** The dashboard's data file: window.RADAR, written beside dashboard/ by main.ts. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
