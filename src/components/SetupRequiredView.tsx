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
import { Database, RefreshCw, Terminal } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radii } from '@/theme/tokens';

interface SetupRequiredViewProps {
  mode: 'env' | 'schema';
  onRetry?: () => void;
  onClose?: () => void;
  retrying?: boolean;
}

export function SetupRequiredView({
  mode,
  onRetry,
  onClose,
  retrying = false,
}: SetupRequiredViewProps) {
  const isEnv = mode === 'env';

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            {isEnv ? (
              <Terminal size={22} color={colors.textPrimary} strokeWidth={1.75} />
            ) : (
              <Database size={22} color={colors.textPrimary} strokeWidth={1.75} />
            )}
          </View>

          <Text style={styles.title}>
            {isEnv ? 'Configure o Supabase para começar' : 'Crie as tabelas no Supabase'}
          </Text>

          <Text style={styles.subtitle}>
            {isEnv
              ? 'Este aplicativo não usa tela de login e sincroniza seus dados diretamente com o seu projeto gratuito do Supabase. Preencha as variáveis de ambiente no arquivo .env e reinicie o Expo.'
              : 'A conexão com o Supabase funcionou, mas as tabelas do aplicativo ainda não foram criadas neste projeto.'}
          </Text>

          <View style={styles.steps}>
            {isEnv ? (
              <>
                <View style={styles.step}>
                  <Text style={styles.stepNumber}>1</Text>
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>Crie um projeto gratuito no Supabase</Text>
                    <Text style={styles.stepText}>
                      Em supabase.com, crie um novo projeto e execute o conteúdo de{' '}
                      <Text style={styles.inlineCode}>supabase/schema.sql</Text> no SQL Editor.
                    </Text>
                  </View>
                </View>

                <View style={styles.step}>
                  <Text style={styles.stepNumber}>2</Text>
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>Copie .env.example para .env</Text>
                    <Text style={styles.stepText}>
                      Preencha com a URL do projeto e a chave anônima (ou publishable) em Project
                      Settings → API:
                    </Text>
                    <View style={styles.codeBox}>
                      <Text style={styles.codeText}>
                        {'EXPO_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co\nEXPO_PUBLIC_SUPABASE_ANON_KEY=sua-chave-aqui'}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.step}>
                  <Text style={styles.stepNumber}>3</Text>
                  <View style={styles.stepBody}>
                    <Text style={styles.stepTitle}>Reinicie o servidor Expo</Text>
                    <Text style={styles.stepText}>
                      Após salvar o <Text style={styles.inlineCode}>.env</Text>, pare o terminal e
                      execute novamente:
                    </Text>
                    <View style={styles.codeBox}>
                      <Text style={styles.codeText}>npx expo start -c</Text>
                    </View>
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

          {!isEnv && onRetry && (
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

          {onClose && (
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [styles.closeGuideBtn, pressed && styles.pressed]}
            >
              <Text style={styles.closeGuideText}>Continuar no modo local</Text>
            </Pressable>
          )}

          <Text style={styles.footerNote}>
            Consulte o arquivo <Text style={styles.inlineCode}>README.md</Text> para o passo a
            passo completo de configuração.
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
  codeBox: {
    marginTop: 6,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: 12,
  },
  codeText: {
    fontFamily: monoFont,
    fontSize: 12,
    lineHeight: 18,
    color: colors.textPrimary,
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
