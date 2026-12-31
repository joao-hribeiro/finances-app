import React, { useEffect, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Calendar,
  CalendarArrowUp,
  Check,
  Landmark,
  X,
} from 'lucide-react-native';
import { CategoryIcon } from '@/components/CategoryIcon';
import { colors, radii, tabularNumsStyle } from '@/theme/tokens';
import type { Category } from '@/types/finance';
import { hexWithAlpha, resolveCategoryColor } from '@/utils/categoryColors';

export type TypeFilter = 'all' | 'eventual' | 'installment' | 'income';
export type SortOption = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

export const NO_INSTITUTION_KEY = '__none__';

export interface ExtratoViewSettings {
  typeFilter: TypeFilter;
  selectedCategoryIds: string[];
  selectedInstitutions: string[];
  sortBy: SortOption;
  groupByDate: boolean;
  showNotes: boolean;
}

export const DEFAULT_EXTRATO_VIEW_SETTINGS: ExtratoViewSettings = {
  typeFilter: 'all',
  selectedCategoryIds: [],
  selectedInstitutions: [],
  sortBy: 'date_desc',
  groupByDate: true,
  showNotes: true,
};

export function countActiveExtratoSettings(settings: ExtratoViewSettings): number {
  let count = 0;
  if (settings.typeFilter !== 'all') count += 1;
  count += settings.selectedCategoryIds.length;
  count += settings.selectedInstitutions.length;
  if (settings.sortBy !== 'date_desc') count += 1;
  if (!settings.groupByDate) count += 1;
  if (!settings.showNotes) count += 1;
  return count;
}

export const TYPE_FILTER_OPTIONS: Array<{ key: TypeFilter; label: string }> = [
  { key: 'all', label: 'Todos' },
  { key: 'eventual', label: 'Eventuais' },
  { key: 'installment', label: 'Parcelados' },
  { key: 'income', label: 'Receitas' },
];

export const SORT_OPTIONS: Array<{
  key: SortOption;
  label: string;
  description: string;
  Icon: typeof Calendar;
}> = [
  {
    key: 'date_desc',
    label: 'Mais recentes',
    description: 'Da data mais nova para a mais antiga',
    Icon: Calendar,
  },
  {
    key: 'date_asc',
    label: 'Mais antigos',
    description: 'Da data mais antiga para a mais nova',
    Icon: CalendarArrowUp,
  },
  {
    key: 'amount_desc',
    label: 'Maior valor',
    description: 'Maiores lançamentos primeiro',
    Icon: ArrowDownWideNarrow,
  },
  {
    key: 'amount_asc',
    label: 'Menor valor',
    description: 'Menores lançamentos primeiro',
    Icon: ArrowUpNarrowWide,
  },
];

interface ExtratoFiltersModalProps {
  visible: boolean;
  settings: ExtratoViewSettings;
  categories: Category[];
  institutions: string[];
  hasNoInstitution: boolean;
  onApply: (next: ExtratoViewSettings) => void;
  onClose: () => void;
}

export function ExtratoFiltersModal({
  visible,
  settings,
  categories,
  institutions,
  hasNoInstitution,
  onApply,
  onClose,
}: ExtratoFiltersModalProps) {
  const [draft, setDraft] = useState<ExtratoViewSettings>(settings);

  useEffect(() => {
    if (visible) {
      setDraft({
        ...settings,
        selectedCategoryIds: [...settings.selectedCategoryIds],
        selectedInstitutions: [...settings.selectedInstitutions],
      });
    }
  }, [visible, settings]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !visible) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, onClose]);

  const draftActiveCount = countActiveExtratoSettings(draft);
  const allCategoriesSelected = draft.selectedCategoryIds.length === 0;
  const allInstitutionsSelected = draft.selectedInstitutions.length === 0;

  const toggleCategory = (categoryId: string) => {
    setDraft((prev) => {
      const exists = prev.selectedCategoryIds.includes(categoryId);
      return {
        ...prev,
        selectedCategoryIds: exists
          ? prev.selectedCategoryIds.filter((id) => id !== categoryId)
          : [...prev.selectedCategoryIds, categoryId],
      };
    });
  };

  const toggleInstitution = (institutionKey: string) => {
    setDraft((prev) => {
      const exists = prev.selectedInstitutions.includes(institutionKey);
      return {
        ...prev,
        selectedInstitutions: exists
          ? prev.selectedInstitutions.filter((item) => item !== institutionKey)
          : [...prev.selectedInstitutions, institutionKey],
      };
    });
  };

  const handleResetDraft = () => {
    setDraft({
      ...DEFAULT_EXTRATO_VIEW_SETTINGS,
      selectedCategoryIds: [],
      selectedInstitutions: [],
    });
  };

  const handleApply = () => {
    onApply({
      ...draft,
      selectedCategoryIds: [...draft.selectedCategoryIds],
      selectedInstitutions: [...draft.selectedInstitutions],
    });
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={Platform.OS === 'web' ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <Pressable
        style={[styles.backdrop, Platform.OS !== 'web' && styles.backdropMobile]}
        onPress={onClose}
      >
        <Pressable
          style={[styles.sheet, Platform.OS !== 'web' && styles.sheetMobile]}
          onPress={(e) => {
            if (Platform.OS === 'web') e.stopPropagation();
          }}
        >
          {/* Cabeçalho */}
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>Filtros e exibição</Text>
              <Text style={[styles.subtitle, tabularNumsStyle]}>
                {draftActiveCount === 0
                  ? 'Visualização padrão'
                  : `${draftActiveCount} ${
                      draftActiveCount === 1
                        ? 'ajuste selecionado'
                        : 'ajustes selecionados'
                    }`}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fechar filtros"
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressedMuted]}
            >
              <X size={18} color={colors.textSecondary} strokeWidth={1.75} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
          >
            {/* Tipo de lançamento */}
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Tipo de lançamento</Text>
              <View style={styles.typeGrid}>
                {TYPE_FILTER_OPTIONS.map((option) => {
                  const active = draft.typeFilter === option.key;
                  return (
                    <Pressable
                      key={option.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() =>
                        setDraft((prev) => ({ ...prev, typeFilter: option.key }))
                      }
                      style={({ pressed }) => [
                        styles.typeChip,
                        active && styles.typeChipActive,
                        pressed && !active && styles.pressedSubtle,
                      ]}
                    >
                      <Text
                        style={[
                          styles.typeChipText,
                          active && styles.typeChipTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Instituição de pagamento */}
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionLabel}>Instituição de pagamento</Text>
                {!allInstitutionsSelected && (
                  <Pressable
                    hitSlop={6}
                    onPress={() =>
                      setDraft((prev) => ({ ...prev, selectedInstitutions: [] }))
                    }
                  >
                    <Text style={styles.inlineAction}>Selecionar todas</Text>
                  </Pressable>
                )}
              </View>

              {institutions.length === 0 && !hasNoInstitution ? (
                <Text style={styles.sortDesc}>
                  Nenhuma instituição identificada neste período.
                </Text>
              ) : (
                <View style={styles.categoriesWrap}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: allInstitutionsSelected }}
                    onPress={() =>
                      setDraft((prev) => ({ ...prev, selectedInstitutions: [] }))
                    }
                    style={({ pressed }) => [
                      styles.catPill,
                      allInstitutionsSelected && styles.catPillAllActive,
                      pressed && !allInstitutionsSelected && styles.pressedSubtle,
                    ]}
                  >
                    <Text
                      style={[
                        styles.catPillText,
                        allInstitutionsSelected && styles.catPillTextAllActive,
                      ]}
                      numberOfLines={1}
                    >
                      Todas
                    </Text>
                  </Pressable>

                  {institutions.map((institution) => {
                    const active = draft.selectedInstitutions.includes(institution);
                    return (
                      <Pressable
                        key={institution}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: active }}
                        onPress={() => toggleInstitution(institution)}
                        style={({ pressed }) => [
                          styles.catPill,
                          active && styles.instPillActive,
                          pressed && !active && styles.pressedSubtle,
                        ]}
                      >
                        <Landmark
                          size={13}
                          color={active ? colors.textPrimary : colors.textSecondary}
                          strokeWidth={1.75}
                        />
                        <Text
                          style={[
                            styles.catPillText,
                            active && styles.catPillTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {institution}
                        </Text>
                        {active && (
                          <Check size={12} color={colors.textPrimary} strokeWidth={2.5} />
                        )}
                      </Pressable>
                    );
                  })}

                  {hasNoInstitution && (() => {
                    const active = draft.selectedInstitutions.includes(NO_INSTITUTION_KEY);
                    return (
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: active }}
                        onPress={() => toggleInstitution(NO_INSTITUTION_KEY)}
                        style={({ pressed }) => [
                          styles.catPill,
                          active && styles.instPillActive,
                          pressed && !active && styles.pressedSubtle,
                        ]}
                      >
                        <Text
                          style={[
                            styles.catPillText,
                            active && styles.catPillTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          Sem instituição
                        </Text>
                        {active && (
                          <Check size={12} color={colors.textPrimary} strokeWidth={2.5} />
                        )}
                      </Pressable>
                    );
                  })()}
                </View>
              )}
            </View>

            {/* Categorias */}
            <View style={styles.section}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionLabel}>Categorias</Text>
                {!allCategoriesSelected && (
                  <Pressable
                    hitSlop={6}
                    onPress={() =>
                      setDraft((prev) => ({ ...prev, selectedCategoryIds: [] }))
                    }
                  >
                    <Text style={styles.inlineAction}>Selecionar todas</Text>
                  </Pressable>
                )}
              </View>

              <View style={styles.categoriesWrap}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: allCategoriesSelected }}
                  onPress={() =>
                    setDraft((prev) => ({ ...prev, selectedCategoryIds: [] }))
                  }
                  style={({ pressed }) => [
                    styles.catPill,
                    allCategoriesSelected && styles.catPillAllActive,
                    pressed && !allCategoriesSelected && styles.pressedSubtle,
                  ]}
                >
                  <Text
                    style={[
                      styles.catPillText,
                      allCategoriesSelected && styles.catPillTextAllActive,
                    ]}
                    numberOfLines={1}
                  >
                    Todas
                  </Text>
                </Pressable>

                {categories.map((cat) => {
                  const active = draft.selectedCategoryIds.includes(cat.id);
                  const catColor = resolveCategoryColor(cat);
                  return (
                    <Pressable
                      key={cat.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: active }}
                      onPress={() => toggleCategory(cat.id)}
                      style={({ pressed }) => [
                        styles.catPill,
                        active && {
                          backgroundColor: hexWithAlpha(catColor, '16'),
                          borderColor: hexWithAlpha(catColor, '66'),
                        },
                        pressed && !active && styles.pressedSubtle,
                      ]}
                    >
                      <CategoryIcon name={cat.icon} size={13} color={catColor} />
                      <Text
                        style={[
                          styles.catPillText,
                          active && styles.catPillTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {cat.name}
                      </Text>
                      {active && (
                        <Check size={12} color={catColor} strokeWidth={2.5} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Ordenação */}
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Ordenação</Text>
              <View style={styles.sortGrid}>
                {SORT_OPTIONS.map(({ key, label, description, Icon }) => {
                  const active = draft.sortBy === key;
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      onPress={() => setDraft((prev) => ({ ...prev, sortBy: key }))}
                      style={({ pressed }) => [
                        styles.sortRow,
                        active && styles.sortRowActive,
                        pressed && !active && styles.pressedSubtle,
                      ]}
                    >
                      <View
                        style={[
                          styles.sortIconBox,
                          active && styles.sortIconBoxActive,
                        ]}
                      >
                        <Icon
                          size={15}
                          color={active ? colors.primaryText : colors.textSecondary}
                          strokeWidth={1.75}
                        />
                      </View>
                      <View style={styles.sortBody}>
                        <Text
                          style={[
                            styles.sortTitle,
                            active && styles.sortTitleActive,
                          ]}
                        >
                          {label}
                        </Text>
                        <Text style={styles.sortDesc} numberOfLines={1}>
                          {description}
                        </Text>
                      </View>
                      <View
                        style={[styles.radioOuter, active && styles.radioOuterActive]}
                      >
                        {active && <View style={styles.radioInner} />}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Opções de exibição */}
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>Exibição</Text>
              <View style={styles.togglesCard}>
                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: draft.groupByDate }}
                  onPress={() =>
                    setDraft((prev) => ({ ...prev, groupByDate: !prev.groupByDate }))
                  }
                  style={styles.toggleRow}
                >
                  <View style={styles.toggleBody}>
                    <Text style={styles.toggleTitle}>Agrupar por dia</Text>
                    <Text style={styles.toggleDesc}>
                      Separa os lançamentos em cartões por data
                    </Text>
                  </View>
                  <Switch
                    value={draft.groupByDate}
                    onValueChange={(value) =>
                      setDraft((prev) => ({ ...prev, groupByDate: value }))
                    }
                    trackColor={{
                      false: colors.borderStrong,
                      true: colors.primary,
                    }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor={colors.borderStrong}
                  />
                </Pressable>

                <View style={styles.toggleDivider} />

                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: draft.showNotes }}
                  onPress={() =>
                    setDraft((prev) => ({ ...prev, showNotes: !prev.showNotes }))
                  }
                  style={styles.toggleRow}
                >
                  <View style={styles.toggleBody}>
                    <Text style={styles.toggleTitle}>Mostrar observações</Text>
                    <Text style={styles.toggleDesc}>
                      Exibe notas extras abaixo de cada lançamento
                    </Text>
                  </View>
                  <Switch
                    value={draft.showNotes}
                    onValueChange={(value) =>
                      setDraft((prev) => ({ ...prev, showNotes: value }))
                    }
                    trackColor={{
                      false: colors.borderStrong,
                      true: colors.primary,
                    }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor={colors.borderStrong}
                  />
                </Pressable>
              </View>
            </View>
          </ScrollView>

          {/* Rodapé */}
          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              disabled={draftActiveCount === 0}
              onPress={handleResetDraft}
              style={({ pressed }) => [
                styles.resetBtn,
                draftActiveCount === 0 && styles.resetBtnDisabled,
                pressed && draftActiveCount > 0 && styles.pressedMuted,
              ]}
            >
              <Text
                style={[
                  styles.resetBtnText,
                  draftActiveCount === 0 && styles.resetBtnTextDisabled,
                ]}
              >
                Restaurar
              </Text>
            </Pressable>

            <View style={styles.footerRight}>
              <Pressable
                accessibilityRole="button"
                onPress={onClose}
                style={({ pressed }) => [
                  styles.cancelBtn,
                  pressed && styles.pressedMuted,
                ]}
              >
                <Text style={styles.cancelBtnText}>Cancelar</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={handleApply}
                style={({ pressed }) => [
                  styles.applyBtn,
                  pressed && styles.pressedDark,
                ]}
              >
                <Text style={styles.applyBtnText}>Aplicar</Text>
              </Pressable>
            </View>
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
  backdropMobile: {
    justifyContent: 'flex-end',
    padding: 0,
  },
  sheet: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '90%',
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
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.2,
  },
  subtitle: {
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
    gap: 20,
  },
  section: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  inlineAction: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    textDecorationLine: 'underline',
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  typeChip: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  typeChipText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  typeChipTextActive: {
    color: colors.primaryText,
    fontWeight: '600',
  },
  categoriesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  catPill: {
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
  catPillAllActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  instPillActive: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.primary,
  },
  catPillText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  catPillTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  catPillTextAllActive: {
    color: colors.primaryText,
    fontWeight: '600',
  },
  sortGrid: {
    gap: 6,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sortRowActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceSubtle,
  },
  sortIconBox: {
    width: 32,
    height: 32,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortIconBoxActive: {
    backgroundColor: colors.primary,
  },
  sortBody: {
    flex: 1,
    gap: 1,
    minWidth: 0,
  },
  sortTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  sortTitleActive: {
    color: colors.textPrimary,
  },
  sortDesc: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: radii.full,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: colors.primary,
  },
  radioInner: {
    width: 9,
    height: 9,
    borderRadius: radii.full,
    backgroundColor: colors.primary,
  },
  togglesCard: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  toggleDivider: {
    height: 1,
    backgroundColor: colors.border,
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
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resetBtn: {
    height: 38,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnDisabled: {
    opacity: 0.45,
  },
  resetBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  resetBtnTextDisabled: {
    color: colors.textMuted,
  },
  cancelBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  applyBtn: {
    height: 38,
    paddingHorizontal: 18,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryText,
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedSubtle: {
    backgroundColor: colors.surfaceSubtle,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
});
