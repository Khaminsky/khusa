export interface ReceiptScanResult {
  merchant?: string;
  total?: number;
  currency?: string;
  date?: string;
  lineItems?: { description: string; amount: number }[];
  rawText: string;
}

export interface ReceiptScannerAdapter {
  scan(imageUri: string): Promise<ReceiptScanResult>;
}

class StubReceiptScanner implements ReceiptScannerAdapter {
  async scan(_imageUri: string): Promise<ReceiptScanResult> {
    return {
      rawText: '',
      merchant: undefined,
      total: undefined,
      currency: undefined,
      date: undefined,
      lineItems: [],
    };
  }
}

export const receiptScanner: ReceiptScannerAdapter = new StubReceiptScanner();

export function parseReceiptText(text: string): Partial<ReceiptScanResult> {
  const result: Partial<ReceiptScanResult> = { rawText: text };
  if (!text) return result;

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  const totalRegex = /\b(total|amount due|grand total|to pay)\b[^\d]*(\d{1,3}(?:[,.\s]\d{3})*(?:[.,]\d{2})?)/i;
  for (const line of lines) {
    const m = line.match(totalRegex);
    if (m) {
      const numeric = m[2].replace(/[\s,](?=\d{3}\b)/g, '').replace(',', '.');
      const parsed = parseFloat(numeric);
      if (!isNaN(parsed)) {
        result.total = Math.round(parsed * 100);
        break;
      }
    }
  }

  const dateRegex = /\b(\d{4}[-/]\d{2}[-/]\d{2}|\d{2}[-/]\d{2}[-/]\d{4})\b/;
  for (const line of lines) {
    const m = line.match(dateRegex);
    if (m) { result.date = m[1]; break; }
  }

  if (lines.length > 0) result.merchant = lines[0];

  const currencyMatch = text.match(/\b(USD|EUR|GBP|MWK|KES|ZAR|ZMW|TZS)\b/);
  if (currencyMatch) result.currency = currencyMatch[1];

  return result;
}
