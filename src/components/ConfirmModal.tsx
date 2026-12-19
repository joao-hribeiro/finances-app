import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, radii } from '@/theme/tokens';

export interface ConfirmAction {
  label: string;
  onPress: () => void | Promise<void>;
  variant?: 'primary' | 'secondary' | 'destructive';
}

interface ConfirmModalProps {
  visible: boolean;
  title: string;
  message: string;
  actions: ConfirmAction[];
  onClose: () => void;
  loading?: boolean;
}

export function ConfirmModal({
  visible,
  title,
  message,
  actions,
  onClose,
  loading = false,
}: ConfirmModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={loading ? undefined : onClose}>
        <Pressable
          style={styles.card}
          onPress={(e) => {
            if (Platform.OS === 'web') e.stopPropagation();
          }}
        >
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>

          <View style={styles.actionsColumn}>
            {actions.map((action, index) => {
              const variant = action.variant ?? 'secondary';
              return (
                <Pressable
                  key={`${action.label}-${index}`}
                  disabled={loading}
                  onPress={action.onPress}
                  style={({ pressed }) => [
                    styles.button,
                    variant === 'primary' && styles.btnPrimary,
                    variant === 'destructive' && styles.btnDestructive,
                    variant === 'secondary' && styles.btnSecondary,
                    pressed && styles.pressed,
                    loading && styles.disabled,
                  ]}
                >
                  {loading && variant !== 'secondary' ? (
                    <ActivityIndicator
                      size="small"
                      color={variant === 'primary' || variant === 'destructive' ? '#FFFFFF' : colors.textPrimary}
                    />
                  ) : (
                    <Text
                      style={[
                        styles.btnText,
                        variant === 'primary' && styles.btnTextLight,
                        variant === 'destructive' && styles.btnTextLight,
                        variant === 'secondary' && styles.btnTextDark,
                      ]}
                    >
                      {action.label}
                    </Text>
                  )}
                </Pressable>
              );
            })}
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
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    gap: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textSecondary,
  },
  actionsColumn: {
    marginTop: 4,
    gap: 8,
  },
  button: {
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  btnPrimary: {
    backgroundColor: colors.primary,
  },
  btnDestructive: {
    backgroundColor: colors.negative,
  },
  btnSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  btnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  btnTextLight: {
    color: '#FFFFFF',
  },
  btnTextDark: {
    color: colors.textPrimary,
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.55,
  },
});
