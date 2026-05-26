import { getDb } from './Database';

const FRANKFURTER_BASE = 'https://api.frankfurter.dev/v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const FRANKFURTER_SUPPORTED = new Set([
  'AUD', 'BGN', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP',
  'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'ISK', 'JPY', 'KRW', 'MXN', 'MYR',
  'NOK', 'NZD', 'PHP', 'PLN', 'RON', 'SEK', 'SGD', 'THB', 'TRY', 'USD', 'ZAR',
]);

export function isCurrencySupported(code: string): boolean {
  return FRANKFURTER_SUPPORTED.has(code);
}

interface CachedRate {
  rate: number;
  fetched_at: string;
}

async function readCached(base: string, target: string): Promise<CachedRate | null> {
  const db = getDb();
  const row = await db.getFirstAsync<CachedRate>(
    'SELECT rate, fetched_at FROM exchange_rates WHERE base = ? AND target = ?',
    [base, target]
  );
  return row ?? null;
}

async function writeCached(base: string, target: string, rate: number): Promise<void> {
  const db = getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO exchange_rates (base, target, rate, fetched_at) VALUES (?, ?, ?, ?)',
    [base, target, rate, new Date().toISOString()]
  );
}

function isFresh(fetchedAt: string): boolean {
  return Date.now() - new Date(fetchedAt).getTime() < CACHE_TTL_MS;
}

async function fetchFromApi(base: string, target: string): Promise<number | null> {
  try {
    const res = await fetch(`${FRANKFURTER_BASE}/latest?base=${base}&symbols=${target}`);
    if (!res.ok) return null;
    const data = await res.json() as { rates?: Record<string, number> };
    return data.rates?.[target] ?? null;
  } catch {
    return null;
  }
}

export async function getRate(from: string, to: string): Promise<number | null> {
  if (from === to) return 1;
  if (!isCurrencySupported(from) || !isCurrencySupported(to)) {
    const cached = await readCached(from, to);
    return cached?.rate ?? null;
  }

  const cached = await readCached(from, to);
  if (cached && isFresh(cached.fetched_at)) {
    return cached.rate;
  }

  const fresh = await fetchFromApi(from, to);
  if (fresh != null) {
    await writeCached(from, to, fresh);
    return fresh;
  }

  return cached?.rate ?? null;
}

export async function convert(amount: number, from: string, to: string): Promise<number | null> {
  if (from === to) return amount;
  const rate = await getRate(from, to);
  if (rate == null) return null;
  return amount * rate;
}

export async function getLastRefreshTime(): Promise<string | null> {
  const db = getDb();
  const row = await db.getFirstAsync<{ fetched_at: string }>(
    'SELECT MAX(fetched_at) as fetched_at FROM exchange_rates'
  );
  return row?.fetched_at ?? null;
}

export async function refreshAllCachedRates(): Promise<void> {
  const db = getDb();
  const rows = await db.getAllAsync<{ base: string; target: string }>(
    'SELECT base, target FROM exchange_rates'
  );
  await Promise.all(
    rows.map(async ({ base, target }) => {
      if (!isCurrencySupported(base) || !isCurrencySupported(target)) return;
      const fresh = await fetchFromApi(base, target);
      if (fresh != null) await writeCached(base, target, fresh);
    })
  );
}
