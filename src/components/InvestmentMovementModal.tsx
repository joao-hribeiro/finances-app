import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { useFinance } from '@/hooks/useFinance';
import {
  createInvestmentMovement,
  updateInvestmentMovement,
} from '@/services/financeService';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type { InvestmentMovement, InvestmentMovementType } from '@/types/finance';
import {
  amountToCents,
  centsToAmount,
  centsToInputDisplay,
  parseInputToCents,
} from '@/utils/currency';
import {
  brDateToIso,
  getTodayIsoDate,
  getYesterdayIsoDate,
  isoToBrDate,
  maskBrDateInput,
} from '@/utils/dates';
import { getInvestmentCategoryMeta } from '@/utils/investments';

interface InvestmentMovementModalProps {
  visible: boolean;
  editingMovement?: InvestmentMovement | null;
  initialInvestmentId?: string | null;
  initialType?: InvestmentMovementType;
  onClose: () => void;
}

export function InvestmentMovementModal({
  visible,
  editingMovement = null,
  initialInvestmentId = null,
  initialType = 'contribution',
  onClose,
}: InvestmentMovementModalProps) {
  const { investments, refreshAll } = useFinance();

  const isEditing = Boolean(editingMovement);

  const [type, setType] = useState<InvestmentMovementType>(initialType);
  const [investmentId, setInvestmentId] = useState<string>('');
  const [amountCents, setAmountCents] = useState<number>(0);
  const [dateBr, setDateBr] = useState<string>(isoToBrDate(getTodayIsoDate()));
  const [notes, setNotes] = useState<string>('');
  const [syncBalance, setSyncBalance] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const amountInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const selectableInvestments = useMemo(() => {
    return investments.filter(
      (inv) => !inv.is_archived || inv.id === editingMovement?.investment_id
    );
  }, [investments, editingMovement?.investment_id]);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setSaving(false);

    if (editingMovement) {
      setType(editingMovement.type);
      setInvestmentId(editingMovement.investment_id);
      setAmountCents(amountToCents(editingMovement.amount));
      setDateBr(isoToBrDate(editingMovement.date));
      setNotes(editingMovement.notes ?? '');
      setSyncBalance(false);
    } else {
      setType(initialType);
      const preferred =
        selectableInvestments.find((i) => i.id === initialInvestmentId) ??
        selectableInvestments[0] ??
        null;
      setInvestmentId(preferred?.id ?? '');
      setAmountCents(0);
      setDateBr(isoToBrDate(getTodayIsoDate()));
      setNotes('');
      setSyncBalance(true);
    }

    const timer = setTimeout(() => {
      if (!editingMovement) {
        amountInputRef.current?.focus();
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [visible, editingMovement, initialInvestmentId, initialType]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (Platform.OS !== 'web' || !visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, saving, onClose]);

  const parsedIsoDate = brDateToIso(dateBr);
  const todayIso = getTodayIsoDate();
  const yesterdayIso = getYesterdayIsoDate();

  const handleSave = async () => {
    setError(null);

    if (amountCents <= 0) {
      setError('Informe um valor maior que R$ 0,00.');
      amountInputRef.current?.focus();
      return;
    }

    if (!investmentId) {
      setError('Selecione um ativo de investimento.');
      return;
    }

    const isoDate = brDateToIso(dateBr);
    if (!isoDate) {
      setError('Informe uma data válida no formato DD/MM/AAAA.');
      return;
    }

    setSaving(true);
    try {
      if (editingMovement) {
        await updateInvestmentMovement(editingMovement.id, {
          investment_id: investmentId,
          type,
          amount: centsToAmount(amountCents),
          date: isoDate,
          notes: notes.trim() || null,
        });
      } else {
        await createInvestmentMovement(
          {
            investment_id: investmentId,
            type,
            amount: centsToAmount(amountCents),
            date: isoDate,
            notes: notes.trim() || null,
          },
          { syncBalance }
        );
      }
      await refreshAll({ silent: true });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível salvar a movimentação.'
      );
    } finally {
      setSaving(false);
    }
  };

  const accentColor = type === 'contribution' ? colors.investment : colors.warning;

  return (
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
              <Text style={styles.headerTitle}>
                {isEditing ? 'Editar movimentação' : type === 'contribution' ? 'Registrar aporte' : 'Registrar resgate'}
              </Text>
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
              {/* Toggle Aporte / Resgate */}
              <View style={styles.segmented}>
                <Pressable
                  onPress={() => setType('contribution')}
                  style={[
                    styles.segmentItem,
                    type === 'contribution' && styles.segmentItemActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentLabel,
                      type === 'contribution' && styles.segmentLabelActive,
                    ]}
                  >
                    Aporte
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setType('redemption')}
                  style={[
                    styles.segmentItem,
                    type === 'redemption' && styles.segmentItemActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentLabel,
                      type === 'redemption' && styles.segmentLabelActive,
                    ]}
                  >
                    Resgate
                  </Text>
                </Pressable>
              </View>

              {/* Valor */}
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Valor</Text>
                <Pressable
                  onPress={() => amountInputRef.current?.focus()}
                  style={styles.amountInputWrap}
                >
                  <Text style={[styles.currencyPrefix, { color: accentColor }]}>R$</Text>
                  <TextInput
                    ref={amountInputRef}
                    value={centsToInputDisplay(amountCents)}
                    onChangeText={(text) => setAmountCents(parseInputToCents(text))}
                    placeholder="0,00"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    style={[
                      styles.amountInput,
                      tabularNumsStyle,
                      webNoOutline,
                      { color: accentColor },
                    ]}
                  />
                </Pressable>
                <Text style={styles.helperText}>
                  Aportes não são contabilizados como gastos no Resumo.
                </Text>
              </View>

              {/* Seleção do ativo */}
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Ativo</Text>
                {selectableInvestments.length === 0 ? (
                  <Text style={styles.emptyText}>
                    Nenhum ativo ativo cadastrado. Crie um ativo primeiro.
                  </Text>
                ) : (
                  <View style={styles.assetGrid}>
                    {selectableInvestments.map((inv) => {
                      const selected = inv.id === investmentId;
                      const meta = getInvestmentCategoryMeta(inv.category);
                      return (
                        <Pressable
                          key={inv.id}
                          onPress={() => setInvestmentId(inv.id)}
                          style={({ pressed }) => [
                            styles.assetChip,
                            selected && styles.assetChipActive,
                            pressed && !selected && styles.pressedMuted,
                          ]}
                        >
                          <CategoryIcon
                            name={meta.icon}
                            size={14}
                            color={selected ? colors.primaryText : meta.color}
                            strokeWidth={1.85}
                          />
                          <Text
                            style={[
                              styles.assetChipText,
                              selected && styles.assetChipTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {inv.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* Data */}
              <View style={styles.fieldBlock}>
                <View style={styles.dateHeaderRow}>
                  <Text style={styles.fieldLabel}>Data</Text>
                  <View style={styles.dateQuickPills}>
                    <Pressable
                      onPress={() => setDateBr(isoToBrDate(todayIso))}
                      style={[
                        styles.datePill,
                        parsedIsoDate === todayIso && styles.datePillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.datePillText,
                          parsedIsoDate === todayIso && styles.datePillTextActive,
                        ]}
                      >
                        Hoje
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setDateBr(isoToBrDate(yesterdayIso))}
                      style={[
                        styles.datePill,
                        parsedIsoDate === yesterdayIso && styles.datePillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.datePillText,
                          parsedIsoDate === yesterdayIso && styles.datePillTextActive,
                        ]}
                      >
                        Ontem
                      </Text>
                    </Pressable>
                  </View>
                </View>
                <TextInput
                  value={dateBr}
                  onChangeText={(text) => setDateBr(maskBrDateInput(text))}
                  placeholder="DD/MM/AAAA"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="number-pad"
                  maxLength={10}
                  style={[styles.textInput, tabularNumsStyle, webNoOutline]}
                />
              </View>

              {/* Observação */}
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Observação (opcional)</Text>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Ex.: Aporte mensal, reinvestimento de dividendos"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.textInput, webNoOutline]}
                />
              </View>

              {/* Switch atualizar saldo na criação */}
              {!isEditing && (
                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: syncBalance }}
                  onPress={() => setSyncBalance((v) => !v)}
                  style={styles.toggleRow}
                >
                  <View style={styles.toggleBody}>
                    <Text style={styles.toggleTitle}>Atualizar saldo do ativo</Text>
                    <Text style={styles.toggleDesc}>
                      {type === 'contribution'
                        ? 'Soma este valor ao saldo atual do ativo automaticamente'
                        : 'Subtrai este valor do saldo atual do ativo automaticamente'}
                    </Text>
                  </View>
                  <Switch
                    value={syncBalance}
                    onValueChange={setSyncBalance}
                    trackColor={{
                      false: colors.borderStrong,
                      true: colors.primary,
                    }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor={colors.borderStrong}
                  />
                </Pressable>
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
                disabled={saving || selectableInvestments.length === 0}
                onPress={() => void handleSave()}
                style={({ pressed }) => [
                  styles.saveBtn,
                  pressed && styles.pressedDark,
                  (saving || selectableInvestments.length === 0) && styles.disabled,
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveText} numberOfLines={1}>
                    {isEditing
                      ? 'Salvar alterações'
                      : type === 'contribution'
                        ? 'Salvar aporte'
                        : 'Salvar resgate'}
                  </Text>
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
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.2,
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
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 3,
    gap: 3,
  },
  segmentItem: {
    flex: 1,
    height: 34,
    borderRadius: radii.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentItemActive: {
    backgroundColor: colors.surface,
    shadowColor: '#111827',
    shadowOpacity: 0.06,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  segmentLabelActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  fieldBlock: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  amountInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceSubtle,
  },
  currencyPrefix: {
    fontSize: 20,
    fontWeight: '600',
  },
  amountInput: {
    flex: 1,
    fontSize: 28,
    fontWeight: '700',
    padding: 0,
  },
  helperText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  emptyText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  assetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  assetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    maxWidth: '100%',
  },
  assetChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  assetChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
    maxWidth: 180,
  },
  assetChipTextActive: {
    color: colors.primaryText,
    fontWeight: '600',
  },
  dateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  dateQuickPills: {
    flexDirection: 'row',
    gap: 6,
  },
  datePill: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  datePillText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  datePillTextActive: {
    color: colors.primaryText,
    fontWeight: '600',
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
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  toggleBody: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  toggleTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  toggleDesc: {
    fontSize: 12,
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
    opacity: 0.55,
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
});
