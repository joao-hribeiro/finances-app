import React, { useEffect, useState } from 'react';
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
import { Check, X } from 'lucide-react-native';
import { useFinance } from '@/hooks/useFinance';
import { createCategory, updateCategory } from '@/services/financeService';
import { colors, radii, webNoOutline } from '@/theme/tokens';
import type { Category, TransactionType } from '@/types/finance';
import {
  CATEGORY_COLOR_PALETTE,
  hexWithAlpha,
  normalizeHexColor,
  resolveCategoryColor,
} from '@/utils/categoryColors';
import { CategoryIcon, CategoryIconPicker } from './CategoryIcon';

interface CategoryModalProps {
  visible: boolean;
  editing: Category | null;
  defaultType: TransactionType;
  onClose: () => void;
}

export function CategoryModal({
  visible,
  editing,
  defaultType,
  onClose,
}: CategoryModalProps) {
  const { refreshAll } = useFinance();

  const [name, setName] = useState('');
  const [type, setType] = useState<TransactionType>(defaultType);
  const [icon, setIcon] = useState('tag');
  const [color, setColor] = useState<string>(CATEGORY_COLOR_PALETTE[0]);
  const [customHex, setCustomHex] = useState<string>(CATEGORY_COLOR_PALETTE[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setSaving(false);

    if (editing) {
      const resolved = resolveCategoryColor(editing);
      setName(editing.name);
      setType(editing.type);
      setIcon(editing.icon);
      setColor(resolved);
      setCustomHex(resolved);
    } else {
      const initialColor =
        defaultType === 'income' ? CATEGORY_COLOR_PALETTE[9] : CATEGORY_COLOR_PALETTE[0];
      setName('');
      setType(defaultType);
      setIcon(defaultType === 'income' ? 'wallet' : 'tag');
      setColor(initialColor);
      setCustomHex(initialColor);
    }
  }, [visible, editing, defaultType]);

  const handleSelectSwatch = (hex: string) => {
    setColor(hex);
    setCustomHex(hex);
    setError(null);
  };

  const handleCustomHexChange = (text: string) => {
    setCustomHex(text);
    const normalized = normalizeHexColor(text);
    if (normalized) {
      setColor(normalized);
    }
  };

  const handleSave = async () => {
    setError(null);
    if (!name.trim()) {
      setError('Informe o nome da categoria.');
      return;
    }

    const finalColor = normalizeHexColor(customHex);
    if (!finalColor) {
      setError('Informe uma cor hexadecimal válida (ex.: #2563EB).');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateCategory(editing.id, { name: name.trim(), icon, color: finalColor });
      } else {
        await createCategory({ name: name.trim(), type, icon, color: finalColor });
      }
      await refreshAll({ silent: true });
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message.includes('duplicate') || err.message.includes('unique')
            ? 'Já existe uma categoria com esse nome neste tipo.'
            : err.message
          : 'Erro ao salvar categoria.';
      setError(msg);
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
                {editing ? 'Editar categoria' : 'Nova categoria'}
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
              {!editing && (
                <View style={styles.segmented}>
                  <Pressable
                    onPress={() => setType('expense')}
                    style={[
                      styles.segmentItem,
                      type === 'expense' && styles.segmentItemActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentLabel,
                        type === 'expense' && styles.segmentLabelActive,
                      ]}
                    >
                      Despesa
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setType('income')}
                    style={[
                      styles.segmentItem,
                      type === 'income' && styles.segmentItemActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentLabel,
                        type === 'income' && styles.segmentLabelActive,
                      ]}
                    >
                      Receita
                    </Text>
                  </Pressable>
                </View>
              )}

              <View style={styles.fieldBlock}>
                <Text style={styles.label}>Nome da categoria</Text>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Ex.: Mercado, Pets, Bonificação"
                  placeholderTextColor={colors.textMuted}
                  autoFocus
                  style={[styles.input, webNoOutline]}
                />
              </View>

              <View style={styles.fieldBlock}>
                <Text style={styles.label}>Ícone</Text>
                <CategoryIconPicker value={icon} onChange={setIcon} />
              </View>

              <View style={styles.fieldBlock}>
                <Text style={styles.label}>Cor</Text>
                <View style={styles.previewRow}>
                  <View
                    style={[
                      styles.previewIconWrap,
                      { backgroundColor: hexWithAlpha(color, '1A') },
                    ]}
                  >
                    <CategoryIcon name={icon} size={18} color={color} />
                  </View>
                  <View style={styles.previewTextWrap}>
                    <Text style={styles.previewName} numberOfLines={1}>
                      {name.trim() || 'Prévia da categoria'}
                    </Text>
                    <Text style={styles.previewHex}>{color}</Text>
                  </View>
                </View>

                <View style={styles.colorGrid}>
                  {CATEGORY_COLOR_PALETTE.map((swatch) => {
                    const selected = color.toUpperCase() === swatch.toUpperCase();
                    return (
                      <Pressable
                        key={swatch}
                        accessibilityRole="button"
                        accessibilityLabel={`Cor ${swatch}`}
                        accessibilityState={{ selected }}
                        onPress={() => handleSelectSwatch(swatch)}
                        style={({ pressed }) => [
                          styles.colorSwatch,
                          { backgroundColor: swatch },
                          selected && styles.colorSwatchSelected,
                          pressed && styles.swatchPressed,
                        ]}
                      >
                        {selected && <Check size={15} color="#FFFFFF" strokeWidth={2.5} />}
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.hexRow}>
                  <Text style={styles.hexLabel}>Hexadecimal</Text>
                  <View style={styles.hexInputWrap}>
                    <View style={[styles.hexDot, { backgroundColor: color }]} />
                    <TextInput
                      value={customHex}
                      onChangeText={handleCustomHexChange}
                      placeholder="#2563EB"
                      placeholderTextColor={colors.textMuted}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      maxLength={7}
                      style={[styles.hexInput, webNoOutline]}
                    />
                  </View>
                </View>
              </View>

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
    maxWidth: 440,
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
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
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
  fieldBlock: {
    gap: 8,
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
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  previewIconWrap: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  previewName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  previewHex: {
    fontSize: 11,
    color: colors.textSecondary,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  colorSwatch: {
    width: 34,
    height: 34,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  colorSwatchSelected: {
    borderColor: colors.textPrimary,
  },
  swatchPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.94 }],
  },
  hexRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  hexLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  hexInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 36,
    width: 132,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
  },
  hexDot: {
    width: 14,
    height: 14,
    borderRadius: radii.full,
  },
  hexInput: {
    flex: 1,
    fontSize: 13,
    color: colors.textPrimary,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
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
