import React from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Cloud, Database, RefreshCw } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radii } from '@/theme/tokens';

interface SetupRequiredViewProps {
  mode: 'guide' | 'schema';
  onRetry?: () => void;
  onClose?: () => void;
  onSwitchToLocal?: () => void;
  retrying?: boolean;
}

export function SetupRequiredView({
  mode,
  onRetry,
  onClose,
  onSwitchToLocal,
  retrying = false,
}: SetupRequiredViewProps) {
  const isGuide = mode === 'guide';

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            {isGuide ? (
              <Cloud size={22} color={colors.textPrimary} strokeWidth={1.75} />
            ) : (
              <Database size={22} color={colors.textPrimary} strokeWidth={1.75} />
            )}
          </View>

          <Text style={styles.title}>
            {isGuide ? 'Como conectar o Supabase' : 'Crie as tabelas no Supabase'}
          </Text>

          <Text style={styles.subtitle}>
            {isGuide
              ? 'Este aplicativo não embute credenciais na compilação. Você pode conectar seu próprio projeto gratuito do Supabase diretamente pela interface em Ajustes.'
              : 'A conexão com o Supabase funcionou, mas as tabelas do aplicativo ainda não foram criadas neste projeto.'}
          </Text>

          <View style={styles.steps}>
            {isGuide ? (
              <>
                <View style={styles.step}>
                  <Text style={styles.stepNumber}>1</Text>
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>Crie um projeto gratuito no Supabase</Text>
                    <Text style={styles.stepText}>
                      Em supabase.com, crie um novo projeto para armazenar seus dados financeiros
                      na nuvem.
                    </Text>
                  </View>
                </View>

                <View style={styles.step}>
                  <Text style={styles.stepNumber}>2</Text>
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>Execute o arquivo supabase/schema.sql</Text>
                    <Text style={styles.stepText}>
                      No painel do Supabase, acesse SQL Editor → New query, cole o conteúdo de{' '}
                      <Text style={styles.inlineCode}>supabase/schema.sql</Text> e clique em Run.
                    </Text>
                  </View>
                </View>

                <View style={styles.step}>
                  <Text style={styles.stepNumber}>3</Text>
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>Configure direto no aplicativo</Text>
                    <Text style={styles.stepText}>
                      Copie a URL do projeto e a chave anon/publishable em Project Settings → API
                      e cole em{' '}
                      <Text style={styles.inlineCode}>
                        Ajustes → Armazenamento e sincronização → Supabase (nuvem)
                      </Text>
                      .
                    </Text>
                  </View>
                </View>
              </>
            ) : (
              <>
                <View style={styles.step}>
                  <Text style={styles.stepNumber}>1</Text>
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>Abra o SQL Editor no Supabase</Text>
                    <Text style={styles.stepText}>
                      No painel do seu projeto, acesse SQL Editor → New query.
                    </Text>
                  </View>
                </View>

                <View style={styles.step}>
                  <Text style={styles.stepNumber}>2</Text>
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>Execute o arquivo supabase/schema.sql</Text>
                    <Text style={styles.stepText}>
                      Cole o conteúdo completo do arquivo, clique em Run e depois tente conectar
                      novamente aqui.
                    </Text>
                  </View>
                </View>
              </>
            )}
          </View>

          {!isGuide && onRetry && (
            <Pressable
              disabled={retrying}
              onPress={onRetry}
              style={({ pressed }) => [
                styles.retryButton,
                pressed && styles.pressed,
                retrying && styles.disabled,
              ]}
            >
              {retrying ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <RefreshCw size={16} color="#FFFFFF" strokeWidth={1.75} />
                  <Text style={styles.retryText}>Tentar novamente</Text>
                </>
              )}
            </Pressable>
          )}

          {!isGuide && onSwitchToLocal && (
            <Pressable
              disabled={retrying}
              onPress={onSwitchToLocal}
              style={({ pressed }) => [
                styles.closeGuideBtn,
                pressed && styles.pressed,
                retrying && styles.disabled,
              ]}
            >
              <Text style={styles.closeGuideText}>Voltar para armazenamento local</Text>
            </Pressable>
          )}

          {onClose && (
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [styles.closeGuideBtn, pressed && styles.pressed]}
            >
              <Text style={styles.closeGuideText}>Fechar</Text>
            </Pressable>
          )}

          <Text style={styles.footerNote}>
            Suas credenciais ficam salvas apenas neste dispositivo ou navegador.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const monoFont = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: 24,
    gap: 16,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.textSecondary,
  },
  steps: {
    gap: 14,
    marginTop: 4,
  },
  step: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceMuted,
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 24,
  },
  stepBody: {
    flex: 1,
    gap: 4,
  },
  stepTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  stepText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  inlineCode: {
    fontFamily: monoFont,
    fontSize: 12,
    color: colors.textPrimary,
    backgroundColor: colors.surfaceMuted,
  },
  retryButton: {
    marginTop: 4,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  retryText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  footerNote: {
    fontSize: 12,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 4,
  },
  pressed: {
    opacity: 0.82,
  },
  disabled: {
    opacity: 0.55,
  },
  closeGuideBtn: {
    marginTop: 4,
    height: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeGuideText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
});
