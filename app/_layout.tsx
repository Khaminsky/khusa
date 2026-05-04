import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, ActivityIndicator, View } from 'react-native';
import { initDatabase } from '@/services/Database';
import { useAccountStore } from '@/stores/useAccountStore';
import { useCurrencyStore } from '@/stores/useCurrencyStore';
import { useCategoryStore } from '@/stores/useCategoryStore';
import { colors } from '@/constants/tokens';

export default function RootLayout() {
  const [dbReady, setDbReady] = useState(false);
  const loadAccounts = useAccountStore(s => s.loadAccounts);
  const loadDefaultCurrency = useCurrencyStore(s => s.loadDefaultCurrency);
  const loadCategories = useCategoryStore(s => s.loadCategories);

  useEffect(() => {
    (async () => {
      await initDatabase();
      await Promise.all([loadAccounts(), loadDefaultCurrency(), loadCategories()]);
      setDbReady(true);
    })();
  }, []);

  if (!dbReady) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={colors.credit} />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="modals/transaction"
          options={{ presentation: 'transparentModal', headerShown: false, animation: 'slide_from_bottom' }}
        />
        <Stack.Screen
          name="modals/add-account"
          options={{ presentation: 'transparentModal', headerShown: false, animation: 'slide_from_bottom' }}
        />
        <Stack.Screen
          name="modals/category"
          options={{ presentation: 'transparentModal', headerShown: false, animation: 'slide_from_bottom' }}
        />
        <Stack.Screen
          name="account/[id]"
          options={{ headerShown: false }}
        />
      </Stack>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background },
});
