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
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useTransactionStore } from '@/stores/useTransactionStore';
import { useAccountStore } from '@/stores/useAccountStore';
import { useCategoryStore } from '@/stores/useCategoryStore';
import { captureLocation } from '@/services/Location';
import { getRate } from '@/services/ExchangeRate';
import { receiptScanner, parseReceiptText } from '@/services/ReceiptScanner';
import { CURRENCIES, formatAmount } from '@/constants/currencies';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import type { TransactionType } from '@/types';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];
import { colors, fontSize, fontWeight, spacing, radius } from '@/constants/tokens';

export default function TransactionModal() {
  const params = useLocalSearchParams<{ type?: string }>();
  const txType: TransactionType = params.type === 'credit' ? 'credit' : 'debit';

  const accounts = useAccountStore(s => s.accounts);
  const activeAccountId = useAccountStore(s => s.activeAccountId);
  const updateLastUsed = useAccountStore(s => s.updateLastUsed);
  const addTransaction = useTransactionStore(s => s.addTransaction);
  const lastUsedCategoryId = useTransactionStore(s => s.lastUsedCategoryId);
  const categories = useCategoryStore(s => s.categories);

  const defaultCategoryId = lastUsedCategoryId && categories.find(c => c.id === lastUsedCategoryId)
    ? lastUsedCategoryId
    : categories[0]?.id ?? '';

  const [selectedAccountId, setSelectedAccountId] = useState<string>(activeAccountId ?? '');
  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(defaultCategoryId);
  const [overrideCurrency, setOverrideCurrency] = useState<string | null>(null);
  const [convertedRate, setConvertedRate] = useState<number | null>(null);
  const [rateLoading, setRateLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receiptImageUri, setReceiptImageUri] = useState<string | undefined>(undefined);
  const [receiptRawData, setReceiptRawData] = useState<string | undefined>(undefined);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!selectedCategoryId && categories.length > 0) {
      const fallback = lastUsedCategoryId && categories.find(c => c.id === lastUsedCategoryId)
        ? lastUsedCategoryId
        : categories[0].id;
      setSelectedCategoryId(fallback);
    }
  }, [categories.length]);

  const selectedAccount = accounts.find(a => a.id === selectedAccountId);
  const accountCurrency = selectedAccount?.currency ?? 'MWK';
  const txCurrency = overrideCurrency ?? accountCurrency;
  const isForeignCurrency = txCurrency !== accountCurrency;

  // Reset override when switching to an account whose currency matches the override
  useEffect(() => {
    if (overrideCurrency && overrideCurrency === accountCurrency) {
      setOverrideCurrency(null);
    }
  }, [accountCurrency]);

  // Fetch conversion rate when currencies differ
  useEffect(() => {
    if (!isForeignCurrency) {
      setConvertedRate(null);
      return;
    }
    let cancelled = false;
    setRateLoading(true);
    getRate(txCurrency, accountCurrency).then(rate => {
      if (!cancelled) {
        setConvertedRate(rate);
        setRateLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [txCurrency, accountCurrency]);

  const parsedAmountValue = parseFloat(amountText.replace(',', '.'));
  const convertedPreview =
    isForeignCurrency && convertedRate != null && !isNaN(parsedAmountValue) && parsedAmountValue > 0
      ? parsedAmountValue * convertedRate
      : null;

  async function handleSubmit() {
    if (!selectedAccountId) {
      Alert.alert('Error', 'Please select an account');
      return;
    }
    const parsedAmount = parseFloat(amountText.replace(',', '.'));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return;
    }
    if (!description.trim()) {
      Alert.alert('Error', 'Please enter a description');
      return;
    }
    if (!selectedCategoryId) {
      Alert.alert('Error', 'Please select a category');
      return;
    }

    setSubmitting(true);
    try {
      const subunit = 100; // all supported currencies use 100 subunits

      let amountInAccountCurrency: number;
      let originalAmountUnit: number | undefined;
      let originalCurrencyCode: string | undefined;
      let exchangeRateUsed: number | undefined;

      if (isForeignCurrency) {
        if (convertedRate == null) {
          Alert.alert(
            'Conversion unavailable',
            `Cannot convert ${txCurrency} to ${accountCurrency}. Connect to the internet, or pick a supported currency.`
          );
          setSubmitting(false);
          return;
        }
        amountInAccountCurrency = Math.round(parsedAmount * convertedRate * subunit);
        originalAmountUnit = Math.round(parsedAmount * subunit);
        originalCurrencyCode = txCurrency;
        exchangeRateUsed = convertedRate;
      } else {
        amountInAccountCurrency = Math.round(parsedAmount * subunit);
      }

      // Silently capture location (non-blocking if denied)
      const location = await captureLocation();

      await addTransaction(
        {
          accountId: selectedAccountId,
          type: txType,
          amount: amountInAccountCurrency,
          currency: accountCurrency,
          originalAmount: originalAmountUnit,
          originalCurrency: originalCurrencyCode,
          exchangeRate: exchangeRateUsed,
          description: description.trim(),
          categoryId: selectedCategoryId,
          latitude: location?.latitude,
          longitude: location?.longitude,
          receiptImageUri,
          receiptRawData,
        },
        selectedAccount?.type
      );

      await updateLastUsed(selectedAccountId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      router.back();
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Alert.alert('Error', 'Failed to save transaction');
    } finally {
      setSubmitting(false);
    }
  }

  const accentColor = txType === 'credit' ? colors.credit : colors.debit;
  const typeLabel = txType === 'credit' ? 'Income / Credit' : 'Expense / Debit';

  const allTransactions = useTransactionStore(s => s.transactions);
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthStartIso = monthStart.toISOString();

  const monthSpendByCategory = (() => {
    const map = new Map<string, number>();
    for (const t of allTransactions) {
      if (t.type !== 'debit') continue;
      if (t.timestamp < monthStartIso) continue;
      map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + t.amount);
    }
    return map;
  })();

  async function handleScanReceipt() {
    setScanning(true);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera required', 'Grant camera access to scan receipts.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.8,
        allowsEditing: false,
      });
      if (result.canceled || result.assets.length === 0) return;
      const asset = result.assets[0];
      setReceiptImageUri(asset.uri);

      const scan = await receiptScanner.scan(asset.uri);
      const parsed = scan.rawText ? parseReceiptText(scan.rawText) : {};
      const merged = { ...parsed, ...scan };

      setReceiptRawData(JSON.stringify(merged));

      if (merged.total != null) {
        setAmountText((merged.total / 100).toString());
      }
      if (merged.merchant && !description) {
        setDescription(merged.merchant);
      }
      if (merged.currency && CURRENCIES.find(c => c.code === merged.currency)) {
        if (merged.currency !== accountCurrency) {
          setOverrideCurrency(merged.currency);
        }
      }
      if (!merged.total && !merged.merchant) {
        Alert.alert(
          'Scan saved',
          'Receipt image attached. Auto-fill needs a development build with ML Kit — please enter the amount manually.'
        );
      }
    } catch {
      Alert.alert('Error', 'Could not scan receipt');
    } finally {
      setScanning(false);
    }
  }

  function clearReceipt() {
    setReceiptImageUri(undefined);
    setReceiptRawData(undefined);
  }

  return (
    <KeyboardAvoidingView
      style={styles.overlay}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <TouchableOpacity style={styles.dismissArea} onPress={() => router.back()} />
      <View style={styles.sheet}>
        {/* Handle */}
        <View style={styles.handle} />

        <Text style={[styles.title, { color: accentColor }]}>{typeLabel}</Text>

        <ScrollView style={styles.form} keyboardShouldPersistTaps="handled">
          {/* Account */}
          <Text style={styles.label}>Account</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
            {accounts.map(acc => {
              const isActive = selectedAccountId === acc.id;
              return (
                <TouchableOpacity
                  key={acc.id}
                  style={[styles.chip, isActive && { backgroundColor: accentColor, borderColor: accentColor }]}
                  onPress={() => setSelectedAccountId(acc.id)}
                >
                  <Ionicons
                    name={acc.icon as IoniconsName}
                    size={14}
                    color={isActive ? colors.white : colors.textSecondary}
                    style={styles.chipIcon}
                  />
                  <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                    {acc.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {accounts.length === 0 && (
              <Text style={styles.emptyNote}>No accounts — add one in Accounts tab first</Text>
            )}
          </ScrollView>

          {/* Amount */}
          <View style={styles.amountHeader}>
            <Text style={styles.label}>Amount</Text>
            <TouchableOpacity
              onPress={handleScanReceipt}
              disabled={scanning}
              style={styles.scanBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons
                name={scanning ? 'hourglass-outline' : 'camera-outline'}
                size={18}
                color={accentColor}
              />
              <Text style={[styles.scanBtnText, { color: accentColor }]}>
                {scanning ? 'Scanning…' : receiptImageUri ? 'Rescan' : 'Scan receipt'}
              </Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.input}
            value={amountText}
            onChangeText={setAmountText}
            placeholder={`0.00 ${txCurrency}`}
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
            selectionColor={accentColor}
          />
          {receiptImageUri && (
            <TouchableOpacity style={styles.receiptChip} onPress={clearReceipt}>
              <Ionicons name="receipt-outline" size={14} color={colors.textSecondary} />
              <Text style={styles.receiptChipText}>Receipt attached</Text>
              <Ionicons name="close-circle" size={14} color={colors.textMuted} />
            </TouchableOpacity>
          )}

          {/* Currency override */}
          <Text style={styles.label}>Currency</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
            {CURRENCIES.map(c => {
              const isActive = txCurrency === c.code;
              const isAccountCurrency = c.code === accountCurrency;
              return (
                <TouchableOpacity
                  key={c.code}
                  style={[styles.chip, isActive && { backgroundColor: accentColor, borderColor: accentColor }]}
                  onPress={() => setOverrideCurrency(isAccountCurrency ? null : c.code)}
                >
                  <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                    {c.symbol} {c.code}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {isForeignCurrency && (
            <Text style={styles.conversionNote}>
              {rateLoading
                ? `Looking up ${txCurrency} → ${accountCurrency} rate…`
                : convertedRate == null
                  ? `No rate available — connect to the internet`
                  : convertedPreview != null
                    ? `≈ ${formatAmount(Math.round(convertedPreview * 100), accountCurrency)} (rate ${convertedRate.toFixed(4)})`
                    : `1 ${txCurrency} = ${convertedRate.toFixed(4)} ${accountCurrency}`
              }
            </Text>
          )}

          {/* Description */}
          <Text style={styles.label}>Description</Text>
          <TextInput
            style={styles.input}
            value={description}
            onChangeText={setDescription}
            placeholder="What was this for?"
            placeholderTextColor={colors.textMuted}
            selectionColor={accentColor}
          />

          {/* Category */}
          <Text style={styles.label}>Category</Text>
          <View style={styles.categoryGrid}>
            {categories.map(cat => {
              const isActive = selectedCategoryId === cat.id;
              const spent = monthSpendByCategory.get(cat.id) ?? 0;
              const overBudget = cat.budgetLimit != null && spent > cat.budgetLimit;
              const ratio = cat.budgetLimit ? Math.min(1, spent / cat.budgetLimit) : 0;
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[
                    styles.categoryChip,
                    isActive && { backgroundColor: cat.color + '33', borderColor: cat.color },
                  ]}
                  onPress={() => setSelectedCategoryId(cat.id)}
                >
                  <Ionicons
                    name={cat.icon as IoniconsName}
                    size={16}
                    color={isActive ? cat.color : colors.textSecondary}
                  />
                  <Text style={[styles.categoryLabel, isActive && { color: cat.color }]}>
                    {cat.name}
                  </Text>
                  {cat.budgetLimit != null && (
                    <View style={[styles.budgetDot, { backgroundColor: overBudget ? colors.debit : cat.color, opacity: 0.4 + ratio * 0.6 }]} />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
          {selectedCategoryId && (() => {
            const cat = categories.find(c => c.id === selectedCategoryId);
            if (!cat?.budgetLimit) return null;
            const spent = monthSpendByCategory.get(cat.id) ?? 0;
            const overBudget = spent > cat.budgetLimit;
            const currency = cat.budgetCurrency ?? accountCurrency;
            return (
              <Text style={[styles.budgetNote, overBudget && { color: colors.debit }]}>
                {overBudget ? 'Over budget · ' : ''}
                {formatAmount(spent, currency)} / {formatAmount(cat.budgetLimit, currency)} this month
              </Text>
            );
          })()}

          <View style={styles.bottomPad} />
        </ScrollView>

        {/* Submit */}
        <TouchableOpacity
          style={[styles.submitBtn, { backgroundColor: accentColor }, submitting && styles.submitDisabled]}
          onPress={handleSubmit}
          disabled={submitting}
        >
          <Text style={styles.submitText}>{submitting ? 'Saving…' : 'Save'}</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xl,
    height: '88%',
  },
  handle: {
    width: 40,
    height: 4,
    backgroundColor: colors.border,
    borderRadius: radius.full,
    alignSelf: 'center',
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  title: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
    marginBottom: spacing.md,
    textAlign: 'center',
  },
  form: {
    flex: 1,
  },
  label: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    fontWeight: fontWeight.medium,
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  input: {
    backgroundColor: colors.surfaceElevated,
    color: colors.textPrimary,
    fontSize: fontSize.md,
    padding: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipRow: {
    flexDirection: 'row',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    marginRight: spacing.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipIcon: {
    marginRight: spacing.xs,
  },
  chipText: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
  },
  chipTextActive: {
    color: colors.white,
    fontWeight: fontWeight.semibold,
  },
  emptyNote: {
    color: colors.textMuted,
    fontSize: fontSize.sm,
    fontStyle: 'italic',
  },
  conversionNote: {
    color: colors.textSecondary,
    fontSize: fontSize.xs,
    marginTop: spacing.xs,
    fontStyle: 'italic',
  },
  amountHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  scanBtnText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
  },
  receiptChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  receiptChipText: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
  },
  budgetDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  budgetNote: {
    marginTop: spacing.xs,
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
  },
  categoryLabel: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
  },
  submitBtn: {
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  submitDisabled: {
    opacity: 0.6,
  },
  submitText: {
    color: colors.white,
    fontSize: fontSize.md,
    fontWeight: fontWeight.bold,
  },
  bottomPad: {
    height: spacing.xl,
  },
});
