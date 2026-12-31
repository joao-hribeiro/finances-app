import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Landmark,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Wand2,
} from 'lucide-react-native';
import { useFinance } from '@/hooks/useFinance';
import {
  createClassifierRule,
  deleteClassifierRule,
  fetchClassifierRules,
  fetchPluggyStatus,
  getPluggySyncMode,
  reclassifyOthers,
  savePluggyConfig,
  testPluggyConnection,
  triggerPluggySync,
} from '@/services/pluggyService';
import { colors, radii, tabularNumsStyle, webNoOutline } from '@/theme/tokens';
import type { TransactionType } from '@/types/finance';
import type {
  ClassifierRule,
  PluggyAccountSummary,
  PluggyStatusResponse,
} from '@/types/pluggy';

function formatDateTimePt(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mi = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} às ${hh}:${mi}`;
}

function sourceBadgeLabel(source: ClassifierRule['source']): string {
  if (source === 'learned') return 'Aprendida';
  if (source === 'ai') return 'IA';
  return 'Manual';
}

export function PluggySyncCard() {
  const { storageBackend, storageReady, categories, refreshAll } = useFinance();
  const syncMode = storageReady ? getPluggySyncMode() : 'unsupported-web';
  const isOnDevice = syncMode === 'on-device';

  const [status, setStatus] = useState<PluggyStatusResponse | null>(null);
  const [rules, setRules] = useState<ClassifierRule[]>([]);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [configOpen, setConfigOpen] = useState(false);
  const autoOpenedOnceRef = useRef(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  // Config form fields
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [showClientSecret, setShowClientSecret] = useState(false);
  const [itemId, setItemId] = useState('');
  const [syncDays, setSyncDays] = useState('90');
  const [autoSyncMinutes, setAutoSyncMinutes] = useState('360');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [ignoreBillPayments, setIgnoreBillPayments] = useState(true);
  const [ignoreInternalTransfers, setIgnoreInternalTransfers] = useState(true);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);

  // Rule form fields
  const [rulePattern, setRulePattern] = useState('');
  const [ruleType, setRuleType] = useState<TransactionType>('expense');
  const [ruleCategoryName, setRuleCategoryName] = useState('');

  // Busy & feedback states
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [savingAndTesting, setSavingAndTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [reclassifying, setReclassifying] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const activeCategoriesForRule = useMemo(() => {
    return categories.filter(
      (c) => c.type === ruleType && !c.is_archived && c.name.trim().toLowerCase() !== 'outros'
    );
  }, [categories, ruleType]);

  useEffect(() => {
    if (
      activeCategoriesForRule.length > 0 &&
      !activeCategoriesForRule.some((c) => c.name === ruleCategoryName)
    ) {
      setRuleCategoryName(activeCategoriesForRule[0].name);
    }
  }, [activeCategoriesForRule, ruleCategoryName]);

  const hydrateFromStatus = useCallback((st: PluggyStatusResponse) => {
    setStatus(st);
    setSyncDays(String(st.syncDays));
    setAutoSyncMinutes(String(st.autoSyncMinutes));
    setIgnoreBillPayments(st.ignoreCreditCardPayments);
    setIgnoreInternalTransfers(st.ignoreInternalTransfers);
    setSelectedAccountIds(st.selectedAccountIds ?? []);

    if (!autoOpenedOnceRef.current) {
      autoOpenedOnceRef.current = true;
      if (!st.configured) {
        setConfigOpen(true);
      }
    }
  }, []);

  const loadData = useCallback(async () => {
    if (!storageReady || syncMode === 'unsupported-web') return;
    setLoadingStatus(true);
    try {
      const [st, ruleList] = await Promise.all([
        fetchPluggyStatus(),
        fetchClassifierRules(),
      ]);
      hydrateFromStatus(st);
      setRules(ruleList);
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar o status do Meu Pluggy.',
      });
    } finally {
      setLoadingStatus(false);
    }
  }, [storageReady, syncMode, hydrateFromStatus]);

  useEffect(() => {
    void loadData();
  }, [loadData, storageBackend]);

  const buildConfigPatch = (): Parameters<typeof savePluggyConfig>[0] => {
    const patch: Parameters<typeof savePluggyConfig>[0] = {
      syncDays: Number(syncDays) || 90,
      ignoreCreditCardPayments: ignoreBillPayments,
      ignoreInternalTransfers,
      selectedAccountIds,
    };
    if (!isOnDevice) {
      patch.autoSyncMinutes = Math.max(0, Number(autoSyncMinutes) || 0);
    }
    if (clientId.trim()) patch.clientId = clientId.trim();
    if (clientSecret.trim()) patch.clientSecret = clientSecret.trim();
    if (itemId.trim()) patch.itemId = itemId.trim();
    if (geminiApiKey.trim()) patch.geminiApiKey = geminiApiKey.trim();
    return patch;
  };

  const clearCredentialInputs = () => {
    setClientId('');
    setClientSecret('');
    setItemId('');
    setGeminiApiKey('');
  };

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    setFeedback(null);
    try {
      const updated = await savePluggyConfig(buildConfigPatch());
      hydrateFromStatus(updated);
      clearCredentialInputs();
      setFeedback({
        type: 'success',
        text: isOnDevice
          ? 'Credenciais salvas localmente neste aparelho.'
          : 'Configurações do Meu Pluggy salvas no servidor local.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar configuração.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveAndTest = async () => {
    setSavingAndTesting(true);
    setFeedback(null);
    try {
      const updated = await savePluggyConfig(buildConfigPatch());
      hydrateFromStatus(updated);
      clearCredentialInputs();

      const result = await testPluggyConnection();
      await loadData();
      const count = result.accounts.length;
      setFeedback({
        type: 'success',
        text: `Salvo e conexão validada (${result.item.connectorName ?? 'MeuPluggy'}). ${count} ${
          count === 1 ? 'conta encontrada' : 'contas encontradas'
        }.`,
      });
    } catch (err) {
      await loadData();
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Não foi possível validar a conexão com o Meu Pluggy.',
      });
    } finally {
      setSavingAndTesting(false);
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setFeedback(null);
    try {
      const result = await testPluggyConnection();
      await loadData();
      const count = result.accounts.length;
      setFeedback({
        type: 'success',
        text: `Conexão validada (${result.item.connectorName ?? 'MeuPluggy'}). ${count} ${
          count === 1 ? 'conta encontrada' : 'contas encontradas'
        }.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Falha ao testar conexão com o Meu Pluggy.',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const res = await triggerPluggySync();
      await Promise.all([loadData(), refreshAll({ silent: true })]);
      const warningSuffix = res.warnings.length > 0 ? ` (${res.warnings[0]})` : '';
      const syncedAssets = res.syncedInvestmentAssets ?? 0;
      const importedInvs = res.importedInvestments ?? 0;
      const invParts: string[] = [];
      if (syncedAssets > 0) {
        invParts.push(`${syncedAssets} ${syncedAssets === 1 ? 'ativo' : 'ativos'}`);
      }
      if (importedInvs > 0) {
        invParts.push(`${importedInvs} ${importedInvs === 1 ? 'mov. invest.' : 'movs. invest.'}`);
      }
      const invSuffix = invParts.length > 0 ? ` · ${invParts.join(', ')}` : '';
      setFeedback({
        type: 'success',
        text: `${res.imported} novas${invSuffix} · ${res.skippedDuplicates} duplicadas · ${res.skippedFiltered} filtradas. Revisar: ${res.classifiedBy.fallback}.${warningSuffix}`,
      });
    } catch (err) {
      await loadData();
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao sincronizar contas.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleReclassify = async () => {
    setReclassifying(true);
    setFeedback(null);
    try {
      const res = await reclassifyOthers();
      await refreshAll({ silent: true });
      setFeedback({
        type: 'success',
        text:
          res.totalChecked === 0
            ? 'Não há lançamentos em "Outros" para reclassificar.'
            : `${res.updatedCount} de ${res.totalChecked} lançamentos reclassificados automaticamente.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao reclassificar lançamentos.',
      });
    } finally {
      setReclassifying(false);
    }
  };

  const handleAddRule = async () => {
    if (!rulePattern.trim() || !ruleCategoryName) {
      setFeedback({
        type: 'error',
        text: 'Informe uma palavra-chave e escolha uma categoria.',
      });
      return;
    }
    setSavingRule(true);
    setFeedback(null);
    try {
      await createClassifierRule({
        pattern: rulePattern.trim(),
        type: ruleType,
        categoryName: ruleCategoryName,
      });
      setRulePattern('');
      const nextRules = await fetchClassifierRules();
      setRules(nextRules);
      setFeedback({
        type: 'success',
        text: 'Regra de classificação adicionada.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar regra.',
      });
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (id: string) => {
    setFeedback(null);
    try {
      await deleteClassifierRule(id);
      setRules((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao remover regra.',
      });
    }
  };

  const toggleAccountSelection = (account: PluggyAccountSummary) => {
    setSelectedAccountIds((prev) => {
      if (prev.includes(account.id)) {
        return prev.filter((id) => id !== account.id);
      }
      return [...prev, account.id];
    });
  };

  if (syncMode === 'unsupported-web') {
    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>Bancos (Meu Pluggy)</Text>
          <Landmark size={16} color={colors.textSecondary} strokeWidth={1.75} />
        </View>
        <Text style={styles.cardDescription}>
          No navegador, a sincronização gratuita via Meu Pluggy roda pelo servidor local para
          manter suas chaves privadas no seu computador. No app Android (APK), as credenciais
          ficam salvas direto no celular.
        </Text>
        <View style={styles.hintBox}>
          <Text style={styles.hintText}>
            Execute <Text style={styles.codeText}>npm run serve:local</Text> (ou{' '}
            <Text style={styles.codeText}>npm run sync:nubank</Text>) para ativar aqui.
          </Text>
        </View>
      </View>
    );
  }

  const configured = Boolean(status?.configured);
  const dotColor = status?.lastError
    ? colors.negative
    : configured
      ? colors.positive
      : '#D97706';
  const statusLabel = status?.lastError
    ? 'Erro na última sincronização'
    : configured
      ? !isOnDevice && status?.autoSyncMinutes && status.autoSyncMinutes > 0
        ? `Conectado (auto-sync a cada ${status.autoSyncMinutes} min)`
        : isOnDevice
          ? 'Conectado (toque para sincronizar)'
          : 'Conectado (manual)'
      : 'Preencha suas credenciais abaixo';

  const lastSummary = status?.lastSyncSummary;
  const anyConfigBusy = savingConfig || testingConn || savingAndTesting;

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleGroup}>
          <Text style={styles.cardTitle}>Bancos (Meu Pluggy)</Text>
          <View style={styles.modeBadge}>
            <Text style={styles.modeBadgeText}>
              {isOnDevice ? 'Direto no celular' : 'Servidor local'}
            </Text>
          </View>
        </View>
        <Landmark size={16} color={colors.textSecondary} strokeWidth={1.75} />
      </View>

      <Text style={styles.cardDescription}>
        Conecta Nubank e outros bancos via Open Finance (gratuito p/ uso pessoal) e classifica
        os lançamentos em 4 camadas automáticas.
      </Text>

      <View style={styles.statusRow}>
        <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
        <Text style={styles.statusText}>
          {loadingStatus && !status ? 'Carregando...' : statusLabel}
        </Text>
      </View>

      <View style={styles.infoList}>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Última sincronização</Text>
          <Text style={[styles.infoValue, tabularNumsStyle]}>
            {formatDateTimePt(status?.lastSyncAt ?? null)}
          </Text>
        </View>
        {lastSummary && (
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Última importação</Text>
            <Text style={[styles.infoValue, tabularNumsStyle]}>
              {lastSummary.imported} novas · {lastSummary.skippedDuplicates} dup.
            </Text>
          </View>
        )}
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>IA gratuita (Gemini)</Text>
          <Text style={styles.infoValue}>
            {status?.hasGeminiKey ? 'Ativa (fallback)' : 'Desativada (opcional)'}
          </Text>
        </View>
      </View>

      {status?.lastError && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{status.lastError}</Text>
        </View>
      )}

      <View style={styles.actionsColumn}>
        <Pressable
          disabled={!configured || syncing || Boolean(status?.syncInProgress)}
          onPress={() => void handleSyncNow()}
          style={({ pressed }) => [
            styles.primaryBtn,
            pressed && styles.pressedDark,
            (!configured || syncing || status?.syncInProgress) && styles.disabled,
          ]}
        >
          {syncing || status?.syncInProgress ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <RefreshCw size={15} color="#FFFFFF" strokeWidth={1.9} />
              <Text style={styles.primaryBtnText}>Sincronizar contas agora</Text>
            </>
          )}
        </Pressable>

        <Pressable
          disabled={reclassifying}
          onPress={() => void handleReclassify()}
          style={({ pressed }) => [
            styles.secondaryBtn,
            pressed && styles.pressedMuted,
            reclassifying && styles.disabled,
          ]}
        >
          {reclassifying ? (
            <ActivityIndicator size="small" color={colors.textPrimary} />
          ) : (
            <>
              <Wand2 size={15} color={colors.textPrimary} strokeWidth={1.75} />
              <Text style={styles.secondaryBtnText}>Reclassificar &quot;Outros&quot;</Text>
            </>
          )}
        </Pressable>
      </View>

      {/* Accordion: Credenciais Meu Pluggy */}
      <View style={styles.accordionBlock}>
        <Pressable
          onPress={() => setConfigOpen((v) => !v)}
          style={({ pressed }) => [styles.accordionHeader, pressed && styles.pressedMuted]}
        >
          <View style={styles.accordionTitleRow}>
            <Settings2 size={15} color={colors.textSecondary} strokeWidth={1.75} />
            <Text style={styles.accordionTitle}>Configurar credenciais</Text>
          </View>
          {configOpen ? (
            <ChevronUp size={16} color={colors.textSecondary} />
          ) : (
            <ChevronDown size={16} color={colors.textSecondary} />
          )}
        </Pressable>

        {configOpen && (
          <View style={styles.accordionBody}>
            <View style={styles.guideBox}>
              <Text style={styles.guideStep}>
                1. Conecte o Nubank ou outro banco via Open Finance no Meu Pluggy.
              </Text>
              <Pressable
                onPress={() => void Linking.openURL('https://meu.pluggy.ai')}
                style={styles.guideLinkRow}
              >
                <Text style={styles.guideLink}>Abrir meu.pluggy.ai</Text>
                <ExternalLink size={12} color={colors.textPrimary} />
              </Pressable>

              <Text style={[styles.guideStep, { marginTop: 6 }]}>
                2. No Dashboard, crie uma Application e vincule o conector &quot;MeuPluggy&quot;.
              </Text>
              <Pressable
                onPress={() => void Linking.openURL('https://dashboard.pluggy.ai')}
                style={styles.guideLinkRow}
              >
                <Text style={styles.guideLink}>Abrir dashboard.pluggy.ai</Text>
                <ExternalLink size={12} color={colors.textPrimary} />
              </Pressable>

              <Text style={[styles.guideStep, { marginTop: 6 }]}>
                3. Cole os 3 dados abaixo — ficam salvos{' '}
                {isOnDevice ? 'só neste aparelho.' : 'apenas no servidor local.'}
              </Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                Client ID {status?.clientIdHint ? `(${status.clientIdHint})` : ''}
              </Text>
              <TextInput
                value={clientId}
                onChangeText={setClientId}
                placeholder={status?.hasClientId ? 'Deixe vazio para manter atual' : 'Cole o Client ID'}
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, webNoOutline]}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                Client Secret {status?.clientSecretHint ? `(${status.clientSecretHint})` : ''}
              </Text>
              <View style={styles.secretRow}>
                <TextInput
                  value={clientSecret}
                  onChangeText={setClientSecret}
                  placeholder={
                    status?.hasClientSecret ? 'Deixe vazio para manter atual' : 'Cole o Client Secret'
                  }
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showClientSecret}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.secretInput, webNoOutline]}
                />
                <Pressable
                  accessibilityLabel={showClientSecret ? 'Ocultar Client Secret' : 'Mostrar Client Secret'}
                  onPress={() => setShowClientSecret((v) => !v)}
                  hitSlop={6}
                  style={styles.eyeBtn}
                >
                  {showClientSecret ? (
                    <EyeOff size={16} color={colors.textSecondary} />
                  ) : (
                    <Eye size={16} color={colors.textSecondary} />
                  )}
                </Pressable>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                Item ID(s) {status?.itemIdHint ? `(${status.itemIdHint})` : ''}
              </Text>
              <TextInput
                value={itemId}
                onChangeText={setItemId}
                placeholder={
                  status?.hasItemId
                    ? 'Vazio mantém atual · separe vários por vírgula'
                    : 'Cole um ou mais Item IDs separados por vírgula'
                }
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, webNoOutline]}
              />
            </View>

            <View style={styles.rowTwo}>
              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.fieldLabel}>Dias histórico</Text>
                <TextInput
                  value={syncDays}
                  onChangeText={setSyncDays}
                  keyboardType="number-pad"
                  placeholder="90"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, tabularNumsStyle, webNoOutline]}
                />
              </View>
              {!isOnDevice && (
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>Auto-sync (min)</Text>
                  <TextInput
                    value={autoSyncMinutes}
                    onChangeText={setAutoSyncMinutes}
                    keyboardType="number-pad"
                    placeholder="360"
                    placeholderTextColor={colors.textMuted}
                    style={[styles.input, tabularNumsStyle, webNoOutline]}
                  />
                </View>
              )}
            </View>

            {isOnDevice && (
              <Text style={styles.helperNote}>
                No celular, toque em &quot;Sincronizar contas agora&quot; sempre que quiser puxar
                novos lançamentos.
              </Text>
            )}

            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Ignorar pagamento de fatura</Text>
              <Switch
                value={ignoreBillPayments}
                onValueChange={setIgnoreBillPayments}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Ignorar transferências entre minhas contas / RDB</Text>
              <Switch
                value={ignoreInternalTransfers}
                onValueChange={setIgnoreInternalTransfers}
                trackColor={{ false: colors.borderStrong, true: colors.primary }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>
                Gemini API Key (opcional){' '}
                {status?.geminiKeyHint ? `(${status.geminiKeyHint})` : ''}
              </Text>
              <View style={styles.secretRow}>
                <TextInput
                  value={geminiApiKey}
                  onChangeText={setGeminiApiKey}
                  placeholder={
                    status?.hasGeminiKey
                      ? 'Deixe vazio para manter atual'
                      : 'Chave gratuita do Google AI Studio'
                  }
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showGeminiKey}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.secretInput, webNoOutline]}
                />
                <Pressable
                  accessibilityLabel={showGeminiKey ? 'Ocultar Gemini API Key' : 'Mostrar Gemini API Key'}
                  onPress={() => setShowGeminiKey((v) => !v)}
                  hitSlop={6}
                  style={styles.eyeBtn}
                >
                  {showGeminiKey ? (
                    <EyeOff size={16} color={colors.textSecondary} />
                  ) : (
                    <Eye size={16} color={colors.textSecondary} />
                  )}
                </Pressable>
              </View>
            </View>

            {status?.accounts && status.accounts.length > 0 && (
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  Contas sincronizadas (vazio = todas)
                </Text>
                <View style={styles.accountsList}>
                  {status.accounts.map((acc) => {
                    const active = selectedAccountIds.includes(acc.id);
                    return (
                      <Pressable
                        key={acc.id}
                        onPress={() => toggleAccountSelection(acc)}
                        style={[styles.accountChip, active && styles.accountChipActive]}
                      >
                        <View style={[styles.checkbox, active && styles.checkboxActive]}>
                          {active && <Check size={11} color="#FFFFFF" strokeWidth={2.5} />}
                        </View>
                        <Text
                          style={[
                            styles.accountChipText,
                            active && styles.accountChipTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {acc.name} ({acc.type === 'CREDIT' ? 'Cartão' : 'Conta'})
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            <View style={styles.actionsColumn}>
              <Pressable
                disabled={anyConfigBusy}
                onPress={() => void handleSaveAndTest()}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && styles.pressedDark,
                  anyConfigBusy && styles.disabled,
                ]}
              >
                {savingAndTesting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Salvar e testar conexão</Text>
                )}
              </Pressable>

              <View style={styles.rowTwo}>
                <Pressable
                  disabled={anyConfigBusy}
                  onPress={() => void handleSaveConfig()}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    { flex: 1 },
                    pressed && styles.pressedMuted,
                    anyConfigBusy && styles.disabled,
                  ]}
                >
                  {savingConfig ? (
                    <ActivityIndicator size="small" color={colors.textPrimary} />
                  ) : (
                    <Text style={styles.secondaryBtnText}>Só salvar</Text>
                  )}
                </Pressable>

                <Pressable
                  disabled={!configured || anyConfigBusy}
                  onPress={() => void handleTestConnection()}
                  style={({ pressed }) => [
                    styles.secondaryBtn,
                    { flex: 1 },
                    pressed && styles.pressedMuted,
                    (!configured || anyConfigBusy) && styles.disabled,
                  ]}
                >
                  {testingConn ? (
                    <ActivityIndicator size="small" color={colors.textPrimary} />
                  ) : (
                    <Text style={styles.secondaryBtnText}>Testar conexão</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </View>

      {/* Accordion: Regras de classificação automática */}
      <View style={styles.accordionBlock}>
        <Pressable
          onPress={() => setRulesOpen((v) => !v)}
          style={({ pressed }) => [styles.accordionHeader, pressed && styles.pressedMuted]}
        >
          <View style={styles.accordionTitleRow}>
            <SlidersHorizontal size={15} color={colors.textSecondary} strokeWidth={1.75} />
            <Text style={styles.accordionTitle}>
              Regras de classificação ({rules.length})
            </Text>
          </View>
          {rulesOpen ? (
            <ChevronUp size={16} color={colors.textSecondary} />
          ) : (
            <ChevronDown size={16} color={colors.textSecondary} />
          )}
        </Pressable>

        {rulesOpen && (
          <View style={styles.accordionBody}>
            <Text style={styles.cardDescription}>
              Ao editar a categoria de qualquer lançamento no Extrato, uma regra é aprendida
              automaticamente aqui.
            </Text>

            <View style={styles.segmented}>
              <Pressable
                onPress={() => setRuleType('expense')}
                style={[styles.segItem, ruleType === 'expense' && styles.segItemActive]}
              >
                <Text
                  style={[styles.segLabel, ruleType === 'expense' && styles.segLabelActive]}
                >
                  Despesa
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setRuleType('income')}
                style={[styles.segItem, ruleType === 'income' && styles.segItemActive]}
              >
                <Text
                  style={[styles.segLabel, ruleType === 'income' && styles.segLabelActive]}
                >
                  Receita
                </Text>
              </Pressable>
            </View>

            <TextInput
              value={rulePattern}
              onChangeText={setRulePattern}
              placeholder="Palavra-chave (ex: ifood, smart fit, natalia)"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              style={[styles.input, webNoOutline]}
            />

            <View style={styles.chipsWrap}>
              {activeCategoriesForRule.map((cat) => {
                const selected = cat.name === ruleCategoryName;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => setRuleCategoryName(cat.name)}
                    style={[styles.catChip, selected && styles.catChipActive]}
                  >
                    <Text
                      style={[styles.catChipText, selected && styles.catChipTextActive]}
                    >
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              disabled={savingRule}
              onPress={() => void handleAddRule()}
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed && styles.pressedMuted,
                savingRule && styles.disabled,
              ]}
            >
              {savingRule ? (
                <ActivityIndicator size="small" color={colors.textPrimary} />
              ) : (
                <>
                  <Plus size={14} color={colors.textPrimary} strokeWidth={2} />
                  <Text style={styles.secondaryBtnText}>Adicionar regra</Text>
                </>
              )}
            </Pressable>

            {rules.length === 0 ? (
              <Text style={styles.emptyRulesText}>
                Nenhuma regra personalizada ainda. O dicionário brasileiro padrão já está ativo.
              </Text>
            ) : (
              <View style={styles.rulesList}>
                {rules.map((rule, idx) => (
                  <View
                    key={rule.id}
                    style={[styles.ruleRow, idx > 0 && styles.ruleRowBorder]}
                  >
                    <View style={styles.ruleBody}>
                      <Text style={styles.rulePattern} numberOfLines={1}>
                        {rule.pattern}
                      </Text>
                      <View style={styles.ruleMetaRow}>
                        <Text style={styles.ruleCatText}>
                          → {rule.categoryName} ({rule.type === 'income' ? 'Receita' : 'Despesa'})
                        </Text>
                        <View style={styles.ruleBadge}>
                          <Text style={styles.ruleBadgeText}>
                            {sourceBadgeLabel(rule.source)}
                          </Text>
                        </View>
                      </View>
                    </View>
                    <Pressable
                      accessibilityLabel={`Remover regra ${rule.pattern}`}
                      hitSlop={6}
                      onPress={() => void handleDeleteRule(rule.id)}
                      style={({ pressed }) => [styles.iconBtn, pressed && styles.pressedMuted]}
                    >
                      <Trash2 size={14} color={colors.textSecondary} strokeWidth={1.75} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </View>

      {feedback && (
        <View
          style={[
            styles.feedbackBox,
            feedback.type === 'success' ? styles.feedbackSuccess : styles.errorBox,
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              feedback.type === 'success'
                ? { color: colors.positive }
                : { color: colors.negative },
            ]}
          >
            {feedback.text}
          </Text>
        </View>
      )}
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
  cardTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    flex: 1,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  modeBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  cardDescription: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  helperNote: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.textMuted,
  },
  hintBox: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: 10,
  },
  hintText: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  codeText: {
    fontWeight: '600',
    color: colors.textPrimary,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    flexShrink: 1,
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
  actionsColumn: {
    gap: 8,
  },
  primaryBtn: {
    height: 42,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  secondaryBtn: {
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  accordionBlock: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  accordionHeader: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceSubtle,
  },
  accordionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  accordionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  accordionBody: {
    padding: 12,
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  guideBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 3,
  },
  guideStep: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  },
  guideLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  guideLink: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
    textDecorationLine: 'underline',
  },
  fieldGroup: {
    gap: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  input: {
    height: 38,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: 10,
    fontSize: 13,
    color: colors.textPrimary,
    backgroundColor: colors.surface,
  },
  secretRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    paddingRight: 4,
  },
  secretInput: {
    flex: 1,
    height: 38,
    paddingHorizontal: 10,
    fontSize: 13,
    color: colors.textPrimary,
  },
  eyeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTwo: {
    flexDirection: 'row',
    gap: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 2,
  },
  switchLabel: {
    fontSize: 12,
    color: colors.textPrimary,
    flex: 1,
  },
  accountsList: {
    gap: 6,
  },
  accountChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  accountChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceSubtle,
  },
  checkbox: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  accountChipText: {
    fontSize: 12,
    color: colors.textSecondary,
    flex: 1,
  },
  accountChipTextActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 3,
    gap: 3,
  },
  segItem: {
    flex: 1,
    height: 32,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segItemActive: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  segLabelActive: {
    color: colors.textPrimary,
    fontWeight: '600',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  catChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  catChipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  catChipText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  catChipTextActive: {
    color: '#FFFFFF',
  },
  emptyRulesText: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
  },
  rulesList: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  ruleRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  ruleBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rulePattern: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  ruleMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  ruleCatText: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  ruleBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceMuted,
  },
  ruleBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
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
    lineHeight: 17,
  },
  errorBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.negativeBorder,
    backgroundColor: colors.negativeBg,
    padding: 10,
  },
  errorText: {
    fontSize: 12,
    color: colors.negative,
    lineHeight: 17,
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
