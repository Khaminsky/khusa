import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getDb } from './Database';

type ExportFormat = 'json' | 'csv';

interface ExportPayload {
  exportedAt: string;
  accounts: unknown[];
  categories: unknown[];
  transactions: unknown[];
  debts: unknown[];
}

async function gatherData(): Promise<ExportPayload> {
  const db = getDb();
  const [accounts, categories, transactions, debts] = await Promise.all([
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM accounts'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM categories'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM transactions ORDER BY timestamp DESC'),
    db.getAllAsync<Record<string, unknown>>('SELECT * FROM debts ORDER BY created_at DESC'),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    accounts,
    categories,
    transactions,
    debts,
  };
}

function rowsToCsv(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return '';
  const headers = Array.from(
    rows.reduce<Set<string>>((set, r) => {
      Object.keys(r).forEach(k => set.add(k));
      return set;
    }, new Set())
  );
  const escape = (v: unknown): string => {
    if (v == null) return '';
    const s = String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map(h => escape(row[h])).join(','));
  }
  return lines.join('\n');
}

export async function exportData(format: ExportFormat): Promise<void> {
  const payload = await gatherData();
  const stamp = payload.exportedAt.replace(/[:.]/g, '-');

  if (format === 'json') {
    const path = `${FileSystem.cacheDirectory}khusa-export-${stamp}.json`;
    await FileSystem.writeAsStringAsync(path, JSON.stringify(payload, null, 2));
    await shareOrThrow(path, 'application/json');
    return;
  }

  // CSV — one file per table, concatenated with separator headers
  const sections = [
    { name: 'accounts', rows: payload.accounts as Record<string, unknown>[] },
    { name: 'categories', rows: payload.categories as Record<string, unknown>[] },
    { name: 'transactions', rows: payload.transactions as Record<string, unknown>[] },
    { name: 'debts', rows: payload.debts as Record<string, unknown>[] },
  ];
  const body = sections
    .map(s => `# ${s.name.toUpperCase()}\n${rowsToCsv(s.rows)}`)
    .join('\n\n');

  const path = `${FileSystem.cacheDirectory}khusa-export-${stamp}.csv`;
  await FileSystem.writeAsStringAsync(path, body);
  await shareOrThrow(path, 'text/csv');
}

async function shareOrThrow(uri: string, mimeType: string): Promise<void> {
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error(`Sharing is not available. File saved to ${uri}`);
  }
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: 'Export Khusa data' });
}
