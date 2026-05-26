import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ListRenderItem } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAccountStore } from '@/stores/useAccountStore';
import { useCurrencyStore } from '@/stores/useCurrencyStore';
import { useUiStore } from '@/stores/useUiStore';
import { useDebtStore } from '@/stores/useDebtStore';
import { formatAmount } from '@/constants/currencies';
import { convert } from '@/services/ExchangeRate';
import { colors, fontSize, fontWeight, spacing, radius } from '@/constants/tokens';
import type { Account, Debt } from '@/types';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

const ACCOUNT_TYPE_LABELS: Record<Account['type'], string> = {
  cash: 'Cash',
  bank: 'Bank',
  mobile_money: 'Mobile Money',
  credit: 'Credit',
};

export default function AccountsScreen() {
  const insets = useSafeAreaInsets();
  const accounts = useAccountStore(s => s.accounts);
  const defaultCurrency = useCurrencyStore(s => s.defaultCurrency);
  const balanceHidden = useUiStore(s => s.balanceHidden);
  const toggleBalanceHidden = useUiStore(s => s.toggleBalanceHidden);

  const [netWorth, setNetWorth] = useState<number | null>(null);
  const [netWorthMissing, setNetWorthMissing] = useState(false);

  useEffect(() => {
    if (accounts.length === 0) {
      setNetWorth(null);
      return;
    }
    let cancelled = false;
    (async () => {
      let total = 0;
      let anyMissing = false;
      for (const acc of accounts) {
        const signedBalance = acc.type === 'credit' ? -acc.balance : acc.balance;
        if (acc.currency === defaultCurrency) {
          total += signedBalance;
          continue;
        }
        const converted = await convert(signedBalance, acc.currency, defaultCurrency);
        if (converted == null) { anyMissing = true; continue; }
        total += converted;
      }
      if (!cancelled) {
        setNetWorth(Math.round(total));
        setNetWorthMissing(anyMissing);
      }
    })();
    return () => { cancelled = true; };
  }, [accounts, defaultCurrency]);

  const renderAccount: ListRenderItem<Account> = ({ item }) => {
    const isOutstanding = item.type === 'credit' && item.balance > 0;
    const balanceColor = isOutstanding ? colors.creditOutstanding : colors.textPrimary;

    return (
      <TouchableOpacity
        style={styles.accountRow}
        onPress={() => router.push({ pathname: '/account/[id]', params: { id: item.id } })}
        activeOpacity={0.7}
      >
        <View style={[styles.iconBadge, { backgroundColor: item.color + '22', borderColor: item.color + '55' }]}>
          <Ionicons name={item.icon as IoniconsName} size={20} color={item.color} />
        </View>
        <View style={styles.accountInfo}>
          <Text style={styles.accountName}>{item.name}</Text>
          <Text style={styles.accountType}>{ACCOUNT_TYPE_LABELS[item.type]} · {item.currency}</Text>
        </View>
        <View style={styles.accountRight}>
          <Text style={[styles.accountBalance, { color: balanceColor }]}>
            {balanceHidden ? '••••' : formatAmount(item.balance, item.currency)}
          </Text>
          {isOutstanding && (
            <Text style={styles.outstandingLabel}>outstanding</Text>
          )}
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={styles.headerTitle}>Accounts</Text>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() => router.push('/modals/add-account')}
        >
          <Text style={styles.addBtnText}>+ Add</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={accounts}
        keyExtractor={a => a.id}
        renderItem={renderAccount}
        ListHeaderComponent={
          accounts.length > 0 ? (
            <View style={styles.netWorthCard}>
              <View style={styles.netWorthHeader}>
                <Text style={styles.netWorthLabel}>Net worth · {defaultCurrency}</Text>
                <TouchableOpacity onPress={toggleBalanceHidden} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Ionicons
                    name={balanceHidden ? 'eye-off-outline' : 'eye-outline'}
                    size={16}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
              </View>
              <Text style={styles.netWorthValue}>
                {balanceHidden
                  ? '••••••'
                  : netWorth == null
                    ? '—'
                    : formatAmount(netWorth, defaultCurrency)}
              </Text>
              {netWorthMissing && !balanceHidden && (
                <Text style={styles.netWorthNote}>Some currencies couldn't be converted</Text>
              )}
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Ionicons name="wallet-outline" size={48} color={colors.textMuted} style={styles.emptyIcon} />
            <Text style={styles.emptyTitle}>No accounts yet</Text>
            <Text style={styles.emptySubtitle}>Add an account to start tracking</Text>
            <TouchableOpacity
              style={styles.emptyBtn}
              onPress={() => router.push('/modals/add-account')}
            >
              <Text style={styles.emptyBtnText}>Add Account</Text>
            </TouchableOpacity>
          </View>
        }
        ListFooterComponent={
          accounts.length > 0 ? <DebtsSection /> : null
        }
        contentContainerStyle={styles.list}
      />
    </View>
  );
}

function DebtsSection() {
  const debts = useDebtStore(s => s.debts);
  const active = debts.filter(d => !d.isSettled);
  const theyOwe = active.filter(d => d.direction === 'they_owe');
  const iOwe = active.filter(d => d.direction === 'i_owe');

  return (
    <View style={styles.debtsSection}>
      <View style={styles.debtsHeader}>
        <Text style={styles.sectionTitle}>Debts</Text>
        <TouchableOpacity
          style={styles.debtAddBtn}
          onPress={() => router.push('/modals/debt')}
        >
          <Text style={styles.addBtnText}>+ Add</Text>
        </TouchableOpacity>
      </View>

      <DebtGroup
        label="They Owe Me"
        debts={theyOwe}
        accentColor={colors.credit}
        emptyHint="Tap + Add to record money owed to you"
      />
      <View style={{ height: spacing.sm }} />
      <DebtGroup
        label="I Owe"
        debts={iOwe}
        accentColor={colors.debit}
        emptyHint="Tap + Add to record money you owe"
      />
    </View>
  );
}

function DebtGroup({
  label,
  debts,
  accentColor,
  emptyHint,
}: {
  label: string;
  debts: Debt[];
  accentColor: string;
  emptyHint: string;
}) {
  return (
    <View style={styles.debtGroup}>
      <Text style={styles.debtGroupLabel}>{label}</Text>
      {debts.length === 0 ? (
        <Text style={styles.debtPlaceholder}>{emptyHint}</Text>
      ) : (
        debts.map(debt => <DebtRow key={debt.id} debt={debt} accentColor={accentColor} />)
      )}
    </View>
  );
}

function DebtRow({ debt, accentColor }: { debt: Debt; accentColor: string }) {
  return (
    <TouchableOpacity
      style={styles.debtRow}
      onPress={() => router.push({ pathname: '/modals/debt', params: { id: debt.id } })}
      activeOpacity={0.7}
    >
      <View style={styles.debtRowLeft}>
        <Text style={styles.debtPersonName}>{debt.personName}</Text>
        {debt.description ? (
          <Text style={styles.debtDescription} numberOfLines={1}>{debt.description}</Text>
        ) : null}
        {debt.dueDate ? (
          <Text style={styles.debtDueDate}>Due {debt.dueDate}</Text>
        ) : null}
      </View>
      <View style={styles.debtRowRight}>
        <Text style={[styles.debtAmount, { color: accentColor }]}>
          {formatAmount(debt.amount, debt.currency)}
        </Text>
        <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    fontSize: fontSize.xl,
    fontWeight: fontWeight.bold,
    color: colors.textPrimary,
  },
  addBtn: {
    backgroundColor: colors.credit,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  addBtnText: {
    color: colors.white,
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  list: {
    paddingTop: spacing.xs,
  },
  netWorthCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  netWorthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  netWorthLabel: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    fontWeight: fontWeight.medium,
    letterSpacing: 0.5,
  },
  netWorthValue: {
    fontSize: fontSize.xxl,
    fontWeight: fontWeight.bold,
    color: colors.textPrimary,
  },
  netWorthNote: {
    marginTop: spacing.xs,
    fontSize: fontSize.xs,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    marginHorizontal: spacing.md,
    marginBottom: spacing.xs,
    borderRadius: radius.md,
    gap: spacing.sm,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  accountInfo: {
    flex: 1,
  },
  accountName: {
    fontSize: fontSize.md,
    fontWeight: fontWeight.semibold,
    color: colors.textPrimary,
  },
  accountType: {
    fontSize: fontSize.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  accountRight: {
    alignItems: 'flex-end',
  },
  accountBalance: {
    fontSize: fontSize.md,
    fontWeight: fontWeight.semibold,
  },
  outstandingLabel: {
    fontSize: fontSize.xs,
    color: colors.creditOutstanding,
    marginTop: 2,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
  },
  emptyIcon: {
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  emptySubtitle: {
    fontSize: fontSize.sm,
    color: colors.textMuted,
    marginBottom: spacing.lg,
  },
  emptyBtn: {
    backgroundColor: colors.credit,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
  },
  emptyBtnText: {
    color: colors.white,
    fontWeight: fontWeight.semibold,
    fontSize: fontSize.md,
  },
  debtsSection: {
    marginTop: spacing.lg,
    marginHorizontal: spacing.md,
    marginBottom: spacing.xl,
  },
  debtsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  debtAddBtn: {
    backgroundColor: colors.credit,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  },
  sectionTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
    color: colors.textPrimary,
  },
  debtGroup: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  debtGroupLabel: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  debtPlaceholder: {
    fontSize: fontSize.sm,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  debtRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: spacing.sm,
  },
  debtRowLeft: {
    flex: 1,
  },
  debtPersonName: {
    fontSize: fontSize.md,
    fontWeight: fontWeight.semibold,
    color: colors.textPrimary,
  },
  debtDescription: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  debtDueDate: {
    fontSize: fontSize.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  debtRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  debtAmount: {
    fontSize: fontSize.md,
    fontWeight: fontWeight.semibold,
  },
});
