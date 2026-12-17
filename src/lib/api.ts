import type { CurrencyConfig } from '../types.ts';

// Strictly held in JS memory (never localStorage / sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Unexpected response format' };
  }

  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }

  return data as T;
}

export async function downloadCsv(path: string, filename: string): Promise<void> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const res = await fetch(path, { headers, credentials: 'include' });
  if (!res.ok) {
    throw new Error('Unable to export CSV report.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const FALLBACK_SYMBOLS: Record<string, string> = {
  USD: '$',
  NGN: '₦',
  GBP: '£',
  EUR: '€',
  GHS: 'GH₵',
  ZAR: 'R',
  KES: 'KSh',
  CAD: 'CA$',
  INR: '₹',
};

export function formatMoney(
  minorAmount: number | undefined | null,
  currencyCode = 'USD',
  currencies?: CurrencyConfig[]
): string {
  const safeMinor = Number(minorAmount || 0);
  const found = currencies?.find((c) => c.code === currencyCode);
  const symbol = found?.symbol || FALLBACK_SYMBOLS[currencyCode] || `${currencyCode} `;
  const decimals = found?.minor_unit_decimals ?? 2;
  const absVal = Math.abs(safeMinor) / Math.pow(10, decimals);
  const formatted = absVal.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${safeMinor < 0 ? '-' : ''}${symbol}${formatted} ${currencyCode}`;
}
