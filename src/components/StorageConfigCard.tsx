import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ChevronDown,
  ChevronUp,
  Cloud,
  Eye,
  EyeOff,
  HardDrive,
  RefreshCw,
  Server,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useFinance } from '@/hooks/useFinance';
import {
  isValidHttpUrl,
  testLocalServerConnection,
} from '@/lib/storageMode';
import {
  isValidSupabaseKey,
  isValidSupabaseUrl,
  testSupabaseConnection,
} from '@/lib/supabase';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type { StorageBackendType } from '@/types/finance';

const MODE_OPTIONS: Array<{
  id: StorageBackendType;
  label: string;
  shortDesc: string;
  Icon: typeof Smartphone;
}> = [
  {
    id: 'local-device',
    label: 'Dispositivo local',
    shortDesc: 'Salvo só neste aparelho ou navegador',
    Icon: Smartphone,
  },
  {
    id: 'local-server',
    label: 'Servidor local',
    shortDesc: 'Arquivo data/financeiro.json no seu PC',
    Icon: Server,
  },
  {
    id: 'supabase',
    label: 'Supabase (nuvem)',
    shortDesc: 'Sincronização entre dispositivos via internet',
    Icon: Cloud,
  },
];

export function StorageConfigCard() {
  const {
    storageBackend,
    storageConfig,
    localApiUrl,
    realtimeStatus,
    lastSyncedAt,
    refreshing,
    transactions,
    fixedExpenses,
    refreshAll,
    loadDemoDataAction,
    resetLocalDataAction,
    updateStorageConfig,
    resetStorageConfig,
    openSupabaseGuide,
  } = useFinance();

  const [configOpen, setConfigOpen] = useState(false);
  const [selectedMode, setSelectedMode] = useState<StorageBackendType>(storageBackend);

  // Inputs do formulário
  const [serverUrlInput, setServerUrlInput] = useState(
    storageConfig.savedLocalApiUrl ?? storageConfig.detectedWebLocalOrigin ?? ''
  );
  const [supabaseUrlInput, setSupabaseUrlInput] = useState(storageConfig.supabaseUrl ?? '');
  const [supabaseKeyInput, setSupabaseKeyInput] = useState('');
  const [showSupabaseKey, setShowSupabaseKey] = useState(false);

  // Estados de carregamento e feedback
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearingCreds, setClearingCreds] = useState(false);
  const [configFeedback, setConfigFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [localActionBusy, setLocalActionBusy] = useState(false);
  const [confirmDemoVisible, setConfirmDemoVisible] = useState(false);
  const [confirmResetVisible, setConfirmResetVisible] = useState(false);
  const [confirmClearCredsVisible, setConfirmClearCredsVisible] = useState(false);
  const [localFeedback, setLocalFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setSelectedMode(storageBackend);
    setServerUrlInput(
      storageConfig.savedLocalApiUrl ?? storageConfig.detectedWebLocalOrigin ?? ''
    );
    setSupabaseUrlInput(storageConfig.supabaseUrl ?? '');
  }, [
    storageBackend,
    storageConfig.savedLocalApiUrl,
    storageConfig.detectedWebLocalOrigin,
    storageConfig.supabaseUrl,
  ]);

  const hasExistingData = transactions.length > 0 || fixedExpenses.length > 0;
  const hasSavedConfig = storageConfig.savedMode !== null;

  const statusColor =
    storageBackend === 'supabase'
      ? realtimeStatus === 'connected'
        ? colors.positive
        : realtimeStatus === 'connecting'
          ? colors.textMuted
          : colors.negative
      : storageBackend === 'local-server'
        ? realtimeStatus === 'connected'
          ? colors.positive
          : '#64748B'
        : '#64748B';

  const statusLabel =
    storageBackend === 'supabase'
      ? realtimeStatus === 'connected'
        ? 'Conectado em tempo real'
        : realtimeStatus === 'connecting'
          ? 'Conectando...'
          : 'Desconectado (verifique a conexão)'
      : storageBackend === 'local-server'
        ? realtimeStatus === 'connected'
          ? 'Servidor local conectado (tempo real)'
          : 'Servidor local ativo'
        : 'Armazenamento local neste dispositivo';

  const backendTitle =
    storageBackend === 'supabase'
      ? 'Supabase (nuvem)'
      : storageBackend === 'local-server'
        ? 'Servidor local (data/financeiro.json)'
        : 'Dispositivo local (AsyncStorage)';

  const backendOrigin =
    storageBackend === 'supabase'
      ? storageConfig.supabaseUrl || 'Não configurado'
      : storageBackend === 'local-server'
        ? localApiUrl || 'localhost'
        : 'Navegador / Aparelho';

  const lastSyncFormatted = lastSyncedAt
    ? `${String(lastSyncedAt.getHours()).padStart(2, '0')}:${String(
        lastSyncedAt.getMinutes()
      ).padStart(2, '0')}:${String(lastSyncedAt.getSeconds()).padStart(2, '0')}`
    : '—';

  const handleTestServer = async () => {
    setTesting(true);
    setConfigFeedback(null);
    try {
      const result = await testLocalServerConnection(serverUrlInput);
      if (result.ok) {
        setServerUrlInput(result.url);
        setConfigFeedback({
          type: 'success',
          text: `Servidor local acessível em ${result.url}.`,
        });
      } else {
        setConfigFeedback({
          type: 'error',
          text: result.error,
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSaveLocalDevice = async () => {
    setSaving(true);
    setConfigFeedback(null);
    try {
      await updateStorageConfig({ mode: 'local-device' });
      setConfigFeedback({
        type: 'success',
        text: 'Armazenamento definido para este dispositivo.',
      });
    } catch (err) {
      setConfigFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar configuração.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLocalServer = async () => {
    setSaving(true);
    setConfigFeedback(null);
    try {
      const targetUrl =
        serverUrlInput.trim() || storageConfig.detectedWebLocalOrigin || '';
      if (!isValidHttpUrl(targetUrl)) {
        setConfigFeedback({
          type: 'error',
          text: 'Informe uma URL HTTP/HTTPS válida (ex.: http://192.168.0.10:3333).',
        });
        return;
      }
      const next = await updateStorageConfig({
        mode: 'local-server',
        localApiUrl: targetUrl,
      });
      setConfigFeedback({
        type: 'success',
        text: `Conectado ao servidor local (${next.apiBaseUrl ?? targetUrl}).`,
      });
    } catch (err) {
      setConfigFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar configuração.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestSupabase = async () => {
    if (!supabaseKeyInput.trim()) {
      setConfigFeedback({
        type: 'error',
        text: storageConfig.hasSupabaseKey
          ? 'Por segurança, digite a chave anon/publishable para testar uma conexão antes de salvar.'
          : 'Informe a chave anon/publishable do Supabase para testar a conexão.',
      });
      return;
    }

    setTesting(true);
    setConfigFeedback(null);
    try {
      const result = await testSupabaseConnection(supabaseUrlInput, supabaseKeyInput);
      if (result.ok) {
        setConfigFeedback({
          type: result.schemaReady ? 'success' : 'error',
          text: result.schemaReady
            ? 'Conexão com o Supabase validada e tabelas encontradas.'
            : 'Conexão funcionou, mas as tabelas ainda não foram criadas. Execute supabase/schema.sql no SQL Editor.',
        });
      } else {
        setConfigFeedback({
          type: 'error',
          text: result.error,
        });
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSaveSupabase = async () => {
    setSaving(true);
    setConfigFeedback(null);
    try {
      if (!isValidSupabaseUrl(supabaseUrlInput)) {
        setConfigFeedback({
          type: 'error',
          text: 'Informe uma URL válida do projeto Supabase (ex.: https://xxxx.supabase.co).',
        });
        return;
      }

      const trimmedKey = supabaseKeyInput.trim();
      if (trimmedKey && !isValidSupabaseKey(trimmedKey)) {
        setConfigFeedback({
          type: 'error',
          text: 'A chave anon/publishable informada parece inválida.',
        });
        return;
      }
      if (!trimmedKey && !storageConfig.hasSupabaseKey) {
        setConfigFeedback({
          type: 'error',
          text: 'Informe a chave anon/publishable do Supabase.',
        });
        return;
      }

      await updateStorageConfig({
        mode: 'supabase',
        supabaseUrl: supabaseUrlInput,
        supabaseAnonKey: trimmedKey || undefined,
      });
      setSupabaseKeyInput('');
      setConfigFeedback({
        type: 'success',
        text: 'Configuração do Supabase salva neste dispositivo e ativada.',
      });
    } catch (err) {
      setConfigFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar configuração.',
      });
    } finally {
      setSaving(false);
    }
  };

  const runClearCredentials = async () => {
    setClearingCreds(true);
    setConfigFeedback(null);
    try {
      await resetStorageConfig();
      setSupabaseKeyInput('');
      setConfirmClearCredsVisible(false);
      setConfigFeedback({
        type: 'success',
        text: 'Credenciais e preferência de armazenamento removidas deste dispositivo.',
      });
    } catch (err) {
      setConfigFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao remover credenciais.',
      });
    } finally {
      setClearingCreds(false);
    }
  };

  const runLoadDemo = async () => {
    setLocalActionBusy(true);
    setLocalFeedback(null);
    try {
      await loadDemoDataAction();
      setConfirmDemoVisible(false);
      setLocalFeedback({
        type: 'success',
        text: 'Dados de exemplo carregados para os últimos 6 meses.',
      });
    } catch (err) {
      setLocalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao carregar dados de exemplo.',
      });
    } finally {
      setLocalActionBusy(false);
    }
  };

  const runResetLocal = async () => {
    setLocalActionBusy(true);
    setLocalFeedback(null);
    try {
      await resetLocalDataAction();
      setConfirmResetVisible(false);
      setLocalFeedback({
        type: 'success',
        text: 'Dados locais limpos e categorias padrão restauradas.',
      });
    } catch (err) {
      setLocalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao limpar dados locais.',
      });
    } finally {
      setLocalActionBusy(false);
    }
  };

  const busy = saving || testing || clearingCreds;

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>Armazenamento e sincronização</Text>
        <HardDrive size={16} color={colors.textSecondary} strokeWidth={1.75} />
      </View>

      <View style={styles.syncStatusRow}>
        <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
        <Text style={styles.syncStatusText}>{statusLabel}</Text>
      </View>

      <View style={styles.infoList}>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Modo</Text>
          <Text style={styles.infoValue} numberOfLines={1}>
            {backendTitle}
          </Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Origem</Text>
          <Text style={styles.infoValue} numberOfLines={1}>
            {backendOrigin}
          </Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Última atualização</Text>
          <Text style={[styles.infoValue, tabularNumsStyle]}>{lastSyncFormatted}</Text>
        </View>
      </View>

      <Pressable
        disabled={refreshing}
        onPress={() => void refreshAll()}
        style={({ pressed }) => [
          styles.secondaryBtn,
          pressed && styles.pressedMuted,
          refreshing && styles.disabled,
        ]}
      >
        {refreshing ? (
          <ActivityIndicator size="small" color={colors.textPrimary} />
        ) : (
          <>
            <RefreshCw size={15} color={colors.textPrimary} strokeWidth={1.75} />
            <Text style={styles.secondaryBtnText}>Atualizar dados agora</Text>
          </>
        )}
      </Pressable>

      {/* Painel expansível de configuração */}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setConfigOpen((v) => !v);
          setConfigFeedback(null);
        }}
        style={({ pressed }) => [
          styles.secondaryBtn,
          configOpen && styles.secondaryBtnActive,
          pressed && styles.pressedMuted,
        ]}
      >
        <Settings2 size={15} color={colors.textPrimary} strokeWidth={1.75} />
        <Text style={styles.secondaryBtnText}>Configurar local dos dados</Text>
        {configOpen ? (
          <ChevronUp size={15} color={colors.textSecondary} strokeWidth={1.75} />
        ) : (
          <ChevronDown size={15} color={colors.textSecondary} strokeWidth={1.75} />
        )}
      </Pressable>

      {configOpen && (
        <View style={styles.configPanel}>
          <Text style={styles.fieldLabel}>Onde deseja salvar seus dados?</Text>

          <View style={styles.modeList}>
            {MODE_OPTIONS.map(({ id, label, shortDesc, Icon }) => {
              const active = selectedMode === id;
              return (
                <Pressable
                  key={id}
                  onPress={() => {
                    setSelectedMode(id);
                    setConfigFeedback(null);
                  }}
                  style={({ pressed }) => [
                    styles.modeOption,
                    active && styles.modeOptionActive,
                    pressed && !active && styles.pressedMuted,
                  ]}
                >
                  <View
                    style={[
                      styles.modeIconWrap,
                      active && styles.modeIconWrapActive,
                    ]}
                  >
                    <Icon
                      size={15}
                      color={active ? colors.textPrimary : colors.textSecondary}
                      strokeWidth={1.75}
                    />
                  </View>
                  <View style={styles.modeTextWrap}>
                    <Text
                      style={[
                        styles.modeLabel,
                        active && styles.modeLabelActive,
                      ]}
                    >
                      {label}
                    </Text>
                    <Text style={styles.modeDesc}>{shortDesc}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          {selectedMode === 'local-device' && (
            <View style={styles.formSection}>
              <Text style={styles.helperText}>
                Os lançamentos ficam armazenados apenas neste dispositivo ou navegador via
                AsyncStorage, sem precisar de servidor externo ou credenciais.
              </Text>
              <Pressable
                disabled={busy}
                onPress={() => void handleSaveLocalDevice()}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && styles.pressedDark,
                  busy && styles.disabled,
                ]}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Salvar e usar este dispositivo</Text>
                )}
              </Pressable>
            </View>
          )}

          {selectedMode === 'local-server' && (
            <View style={styles.formSection}>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Endereço do servidor local</Text>
                <TextInput
                  value={serverUrlInput}
                  onChangeText={setServerUrlInput}
                  placeholder="http://192.168.0.10:3333"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  style={[styles.input, webNoOutline]}
                />
                {storageConfig.detectedWebLocalOrigin && (
                  <Pressable
                    onPress={() => setServerUrlInput(storageConfig.detectedWebLocalOrigin ?? '')}
                    style={({ pressed }) => [
                      styles.quickFillChip,
                      pressed && styles.pressedMuted,
                    ]}
                  >
                    <Text style={styles.quickFillText} numberOfLines={1}>
                      Usar origem atual: {storageConfig.detectedWebLocalOrigin}
                    </Text>
                  </Pressable>
                )}
              </View>

              <View style={styles.actionRow}>
                <Pressable
                  disabled={busy}
                  onPress={() => void handleTestServer()}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    styles.actionFlex,
                    pressed && styles.pressedMuted,
                    busy && styles.disabled,
                  ]}
                >
                  {testing ? (
                    <ActivityIndicator size="small" color={colors.textPrimary} />
                  ) : (
                    <Text style={styles.secondaryBtnText}>Testar conexão</Text>
                  )}
                </Pressable>

                <Pressable
                  disabled={busy}
                  onPress={() => void handleSaveLocalServer()}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    styles.actionFlex,
                    pressed && styles.pressedDark,
                    busy && styles.disabled,
                  ]}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Salvar e conectar</Text>
                  )}
                </Pressable>
              </View>
            </View>
          )}

          {selectedMode === 'supabase' && (
            <View style={styles.formSection}>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>URL do projeto Supabase</Text>
                <TextInput
                  value={supabaseUrlInput}
                  onChangeText={setSupabaseUrlInput}
                  placeholder="https://xxxx.supabase.co"
                  placeholderTextColor={colors.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  style={[styles.input, webNoOutline]}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Chave anon / publishable</Text>
                <View style={styles.secretRow}>
                  <TextInput
                    value={supabaseKeyInput}
                    onChangeText={setSupabaseKeyInput}
                    placeholder={
                      storageConfig.hasSupabaseKey
                        ? `Salva (${storageConfig.supabaseKeyMasked}) — deixe vazio p/ manter`
                        : 'Cole sua chave anon ou publishable'
                    }
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry={!showSupabaseKey}
                    style={[styles.input, styles.secretInput, webNoOutline]}
                  />
                  <Pressable
                    accessibilityLabel={showSupabaseKey ? 'Ocultar chave' : 'Mostrar chave'}
                    onPress={() => setShowSupabaseKey((v) => !v)}
                    style={({ pressed }) => [styles.eyeBtn, pressed && styles.pressedMuted]}
                  >
                    {showSupabaseKey ? (
                      <EyeOff size={16} color={colors.textSecondary} strokeWidth={1.75} />
                    ) : (
                      <Eye size={16} color={colors.textSecondary} strokeWidth={1.75} />
                    )}
                  </Pressable>
                </View>
              </View>

              <View style={styles.actionRow}>
                <Pressable
                  disabled={busy}
                  onPress={() => void handleTestSupabase()}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    styles.actionFlex,
                    pressed && styles.pressedMuted,
                    busy && styles.disabled,
                  ]}
                >
                  {testing ? (
                    <ActivityIndicator size="small" color={colors.textPrimary} />
                  ) : (
                    <Text style={styles.secondaryBtnText}>Testar conexão</Text>
                  )}
                </Pressable>

                <Pressable
                  disabled={busy}
                  onPress={() => void handleSaveSupabase()}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    styles.actionFlex,
                    pressed && styles.pressedDark,
                    busy && styles.disabled,
                  ]}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Salvar e conectar</Text>
                  )}
                </Pressable>
              </View>

              <Pressable
                onPress={openSupabaseGuide}
                style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedMuted]}
              >
                <Cloud size={15} color={colors.textSecondary} strokeWidth={1.75} />
                <Text style={[styles.secondaryBtnText, { color: colors.textSecondary }]}>
                  Como criar as tabelas (schema.sql)
                </Text>
              </Pressable>
            </View>
          )}

          {hasSavedConfig && (
            <Pressable
              disabled={busy}
              onPress={() => setConfirmClearCredsVisible(true)}
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed && styles.pressedMuted,
                busy && styles.disabled,
              ]}
            >
              <Trash2 size={14} color={colors.negative} strokeWidth={1.75} />
              <Text style={[styles.secondaryBtnText, { color: colors.negative }]}>
                Remover credenciais salvas
              </Text>
            </Pressable>
          )}

          <View style={styles.privacyNote}>
            <ShieldCheck size={14} color={colors.textSecondary} strokeWidth={1.75} />
            <Text style={styles.privacyNoteText}>
              Suas credenciais ficam salvas apenas neste dispositivo ou navegador e nunca são
              embutidas na compilação do app web ou mobile.
            </Text>
          </View>

          {configFeedback && (
            <View
              style={[
                styles.feedbackBox,
                configFeedback.type === 'success'
                  ? styles.feedbackSuccess
                  : styles.errorBox,
              ]}
            >
              <Text
                style={[
                  styles.feedbackText,
                  configFeedback.type === 'success'
                    ? { color: colors.positive }
                    : { color: colors.negative },
                ]}
              >
                {configFeedback.text}
              </Text>
            </View>
          )}
        </View>
      )}

      {storageBackend !== 'supabase' && (
        <View style={styles.localActionsGroup}>
          <Pressable
            disabled={localActionBusy}
            onPress={() => {
              if (hasExistingData) setConfirmDemoVisible(true);
              else void runLoadDemo();
            }}
            style={({ pressed }) => [
              styles.secondaryBtn,
              pressed && styles.pressedMuted,
              localActionBusy && styles.disabled,
            ]}
          >
            <Sparkles size={15} color={colors.textPrimary} strokeWidth={1.75} />
            <Text style={styles.secondaryBtnText}>Carregar dados de exemplo</Text>
          </Pressable>

          <Pressable
            disabled={localActionBusy}
            onPress={() => setConfirmResetVisible(true)}
            style={({ pressed }) => [
              styles.secondaryBtn,
              pressed && styles.pressedMuted,
              localActionBusy && styles.disabled,
            ]}
          >
            <Trash2 size={15} color={colors.negative} strokeWidth={1.75} />
            <Text style={[styles.secondaryBtnText, { color: colors.negative }]}>
              Limpar dados locais
            </Text>
          </Pressable>
        </View>
      )}

      {localFeedback && (
        <View
          style={[
            styles.feedbackBox,
            localFeedback.type === 'success'
              ? styles.feedbackSuccess
              : styles.errorBox,
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              localFeedback.type === 'success'
                ? { color: colors.positive }
                : { color: colors.negative },
            ]}
          >
            {localFeedback.text}
          </Text>
        </View>
      )}

      <ConfirmModal
        visible={confirmDemoVisible}
        title="Substituir por dados de exemplo?"
        message="Os lançamentos e gastos fixos locais atuais serão substituídos por um conjunto de demonstração dos últimos 6 meses."
        loading={localActionBusy}
        onClose={() => {
          if (!localActionBusy) setConfirmDemoVisible(false);
        }}
        actions={[
          {
            label: 'Carregar dados de exemplo',
            variant: 'primary',
            onPress: runLoadDemo,
          },
          {
            label: 'Cancelar',
            variant: 'secondary',
            onPress: () => setConfirmDemoVisible(false),
          },
        ]}
      />

      <ConfirmModal
        visible={confirmResetVisible}
        title="Limpar todos os dados locais?"
        message="Todos os lançamentos, gastos fixos e pagamentos salvos localmente serão removidos e apenas as categorias padrão serão restauradas."
        loading={localActionBusy}
        onClose={() => {
          if (!localActionBusy) setConfirmResetVisible(false);
        }}
        actions={[
          {
            label: 'Limpar dados locais',
            variant: 'destructive',
            onPress: runResetLocal,
          },
          {
            label: 'Cancelar',
            variant: 'secondary',
            onPress: () => setConfirmResetVisible(false),
          },
        ]}
      />

      <ConfirmModal
        visible={confirmClearCredsVisible}
        title="Remover credenciais salvas?"
        message="A URL do servidor local, a URL/chave do Supabase e a preferência de armazenamento serão apagadas deste dispositivo. Seus dados no servidor ou no Supabase não serão excluídos."
        loading={clearingCreds}
        onClose={() => {
          if (!clearingCreds) setConfirmClearCredsVisible(false);
        }}
        actions={[
          {
            label: 'Remover credenciais',
            variant: 'destructive',
            onPress: runClearCredentials,
          },
          {
            label: 'Cancelar',
            variant: 'secondary',
            onPress: () => setConfirmClearCredsVisible(false),
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: 18,
    gap: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  syncStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
  },
  syncStatusText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  infoList: {
    gap: 8,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  infoValue: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textPrimary,
    flexShrink: 1,
    textAlign: 'right',
  },
  configPanel: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    padding: 14,
    gap: 12,
  },
  modeList: {
    gap: 8,
  },
  modeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  modeOptionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  modeIconWrap: {
    width: 30,
    height: 30,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeIconWrapActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  modeTextWrap: {
    flex: 1,
    gap: 1,
    minWidth: 0,
  },
  modeLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  modeLabelActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  modeDesc: {
    fontSize: 11,
    color: colors.textMuted,
  },
  formSection: {
    gap: 10,
    paddingTop: 4,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  input: {
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    fontSize: 13,
    color: colors.textPrimary,
  },
  secretRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secretInput: {
    flex: 1,
    minWidth: 0,
  },
  eyeBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickFillChip: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  quickFillText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionFlex: {
    flex: 1,
  },
  primaryBtn: {
    height: 42,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  secondaryBtn: {
    height: 42,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnActive: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceMuted,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  localActionsGroup: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  privacyNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  privacyNoteText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
    color: colors.textSecondary,
  },
  feedbackBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: 10,
  },
  feedbackSuccess: {
    borderColor: colors.positiveBorder,
    backgroundColor: colors.positiveBg,
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '500',
  },
  errorBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
    padding: 10,
  },
  pressedMuted: {
    backgroundColor: colors.surfaceMuted,
  },
  pressedDark: {
    backgroundColor: colors.primaryHover,
  },
  disabled: {
    opacity: 0.55,
  },
});
