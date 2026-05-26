import { create } from 'zustand';
import { getDb } from '@/services/Database';

interface UiState {
  balanceHidden: boolean;
  shakeToUndo: boolean;
  locationEnabled: boolean;
  loadUiPrefs: () => Promise<void>;
  toggleBalanceHidden: () => Promise<void>;
  setShakeToUndo: (enabled: boolean) => Promise<void>;
  setLocationEnabled: (enabled: boolean) => Promise<void>;
}

async function readBoolSetting(key: string, fallback: boolean): Promise<boolean> {
  const db = getDb();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?', [key]
  );
  if (!row) return fallback;
  return row.value === 'true';
}

async function writeBoolSetting(key: string, value: boolean): Promise<void> {
  const db = getDb();
  await db.runAsync(
    'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
    [key, value ? 'true' : 'false']
  );
}

export const useUiStore = create<UiState>((set, get) => ({
  balanceHidden: false,
  shakeToUndo: true,
  locationEnabled: false,

  loadUiPrefs: async () => {
    const [balanceHidden, shakeToUndo, locationEnabled] = await Promise.all([
      readBoolSetting('balance_hidden', false),
      readBoolSetting('shake_to_undo', true),
      readBoolSetting('location_enabled', false),
    ]);
    set({ balanceHidden, shakeToUndo, locationEnabled });
  },

  toggleBalanceHidden: async () => {
    const next = !get().balanceHidden;
    await writeBoolSetting('balance_hidden', next);
    set({ balanceHidden: next });
  },

  setShakeToUndo: async (enabled) => {
    await writeBoolSetting('shake_to_undo', enabled);
    set({ shakeToUndo: enabled });
  },

  setLocationEnabled: async (enabled) => {
    await writeBoolSetting('location_enabled', enabled);
    set({ locationEnabled: enabled });
  },
}));
