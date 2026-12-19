import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import { useFinance } from '@/hooks/useFinance';
import {
  createFixedExpense,
  updateFixedExpense,
} from '@/services/financeService';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type { FixedExpense } from '@/types/finance';
import {
  amountToCents,
  centsToAmount,
  centsToInputDisplay,
  parseInputToCents,
} from '@/utils/currency';
import { CategoryIcon } from './CategoryIcon';

interface FixedExpenseModalProps {
  visible: boolean;
  editing: FixedExpense | null;
  onClose: () => void;
}

export function FixedExpenseModal({ visible, editing, onClose }: FixedExpenseModalProps) {
  const { categories, refreshAll } = useFinance();

  const [title, setTitle] = useState('');
  const [amountCents, setAmountCents] = useState(0);
  const [dueDayText, setDueDayText] = useState('5');
  const [categoryId, setCategoryId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () =>
      categories.filter(
        (c) =>
          c.type === 'expense' &&
          (!c.is_archived || editing?.category_id === c.id)
      ),
    [categories, editing?.category_id]
  );

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setSaving(false);

    if (editing) {
      setTitle(editing.title);
      setAmountCents(amountToCents(editing.default_amount));
      setDueDayText(String(editing.due_day));
      setCategoryId(editing.category_id);
      setIsActive(editing.is_active);
    } else {
      setTitle('');
      setAmountCents(0);
      setDueDayText('10');
      setCategoryId(expenseCategories[0]?.id ?? '');
      setIsActive(true);
    }
  }, [visible, editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    setError(null);

    if (!title.trim()) {
      setError('Informe o nome do gasto fixo.');
      return;
    }
    if (amountCents <= 0) {
      setError('Informe um valor padrão maior que R$ 0,00.');
      return;
    }
    const dueDay = parseInt(dueDayText, 10);
    if (!Number.isFinite(dueDay) || dueDay < 1 || dueDay > 31) {
      setError('Informe um dia de vencimento entre 1 e 31.');
      return;
    }
    if (!categoryId) {
      setError('Selecione uma categoria.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateFixedExpense(editing.id, {
          title: title.trim(),
          default_amount: centsToAmount(amountCents),
          category_id: categoryId,
          due_day: dueDay,
          is_active: isActive,
        });
      } else {
        await createFixedExpense({
          title: title.trim(),
          default_amount: centsToAmount(amountCents),
          category_id: categoryId,
          due_day: dueDay,
        });
      }
      await refreshAll({ silent: true });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar gasto fixo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <Pressable style={styles.backdrop} onPress={saving ? undefined : onClose}>
          <Pressable
            style={styles.card}
            onPress={(e) => {
              if (Platform.OS === 'web') e.stopPropagation();
            }}
          >
            <View style={styles.header}>
              <Text style={styles.title}>
                {editing ? 'Editar gasto fixo' : 'Novo gasto fixo'}
              </Text>
              <Pressable
                disabled={saving}
                onPress={onClose}
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressedMuted]}
              >
                <X size={18} color={colors.textSecondary} strokeWidth={1.75} />
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.content}
            >
              <View style={styles.fieldBlock}>
                <Text style={styles.label}>Nome</Text>
                <TextInput
                  value={title}
                  onChangeText={setTitle}
                  placeholder="Ex.: Aluguel, Internet, Energia"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, webNoOutline]}
                />
              </View>

              <View style={styles.rowFields}>
                <View style={[styles.fieldBlock, { flex: 1.5 }]}>
                  <Text style={styles.label}>Valor padrão (R$)</Text>
                  <View style={styles.amountWrap}>
                    <Text style={styles.prefix}>R$</Text>
                    <TextInput
                      value={centsToInputDisplay(amountCents)}
                      onChangeText={(text) => setAmountCents(parseInputToCents(text))}
                      placeholder="0,00"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="number-pad"
                      style={[styles.amountInput, tabularNumsStyle, webNoOutline]}
                    />
                  </View>
                </View>

                <View style={[styles.fieldBlock, { flex: 1 }]}>
                  <Text style={styles.label}>Vencimento (dia)</Text>
                  <TextInput
                    value={dueDayText}
                    onChangeText={(t) => setDueDayText(t.replace(/\D/g, '').slice(0, 2))}
                    placeholder="1-31"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    maxLength={2}
                    style={[styles.input, tabularNumsStyle, webNoOutline]}
                  />
                </View>
              </View>

              <View style={styles.fieldBlock}>
                <Text style={styles.label}>Categoria</Text>
                <View style={styles.categoryGrid}>
                  {expenseCategories.map((cat) => {
                    const selected = cat.id === categoryId;
                    return (
                      <Pressable
                        key={cat.id}
                        onPress={() => setCategoryId(cat.id)}
                        style={[
                          styles.categoryChip,
                          selected && styles.categoryChipSelected,
                        ]}
                      >
                        <CategoryIcon
                          name={cat.icon}
                          size={14}
                          color={selected ? '#FFFFFF' : colors.textSecondary}
                        />
                        <Text
                          style={[
                            styles.categoryChipText,
                            selected && styles.categoryChipTextSelected,
                          ]}
                        >
                          {cat.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {editing && (
                <View style={styles.statusRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.statusTitle}>Gasto fixo ativo</Text>
                    <Text style={styles.statusSub}>
                      Quando desativado, deixa de aparecer nos meses futuros (histórico pago é preservado).
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => setIsActive((v) => !v)}
                    style={[styles.togglePill, isActive && styles.togglePillActive]}
                  >
                    <Text
                      style={[
                        styles.togglePillText,
                        isActive && styles.togglePillTextActive,
                      ]}
                    >
                      {isActive ? 'Ativo' : 'Inativo'}
                    </Text>
                  </Pressable>
                </View>
              )}

              {error && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              )}
            </ScrollView>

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
                onPress={handleSave}
                style={({ pressed }) => [
                  styles.saveBtn,
                  pressed && styles.pressedDark,
                  saving && styles.disabled,
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveText}>Salvar</Text>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
    maxHeight: '90%',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 20,
    gap: 14,
  },
  fieldBlock: {
    gap: 6,
  },
  rowFields: {
    flexDirection: 'row',
    gap: 10,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  input: {
    height: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    fontSize: 14,
    color: colors.textPrimary,
  },
  amountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    gap: 6,
  },
  prefix: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  amountInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
    padding: 0,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  categoryChipSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  categoryChipTextSelected: {
    color: '#FFFFFF',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  statusTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  statusSub: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },
  togglePill: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  togglePillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  togglePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  togglePillTextActive: {
    color: '#FFFFFF',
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
    paddingHorizontal: 18,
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
