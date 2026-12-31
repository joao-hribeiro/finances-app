import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from '../server/env.mjs';
import { syncPluggyNow } from '../server/pluggy-sync.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

loadDotEnv(ROOT_DIR);

const DATA_DIR = process.env.FINANCEIRO_DATA_DIR
  ? path.resolve(process.env.FINANCEIRO_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'financeiro.json');

function loadDb() {
  if (!fs.existsSync(DATA_FILE)) {
    throw new Error(
      `Banco local não encontrado em ${DATA_FILE}. Execute "npm run serve:local" pelo menos uma vez antes.`
    );
  }
  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  return {
    categories: Array.isArray(parsed.categories) ? parsed.categories : [],
    transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    fixedExpenses: Array.isArray(parsed.fixedExpenses) ? parsed.fixedExpenses : [],
    fixedExpensePayments: Array.isArray(parsed.fixedExpensePayments)
      ? parsed.fixedExpensePayments
      : [],
  };
}

function saveDb(nextDb) {
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(nextDb, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
}

async function main() {
  const db = loadDb();
  console.log('Sincronizando transações do Nubank via Meu Pluggy...');

  const daysArg = process.argv.find((a) => a.startsWith('--days='));
  const daysOverride = daysArg ? Number(daysArg.split('=')[1]) : undefined;

  const result = await syncPluggyNow({
    db,
    dataDir: DATA_DIR,
    daysOverride,
  });

  if (result.imported > 0 || (result.backfilledInstitutions || 0) > 0) {
    saveDb(db);
  }

  console.log('');
  console.log('Resumo da sincronização (Meu Pluggy):');
  console.log(`  Período:              ${result.from} até ${result.to}`);
  console.log(`  Contas processadas:   ${result.accountsProcessed}`);
  console.log(`  Transações buscadas:  ${result.fetched}`);
  console.log(`  Novas importadas:     ${result.imported}`);
  console.log(`  Duplicadas ignoradas: ${result.skippedDuplicates}`);
  if ((result.backfilledInstitutions || 0) > 0) {
    console.log(`  Instituições preench.: ${result.backfilledInstitutions}`);
  }
  console.log(`  Filtradas (fatura/RDB): ${result.skippedFiltered}`);
  if (result.skippedInvalid > 0) {
    console.log(`  Inválidas ignoradas:  ${result.skippedInvalid}`);
  }
  console.log('  Classificação:');
  console.log(`    - Regras locais:    ${result.classifiedBy.rule}`);
  console.log(`    - Histórico:        ${result.classifiedBy.history}`);
  console.log(`    - Pluggy nativo:    ${result.classifiedBy.pluggy}`);
  console.log(`    - IA (Gemini):      ${result.classifiedBy.ai}`);
  console.log(`    - Revisar (Outros): ${result.classifiedBy.fallback}`);
  if (result.warnings.length > 0) {
    console.log('');
    console.log('Avisos:');
    for (const warning of result.warnings) {
      console.log(`  ! ${warning}`);
    }
  }
  console.log('');
}

main().catch((err) => {
  console.error('Erro na sincronização:', err instanceof Error ? err.message : err);
  process.exit(1);
});
