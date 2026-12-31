import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  BookOpen,
  Briefcase,
  Building2,
  Car,
  CircleDot,
  Coffee,
  Coins,
  CreditCard,
  Dumbbell,
  Film,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  PiggyBank,
  Plane,
  Repeat,
  Shield,
  ShoppingBag,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { colors, radii } from '@/theme/tokens';

export const CATEGORY_ICONS: { key: string; label: string; Icon: LucideIcon }[] = [
  { key: 'utensils', label: 'Alimentação', Icon: Utensils },
  { key: 'home', label: 'Moradia', Icon: Home },
  { key: 'car', label: 'Transporte', Icon: Car },
  { key: 'heart-pulse', label: 'Saúde', Icon: HeartPulse },
  { key: 'gamepad-2', label: 'Lazer', Icon: Gamepad2 },
  { key: 'repeat', label: 'Assinaturas', Icon: Repeat },
  { key: 'graduation-cap', label: 'Educação', Icon: GraduationCap },
  { key: 'wallet', label: 'Salário', Icon: Wallet },
  { key: 'laptop', label: 'Freelance', Icon: Laptop },
  { key: 'trending-up', label: 'Rendimentos', Icon: TrendingUp },
  { key: 'shopping-bag', label: 'Compras', Icon: ShoppingBag },
  { key: 'coffee', label: 'Café', Icon: Coffee },
  { key: 'zap', label: 'Energia', Icon: Zap },
  { key: 'wifi', label: 'Internet', Icon: Wifi },
  { key: 'plane', label: 'Viagem', Icon: Plane },
  { key: 'gift', label: 'Presentes', Icon: Gift },
  { key: 'dumbbell', label: 'Academia', Icon: Dumbbell },
  { key: 'film', label: 'Streaming', Icon: Film },
  { key: 'book-open', label: 'Livros', Icon: BookOpen },
  { key: 'briefcase', label: 'Trabalho', Icon: Briefcase },
  { key: 'credit-card', label: 'Cartão', Icon: CreditCard },
  { key: 'piggy-bank', label: 'Reserva', Icon: PiggyBank },
  { key: 'landmark', label: 'Renda Fixa', Icon: Landmark },
  { key: 'building-2', label: 'Imobiliário', Icon: Building2 },
  { key: 'coins', label: 'Cripto', Icon: Coins },
  { key: 'shield', label: 'Previdência', Icon: Shield },
  { key: 'circle-dot', label: 'Outros', Icon: CircleDot },
  { key: 'tag', label: 'Tag', Icon: Tag },
];

const ICON_MAP: Record<string, LucideIcon> = CATEGORY_ICONS.reduce(
  (acc, item) => {
    acc[item.key] = item.Icon;
    return acc;
  },
  {} as Record<string, LucideIcon>
);

interface CategoryIconProps {
  name?: string | null;
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function CategoryIcon({
  name,
  size = 18,
  color = colors.textPrimary,
  strokeWidth = 1.75,
}: CategoryIconProps) {
  const IconComponent = (name && ICON_MAP[name]) || Tag;
  return <IconComponent size={size} color={color} strokeWidth={strokeWidth} />;
}

interface CategoryIconPickerProps {
  value: string;
  onChange: (key: string) => void;
}

export function CategoryIconPicker({ value, onChange }: CategoryIconPickerProps) {
  return (
    <View style={styles.grid}>
      {CATEGORY_ICONS.map(({ key, label, Icon }) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => onChange(key)}
            style={({ pressed }) => [
              styles.iconButton,
              selected && styles.iconButtonSelected,
              pressed && styles.pressed,
            ]}
          >
            <Icon
              size={18}
              color={selected ? colors.primaryText : colors.textSecondary}
              strokeWidth={1.75}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButtonSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  pressed: {
    opacity: 0.72,
  },
});
