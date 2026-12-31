import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import {
  CalendarCheck,
  LayoutDashboard,
  List,
  Plus,
  Settings,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFinance } from '@/hooks/useFinance';
import { useResponsive } from '@/hooks/useResponsive';
import { colors, layout, radii } from '@/theme/tokens';

interface NavItem {
  label: string;
  shortLabel?: string;
  href: '/' | '/extrato' | '/fixos' | '/investimentos' | '/ajustes';
  Icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Resumo', href: '/', Icon: LayoutDashboard },
  { label: 'Extrato', href: '/extrato', Icon: List },
  { label: 'Fixos', href: '/fixos', Icon: CalendarCheck },
  { label: 'Investimentos', shortLabel: 'Invest.', href: '/investimentos', Icon: TrendingUp },
  { label: 'Ajustes', href: '/ajustes', Icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { isDesktop } = useResponsive();
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { openQuickEntry, realtimeStatus, storageBackend } = useFinance();

  const normalizedPath = pathname === '' ? '/' : pathname;
  const isRouteActive = (href: NavItem['href']) => {
    if (href === '/') return normalizedPath === '/' || normalizedPath === '/index';
    return normalizedPath.startsWith(href);
  };

  // FAB visível no Resumo, Extrato e Investimentos
  const isInvestmentsRoute = isRouteActive('/investimentos');
  const showFab =
    !isDesktop && (isRouteActive('/') || isRouteActive('/extrato') || isInvestmentsRoute);

  const syncDotColor =
    storageBackend === 'supabase'
      ? realtimeStatus === 'connected'
        ? colors.positive
        : realtimeStatus === 'connecting'
          ? colors.textMuted
          : colors.negative
      : storageBackend === 'local-server'
        ? realtimeStatus === 'connected'
          ? colors.positive
          : '#64748B'
        : '#64748B';

  const syncLabel =
    storageBackend === 'supabase'
      ? realtimeStatus === 'connected'
        ? 'Supabase · Sincronizado'
        : realtimeStatus === 'connecting'
          ? 'Supabase · Conectando...'
          : 'Supabase · Offline'
      : storageBackend === 'local-server'
        ? realtimeStatus === 'connected'
          ? 'Servidor local · Conectado'
          : 'Servidor local'
        : 'Modo local (dispositivo)';

  if (isDesktop) {
    return (
      <View style={styles.desktopRoot}>
        {/* Sidebar discreta */}
        <View style={styles.sidebar}>
          <View style={styles.brandBlock}>
            <Text style={styles.brandTitle}>finances-app</Text>
            <Text style={styles.brandSubtitle}>Controle pessoal</Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Novo lançamento"
            onPress={() => openQuickEntry({ initialMode: 'eventual' })}
            style={({ pressed }) => [
              styles.sidebarPrimaryBtn,
              pressed && styles.pressedDark,
            ]}
          >
            <Plus size={16} color="#FFFFFF" strokeWidth={2} />
            <Text style={styles.sidebarPrimaryText}>Novo lançamento</Text>
          </Pressable>

          <View style={styles.sidebarNav}>
            {NAV_ITEMS.map(({ label, href, Icon }) => {
              const active = isRouteActive(href);
              return (
                <Pressable
                  key={href}
                  accessibilityRole="link"
                  accessibilityState={{ selected: active }}
                  onPress={() => router.replace(href)}
                  style={({ pressed }) => [
                    styles.sidebarItem,
                    active && styles.sidebarItemActive,
                    pressed && !active && styles.pressedMuted,
                  ]}
                >
                  <Icon
                    size={18}
                    color={active ? colors.textPrimary : colors.textSecondary}
                    strokeWidth={active ? 2 : 1.75}
                  />
                  <Text
                    style={[
                      styles.sidebarItemText,
                      active && styles.sidebarItemTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.sidebarFooter}>
            <View style={[styles.syncDot, { backgroundColor: syncDotColor }]} />
            <Text style={styles.syncText}>{syncLabel}</Text>
          </View>
        </View>

        {/* Área de conteúdo principal centralizada */}
        <View style={styles.desktopMain}>
          <View style={styles.desktopInner}>{children}</View>
        </View>
      </View>
    );
  }

  // Layout Mobile (Bottom Tabs + FAB)
  return (
    <SafeAreaView style={styles.mobileRoot} edges={['top']}>
      <View style={styles.mobileContent}>{children}</View>

      {showFab && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            isInvestmentsRoute ? 'Novo aporte ou resgate' : 'Novo gasto rápido'
          }
          onPress={() =>
            openQuickEntry({
              initialMode: isInvestmentsRoute ? 'investment' : 'eventual',
            })
          }
          style={({ pressed }) => [
            styles.fab,
            { bottom: layout.mobileTabHeight + Math.max(insets.bottom, 8) + 14 },
            pressed && styles.fabPressed,
          ]}
        >
          <Plus size={24} color="#FFFFFF" strokeWidth={2.2} />
        </Pressable>
      )}

      <View
        style={[
          styles.tabBar,
          { paddingBottom: Math.max(insets.bottom, Platform.OS === 'web' ? 6 : 8) },
        ]}
      >
        {NAV_ITEMS.map(({ label, shortLabel, href, Icon }) => {
          const active = isRouteActive(href);
          return (
            <Pressable
              key={href}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => router.replace(href)}
              style={styles.tabItem}
            >
              <Icon
                size={20}
                color={active ? colors.textPrimary : colors.textMuted}
                strokeWidth={active ? 2 : 1.75}
              />
              <Text
                style={[styles.tabLabel, active && styles.tabLabelActive]}
                numberOfLines={1}
              >
                {shortLabel ?? label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  desktopRoot: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.bg,
  },
  sidebar: {
    width: layout.sidebarWidth,
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 22,
    gap: 18,
  },
  brandBlock: {
    paddingHorizontal: 6,
    gap: 2,
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  brandSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  sidebarPrimaryBtn: {
    height: 40,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sidebarPrimaryText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  sidebarNav: {
    flex: 1,
    gap: 4,
  },
  sidebarItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: radii.md,
  },
  sidebarItemActive: {
    backgroundColor: colors.surfaceMuted,
  },
  sidebarItemText: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  sidebarItemTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  sidebarFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  syncDot: {
    width: 7,
    height: 7,
    borderRadius: radii.full,
  },
  syncText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  desktopMain: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
  },
  desktopInner: {
    flex: 1,
    width: '100%',
    maxWidth: layout.maxContentWidth,
  },
  mobileRoot: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  mobileContent: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    minHeight: layout.mobileTabHeight,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
  },
  tabLabelActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  fab: {
    position: 'absolute',
    right: 18,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#0B0F19',
    zIndex: 20,
    elevation: 4,
    shadowColor: '#111827',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  fabPressed: {
    transform: [{ scale: 0.96 }],
    backgroundColor: colors.primaryHover,
  },
  pressedMuted: {
    backgroundColor: colors.surfaceSubtle,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
});
