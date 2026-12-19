import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Check, X } from 'lucide-react-native';
import { useFinance } from '@/hooks/useFinance';
import { duplicateIncomesToMonth, fetchIncomesByMonth } from '@/services/financeService';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import type { Transaction } from '@/types/finance';
import { formatBRL } from '@/utils/currency';
import { formatMonthLabel, getMonthKeyFromIsoDate, shiftMonthKey } from '@/utils/dates';
import { CategoryIcon } from './CategoryIcon';

interface RepeatIncomeModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: (count: number) => void;
}

export function RepeatIncomeModal({ visible, onClose, onSuccess }: RepeatIncomeModalProps) {
  const { selectedMonth, categoriesMap, transactions, refreshAll } = useFinance();
  const prevMonthKey = shiftMonthKey(selectedMonth, -1);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<Transaction[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setLoading(true);
    fetchIncomesByMonth(prevMonthKey)
      .then((rows) => {
        setItems(rows);
        setSelectedIds(new Set(rows.map((r) => r.id)));
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Erro ao buscar receitas anteriores.');
      })
      .finally(() => setLoading(false));
  }, [visible, prevMonthKey]);

  const existingIncomeTitles = new Set(
    transactions
      .filter(
        (t) => t.type === 'income' && getMonthKeyFromIsoDate(t.date) === selectedMonth
      )
      .map((t) => t.title.trim().toLowerCase())
  );

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = async () => {
    const toCopy = items.filter((item) => selectedIds.has(item.id));
    if (toCopy.length === 0) return;

    setSaving(true);
    setError(null);
    try {
      await duplicateIncomesToMonth(toCopy, selectedMonth);
      await refreshAll({ silent: true });
      onSuccess?.(toCopy.length);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível duplicar as receitas.');
    } finally {
      setSaving(false);
    }
  };

  const selectedTotal = items
    .filter((i) => selectedIds.has(i.id))
    .reduce((sum, i) => sum + i.amount, 0);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={saving ? undefined : onClose}>
        <Pressable
          style={styles.card}
          onPress={(e) => {
            if (Platform.OS === 'web') e.stopPropagation();
          }}
        >
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>Repetir receitas</Text>
              <Text style={styles.subtitle}>
                Copiar de {formatMonthLabel(prevMonthKey)} para {formatMonthLabel(selectedMonth)}
              </Text>
            </View>
            <Pressable
              disabled={saving}
              onPress={onClose}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressedMuted]}
            >
              <X size={18} color={colors.textSecondary} strokeWidth={1.75} />
            </Pressable>
          </View>

          <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
            {loading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="small" color={colors.textPrimary} />
                <Text style={styles.emptyText}>Buscando receitas de {formatMonthLabel(prevMonthKey)}...</Text>
              </View>
            ) : items.length === 0 ? (
              <View style={styles.centerBox}>
                <Text style={styles.emptyText}>
                  Nenhuma receita encontrada em {formatMonthLabel(prevMonthKey)}.
                </Text>
              </View>
            ) : (
              items.map((item) => {
                const checked = selectedIds.has(item.id);
                const cat = categoriesMap.get(item.category_id);
                const alreadyExists = existingIncomeTitles.has(item.title.trim().toLowerCase());
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => toggleId(item.id)}
                    style={({ pressed }) => [styles.row, pressed && styles.pressedMuted]}
                  >
                    <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                      {checked && <Check size={13} color="#FFFFFF" strokeWidth={2.5} />}
                    </View>

                    <View style={styles.iconCircle}>
                      <CategoryIcon name={cat?.icon} size={15} color={colors.textSecondary} />
                    </View>

                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.rowMeta}>
                        {cat?.name ?? 'Receita'} · Dia {item.date.slice(8, 10)}
                        {alreadyExists ? ' · Já existe neste mês' : ''}
                      </Text>
                    </View>

                    <Text style={[styles.rowAmount, tabularNumsStyle]}>
                      {formatBRL(item.amount)}
                    </Text>
                  </Pressable>
                );
              })
            )}
          </ScrollView>

          {error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          <View style={styles.footer}>
            <Pressable
              disabled={saving}
              onPress={onClose}
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressedMuted]}
            >
              <Text style={styles.cancelText}>Cancelar</Text>
            </Pressable>
            <Pressable
              disabled={saving || selectedIds.size === 0 || loading}
              onPress={handleConfirm}
              style={({ pressed }) => [
                styles.confirmBtn,
                pressed && styles.pressedDark,
                (saving || selectedIds.size === 0 || loading) && styles.disabled,
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[styles.confirmText, tabularNumsStyle]}>
                  {selectedIds.size === 0
                    ? 'Selecione ao menos 1'
                    : `Duplicar (${formatBRL(selectedTotal)})`}
                </Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 12,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listScroll: {
    maxHeight: 340,
  },
  listContent: {
    padding: 12,
    gap: 6,
  },
  centerBox: {
    paddingVertical: 28,
    alignItems: 'center',
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  rowMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  rowAmount: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.positive,
  },
  errorBox: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
    padding: 10,
  },
  errorText: {
    fontSize: 13,
    color: colors.negative,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  cancelBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  confirmBtn: {
    flex: 1,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
  disabled: {
    opacity: 0.55,
  },
});
