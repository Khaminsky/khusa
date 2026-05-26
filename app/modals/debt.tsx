import { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useDebtStore } from '@/stores/useDebtStore';
import { useCurrencyStore } from '@/stores/useCurrencyStore';
import { useAccountStore } from '@/stores/useAccountStore';
import { useTransactionStore } from '@/stores/useTransactionStore';
import { useCategoryStore } from '@/stores/useCategoryStore';
import { CURRENCIES, formatAmount } from '@/constants/currencies';
import { convert } from '@/services/ExchangeRate';
import { colors, fontSize, fontWeight, spacing, radius } from '@/constants/tokens';
import type { DebtDirection } from '@/types';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

export default function DebtModal() {
  const params = useLocalSearchParams<{ id?: string; direction?: string }>();
  const isEditing = Boolean(params.id);

  const debts = useDebtStore(s => s.debts);
  const addDebt = useDebtStore(s => s.addDebt);
  const updateDebt = useDebtStore(s => s.updateDebt);
  const deleteDebt = useDebtStore(s => s.deleteDebt);
  const markSettled = useDebtStore(s => s.markSettled);
  const defaultCurrency = useCurrencyStore(s => s.defaultCurrency);
  const accounts = useAccountStore(s => s.accounts);
  const refreshAccount = useAccountStore(s => s.refreshAccount);
  const addTransaction = useTransactionStore(s => s.addTransaction);
  const categories = useCategoryStore(s => s.categories);
  const existing = debts.find(d => d.id === params.id);

  const [settling, setSettling] = useState(false);
  const [pickAccountVisible, setPickAccountVisible] = useState(false);

  const initialDirection: DebtDirection =
    existing?.direction ?? (params.direction === 'i_owe' ? 'i_owe' : 'they_owe');

  const [direction, setDirection] = useState<DebtDirection>(initialDirection);
  const [personName, setPersonName] = useState(existing?.personName ?? '');
  const [amountText, setAmountText] = useState(
    existing ? (existing.amount / 100).toString() : ''
  );
  const [currency, setCurrency] = useState(existing?.currency ?? defaultCurrency);
  const [description, setDescription] = useState(existing?.description ?? '');
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (existing) {
      setDirection(existing.direction);
      setPersonName(existing.personName);
      setAmountText((existing.amount / 100).toString());
      setCurrency(existing.currency);
      setDescription(existing.description ?? '');
      setDueDate(existing.dueDate ?? '');
    }
  }, [existing?.id]);

  const accentColor = direction === 'they_owe' ? colors.credit : colors.debit;

  async function handleSubmit() {
    const trimmedName = personName.trim();
    if (!trimmedName) {
      Alert.alert('Error', "Please enter the person's name");
      return;
    }
    const parsedAmount = parseFloat(amountText.replace(',', '.'));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return;
    }
    const amountUnit = Math.round(parsedAmount * 100);
    const trimmedDesc = description.trim() || undefined;
    const trimmedDueDate = dueDate.trim() || undefined;
    if (trimmedDueDate && isNaN(Date.parse(trimmedDueDate))) {
      Alert.alert('Error', 'Due date must be in YYYY-MM-DD format');
      return;
    }

    setSubmitting(true);
    try {
      if (isEditing && params.id) {
        await updateDebt(params.id, {
          direction,
          personName: trimmedName,
          amount: amountUnit,
          currency,
          description: trimmedDesc,
          dueDate: trimmedDueDate,
        });
      } else {
        await addDebt({
          direction,
          personName: trimmedName,
          amount: amountUnit,
          currency,
          description: trimmedDesc,
          dueDate: trimmedDueDate,
        });
      }
      router.back();
    } catch {
      Alert.alert('Error', `Failed to ${isEditing ? 'update' : 'create'} debt`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!existing) return;
    Alert.alert('Delete debt', `Delete this record of ${existing.personName}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteDebt(existing.id);
          router.back();
        },
      },
    ]);
  }

  function pickSettleCategory(): string | null {
    if (!existing) return null;
    const preferredName = existing.direction === 'they_owe' ? 'Income' : 'Other';
    return categories.find(c => c.name === preferredName)?.id ?? categories[0]?.id ?? null;
  }

  async function settleWithoutTransaction() {
    if (!existing) return;
    setSettling(true);
    try {
      await markSettled(existing.id);
      router.back();
    } finally {
      setSettling(false);
    }
  }

  async function settleViaAccount(accountId: string) {
    if (!existing) return;
    const account = accounts.find(a => a.id === accountId);
    if (!account) return;
    const categoryId = pickSettleCategory();
    if (!categoryId) {
      Alert.alert('Error', 'Add at least one category before settling via an account');
      return;
    }

    setSettling(true);
    setPickAccountVisible(false);
    try {
      let amountInAccountCurrency = existing.amount;
      let originalAmount: number | undefined;
      let originalCurrency: string | undefined;
      let exchangeRate: number | undefined;

      if (existing.currency !== account.currency) {
        const converted = await convert(existing.amount, existing.currency, account.currency);
        if (converted == null) {
          Alert.alert(
            'Conversion unavailable',
            `Cannot convert ${existing.currency} to ${account.currency}. Pick a same-currency account or settle without a transaction.`
          );
          setSettling(false);
          return;
        }
        amountInAccountCurrency = Math.round(converted);
        originalAmount = existing.amount;
        originalCurrency = existing.currency;
        exchangeRate = converted / existing.amount;
      }

      const txType = existing.direction === 'they_owe' ? 'credit' : 'debit';
      const tx = await addTransaction(
        {
          accountId: account.id,
          type: txType,
          amount: amountInAccountCurrency,
          currency: account.currency,
          originalAmount,
          originalCurrency,
          exchangeRate,
          description: `Settled debt: ${existing.personName}`,
          categoryId,
        },
        account.type
      );
      await refreshAccount(account.id);
      await markSettled(existing.id, tx.id);
      router.back();
    } catch {
      Alert.alert('Error', 'Failed to settle debt');
    } finally {
      setSettling(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <TouchableOpacity style={styles.dismissArea} onPress={() => router.back()} />
      <View style={styles.sheet}>
        <View style={styles.handle} />
        <Text style={[styles.title, { color: accentColor }]}>
          {isEditing ? 'Edit Debt' : direction === 'they_owe' ? 'They Owe Me' : 'I Owe'}
        </Text>

        <ScrollView style={styles.form} keyboardShouldPersistTaps="handled">
          {/* Direction */}
          <Text style={styles.label}>Direction</Text>
          <View style={styles.directionRow}>
            <TouchableOpacity
              style={[styles.dirBtn, direction === 'they_owe' && { borderColor: colors.credit, backgroundColor: colors.credit + '22' }]}
              onPress={() => setDirection('they_owe')}
            >
              <Text style={[styles.dirText, direction === 'they_owe' && { color: colors.credit }]}>
                They Owe Me
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.dirBtn, direction === 'i_owe' && { borderColor: colors.debit, backgroundColor: colors.debit + '22' }]}
              onPress={() => setDirection('i_owe')}
            >
              <Text style={[styles.dirText, direction === 'i_owe' && { color: colors.debit }]}>
                I Owe
              </Text>
            </TouchableOpacity>
          </View>

          {/* Person */}
          <Text style={styles.label}>Person</Text>
          <TextInput
            style={styles.input}
            value={personName}
            onChangeText={setPersonName}
            placeholder="Name"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="words"
            selectionColor={accentColor}
          />

          {/* Amount */}
          <Text style={styles.label}>Amount</Text>
          <TextInput
            style={styles.input}
            value={amountText}
            onChangeText={setAmountText}
            placeholder={`0.00 ${currency}`}
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
            selectionColor={accentColor}
          />

          {/* Currency */}
          <Text style={styles.label}>Currency</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
            {CURRENCIES.map(c => (
              <TouchableOpacity
                key={c.code}
                style={[styles.chip, currency === c.code && { backgroundColor: accentColor, borderColor: accentColor }]}
                onPress={() => setCurrency(c.code)}
              >
                <Text style={[styles.chipText, currency === c.code && styles.chipTextActive]}>
                  {c.symbol} {c.code}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Description */}
          <Text style={styles.label}>Description (optional)</Text>
          <TextInput
            style={styles.input}
            value={description}
            onChangeText={setDescription}
            placeholder="What was this for?"
            placeholderTextColor={colors.textMuted}
            selectionColor={accentColor}
          />

          {/* Due date */}
          <Text style={styles.label}>Due date (optional)</Text>
          <TextInput
            style={styles.input}
            value={dueDate}
            onChangeText={setDueDate}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.textMuted}
            selectionColor={accentColor}
            autoCapitalize="none"
          />

          {existing && existing.isSettled && (
            <Text style={styles.settledBadge}>Settled</Text>
          )}

          <View style={styles.bottomPad} />
        </ScrollView>

        {isEditing && existing && !existing.isSettled && !pickAccountVisible && (
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={handleDelete}
              disabled={settling || submitting}
            >
              <Ionicons name="trash-outline" size={18} color={colors.debit} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.settleBtn]}
              onPress={() => setPickAccountVisible(true)}
              disabled={settling || submitting}
            >
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.textPrimary} />
              <Text style={styles.settleBtnText}>Settle</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.submitBtn, styles.flexBtn, { backgroundColor: accentColor }, submitting && styles.submitDisabled]}
              onPress={handleSubmit}
              disabled={submitting || settling}
            >
              <Text style={styles.submitText}>{submitting ? 'Saving…' : 'Save'}</Text>
            </TouchableOpacity>
          </View>
        )}

        {pickAccountVisible && existing && (
          <View style={styles.settleBox}>
            <Text style={styles.settleHeader}>Settle from which account?</Text>
            <ScrollView style={styles.settleList}>
              {accounts.map(acc => (
                <TouchableOpacity
                  key={acc.id}
                  style={styles.settleAccountRow}
                  onPress={() => settleViaAccount(acc.id)}
                  disabled={settling}
                >
                  <Text style={styles.settleAccountName}>{acc.name}</Text>
                  <Text style={styles.settleAccountMeta}>
                    {formatAmount(acc.balance, acc.currency)}
                  </Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={[styles.settleAccountRow, styles.settleNoTxRow]}
                onPress={settleWithoutTransaction}
                disabled={settling}
              >
                <Text style={styles.settleAccountName}>Just mark as settled</Text>
                <Text style={styles.settleAccountMeta}>(no transaction recorded)</Text>
              </TouchableOpacity>
            </ScrollView>
            <TouchableOpacity
              style={styles.settleCancel}
              onPress={() => setPickAccountVisible(false)}
              disabled={settling}
            >
              <Text style={styles.settleCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {(!isEditing || (existing && existing.isSettled)) && !pickAccountVisible && (
          <TouchableOpacity
            style={[styles.submitBtn, { backgroundColor: accentColor }, submitting && styles.submitDisabled]}
            onPress={handleSubmit}
            disabled={submitting}
          >
            <Text style={styles.submitText}>
              {submitting ? 'Saving…' : isEditing ? 'Save Changes' : 'Add Debt'}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  dismissArea: { flex: 1 },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
    height: '88%',
  },
  handle: {
    width: 40, height: 4, backgroundColor: colors.border, borderRadius: radius.full,
    alignSelf: 'center', marginTop: spacing.sm, marginBottom: spacing.md,
  },
  title: { fontSize: fontSize.lg, fontWeight: fontWeight.bold, textAlign: 'center', marginBottom: spacing.md },
  form: { flex: 1 },
  label: {
    fontSize: fontSize.sm, color: colors.textSecondary, fontWeight: fontWeight.medium,
    marginBottom: spacing.xs, marginTop: spacing.md,
  },
  directionRow: { flexDirection: 'row', gap: spacing.sm },
  dirBtn: {
    flex: 1, padding: spacing.sm, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, alignItems: 'center', backgroundColor: colors.surfaceElevated,
  },
  dirText: { fontSize: fontSize.sm, color: colors.textSecondary, fontWeight: fontWeight.medium },
  input: {
    backgroundColor: colors.surfaceElevated, color: colors.textPrimary, fontSize: fontSize.md,
    padding: spacing.sm, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  chipRow: { flexDirection: 'row' },
  chip: {
    backgroundColor: colors.surfaceElevated, borderRadius: radius.full,
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs, marginRight: spacing.xs,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  chipText: { color: colors.textSecondary, fontSize: fontSize.sm },
  chipTextActive: { color: colors.white, fontWeight: fontWeight.semibold },
  submitBtn: { borderRadius: radius.md, padding: spacing.md, alignItems: 'center', marginTop: spacing.md },
  submitDisabled: { opacity: 0.6 },
  submitText: { color: colors.white, fontSize: fontSize.md, fontWeight: fontWeight.bold },
  bottomPad: { height: spacing.xl },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    alignItems: 'center',
  },
  flexBtn: { flex: 1, marginTop: 0 },
  deleteBtn: {
    width: 44, height: 44, borderRadius: radius.md,
    justifyContent: 'center', alignItems: 'center',
    backgroundColor: colors.debit + '22',
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.debit + '55',
  },
  settleBtn: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2,
    borderRadius: radius.md, backgroundColor: colors.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  settleBtnText: { color: colors.textPrimary, fontSize: fontSize.sm, fontWeight: fontWeight.semibold },
  settledBadge: {
    marginTop: spacing.lg, alignSelf: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
    borderRadius: radius.full, backgroundColor: colors.surfaceElevated,
    color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: fontWeight.semibold,
  },
  settleBox: {
    marginTop: spacing.md,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  settleHeader: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  settleList: { maxHeight: 220 },
  settleAccountRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: spacing.sm, borderRadius: radius.sm,
    backgroundColor: colors.surface, marginBottom: spacing.xs,
  },
  settleNoTxRow: {
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
    borderStyle: 'dashed',
  },
  settleAccountName: { color: colors.textPrimary, fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  settleAccountMeta: { color: colors.textMuted, fontSize: fontSize.xs },
  settleCancel: { padding: spacing.sm, alignItems: 'center' },
  settleCancelText: { color: colors.textMuted, fontSize: fontSize.sm },
});
