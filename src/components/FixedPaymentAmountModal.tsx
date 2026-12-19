import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { RotateCcw, X } from 'lucide-react-native';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type { FixedExpenseMonthItem } from '@/types/finance';
import {
  amountToCents,
  centsToAmount,
  centsToInputDisplay,
  formatBRL,
  parseInputToCents,
} from '@/utils/currency';
import { formatMonthLabel } from '@/utils/dates';

interface FixedPaymentAmountModalProps {
  visible: boolean;
  monthKey: string;
  item: FixedExpenseMonthItem | null;
  onClose: () => void;
  onSaveAmount: (item: FixedExpenseMonthItem, newAmount: number) => Promise<void>;
}

export function FixedPaymentAmountModal({
  visible,
  monthKey,
  item,
  onClose,
  onSaveAmount,
}: FixedPaymentAmountModalProps) {
  const [amountCents, setAmountCents] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !item) return;
    setError(null);
    setSaving(false);
    setAmountCents(amountToCents(item.effectiveAmount));
  }, [visible, item]);

  if (!item) return null;

  const defaultAmount = item.fixedExpense.default_amount;
  const isDifferentFromDefault =
    Math.abs(centsToAmount(amountCents) - defaultAmount) > 0.001;

  const handleSave = async (targetAmount: number) => {
    if (targetAmount < 0) {
      setError('O valor não pode ser negativo.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSaveAmount(item, targetAmount);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar valor do mês.');
    } finally {
      setSaving(false);
    }
  };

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
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{item.fixedExpense.title}</Text>
              <Text style={styles.subtitle}>
                Valor apenas em {formatMonthLabel(monthKey)}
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

          <View style={styles.body}>
            <Text style={styles.helper}>
              Este ajuste altera apenas {formatMonthLabel(monthKey)} e não modifica o valor
              padrão ({formatBRL(defaultAmount)}).
            </Text>

            <View style={styles.amountWrap}>
              <Text style={styles.prefix}>R$</Text>
              <TextInput
                value={centsToInputDisplay(amountCents)}
                onChangeText={(text) => setAmountCents(parseInputToCents(text))}
                placeholder="0,00"
                placeholderTextColor={colors.textMuted}
                keyboardType="number-pad"
                autoFocus
                style={[styles.amountInput, tabularNumsStyle, webNoOutline]}
              />
            </View>

            {isDifferentFromDefault && (
              <Pressable
                onPress={() => setAmountCents(amountToCents(defaultAmount))}
                style={({ pressed }) => [styles.resetBtn, pressed && styles.pressedMuted]}
              >
                <RotateCcw size={14} color={colors.textSecondary} strokeWidth={1.75} />
                <Text style={[styles.resetText, tabularNumsStyle]}>
                  Restaurar padrão ({formatBRL(defaultAmount)})
                </Text>
              </Pressable>
            )}

            {error && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
          </View>

          <View style={styles.footer}>
            <Pressable
              disabled={saving}
              onPress={onClose}
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressedMuted]}
            >
              <Text style={styles.cancelText}>Cancelar</Text>
            </Pressable>
            <Pressable
              disabled={saving}
              onPress={() => handleSave(centsToAmount(amountCents))}
              style={({ pressed }) => [
                styles.saveBtn,
                pressed && styles.pressedDark,
                saving && styles.disabled,
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.saveText}>Salvar valor</Text>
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
    maxWidth: 420,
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
    gap: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 20,
    gap: 12,
  },
  helper: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  amountWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  prefix: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  amountInput: {
    flex: 1,
    fontSize: 28,
    fontWeight: '700',
    color: colors.textPrimary,
    padding: 0,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  resetText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  errorBox: {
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
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  pressedMuted: { backgroundColor: colors.surfaceMuted },
  pressedDark: { backgroundColor: colors.primaryHover },
  disabled: { opacity: 0.55 },
});
