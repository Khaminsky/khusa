import { create } from 'zustand';
import * as Crypto from 'expo-crypto';
import { getDb } from '@/services/Database';
import type { Debt } from '@/types';

interface DebtState {
  debts: Debt[];
  loadDebts: () => Promise<void>;
  addDebt: (data: Omit<Debt, 'id' | 'createdAt' | 'isSettled' | 'settledTransactionId'>) => Promise<Debt>;
  updateDebt: (id: string, data: Pick<Debt, 'personName' | 'amount' | 'currency' | 'description' | 'dueDate' | 'direction'>) => Promise<void>;
  deleteDebt: (id: string) => Promise<void>;
  markSettled: (id: string, settledTransactionId?: string) => Promise<void>;
}

type DebtRow = {
  id: string;
  direction: Debt['direction'];
  person_name: string;
  amount: number;
  currency: string;
  description: string | null;
  due_date: string | null;
  is_settled: number;
  settled_transaction_id: string | null;
  created_at: string;
};

function rowToDebt(r: DebtRow): Debt {
  return {
    id: r.id,
    direction: r.direction,
    personName: r.person_name,
    amount: r.amount,
    currency: r.currency,
    description: r.description ?? undefined,
    dueDate: r.due_date ?? undefined,
    isSettled: r.is_settled === 1,
    settledTransactionId: r.settled_transaction_id ?? undefined,
    createdAt: r.created_at,
  };
}

export const useDebtStore = create<DebtState>((set) => ({
  debts: [],

  loadDebts: async () => {
    const db = getDb();
    const rows = await db.getAllAsync<DebtRow>(
      'SELECT * FROM debts ORDER BY is_settled ASC, created_at DESC'
    );
    set({ debts: rows.map(rowToDebt) });
  },

  addDebt: async (data) => {
    const db = getDb();
    const id = Crypto.randomUUID();
    const now = new Date().toISOString();
    await db.runAsync(
      `INSERT INTO debts (id, direction, person_name, amount, currency, description, due_date, is_settled, settled_transaction_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
      [
        id,
        data.direction,
        data.personName,
        data.amount,
        data.currency,
        data.description ?? null,
        data.dueDate ?? null,
        now,
      ]
    );
    const debt: Debt = { id, ...data, isSettled: false, createdAt: now };
    set(s => ({ debts: [debt, ...s.debts] }));
    return debt;
  },

  updateDebt: async (id, data) => {
    const db = getDb();
    await db.runAsync(
      `UPDATE debts SET direction = ?, person_name = ?, amount = ?, currency = ?, description = ?, due_date = ? WHERE id = ?`,
      [data.direction, data.personName, data.amount, data.currency, data.description ?? null, data.dueDate ?? null, id]
    );
    set(s => ({
      debts: s.debts.map(d => d.id === id ? { ...d, ...data } : d),
    }));
  },

  deleteDebt: async (id) => {
    const db = getDb();
    await db.runAsync('DELETE FROM debts WHERE id = ?', [id]);
    set(s => ({ debts: s.debts.filter(d => d.id !== id) }));
  },

  markSettled: async (id, settledTransactionId) => {
    const db = getDb();
    await db.runAsync(
      'UPDATE debts SET is_settled = 1, settled_transaction_id = ? WHERE id = ?',
      [settledTransactionId ?? null, id]
    );
    set(s => ({
      debts: s.debts.map(d =>
        d.id === id ? { ...d, isSettled: true, settledTransactionId } : d
      ),
    }));
  },
}));
