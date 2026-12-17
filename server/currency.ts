import { db } from './db.ts';

export interface RateConversionResult {
  convertedMinor: number;
  rate: number;
  rateTimestamp: string;
  source: string;
  available: boolean;
  error?: string;
}

const STALE_MS = 6 * 60 * 60 * 1000; // 6 hours cache window

export async function refreshLiveExchangeRates(base = 'USD'): Promise<{
  ok: boolean;
  source: string;
  fetchedAt: string;
  count: number;
  error?: string;
}> {
  const url = process.env.EXCHANGE_RATE_API_URL || `https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!resp.ok) {
      return {
        ok: false,
        source: url,
        fetchedAt: new Date().toISOString(),
        count: 0,
        error: `Exchange-rate provider returned HTTP ${resp.status}`,
      };
    }

    const data = (await resp.json()) as {
      result?: string;
      rates?: Record<string, number>;
      time_last_update_utc?: string;
    };

    if (!data.rates || typeof data.rates !== 'object') {
      return {
        ok: false,
        source: url,
        fetchedAt: new Date().toISOString(),
        count: 0,
        error: 'Exchange-rate payload did not contain valid rates map',
      };
    }

    const fetchedAt = new Date().toISOString();
    const currencies = db.prepare('SELECT code FROM currencies WHERE is_enabled = 1').all() as Array<{ code: string }>;
    const upsert = db.prepare(`
      INSERT INTO exchange_rates (base_currency, target_currency, rate, source, fetched_at, status)
      VALUES (?, ?, ?, ?, ?, 'active')
      ON CONFLICT(base_currency, target_currency) DO UPDATE SET
        rate = excluded.rate,
        source = excluded.source,
        fetched_at = excluded.fetched_at,
        status = 'active'
    `);

    let count = 0;
    for (const row of currencies) {
      const rate = row.code === base ? 1 : data.rates[row.code];
      if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
        upsert.run(base, row.code, rate, 'open.er-api.com', fetchedAt);
        count++;
      }
    }

    return { ok: true, source: 'open.er-api.com', fetchedAt, count };
  } catch (err) {
    return {
      ok: false,
      source: url,
      fetchedAt: new Date().toISOString(),
      count: 0,
      error: err instanceof Error ? err.message : 'Unable to reach exchange-rate API',
    };
  }
}

export async function getExchangeRate(fromCurrency: string, toCurrency: string): Promise<{
  available: boolean;
  rate: number | null;
  fetchedAt: string | null;
  source: string | null;
  error?: string;
}> {
  if (fromCurrency === toCurrency) {
    return {
      available: true,
      rate: 1,
      fetchedAt: new Date().toISOString(),
      source: 'identity',
    };
  }

  let fromRow = db.prepare(`SELECT rate, fetched_at, source FROM exchange_rates WHERE base_currency = 'USD' AND target_currency = ?`).get(fromCurrency) as
    | { rate: number; fetched_at: string; source: string }
    | undefined;
  let toRow = db.prepare(`SELECT rate, fetched_at, source FROM exchange_rates WHERE base_currency = 'USD' AND target_currency = ?`).get(toCurrency) as
    | { rate: number; fetched_at: string; source: string }
    | undefined;

  const isStale =
    !fromRow ||
    !toRow ||
    Date.now() - new Date(fromRow.fetched_at).getTime() > STALE_MS ||
    Date.now() - new Date(toRow.fetched_at).getTime() > STALE_MS;

  if (isStale) {
    const refresh = await refreshLiveExchangeRates('USD');
    if (refresh.ok) {
      fromRow = db.prepare(`SELECT rate, fetched_at, source FROM exchange_rates WHERE base_currency = 'USD' AND target_currency = ?`).get(fromCurrency) as
        | { rate: number; fetched_at: string; source: string }
        | undefined;
      toRow = db.prepare(`SELECT rate, fetched_at, source FROM exchange_rates WHERE base_currency = 'USD' AND target_currency = ?`).get(toCurrency) as
        | { rate: number; fetched_at: string; source: string }
        | undefined;
    } else if (!fromRow || !toRow) {
      return {
        available: false,
        rate: null,
        fetchedAt: null,
        source: null,
        error: refresh.error || 'Exchange rates unavailable — conversion blocked to prevent inaccurate values.',
      };
    }
  }

  if (!fromRow || !toRow) {
    return {
      available: false,
      rate: null,
      fetchedAt: null,
      source: null,
      error: `No live exchange rate available for ${fromCurrency} -> ${toCurrency}.`,
    };
  }

  const crossRate = toRow.rate / fromRow.rate;
  return {
    available: true,
    rate: Number(crossRate.toFixed(6)),
    fetchedAt: toRow.fetched_at,
    source: toRow.source,
  };
}

export async function convertMinorAmount(
  amountMinor: number,
  fromCurrency: string,
  toCurrency: string
): Promise<RateConversionResult> {
  if (fromCurrency === toCurrency) {
    return {
      convertedMinor: amountMinor,
      rate: 1,
      rateTimestamp: new Date().toISOString(),
      source: 'identity',
      available: true,
    };
  }

  const rateInfo = await getExchangeRate(fromCurrency, toCurrency);
  if (!rateInfo.available || rateInfo.rate === null || !rateInfo.fetchedAt) {
    return {
      convertedMinor: amountMinor,
      rate: 0,
      rateTimestamp: '',
      source: 'unavailable',
      available: false,
      error: rateInfo.error || 'Live exchange rate unavailable',
    };
  }

  const convertedMinor = Math.round(amountMinor * rateInfo.rate);
  return {
    convertedMinor,
    rate: rateInfo.rate,
    rateTimestamp: rateInfo.fetchedAt,
    source: rateInfo.source || 'exchange-rate-api',
    available: true,
  };
}
