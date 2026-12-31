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
import { Minus, Plus, X } from 'lucide-react-native';
import { useFinance } from '@/hooks/useFinance';
import {
  createInstallmentTransactions,
  createInvestment,
  createInvestmentMovement,
  createTransaction,
  updateInstallmentSeries,
  updateTransaction,
} from '@/services/financeService';
import { learnDeviceRuleFromCorrection } from '@/services/pluggyDeviceSync';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type {
  EntryMode,
  InstallmentAmountMode,
  InvestmentMovementType,
} from '@/types/finance';
import {
  amountToCents,
  centsToAmount,
  centsToInputDisplay,
  formatBRL,
  parseInputToCents,
} from '@/utils/currency';
import {
  brDateToIso,
  buildDateInMonth,
  formatMonthShort,
  getCurrentMonthKey,
  getTodayIsoDate,
  getYesterdayIsoDate,
  isoToBrDate,
  maskBrDateInput,
} from '@/utils/dates';
import { buildInstallmentPlan } from '@/utils/installments';
import { getInvestmentCategoryMeta } from '@/utils/investments';
import { CategoryIcon } from './CategoryIcon';

const QUICK_INSTALLMENT_COUNTS = [2, 3, 4, 6, 10, 12];

export function QuickEntryModal() {
  const {
    storageBackend,
    quickEntryVisible,
    quickEntryInitialMode,
    quickEntryInitialInvestmentId,
    quickEntryInitialMovementType,
    editingTransaction,
    closeQuickEntry,
    categories,
    investments,
    selectedMonth,
    lastUsedCategoryId,
    rememberCategory,
    refreshAll,
  } = useFinance();

  const isEditing = Boolean(editingTransaction);
  const isEditingInstallment = Boolean(
    editingTransaction?.is_installment && editingTransaction?.installment_group_id
  );

  const [mode, setMode] = useState<EntryMode>('eventual');
  const [editScope, setEditScope] = useState<'single' | 'series'>('single');
  const [amountCents, setAmountCents] = useState<number>(0);
  const [title, setTitle] = useState<string>('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [dateBr, setDateBr] = useState<string>(isoToBrDate(getTodayIsoDate()));
  const [notes, setNotes] = useState<string>('');
  const [installmentCount, setInstallmentCount] = useState<number>(2);
  const [installmentAmountMode, setInstallmentAmountMode] =
    useState<InstallmentAmountMode>('total');
  const [movementType, setMovementType] = useState<InvestmentMovementType>('contribution');
  const [selectedInvestmentId, setSelectedInvestmentId] = useState<string>('');
  const [newAssetName, setNewAssetName] = useState<string>('');
  const [syncBalance, setSyncBalance] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  const amountInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const titleInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const targetType = mode === 'income' ? 'income' : 'expense';

  const activeInvestments = useMemo(
    () => investments.filter((inv) => !inv.is_archived),
    [investments]
  );

  const availableCategories = useMemo(() => {
    return categories.filter((cat) => {
      if (cat.type !== targetType) return false;
      // Ao editar, mantém visível a categoria atual mesmo se arquivada
      if (cat.is_archived && editingTransaction?.category_id !== cat.id) return false;
      return true;
    });
  }, [categories, targetType, editingTransaction?.category_id]);

  // Inicializa o formulário sempre que o modal abre
  useEffect(() => {
    if (!quickEntryVisible) return;

    setFormError(null);
    setSaving(false);

    if (editingTransaction) {
      const txMode: EntryMode =
        editingTransaction.type === 'income'
          ? 'income'
          : editingTransaction.is_installment
            ? 'installment'
            : 'eventual';
      setMode(txMode);
      setEditScope('single');
      setAmountCents(amountToCents(editingTransaction.amount));
      setTitle(editingTransaction.title);
      setCategoryId(editingTransaction.category_id);
      setDateBr(isoToBrDate(editingTransaction.date));
      setNotes(editingTransaction.notes ?? '');
      setInstallmentCount(editingTransaction.installment_total ?? 2);
      setInstallmentAmountMode('per_installment');
    } else {
      setMode(quickEntryInitialMode);
      setEditScope('single');
      setAmountCents(0);
      setTitle('');
      setDateBr(isoToBrDate(getTodayIsoDate()));
      setNotes('');
      setInstallmentCount(2);
      setInstallmentAmountMode('total');
      setMovementType(quickEntryInitialMovementType);
      setNewAssetName('');
      setSyncBalance(true);

      const activeInvs = investments.filter((i) => !i.is_archived);
      const preferredInv =
        activeInvs.find((i) => i.id === quickEntryInitialInvestmentId) ??
        activeInvs[0] ??
        null;
      setSelectedInvestmentId(preferredInv?.id ?? '');

      const typeForInitial = quickEntryInitialMode === 'income' ? 'income' : 'expense';
      const activeCats = categories.filter(
        (c) => c.type === typeForInitial && !c.is_archived
      );
      const remembered = lastUsedCategoryId[typeForInitial];
      const defaultCat =
        activeCats.find((c) => c.id === remembered) ?? activeCats[0] ?? null;
      setCategoryId(defaultCat?.id ?? '');
    }

    const focusTimer = setTimeout(() => {
      if (!editingTransaction) {
        amountInputRef.current?.focus();
      }
    }, 120);

    return () => clearTimeout(focusTimer);
  }, [quickEntryVisible, quickEntryInitialMode, editingTransaction]); // eslint-disable-line react-hooks/exhaustive-deps

  // Garante categoria válida ao trocar entre Despesa / Receita
  useEffect(() => {
    if (!quickEntryVisible || isEditing) return;
    const stillValid = availableCategories.some((c) => c.id === categoryId);
    if (!stillValid) {
      const remembered = lastUsedCategoryId[targetType];
      const fallback =
        availableCategories.find((c) => c.id === remembered) ??
        availableCategories[0] ??
        null;
      setCategoryId(fallback?.id ?? '');
    }
  }, [targetType, availableCategories, categoryId, isEditing, lastUsedCategoryId, quickEntryVisible]);

  // Atalho Escape para fechar na Web
  useEffect(() => {
    if (Platform.OS !== 'web' || !quickEntryVisible) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        closeQuickEntry();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [quickEntryVisible, saving, closeQuickEntry]);

  const parsedIsoDate = brDateToIso(dateBr);

  const installmentPreview = useMemo(() => {
    if (isEditing || mode !== 'installment' || amountCents <= 0 || !parsedIsoDate) {
      return null;
    }
    return buildInstallmentPlan({
      title: title || 'Compra parcelada',
      amountCents,
      amountMode: installmentAmountMode,
      count: installmentCount,
      firstDateIso: parsedIsoDate,
      categoryId,
      notes,
    });
  }, [isEditing, mode, amountCents, parsedIsoDate, title, installmentAmountMode, installmentCount, categoryId, notes]);

  const todayIso = getTodayIsoDate();
  const yesterdayIso = getYesterdayIsoDate();
  const currentMonthKey = getCurrentMonthKey();
  const selectedMonthStartIso = buildDateInMonth(selectedMonth, 1);

  const handleSave = async () => {
    setFormError(null);

    if (amountCents <= 0) {
      setFormError('Informe um valor maior que R$ 0,00.');
      amountInputRef.current?.focus();
      return;
    }

    const isoDate = brDateToIso(dateBr);
    if (!isoDate) {
      setFormError('Informe uma data válida no formato DD/MM/AAAA.');
      return;
    }

    if (!editingTransaction && mode === 'investment') {
      let targetInvestmentId = selectedInvestmentId;
      if (!targetInvestmentId) {
        const cleanAssetName = newAssetName.trim();
        if (!cleanAssetName) {
          setFormError('Selecione um ativo ou informe o nome do novo investimento.');
          return;
        }
      }

      setSaving(true);
      try {
        if (!targetInvestmentId) {
          const createdAsset = await createInvestment({
            name: newAssetName.trim(),
            category: 'fixed_income',
            current_balance: 0,
          });
          targetInvestmentId = createdAsset.id;
        }
        await createInvestmentMovement(
          {
            investment_id: targetInvestmentId,
            type: movementType,
            amount: centsToAmount(amountCents),
            date: isoDate,
            notes: notes.trim() || null,
          },
          { syncBalance }
        );
        await refreshAll({ silent: true });
        closeQuickEntry();
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível salvar a movimentação de investimento.';
        setFormError(msg);
      } finally {
        setSaving(false);
      }
      return;
    }

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setFormError(mode === 'income' ? 'Informe o nome da receita.' : 'Informe o nome do gasto.');
      titleInputRef.current?.focus();
      return;
    }

    if (!categoryId) {
      setFormError('Selecione uma categoria.');
      return;
    }

    setSaving(true);
    try {
      if (editingTransaction) {
        if (isEditingInstallment && editScope === 'series' && editingTransaction.installment_group_id) {
          await updateInstallmentSeries(editingTransaction.installment_group_id, {
            title: cleanTitle,
            amount: centsToAmount(amountCents),
            category_id: categoryId,
            notes: notes.trim() || null,
          });
        } else {
          await updateTransaction(editingTransaction.id, {
            title: cleanTitle,
            amount: centsToAmount(amountCents),
            category_id: categoryId,
            date: isoDate,
            notes: notes.trim() || null,
          });
        }
        if (
          categoryId !== editingTransaction.category_id &&
          storageBackend !== 'local-server' &&
          Platform.OS !== 'web'
        ) {
          try {
            const newCat = categories.find((c) => c.id === categoryId);
            if (newCat) {
              await learnDeviceRuleFromCorrection({
                title: cleanTitle,
                type: editingTransaction.type,
                categoryName: newCat.name,
              });
            }
          } catch {
            // aprendizado de regra não bloqueia edição
          }
        }
      } else if (mode === 'installment') {
        const plan = buildInstallmentPlan({
          title: cleanTitle,
          amountCents,
          amountMode: installmentAmountMode,
          count: installmentCount,
          firstDateIso: isoDate,
          categoryId,
          notes: notes.trim() || null,
        });
        await createInstallmentTransactions(plan.rows);
        rememberCategory('expense', categoryId);
      } else {
        await createTransaction({
          title: cleanTitle,
          amount: centsToAmount(amountCents),
          type: mode === 'income' ? 'income' : 'expense',
          category_id: categoryId,
          date: isoDate,
          is_installment: false,
          installment_group_id: null,
          installment_number: null,
          installment_total: null,
          notes: notes.trim() || null,
        });
        rememberCategory(mode === 'income' ? 'income' : 'expense', categoryId);
      }

      await refreshAll({ silent: true });
      closeQuickEntry();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível salvar o lançamento.';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  const namePlaceholder =
    mode === 'income'
      ? 'Ex.: Salário, Freelance'
      : mode === 'installment'
        ? 'Ex.: Notebook, Tênis'
        : 'Ex.: Almoço, Mercado, Uber';

  const modalTitle = isEditing
    ? mode === 'income'
      ? 'Editar receita'
      : isEditingInstallment
        ? `Editar parcela (${editingTransaction?.installment_number}/${editingTransaction?.installment_total})`
        : 'Editar gasto'
    : 'Novo lançamento';

  return (
    <Modal
      visible={quickEntryVisible}
      transparent
      animationType={Platform.OS === 'web' ? 'fade' : 'slide'}
      onRequestClose={() => {
        if (!saving) closeQuickEntry();
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <Pressable
          style={[styles.backdrop, Platform.OS !== 'web' && styles.backdropMobile]}
          onPress={() => {
            if (!saving) closeQuickEntry();
          }}
        >
          <Pressable
            style={[styles.sheet, Platform.OS !== 'web' && styles.sheetMobile]}
            onPress={(e) => {
              if (Platform.OS === 'web') e.stopPropagation();
            }}
          >
            {/* Header */}
            <View style={styles.header}>
              <Text style={styles.headerTitle}>{modalTitle}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fechar"
                disabled={saving}
                onPress={closeQuickEntry}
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
              {/* Toggle Eventual / Parcelado / Receita / Invest. (modo criação) */}
              {!isEditing && (
                <View style={styles.segmented}>
                  {(
                    [
                      { key: 'eventual', label: 'Eventual' },
                      { key: 'installment', label: 'Parcelado' },
                      { key: 'income', label: 'Receita' },
                      { key: 'investment', label: 'Invest.' },
                    ] as { key: EntryMode; label: string }[]
                  ).map((item) => {
                    const active = mode === item.key;
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => {
                          setMode(item.key);
                          setFormError(null);
                        }}
                        style={[styles.segmentItem, active && styles.segmentItemActive]}
                      >
                        <Text
                          style={[
                            styles.segmentLabel,
                            active && styles.segmentLabelActive,
                          ]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {/* Escopo de edição para parcelas */}
              {isEditingInstallment && editingTransaction && (
                <View style={styles.segmented}>
                  <Pressable
                    onPress={() => setEditScope('single')}
                    style={[
                      styles.segmentItem,
                      editScope === 'single' && styles.segmentItemActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentLabel,
                        editScope === 'single' && styles.segmentLabelActive,
                      ]}
                    >
                      Apenas esta ({editingTransaction.installment_number}/
                      {editingTransaction.installment_total})
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setEditScope('series')}
                    style={[
                      styles.segmentItem,
                      editScope === 'series' && styles.segmentItemActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentLabel,
                        editScope === 'series' && styles.segmentLabelActive,
                      ]}
                    >
                      Toda a série ({editingTransaction.installment_total}x)
                    </Text>
                  </Pressable>
                </View>
              )}

              {/* Campo de Valor em destaque */}
              <View style={styles.amountBlock}>
                <Text style={styles.fieldLabel}>
                  {mode === 'installment' && !isEditing
                    ? installmentAmountMode === 'total'
                      ? 'Valor total da compra'
                      : 'Valor de cada parcela'
                    : isEditingInstallment && editScope === 'series'
                      ? 'Valor de cada parcela (aplicado à série)'
                      : 'Valor'}
                </Text>
                <Pressable
                  onPress={() => amountInputRef.current?.focus()}
                  style={styles.amountInputWrap}
                >
                  <Text
                    style={[
                      styles.currencyPrefix,
                      mode === 'income' && styles.currencyPrefixIncome,
                      mode === 'investment' && {
                        color:
                          movementType === 'contribution'
                            ? colors.investment
                            : colors.warning,
                      },
                    ]}
                  >
                    R$
                  </Text>
                  <TextInput
                    ref={amountInputRef}
                    value={centsToInputDisplay(amountCents)}
                    onChangeText={(text) => setAmountCents(parseInputToCents(text))}
                    placeholder="0,00"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                    returnKeyType="next"
                    onSubmitEditing={() => {
                      if (mode !== 'investment') titleInputRef.current?.focus();
                    }}
                    style={[
                      styles.amountInput,
                      tabularNumsStyle,
                      webNoOutline,
                      mode === 'income' && styles.currencyPrefixIncome,
                      mode === 'investment' && {
                        color:
                          movementType === 'contribution'
                            ? colors.investment
                            : colors.warning,
                      },
                    ]}
                  />
                </Pressable>
              </View>

              {/* Bloco específico de Investimento */}
              {!isEditing && mode === 'investment' && (
                <>
                  <View style={styles.segmentedSmall}>
                    <Pressable
                      onPress={() => setMovementType('contribution')}
                      style={[
                        styles.segmentSmallItem,
                        movementType === 'contribution' && styles.segmentItemActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentSmallLabel,
                          movementType === 'contribution' && styles.segmentLabelActive,
                        ]}
                      >
                        Aporte
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setMovementType('redemption')}
                      style={[
                        styles.segmentSmallItem,
                        movementType === 'redemption' && styles.segmentItemActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentSmallLabel,
                          movementType === 'redemption' && styles.segmentLabelActive,
                        ]}
                      >
                        Resgate
                      </Text>
                    </Pressable>
                  </View>

                  <Text style={styles.invNoticeText}>
                    Este lançamento não entra como gasto no Resumo nem em categorias de consumo.
                  </Text>

                  <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>Ativo</Text>
                    {activeInvestments.length === 0 ? (
                      <TextInput
                        value={newAssetName}
                        onChangeText={setNewAssetName}
                        placeholder="Nome do novo ativo (ex.: Reserva CDB)"
                        placeholderTextColor={colors.textMuted}
                        style={[styles.textInput, webNoOutline]}
                      />
                    ) : (
                      <View style={styles.categoryGrid}>
                        {activeInvestments.map((inv) => {
                          const selected = inv.id === selectedInvestmentId;
                          const meta = getInvestmentCategoryMeta(inv.category);
                          return (
                            <Pressable
                              key={inv.id}
                              onPress={() => setSelectedInvestmentId(inv.id)}
                              style={({ pressed }) => [
                                styles.categoryChip,
                                selected && styles.chipActive,
                                pressed && !selected && styles.pressedMuted,
                              ]}
                            >
                              <CategoryIcon
                                name={meta.icon}
                                size={14}
                                color={selected ? '#FFFFFF' : meta.color}
                                strokeWidth={1.75}
                              />
                              <Text
                                style={[
                                  styles.categoryChipText,
                                  selected && styles.chipTextActive,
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

                  <Pressable
                    accessibilityRole="switch"
                    accessibilityState={{ checked: syncBalance }}
                    onPress={() => setSyncBalance((v) => !v)}
                    style={styles.syncSwitchRow}
                  >
                    <Text style={styles.syncSwitchLabel}>
                      Atualizar saldo do ativo automaticamente
                    </Text>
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
                </>
              )}

              {/* Nome do gasto / receita */}
              {mode !== 'investment' && (
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>
                  {mode === 'income' ? 'Descrição' : 'Nome do gasto'}
                </Text>
                <TextInput
                  ref={titleInputRef}
                  value={title}
                  onChangeText={setTitle}
                  placeholder={namePlaceholder}
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    if (mode === 'eventual' && amountCents > 0 && title.trim() && categoryId) {
                      void handleSave();
                    }
                  }}
                  style={[styles.textInput, webNoOutline]}
                />
              </View>
              )}

              {/* Configurações de Parcelamento */}
              {!isEditing && mode === 'installment' && (
                <View style={styles.installmentBox}>
                  <View style={styles.segmentedSmall}>
                    <Pressable
                      onPress={() => setInstallmentAmountMode('total')}
                      style={[
                        styles.segmentSmallItem,
                        installmentAmountMode === 'total' && styles.segmentItemActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentSmallLabel,
                          installmentAmountMode === 'total' && styles.segmentLabelActive,
                        ]}
                      >
                        Valor total
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setInstallmentAmountMode('per_installment')}
                      style={[
                        styles.segmentSmallItem,
                        installmentAmountMode === 'per_installment' &&
                          styles.segmentItemActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentSmallLabel,
                          installmentAmountMode === 'per_installment' &&
                            styles.segmentLabelActive,
                        ]}
                      >
                        Valor da parcela
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.installmentCountRow}>
                    <Text style={styles.fieldLabel}>Parcelas</Text>
                    <View style={styles.stepper}>
                      <Pressable
                        onPress={() => setInstallmentCount((c) => Math.max(2, c - 1))}
                        style={({ pressed }) => [styles.stepperBtn, pressed && styles.pressedMuted]}
                      >
                        <Minus size={15} color={colors.textPrimary} strokeWidth={2} />
                      </Pressable>
                      <Text style={[styles.stepperValue, tabularNumsStyle]}>
                        {installmentCount}x
                      </Text>
                      <Pressable
                        onPress={() => setInstallmentCount((c) => Math.min(24, c + 1))}
                        style={({ pressed }) => [styles.stepperBtn, pressed && styles.pressedMuted]}
                      >
                        <Plus size={15} color={colors.textPrimary} strokeWidth={2} />
                      </Pressable>
                    </View>
                  </View>

                  <View style={styles.quickChipsRow}>
                    {QUICK_INSTALLMENT_COUNTS.map((count) => {
                      const active = installmentCount === count;
                      return (
                        <Pressable
                          key={count}
                          onPress={() => setInstallmentCount(count)}
                          style={[styles.miniChip, active && styles.chipActive]}
                        >
                          <Text
                            style={[
                              styles.miniChipText,
                              tabularNumsStyle,
                              active && styles.chipTextActive,
                            ]}
                          >
                            {count}x
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {installmentPreview && (
                    <View style={styles.previewBox}>
                      <Text style={[styles.previewMain, tabularNumsStyle]}>
                        {installmentPreview.firstInstallmentAmount !==
                        installmentPreview.regularInstallmentAmount
                          ? `1ª de ${formatBRL(installmentPreview.firstInstallmentAmount)} + ${installmentCount - 1}x de ${formatBRL(installmentPreview.regularInstallmentAmount)}`
                          : `${installmentCount}x de ${formatBRL(installmentPreview.regularInstallmentAmount)}`}
                      </Text>
                      <Text style={[styles.previewSub, tabularNumsStyle]}>
                        Total {formatBRL(installmentPreview.totalAmount)} ·{' '}
                        {installmentPreview.startMonthLabel} até {installmentPreview.endMonthLabel}
                      </Text>
                    </View>
                  )}
                </View>
              )}

              {/* Seletor de Categoria em 1 clique */}
              {mode !== 'investment' && (
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Categoria</Text>
                {availableCategories.length === 0 ? (
                  <Text style={styles.emptyCatText}>
                    Nenhuma categoria ativa disponível. Crie uma em Ajustes.
                  </Text>
                ) : (
                  <View style={styles.categoryGrid}>
                    {availableCategories.map((cat) => {
                      const selected = cat.id === categoryId;
                      return (
                        <Pressable
                          key={cat.id}
                          onPress={() => setCategoryId(cat.id)}
                          style={({ pressed }) => [
                            styles.categoryChip,
                            selected && styles.chipActive,
                            pressed && !selected && styles.pressedMuted,
                          ]}
                        >
                          <CategoryIcon
                            name={cat.icon}
                            size={14}
                            color={selected ? '#FFFFFF' : colors.textSecondary}
                            strokeWidth={1.75}
                          />
                          <Text
                            style={[
                              styles.categoryChipText,
                              selected && styles.chipTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {cat.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
              )}

              {/* Data (ocultada ao editar série inteira) */}
              {!(isEditingInstallment && editScope === 'series') && (
                <View style={styles.fieldBlock}>
                  <View style={styles.dateHeaderRow}>
                    <Text style={styles.fieldLabel}>
                      {mode === 'installment' && !isEditing ? 'Data da 1ª parcela' : 'Data'}
                    </Text>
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
                      {selectedMonth !== currentMonthKey && (
                        <Pressable
                          onPress={() => setDateBr(isoToBrDate(selectedMonthStartIso))}
                          style={[
                            styles.datePill,
                            parsedIsoDate === selectedMonthStartIso && styles.datePillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.datePillText,
                              parsedIsoDate === selectedMonthStartIso &&
                                styles.datePillTextActive,
                            ]}
                          >
                            01/{formatMonthShort(selectedMonth)}
                          </Text>
                        </Pressable>
                      )}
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
              )}

              {/* Observação opcional */}
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Observação (opcional)</Text>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Ex.: Detalhes do pagamento ou loja"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.textInput, webNoOutline]}
                />
              </View>

              {formError && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{formError}</Text>
                </View>
              )}
            </ScrollView>

            {/* Footer */}
            <View style={styles.footer}>
              <Pressable
                disabled={saving}
                onPress={closeQuickEntry}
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
                  <Text style={styles.saveText}>
                    {isEditing
                      ? 'Salvar alterações'
                      : mode === 'installment'
                        ? `Salvar ${installmentCount}x`
                        : mode === 'income'
                          ? 'Salvar receita'
                          : mode === 'investment'
                            ? movementType === 'contribution'
                              ? 'Salvar aporte'
                              : 'Salvar resgate'
                            : 'Salvar gasto'}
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
    maxWidth: 500,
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
    maxHeight: '92%',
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
  headerTitle: {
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
    height: 36,
    borderRadius: radii.sm + 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  segmentItemActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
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
  segmentedSmall: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 3,
    gap: 3,
  },
  segmentSmallItem: {
    flex: 1,
    height: 32,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentSmallLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  amountBlock: {
    gap: 6,
  },
  amountInputWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  currencyPrefix: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  currencyPrefixIncome: {
    color: colors.positive,
  },
  amountInput: {
    flex: 1,
    fontSize: 32,
    fontWeight: '700',
    color: colors.textPrimary,
    padding: 0,
    minHeight: 40,
  },
  fieldBlock: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  textInput: {
    height: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    fontSize: 14,
    color: colors.textPrimary,
  },
  installmentBox: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
    padding: 12,
    gap: 10,
  },
  installmentCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    height: 36,
    paddingHorizontal: 4,
    gap: 8,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    minWidth: 32,
    textAlign: 'center',
  },
  quickChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  miniChip: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniChipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  previewBox: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    gap: 2,
  },
  previewMain: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  previewSub: {
    fontSize: 12,
    color: colors.textSecondary,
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
    height: 36,
    paddingHorizontal: 11,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    maxWidth: '100%',
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  emptyCatText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  dateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  dateQuickPills: {
    flexDirection: 'row',
    gap: 6,
  },
  datePill: {
    height: 24,
    paddingHorizontal: 9,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePillActive: {
    backgroundColor: colors.surfaceMuted,
    borderColor: colors.borderStrong,
  },
  datePillText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  datePillTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  errorBox: {
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
    borderRadius: radii.md,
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
    backgroundColor: colors.surface,
  },
  cancelBtn: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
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
    height: 46,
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
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
  disabled: {
    opacity: 0.6,
  },
  invNoticeText: {
    fontSize: 12,
    color: colors.investment,
    backgroundColor: colors.investmentBg,
    borderWidth: 1,
    borderColor: colors.investmentBorder,
    borderRadius: radii.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  syncSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 4,
  },
  syncSwitchLabel: {
    flex: 1,
    fontSize: 13,
    color: colors.textPrimary,
  },
});
