import { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, ListRenderItem, Switch, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCategoryStore } from '@/stores/useCategoryStore';
import { useCurrencyStore } from '@/stores/useCurrencyStore';
import { useUiStore } from '@/stores/useUiStore';
import { CURRENCIES } from '@/constants/currencies';
import { getLastRefreshTime, refreshAllCachedRates } from '@/services/ExchangeRate';
import { exportData } from '@/services/Export';
import { requestLocationPermission } from '@/services/Location';
import { colors, fontSize, fontWeight, spacing, radius } from '@/constants/tokens';
import type { Category } from '@/types';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { categories, deleteCategory, canDeleteCategory } = useCategoryStore();

  async function handleDelete(category: Category) {
    const deletable = await canDeleteCategory(category.id);
    if (!deletable) {
      Alert.alert(
        'Cannot Delete',
        `"${category.name}" is used by existing transactions. Remove those transactions first.`
      );
      return;
    }
    Alert.alert(
      'Delete Category',
      `Delete "${category.name}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => deleteCategory(category.id),
        },
      ]
    );
  }

  const renderCategory: ListRenderItem<Category> = ({ item }) => (
    <View style={styles.categoryRow}>
      <View style={[styles.iconBadge, { backgroundColor: item.color + '33', borderColor: item.color + '66' }]}>
        <Ionicons name={item.icon as IoniconsName} size={18} color={item.color} />
      </View>
      <Text style={styles.categoryName}>{item.name}</Text>
      {item.isDefault && <Text style={styles.defaultBadge}>default</Text>}
      <TouchableOpacity
        style={styles.editBtn}
        onPress={() => router.push({ pathname: '/modals/category', params: { id: item.id } })}
      >
        <Ionicons name="create-outline" size={16} color={colors.textSecondary} />
      </TouchableOpacity>
      {!item.isDefault && (
        <TouchableOpacity
          style={styles.deleteBtn}
          onPress={() => handleDelete(item)}
        >
          <Ionicons name="close-outline" size={16} color={colors.debit} />
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Text style={styles.headerTitle}>Settings</Text>
      </View>

      <FlatList
        data={categories}
        keyExtractor={c => c.id}
        renderItem={renderCategory}
        ListHeaderComponent={
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Categories</Text>
              <TouchableOpacity
                style={styles.addBtn}
                onPress={() => router.push('/modals/category')}
              >
                <Text style={styles.addBtnText}>+ Add</Text>
              </TouchableOpacity>
            </View>
          </View>
        }
        ListFooterComponent={<PreferencesSection />}
        contentContainerStyle={styles.list}
      />
    </View>
  );
}

function PreferencesSection() {
  const defaultCurrency = useCurrencyStore(s => s.defaultCurrency);
  const setDefaultCurrency = useCurrencyStore(s => s.setDefaultCurrency);
  const shakeToUndo = useUiStore(s => s.shakeToUndo);
  const setShakeToUndo = useUiStore(s => s.setShakeToUndo);
  const locationEnabled = useUiStore(s => s.locationEnabled);
  const setLocationEnabled = useUiStore(s => s.setLocationEnabled);

  const [lastRefresh, setLastRefresh] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState<null | 'json' | 'csv'>(null);

  useEffect(() => {
    getLastRefreshTime().then(setLastRefresh);
  }, []);

  async function handleRefreshRates() {
    setRefreshing(true);
    try {
      await refreshAllCachedRates();
      const t = await getLastRefreshTime();
      setLastRefresh(t);
    } catch {
      Alert.alert('Error', 'Could not refresh rates');
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggleLocation(next: boolean) {
    if (next) {
      const granted = await requestLocationPermission();
      if (!granted) {
        Alert.alert(
          'Permission denied',
          'Enable location for Khusa in your system settings to attach coordinates to transactions.'
        );
        return;
      }
    }
    await setLocationEnabled(next);
  }

  async function handleExport(format: 'json' | 'csv') {
    setExporting(format);
    try {
      await exportData(format);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'Try again');
    } finally {
      setExporting(null);
    }
  }

  return (
    <View style={styles.prefsContainer}>
      {/* Default currency */}
      <Text style={styles.sectionTitle}>Default currency</Text>
      <Text style={styles.sectionSubtitle}>Used for net-worth and new accounts</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
        {CURRENCIES.map(c => {
          const isActive = defaultCurrency === c.code;
          return (
            <TouchableOpacity
              key={c.code}
              style={[styles.chip, isActive && styles.chipActive]}
              onPress={() => setDefaultCurrency(c.code)}
            >
              <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                {c.symbol} {c.code}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Exchange rates */}
      <Text style={[styles.sectionTitle, { marginTop: spacing.lg }]}>Exchange rates</Text>
      <View style={styles.prefRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.prefLabel}>Last refresh</Text>
          <Text style={styles.prefValue}>
            {lastRefresh ? new Date(lastRefresh).toLocaleString() : 'Never'}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.pillBtn, refreshing && styles.disabled]}
          onPress={handleRefreshRates}
          disabled={refreshing}
        >
          <Ionicons name="refresh-outline" size={14} color={colors.textPrimary} />
          <Text style={styles.pillBtnText}>{refreshing ? 'Refreshing…' : 'Refresh'}</Text>
        </TouchableOpacity>
      </View>

      {/* Preferences */}
      <Text style={[styles.sectionTitle, { marginTop: spacing.lg }]}>Preferences</Text>
      <View style={styles.prefRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.prefLabel}>Location capture</Text>
          <Text style={styles.prefSubLabel}>Attach coordinates to new transactions</Text>
        </View>
        <Switch value={locationEnabled} onValueChange={handleToggleLocation} />
      </View>
      <View style={styles.prefRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.prefLabel}>Shake to undo</Text>
          <Text style={styles.prefSubLabel}>Shake device on Home to undo the last transaction</Text>
        </View>
        <Switch value={shakeToUndo} onValueChange={setShakeToUndo} />
      </View>

      {/* Export */}
      <Text style={[styles.sectionTitle, { marginTop: spacing.lg }]}>Export</Text>
      <View style={styles.exportRow}>
        <TouchableOpacity
          style={[styles.exportBtn, exporting && styles.disabled]}
          onPress={() => handleExport('csv')}
          disabled={!!exporting}
        >
          <Ionicons name="document-text-outline" size={16} color={colors.textPrimary} />
          <Text style={styles.exportBtnText}>{exporting === 'csv' ? 'Exporting…' : 'Export CSV'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.exportBtn, exporting && styles.disabled]}
          onPress={() => handleExport('json')}
          disabled={!!exporting}
        >
          <Ionicons name="code-outline" size={16} color={colors.textPrimary} />
          <Text style={styles.exportBtnText}>{exporting === 'json' ? 'Exporting…' : 'Export JSON'}</Text>
        </TouchableOpacity>
      </View>

      {/* Version */}
      <Text style={styles.version}>
        Khusa v{Constants.expoConfig?.version ?? '0.0.1'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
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
  list: {
    paddingTop: spacing.xs,
    paddingBottom: spacing.xl,
  },
  section: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: fontSize.lg,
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
  categoryRow: {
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
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  categoryName: {
    flex: 1,
    fontSize: fontSize.md,
    color: colors.textPrimary,
  },
  defaultBadge: {
    fontSize: fontSize.xs,
    color: colors.textMuted,
    fontStyle: 'italic',
    marginRight: spacing.xs,
  },
  editBtn: {
    padding: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  deleteBtn: {
    padding: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.debit + '22',
  },
  prefsContainer: {
    marginHorizontal: spacing.md,
    marginTop: spacing.lg,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sectionSubtitle: {
    fontSize: fontSize.xs,
    color: colors.textMuted,
    marginBottom: spacing.xs,
  },
  chipRow: {
    flexDirection: 'row',
    marginTop: spacing.xs,
  },
  chip: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    marginRight: spacing.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.credit,
    borderColor: colors.credit,
  },
  chipText: {
    color: colors.textSecondary,
    fontSize: fontSize.sm,
  },
  chipTextActive: {
    color: colors.white,
    fontWeight: fontWeight.semibold,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  prefLabel: {
    fontSize: fontSize.md,
    color: colors.textPrimary,
    fontWeight: fontWeight.medium,
  },
  prefSubLabel: {
    fontSize: fontSize.xs,
    color: colors.textMuted,
    marginTop: 2,
  },
  prefValue: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    marginTop: 2,
  },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  pillBtnText: {
    color: colors.textPrimary,
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  exportRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  exportBtn: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  exportBtnText: {
    color: colors.textPrimary,
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  disabled: { opacity: 0.5 },
  version: {
    marginTop: spacing.xl,
    textAlign: 'center',
    fontSize: fontSize.xs,
    color: colors.textMuted,
  },
});
