import React from 'react';
import { Modal } from 'react-native';
import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppShell } from '@/components/AppShell';
import { QuickEntryModal } from '@/components/QuickEntryModal';
import { SetupRequiredView } from '@/components/SetupRequiredView';
import { FinanceProvider } from '@/context/FinanceContext';
import { useFinance } from '@/hooks/useFinance';

function AppContent() {
  const {
    storageBackend,
    schemaMissing,
    refreshAll,
    refreshing,
    loading,
    updateStorageConfig,
    supabaseGuideVisible,
    closeSupabaseGuide,
  } = useFinance();

  if (storageBackend === 'supabase' && schemaMissing) {
    return (
      <SetupRequiredView
        mode="schema"
        onRetry={() => void refreshAll()}
        onSwitchToLocal={() => void updateStorageConfig({ mode: 'local-device' })}
        retrying={refreshing || loading}
      />
    );
  }

  return (
    <>
      <AppShell>
        <Slot />
      </AppShell>
      <QuickEntryModal />
      <Modal
        visible={supabaseGuideVisible}
        animationType="slide"
        onRequestClose={closeSupabaseGuide}
      >
        <SetupRequiredView mode="guide" onClose={closeSupabaseGuide} />
      </Modal>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <FinanceProvider>
        <AppContent />
      </FinanceProvider>
    </SafeAreaProvider>
  );
}
