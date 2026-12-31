import React, { useEffect, useRef, useState } from 'react';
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
import { Archive, ArchiveRestore, Trash2, X } from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useFinance } from '@/hooks/useFinance';
import {
  createInvestment,
  deleteInvestment,
  updateInvestment,
} from '@/services/financeService';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type { Investment, InvestmentCategory } from '@/types/finance';
import { hexWithAlpha } from '@/utils/categoryColors';
import {
  amountToCents,
  centsToAmount,
  centsToInputDisplay,
  parseInputToCents,
} from '@/utils/currency';
import { INVESTMENT_CATEGORIES } from '@/utils/investments';

interface InvestmentModalProps {
  visible: boolean;
  editingInvestment?: Investment | null;
  balanceOnly?: boolean;
  onClose: () => void;
  onSaved?: (investment: Investment) => void;
}

export function InvestmentModal({
  visible,
  editingInvestment = null,
  balanceOnly = false,
  onClose,
  onSaved,
}: InvestmentModalProps) {
  const { refreshAll } = useFinance();

  const isEditing = Boolean(editingInvestment);
  const isQuickBalance = Boolean(editingInvestment && balanceOnly);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<InvestmentCategory>('fixed_income');
  const [institution, setInstitution] = useState('');
  const [balanceCents, setBalanceCents] = useState(0);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const nameInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const balanceInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setSaving(false);
    setConfirmDeleteOpen(false);

    if (editingInvestment) {
      setName(editingInvestment.name);
      setCategory(editingInvestment.category);
      setInstitution(editingInvestment.institution ?? '');
      setBalanceCents(amountToCents(editingInvestment.current_balance));
      setNotes(editingInvestment.notes ?? '');
    } else {
      setName('');
      setCategory('fixed_income');
      setInstitution('');
      setBalanceCents(0);
      setNotes('');
    }

    const timer = setTimeout(() => {
      if (editingInvestment && balanceOnly) {
        balanceInputRef.current?.focus();
      } else if (!editingInvestment) {
        nameInputRef.current?.focus();
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [visible, editingInvestment, balanceOnly]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving && !confirmDeleteOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, saving, confirmDeleteOpen, onClose]);

  const handleSave = async () => {
    setError(null);

    if (isQuickBalance && editingInvestment) {
      setSaving(true);
      try {
        const updated = await updateInvestment(editingInvestment.id, {
          current_balance: centsToAmount(balanceCents),
        });
        await refreshAll({ silent: true });
        onSaved?.(updated);
        onClose();
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Não foi possível atualizar o saldo.'
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    const cleanName = name.trim();
    if (!cleanName) {
      setError('Informe o nome do ativo ou caixinha.');
      nameInputRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      let saved: Investment;
      if (editingInvestment) {
        saved = await updateInvestment(editingInvestment.id, {
          name: cleanName,
          category,
          institution: institution.trim() || null,
          current_balance: centsToAmount(balanceCents),
          notes: notes.trim() || null,
        });
      } else {
        saved = await createInvestment({
          name: cleanName,
          category,
          institution: institution.trim() || null,
          current_balance: centsToAmount(balanceCents),
          notes: notes.trim() || null,
        });
      }
      await refreshAll({ silent: true });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível salvar o investimento.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!editingInvestment) return;
    setSaving(true);
    setError(null);
    try {
      await updateInvestment(editingInvestment.id, {
        is_archived: !editingInvestment.is_archived,
      });
      await refreshAll({ silent: true });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível atualizar o ativo.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingInvestment) return;
    setSaving(true);
    setError(null);
    try {
      await deleteInvestment(editingInvestment.id);
      await refreshAll({ silent: true });
      setConfirmDeleteOpen(false);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível excluir o ativo.'
      );
    } finally {
      setSaving(false);
    }
  };

  const title = isQuickBalance
    ? 'Atualizar saldo atual'
    : isEditing
      ? 'Editar ativo'
      : 'Novo investimento';

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType={Platform.OS === 'web' ? 'fade' : 'slide'}
        onRequestClose={() => {
          if (!saving) onClose();
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.flex}
        >
          <Pressable
            style={[styles.backdrop, Platform.OS !== 'web' && styles.backdropMobile]}
            onPress={() => {
              if (!saving) onClose();
            }}
          >
            <Pressable
              style={[styles.sheet, Platform.OS !== 'web' && styles.sheetMobile]}
              onPress={(e) => {
                if (Platform.OS === 'web') e.stopPropagation();
              }}
            >
              <View style={styles.header}>
                <View style={styles.headerTitleWrap}>
                  <Text style={styles.headerTitle}>{title}</Text>
                  {isQuickBalance && editingInvestment && (
                    <Text style={styles.headerSubtitle} numberOfLines={1}>
                      {editingInvestment.name}
                    </Text>
                  )}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fechar"
                  disabled={saving}
                  onPress={onClose}
                  hitSlop={8}
                  style={({ pressed }) => [styles.closeBtn, pressed && styles.pressedMuted]}
                >
                  <X size={18} color={colors.textSecondary} strokeWidth={1.75} />
                </Pressable>
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.content}
              >
                {/* Saldo atual em destaque */}
                {isQuickBalance && (
                  <View style={styles.amountBlock}>
                    <Text style={styles.fieldLabel}>Saldo atualizado na corretora ou banco</Text>
                    <Pressable
                      onPress={() => balanceInputRef.current?.focus()}
                      style={styles.amountInputWrap}
                    >
                      <Text style={styles.currencyPrefix}>R$</Text>
                      <TextInput
                        ref={balanceInputRef}
                        value={centsToInputDisplay(balanceCents)}
                        onChangeText={(text) => setBalanceCents(parseInputToCents(text))}
                        placeholder="0,00"
                        placeholderTextColor={colors.textMuted}
                        keyboardType="number-pad"
                        returnKeyType="done"
                        onSubmitEditing={() => void handleSave()}
                        style={[styles.amountInput, tabularNumsStyle, webNoOutline]}
                      />
                    </Pressable>
                    <Text style={styles.helperText}>
                      A diferença entre este saldo e o total aplicado líquido calcula seu rendimento.
                    </Text>
                  </View>
                )}

                {!isQuickBalance && (
                  <>
                    <View style={styles.fieldBlock}>
                      <Text style={styles.fieldLabel}>Nome do ativo ou caixinha</Text>
                      <TextInput
                        ref={nameInputRef}
                        value={name}
                        onChangeText={setName}
                        placeholder="Ex.: Reserva CDB, Tesouro Selic, Carteira FIIs"
                        placeholderTextColor={colors.textMuted}
                        style={[styles.textInput, webNoOutline]}
                      />
                    </View>

                    <View style={styles.fieldBlock}>
                      <Text style={styles.fieldLabel}>Classe de ativo</Text>
                      <View style={styles.categoryGrid}>
                        {INVESTMENT_CATEGORIES.map((item) => {
                          const selected = item.key === category;
                          return (
                            <Pressable
                              key={item.key}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              onPress={() => setCategory(item.key)}
                              style={({ pressed }) => [
                                styles.categoryChip,
                                selected && {
                                  backgroundColor: hexWithAlpha(item.color, '14'),
                                  borderColor: item.color,
                                },
                                pressed && !selected && styles.pressedMuted,
                              ]}
                            >
                              <CategoryIcon
                                name={item.icon}
                                size={14}
                                color={selected ? item.color : colors.textSecondary}
                                strokeWidth={1.85}
                              />
                              <Text
                                style={[
                                  styles.categoryChipText,
                                  selected && {
                                    color: colors.textPrimary,
                                    fontWeight: '600',
                                  },
                                ]}
                                numberOfLines={1}
                              >
                                {item.shortLabel}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>

                    <View style={styles.rowTwoCols}>
                      <View style={[styles.fieldBlock, styles.flex]}>
                        <Text style={styles.fieldLabel}>Instituição (opcional)</Text>
                        <TextInput
                          value={institution}
                          onChangeText={setInstitution}
                          placeholder="Ex.: Nubank, BTG"
                          placeholderTextColor={colors.textMuted}
                          style={[styles.textInput, webNoOutline]}
                        />
                      </View>

                      <View style={[styles.fieldBlock, styles.flex]}>
                        <Text style={styles.fieldLabel}>Saldo atual (R$)</Text>
                        <TextInput
                          ref={balanceInputRef}
                          value={centsToInputDisplay(balanceCents)}
                          onChangeText={(text) => setBalanceCents(parseInputToCents(text))}
                          placeholder="0,00"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="number-pad"
                          style={[styles.textInput, tabularNumsStyle, webNoOutline]}
                        />
                      </View>
                    </View>

                    <View style={styles.fieldBlock}>
                      <Text style={styles.fieldLabel}>Observação (opcional)</Text>
                      <TextInput
                        value={notes}
                        onChangeText={setNotes}
                        placeholder="Ex.: Liquidez diária, vencimento em 2029"
                        placeholderTextColor={colors.textMuted}
                        style={[styles.textInput, webNoOutline]}
                      />
                    </View>

                    {isEditing && editingInvestment && (
                      <View style={styles.dangerActionsRow}>
                        <Pressable
                          disabled={saving}
                          onPress={() => void handleToggleArchive()}
                          style={({ pressed }) => [
                            styles.inlineActionBtn,
                            pressed && styles.pressedMuted,
                          ]}
                        >
                          {editingInvestment.is_archived ? (
                            <ArchiveRestore
                              size={14}
                              color={colors.textSecondary}
                              strokeWidth={1.75}
                            />
                          ) : (
                            <Archive
                              size={14}
                              color={colors.textSecondary}
                              strokeWidth={1.75}
                            />
                          )}
                          <Text style={styles.inlineActionText}>
                            {editingInvestment.is_archived ? 'Reativar ativo' : 'Arquivar ativo'}
                          </Text>
                        </Pressable>

                        <Pressable
                          disabled={saving}
                          onPress={() => setConfirmDeleteOpen(true)}
                          style={({ pressed }) => [
                            styles.inlineActionBtn,
                            styles.inlineDeleteBtn,
                            pressed && styles.pressedDanger,
                          ]}
                        >
                          <Trash2 size={14} color={colors.negative} strokeWidth={1.75} />
                          <Text style={styles.inlineDeleteText}>Excluir</Text>
                        </Pressable>
                      </View>
                    )}
                  </>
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
                  onPress={() => void handleSave()}
                  style={({ pressed }) => [
                    styles.saveBtn,
                    pressed && styles.pressedDark,
                    saving && styles.disabled,
                  ]}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.saveText} numberOfLines={1}>
                      {isQuickBalance
                        ? 'Atualizar saldo'
                        : isEditing
                          ? 'Salvar alterações'
                          : 'Criar ativo'}
                    </Text>
                  )}
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      <ConfirmModal
        visible={confirmDeleteOpen}
        title="Excluir investimento"
        message={
          editingInvestment
            ? `Tem certeza que deseja excluir "${editingInvestment.name}" e todo o histórico de aportes e resgates deste ativo? Essa ação não pode ser desfeita.`
            : ''
        }
        actions={[
          {
            label: 'Excluir ativo',
            variant: 'destructive',
            onPress: handleDelete,
          },
          {
            label: 'Cancelar',
            variant: 'secondary',
            onPress: () => setConfirmDeleteOpen(false),
          },
        ]}
        loading={saving}
        onClose={() => {
          if (!saving) setConfirmDeleteOpen(false);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  backdropMobile: {
    justifyContent: 'flex-end',
    padding: 0,
  },
  sheet: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '92%',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  sheetMobile: {
    maxWidth: '100%',
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderBottomWidth: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitleWrap: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 20,
    gap: 16,
  },
  amountBlock: {
    gap: 8,
  },
  amountInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceSubtle,
  },
  currencyPrefix: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.investment,
  },
  amountInput: {
    flex: 1,
    fontSize: 28,
    fontWeight: '700',
    color: colors.textPrimary,
    padding: 0,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  fieldBlock: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  textInput: {
    height: 42,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: 12,
    fontSize: 14,
    color: colors.textPrimary,
  },
  rowTwoCols: {
    flexDirection: 'row',
    gap: 10,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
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
  categoryChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  dangerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  inlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  inlineActionText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  inlineDeleteBtn: {
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
  },
  inlineDeleteText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.negative,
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
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  cancelBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  saveBtn: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 120,
  },
  saveText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryText,
  },
  disabled: {
    opacity: 0.6,
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedDanger: {
    backgroundColor: '#FEE2E2',
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
});
