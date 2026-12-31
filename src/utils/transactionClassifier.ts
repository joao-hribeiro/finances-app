import type {
  Category,
  ClassificationSource,
  Transaction,
  TransactionType,
} from '@/types/finance';
import type { ClassifierRule } from '@/types/pluggy';

export interface PluggyRawTransaction {
  id?: string | number;
  date?: string;
  description?: string;
  descriptionRaw?: string;
  amount?: number;
  type?: string;
  status?: string;
  category?: string;
  merchant?: {
    name?: string;
    businessName?: string;
  } | null;
  paymentData?: {
    payer?: {
      name?: string;
      documentNumber?: { value?: string; type?: string } | null;
    };
    receiver?: {
      name?: string;
      documentNumber?: { value?: string; type?: string } | null;
    };
    payerName?: string;
  } | null;
  creditCardMetadata?: {
    installmentNumber?: number;
    totalInstallments?: number;
    purchaseDate?: string;
    payeeMCC?: number | string | null;
  } | null;
}

export interface ClassifierItem {
  key: string;
  title: string;
  rawDescription?: string;
  merchantName?: string;
  payerName?: string;
  pluggyCategory?: string;
  mcc?: number | string | null;
  type: TransactionType;
  amount: number;
}

export interface ClassificationDecision {
  categoryId: string;
  categoryName: string;
  source: ClassificationSource;
  confidence: number;
}

export interface LearnedAiRuleCandidate {
  pattern: string;
  matchType: 'contains';
  type: TransactionType;
  categoryName: string;
  source: 'ai';
}

export interface ClassifyBatchOutput {
  results: Map<string, ClassificationDecision>;
  warnings: string[];
  learnedAiRules: LearnedAiRuleCandidate[];
}

const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_BATCH_SIZE = 20;
const GEMINI_TIMEOUT_MS = 25000;

export const GENERIC_STOPLIST = new Set([
  'pix',
  'compra',
  'outros',
  'outro',
  'transferencia',
  'pagamento',
  'debito',
  'credito',
  'gasto',
  'lancamento',
  'nubank',
  'estorno',
  'fatura',
  'despesa',
  'receita',
  'saque',
  'deposito',
  'ted',
  'doc',
]);

const SHORT_ACRONYMS = new Set([
  'pix',
  'bk',
  'ru',
  'ubr',
  'cdb',
  'rdb',
  'iof',
  'iptu',
  'ipva',
  'uci',
  'psn',
  'hbo',
  'tim',
  'ai',
  'mc',
  'kfc',
  's/a',
  'ltda',
  'me',
  'mei',
]);

const PAYMENT_PREFIX_PATTERNS = [
  /^transferencia enviada pelo pix\s*[-–—:|]*\s*/i,
  /^transferencia recebida pelo pix\s*[-–—:|]*\s*/i,
  /^reembolso recebido pelo pix\s*[-–—:|]*\s*/i,
  /^transferencia enviada\s*[-–—:|]+\s*/i,
  /^transferencia recebida\s*[-–—:|]+\s*/i,
  /^pix enviado\s*[-–—:|]*\s*/i,
  /^pix recebido\s*[-–—:|]*\s*/i,
  /^compra no debito\s*[-–—:|]*\s*/i,
  /^compra no credito\s*[-–—:|]*\s*/i,
  /^compra com cartao\s*[-–—:|]*\s*/i,
  /^via nupay\s*[-–—:|]+\s*/i,
  /^pagamento de boleto\s*[-–—:|]*\s*/i,
  /^pagamento efetuado\s*[-–—:|]*\s*/i,
  /^pag\*\s*/i,
  /^mp\*\s*/i,
  /^mercpago\*\s*/i,
  /^mercadopago\*\s*/i,
  /^picpay\*\s*/i,
  /^ifd\*\s*/i,
  /^dl\*\s*/i,
  /^ebw\*\s*/i,
  /^pg\*\s*/i,
  /^pay\*\s*/i,
  /^stone\*\s*/i,
  /^cielo\*\s*/i,
  /^sumup\*\s*/i,
  /^ton\*\s*/i,
  /^zp\*\s*/i,
];

function stripAccents(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normalizeText(text?: string | null): string {
  if (!text) return '';
  let result = stripAccents(String(text)).toLowerCase().trim();

  for (let pass = 0; pass < 3; pass += 1) {
    const before = result;
    for (const pattern of PAYMENT_PREFIX_PATTERNS) {
      result = result.replace(pattern, '');
    }
    if (result === before) break;
  }

  result = result
    .replace(/[*_|\\/;,()[\]{}"'`]+/g, ' ')
    .replace(/[-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return result;
}

function toReadableTitle(text: string): string {
  const letters = text.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  const isAllUpper = letters.length >= 4 && letters === letters.toUpperCase();
  if (!isAllUpper) return text;

  const lowerWords = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'na', 'no', 'com', 'para']);
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((word, index) => {
      if (SHORT_ACRONYMS.has(word)) return word.toUpperCase();
      if (index > 0 && lowerWords.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function cleanTransactionTitle(rawTx: PluggyRawTransaction): string {
  const candidates = [
    rawTx?.merchant?.name,
    rawTx?.merchant?.businessName,
    rawTx?.description,
    rawTx?.descriptionRaw,
  ];

  let chosen = '';
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      chosen = candidate.trim();
      break;
    }
  }
  if (!chosen) return 'Lançamento';

  let cleaned = chosen;
  for (let pass = 0; pass < 3; pass += 1) {
    const before = cleaned;
    const stripped = stripAccents(cleaned);
    for (const pattern of PAYMENT_PREFIX_PATTERNS) {
      const m = stripped.match(pattern);
      if (m && m.index === 0) {
        cleaned = cleaned.slice(m[0].length).trim();
        break;
      }
    }
    if (cleaned === before) break;
  }

  cleaned = cleaned
    .replace(/[*|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–—:|\s]+|[-–—:|\s]+$/g, '')
    .replace(/^\d{2}\.\d{3}\.\d{3}\s+/, '')
    .trim();

  if (!cleaned) {
    cleaned = chosen.replace(/\s+/g, ' ').trim();
  }

  cleaned = toReadableTitle(cleaned);
  if (cleaned && /^[a-zà-ÿ]/.test(cleaned)) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }
  if (cleaned.length > 80) {
    cleaned = `${cleaned.slice(0, 77).trimEnd()}...`;
  }
  return cleaned;
}

export function extractLearnedPattern(title: string): string | null {
  const normalizedTitle = normalizeText(title);
  if (!normalizedTitle || normalizedTitle.length < 3) return null;
  if (GENERIC_STOPLIST.has(normalizedTitle)) return null;
  if (/^\d+$/.test(normalizedTitle.replace(/\s+/g, ''))) return null;

  const pattern =
    normalizedTitle.length > 48
      ? normalizedTitle.split(/\s+/).slice(0, 4).join(' ')
      : normalizedTitle;

  if (pattern.length < 3 || GENERIC_STOPLIST.has(pattern)) return null;
  return pattern;
}

const BUILTIN_EXPENSE_RULES: {
  category: string;
  keywords: string[];
  regex?: RegExp[];
}[] = [
  {
    category: 'Transporte',
    keywords: [
      'uber',
      '99app',
      '99pop',
      '.99',
      '99 tecnologia',
      '99pay corrida',
      'cabify',
      'indrive',
      'buser',
      'clickbus',
      'metro',
      'onibus',
      'bilhete unico',
      'passagem',
      'carona',
      'posto ',
      'ipiranga',
      'shell',
      'petrobras',
      'ale combustiveis',
      'combustivel',
      'gasolina',
      'etanol',
      'estacionamento',
      'estapar',
      'sem parar',
      'veloe',
      'conectcar',
      'pedagio',
      'latam',
      'gol linhas',
      'azul linhas',
    ],
    regex: [/(^|\s)99(\s|$|\*)/],
  },
  {
    category: 'Alimentação',
    keywords: [
      'ifood',
      'rappi',
      'aiqfome',
      'ze glamer',
      'mercado',
      'supermercado',
      'hipermercado',
      'atacadao',
      'assai',
      'carrefour',
      'pao de acucar',
      'extra hiper',
      'hortifruti',
      'sacolao',
      'acougue',
      'padaria',
      'panificadora',
      'confeitaria',
      'cantina',
      'restaurante',
      'lanchonete',
      'churrascaria',
      'hamburguer',
      'burger king',
      'mcdonald',
      'subway',
      'outback',
      'madero',
      'spoleto',
      'habib',
      'kfc',
      'popeyes',
      'pizza',
      'pizzaria',
      'dominos',
      'pastel',
      'pastelaria',
      'acai',
      'sorvete',
      'sorveteria',
      'gelato',
      'cafeteria',
      'starbucks',
      'cacau show',
      'kopenhagen',
      'brownie',
      'salgado',
      'empada',
      'cookie',
      'almoco',
      'janta',
      'jantar',
      'lanche',
      'marmita',
      'digao',
      'chup chup',
      'alfajor',
      'casquinha',
      'cafe',
      'bolo',
      'doce',
      'chocolate',
      'coca',
      'monster',
      'americanas',
    ],
    regex: [/(^|\s)(bk|mc|ru)(\s|$)/],
  },
  {
    category: 'Saúde',
    keywords: [
      'farmacia',
      'drogaria',
      'droga raia',
      'drogasil',
      'pague menos',
      'drogarias pacheco',
      'pacheco',
      'panvel',
      'ultrafarma',
      'drogaria araujo',
      'araujo',
      'sao joao farmacia',
      'academia',
      'smart fit',
      'smartfit',
      'bluefit',
      'bio ritmo',
      'wellhub',
      'gympass',
      'totalpass',
      'clinica',
      'hospital',
      'laboratorio',
      'fleury',
      'dasa',
      'lavoisier',
      'hermes pardini',
      'dentista',
      'odonto',
      'medico',
      'consulta medica',
      'psicologo',
      'terapia',
      'fisioterapia',
      'unimed',
      'amil',
      'bradesco saude',
      'sulamerica saude',
      'pomada',
      'remedio',
      'otica',
    ],
  },
  {
    category: 'Assinaturas',
    keywords: [
      'spotify',
      'netflix',
      'disney',
      'prime video',
      'amazon prime',
      'max.com',
      'hbo',
      'globoplay',
      'paramount',
      'crunchyroll',
      'youtube premium',
      'youtube music',
      'apple.com/bill',
      'apple.com',
      'icloud',
      'google one',
      'google ai',
      'google storage',
      'openai',
      'chatgpt',
      'claude',
      'anthropic',
      'cursor',
      'github',
      'vercel',
      'supabase',
      'notion',
      'figma',
      'canva',
      'adobe',
      'microsoft 365',
      'xbox game pass',
      'vivo',
      'claro',
      'tim ',
      'oi fibra',
      'internet',
      'fibra',
      'telefone',
      'celular',
      'recarga',
      'meli+',
      'meli mais',
      'assinatura',
    ],
    regex: [/(^|\s)tim(\s|$)/],
  },
  {
    category: 'Moradia',
    keywords: [
      'aluguel',
      'condominio',
      'quintoandar',
      'quinto andar',
      'energia',
      'conta de luz',
      'cemig',
      'enel',
      'light ',
      'cpfl',
      'copel',
      'celesc',
      'energisa',
      'equatorial',
      'sabesp',
      'copasa',
      'sanepar',
      'embasa',
      'cagece',
      'comgas',
      'naturgy',
      'conta de agua',
      'conta de gas',
      'iptu',
      'leroy merlin',
      'telhanorte',
      'cassol',
      'material de construcao',
      'eletrodomestico',
    ],
  },
  {
    category: 'Lazer',
    keywords: [
      'cinema',
      'cinemark',
      'kinoplex',
      'cinepolis',
      'uci ',
      'ingresso',
      'sympla',
      'eventim',
      'ticketmaster',
      'steam',
      'playstation',
      'psn',
      'xbox',
      'nintendo',
      'epic games',
      'riot games',
      'valorant',
      'cerveja',
      'chopp',
      'ze delivery',
      'bebida',
      'adega',
      'alcooteia',
      'uai beach',
      'corvus',
      'balada',
      'show ',
      'teatro',
      'museu',
      'parque',
      'airbnb',
      'booking',
      'hotel',
      'pousada',
      'hostel',
      'decolar',
    ],
    regex: [/(^|\s)(bar|pub|club)(\s|$)/],
  },
  {
    category: 'Educação',
    keywords: [
      'livro',
      'livraria',
      'kindle',
      'saraiva',
      'cultura livraria',
      'udemy',
      'alura',
      'coursera',
      'hotmart',
      'kiwify',
      'rocketseat',
      'origamid',
      'duolingo',
      'curso',
      'faculdade',
      'universidade',
      'mensalidade escolar',
      'escola',
      'papelaria',
      'kalunga',
      'xerox',
      'grafica',
      'apostila',
      'copiadora',
    ],
  },
  {
    category: 'Compras',
    keywords: [
      'shopee',
      'shein',
      'amazon marketplace',
      'amazon.com',
      'mercadolivre',
      'mercado livre',
      'magalu',
      'magazine luiza',
      'casas bahia',
      'ponto frio',
      'kabum',
      'pichau',
      'terabyte',
      'aliexpress',
      'temu',
      'renner',
      'riachuelo',
      'cea',
      'c&a',
      'zara',
      'hering',
      'centauro',
      'netshoes',
      'decathlon',
      'nike',
      'adidas',
      'sephora',
      'boticario',
      'natura',
      'lojas brasil',
      'camisa',
      'vestuario',
      'daiso',
      'miniso',
      'leroy',
    ],
    regex: [/(^|\s)amazon(\s|$)/],
  },
];

const BUILTIN_INCOME_RULES: { category: string; keywords: string[] }[] = [
  {
    category: 'Rendimentos',
    keywords: [
      'rendimento',
      'resgate',
      'juros',
      'dividendo',
      'jcp',
      'cashback',
      'cdb',
      'tesouro direto',
      'provento',
      'fii ',
      'remuneracao conta',
    ],
  },
  {
    category: 'Salário',
    keywords: ['salario', 'folha', 'holerite', 'pagamento salarial', 'pro labore', 'remuneracao'],
  },
  {
    category: 'Freelance',
    keywords: ['freelance', 'freela', 'consultoria', 'honorario', 'prestacao de servico'],
  },
];

const PLUGGY_CATEGORY_MAP: Record<TransactionType, { terms: string[]; category: string }[]> = {
  expense: [
    { terms: ['food', 'eating out', 'restaurant', 'groceries', 'supermarket', 'delivery', 'alimentacao', 'restaurante', 'supermercado', 'lanches', 'padaria', 'refeicao'], category: 'Alimentação' },
    { terms: ['transport', 'taxi', 'ride-hailing', 'ride hailing', 'public transportation', 'gas station', 'fuel', 'parking', 'tolls', 'transporte', 'combustivel', 'estacionamento', 'pedagio', 'mobilidade', 'automotive', 'automovel'], category: 'Transporte' },
    { terms: ['healthcare', 'health', 'pharmacy', 'drugstore', 'medical', 'dentist', 'hospital', 'fitness', 'gym', 'saude', 'farmacia', 'medico', 'clinica', 'academia', 'bem-estar', 'bem estar'], category: 'Saúde' },
    { terms: ['subscription', 'digital services', 'streaming', 'telecommunications', 'telecom', 'internet', 'mobile', 'phone', 'assinatura', 'servicos digitais', 'telecomunicacoes', 'celular'], category: 'Assinaturas' },
    { terms: ['housing', 'rent', 'utilities', 'electricity', 'water', 'gas', 'home', 'moradia', 'aluguel', 'contas', 'agua', 'energia', 'condominio', 'servicos publicos'], category: 'Moradia' },
    { terms: ['entertainment', 'leisure', 'travel', 'hotel', 'lodging', 'cinema', 'tickets', 'video games', 'gaming', 'bars', 'lazer', 'entretenimento', 'viagem', 'hospedagem', 'jogos', 'bares'], category: 'Lazer' },
    { terms: ['education', 'courses', 'books', 'school', 'university', 'tuition', 'educacao', 'cursos', 'livros', 'faculdade', 'papelaria'], category: 'Educação' },
    { terms: ['shopping', 'clothing', 'apparel', 'electronics', 'accessories', 'online shopping', 'department store', 'compras', 'vestuario', 'roupas', 'eletronicos', 'calcados'], category: 'Compras' },
  ],
  income: [
    { terms: ['salary', 'payroll', 'wages', 'salario', 'folha'], category: 'Salário' },
    { terms: ['investment', 'interest', 'dividend', 'yield', 'proceeds', 'investimento', 'rendimento', 'juros', 'dividendo'], category: 'Rendimentos' },
    { terms: ['freelance', 'consulting', 'services'], category: 'Freelance' },
  ],
};

function buildCategoryResolver(categories: Category[]) {
  const byType: Record<TransactionType, Category[]> = { expense: [], income: [] };
  for (const cat of categories || []) {
    if (!cat || cat.is_archived) continue;
    const t: TransactionType = cat.type === 'income' ? 'income' : 'expense';
    byType[t].push(cat);
  }

  const lookupByNormName: Record<TransactionType, Map<string, Category>> = {
    expense: new Map(),
    income: new Map(),
  };

  for (const t of ['expense', 'income'] as const) {
    for (const cat of byType[t]) {
      lookupByNormName[t].set(normalizeText(cat.name), cat);
    }
  }

  return {
    resolveByName(type: TransactionType, name?: string | null): Category | null {
      const norm = normalizeText(name);
      if (!norm) return null;
      return lookupByNormName[type].get(norm) ?? null;
    },
    getFallback(type: TransactionType): Category | null {
      return lookupByNormName[type].get('outros') ?? byType[type][0] ?? categories[0] ?? null;
    },
    listNames(type: TransactionType): string[] {
      return byType[type].map((c) => c.name);
    },
    listActive(type: TransactionType): Category[] {
      return byType[type];
    },
  };
}

function buildHistoryMap(existingTransactions: Transaction[], categories: Category[]) {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const counts = new Map<string, Map<string, number>>();

  for (const tx of existingTransactions) {
    if (!tx?.title || !tx?.category_id) continue;
    const cat = catById.get(tx.category_id);
    if (!cat || cat.is_archived) continue;
    if (normalizeText(cat.name) === 'outros') continue;

    const normTitle = normalizeText(tx.title);
    if (!normTitle || normTitle.length < 3 || GENERIC_STOPLIST.has(normTitle)) continue;

    const key = `${tx.type}:${normTitle}`;
    let freq = counts.get(key);
    if (!freq) {
      freq = new Map();
      counts.set(key, freq);
    }
    freq.set(tx.category_id, (freq.get(tx.category_id) ?? 0) + 1);
  }

  const resolved = new Map<string, { categoryId: string; categoryName: string }>();
  for (const [key, freq] of counts.entries()) {
    let total = 0;
    let bestCatId: string | null = null;
    let bestCount = 0;
    for (const [catId, count] of freq.entries()) {
      total += count;
      if (count > bestCount) {
        bestCount = count;
        bestCatId = catId;
      }
    }
    if (bestCatId && total > 0 && bestCount / total >= 0.6) {
      const cat = catById.get(bestCatId);
      if (cat) {
        resolved.set(key, { categoryId: cat.id, categoryName: cat.name });
      }
    }
  }

  return resolved;
}

function matchesCustomRule(rule: ClassifierRule, textPool: string[]): boolean {
  const pattern = rule.pattern;
  if (!pattern) return false;

  if (rule.matchType === 'exact') {
    const normPattern = normalizeText(pattern);
    return textPool.some((txt) => txt === normPattern);
  }

  if (rule.matchType === 'regex') {
    try {
      const rx = new RegExp(pattern, 'i');
      return textPool.some((txt) => rx.test(txt));
    } catch {
      return false;
    }
  }

  const normPattern = normalizeText(pattern);
  if (!normPattern) return false;
  return textPool.some((txt) => txt.includes(normPattern));
}

function matchBuiltinRules(
  item: ClassifierItem,
  resolver: ReturnType<typeof buildCategoryResolver>
): { category: Category; confidence: number } | null {
  const combinedText = normalizeText(
    [item.title, item.merchantName, item.payerName, item.rawDescription].filter(Boolean).join(' ')
  );
  if (!combinedText) return null;

  if (item.type === 'income') {
    const activeIncomeCats = resolver
      .listActive('income')
      .filter((c) => {
        const norm = normalizeText(c.name);
        return norm.length >= 3 && !GENERIC_STOPLIST.has(norm);
      })
      .sort((a, b) => b.name.length - a.name.length);

    for (const cat of activeIncomeCats) {
      const normCatName = normalizeText(cat.name);
      if (combinedText.includes(normCatName)) {
        return { category: cat, confidence: 0.9 };
      }
      const tokens = normCatName
        .split(/\s+/)
        .filter((t) => t.length >= 4 && !['tia', 'tio', 'mes', 'anterior', 'banco', 'pix', 'renda'].includes(t));
      if (tokens.length > 0 && tokens.every((tk) => combinedText.includes(tk))) {
        return { category: cat, confidence: 0.87 };
      }
    }

    for (const group of BUILTIN_INCOME_RULES) {
      if (group.keywords.some((kw) => combinedText.includes(kw))) {
        const cat = resolver.resolveByName('income', group.category);
        if (cat) return { category: cat, confidence: 0.85 };
      }
    }
    return null;
  }

  for (const group of BUILTIN_EXPENSE_RULES) {
    const keywordHit = group.keywords.some((kw) => combinedText.includes(kw));
    const regexHit = Array.isArray(group.regex) && group.regex.some((rx) => rx.test(combinedText));
    if (keywordHit || regexHit) {
      const cat = resolver.resolveByName('expense', group.category);
      if (cat) return { category: cat, confidence: 0.85 };
    }
  }

  return null;
}

function matchPluggyCategory(
  item: ClassifierItem,
  resolver: ReturnType<typeof buildCategoryResolver>
): { category: Category; confidence: number } | null {
  const pluggyCatNorm = normalizeText(item.pluggyCategory);
  if (!pluggyCatNorm) return null;

  const direct = resolver.resolveByName(item.type, pluggyCatNorm);
  if (direct && normalizeText(direct.name) !== 'outros') {
    return { category: direct, confidence: 0.8 };
  }

  for (const entry of PLUGGY_CATEGORY_MAP[item.type]) {
    if (entry.terms.some((term) => pluggyCatNorm.includes(term))) {
      const cat = resolver.resolveByName(item.type, entry.category);
      if (cat) return { category: cat, confidence: 0.78 };
    }
  }

  return null;
}

async function classifyWithGemini(params: {
  items: ClassifierItem[];
  resolver: ReturnType<typeof buildCategoryResolver>;
  apiKey: string;
  model?: string;
}): Promise<{ predictions: Map<string, Category>; warnings: string[] }> {
  const resolvedModel = (params.model || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const predictions = new Map<string, Category>();
  const warnings: string[] = [];

  const expenseCategories = params.resolver.listNames('expense');
  const incomeCategories = params.resolver.listNames('income');

  for (let i = 0; i < params.items.length; i += GEMINI_BATCH_SIZE) {
    const chunk = params.items.slice(i, i + GEMINI_BATCH_SIZE);
    const sanitizedItems = chunk.map((it) => ({
      id: it.key,
      title: it.title,
      type: it.type,
      amount: it.amount,
      merchant: it.merchantName || null,
    }));

    const prompt = [
      'Você é um classificador de finanças pessoais no Brasil.',
      'Para cada transação, escolha EXATAMENTE UMA categoria da lista permitida correspondente ao `type`.',
      `Categorias permitidas para expense: ${JSON.stringify(expenseCategories)}`,
      `Categorias permitidas para income: ${JSON.stringify(incomeCategories)}`,
      'Se não tiver certeza razoável, responda "Outros".',
      'Retorne APENAS um array JSON válido no formato: [{"id":"...","category":"..."}]',
      `Transações: ${JSON.stringify(sanitizedItems)}`,
    ].join('\n');

    const url = `${DEFAULT_GEMINI_BASE_URL}/v1beta/models/${encodeURIComponent(
      resolvedModel
    )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        warnings.push(`Gemini indisponível (HTTP ${res.status}); itens não identificados foram para Outros.`);
        continue;
      }

      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text || typeof text !== 'string') {
        warnings.push('Gemini retornou resposta vazia; itens mantidos em Outros.');
        continue;
      }

      const cleanJsonText = text
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const parsed: unknown = JSON.parse(cleanJsonText);
      if (!Array.isArray(parsed)) {
        warnings.push('Resposta do Gemini em formato inesperado; itens mantidos em Outros.');
        continue;
      }

      const chunkMap = new Map(chunk.map((it) => [it.key, it]));
      for (const row of parsed) {
        if (!row || typeof row !== 'object') continue;
        const record = row as { id?: unknown; category?: unknown };
        if (typeof record.id !== 'string' || typeof record.category !== 'string') continue;
        const item = chunkMap.get(record.id);
        if (!item) continue;
        const cat = params.resolver.resolveByName(item.type, record.category);
        if (!cat || normalizeText(cat.name) === 'outros') continue;
        predictions.set(item.key, cat);
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      warnings.push(
        `${isAbort ? 'Tempo esgotado ao consultar Gemini.' : 'Falha ao consultar Gemini.'} Itens não identificados foram para Outros.`
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  return { predictions, warnings };
}

export async function classifyTransactionsBatch(params: {
  items: ClassifierItem[];
  categories: Category[];
  existingTransactions?: Transaction[];
  rules?: ClassifierRule[];
  geminiConfig?: { apiKey: string; model?: string } | null;
}): Promise<ClassifyBatchOutput> {
  const resolver = buildCategoryResolver(params.categories);
  const historyMap = buildHistoryMap(params.existingTransactions ?? [], params.categories);
  const results = new Map<string, ClassificationDecision>();
  const warnings: string[] = [];
  const unresolved: ClassifierItem[] = [];
  const learnedAiRules: LearnedAiRuleCandidate[] = [];

  for (const item of params.items) {
    const normTitle = normalizeText(item.title);
    const normMerchant = normalizeText(item.merchantName);
    const normPayer = normalizeText(item.payerName);
    const normRaw = normalizeText(item.rawDescription);
    const textPool = [normTitle, normMerchant, normPayer, normRaw].filter(Boolean);

    // Layer 1a: Custom / Learned rules
    let matchedRuleCat: Category | null = null;
    for (const rule of params.rules ?? []) {
      if (rule.type !== item.type) continue;
      if (matchesCustomRule(rule, textPool)) {
        const cat = resolver.resolveByName(item.type, rule.categoryName);
        if (cat) {
          matchedRuleCat = cat;
          break;
        }
      }
    }
    if (matchedRuleCat) {
      results.set(item.key, {
        categoryId: matchedRuleCat.id,
        categoryName: matchedRuleCat.name,
        source: 'rule',
        confidence: 1,
      });
      continue;
    }

    // Layer 1b: User history voting
    const historyCandidates = [normTitle, normMerchant].filter(Boolean);
    let historyMatch: { categoryId: string; categoryName: string } | null = null;
    for (const candidate of historyCandidates) {
      const hit = historyMap.get(`${item.type}:${candidate}`);
      if (hit) {
        historyMatch = hit;
        break;
      }
    }
    if (historyMatch) {
      results.set(item.key, {
        categoryId: historyMatch.categoryId,
        categoryName: historyMatch.categoryName,
        source: 'history',
        confidence: 0.92,
      });
      continue;
    }

    // Layer 2: Built-in Brazilian dictionary + dynamic income category match
    const builtinMatch = matchBuiltinRules(item, resolver);
    if (builtinMatch) {
      results.set(item.key, {
        categoryId: builtinMatch.category.id,
        categoryName: builtinMatch.category.name,
        source: 'rule',
        confidence: builtinMatch.confidence,
      });
      continue;
    }

    // Layer 3: Pluggy native category map
    const pluggyMatch = matchPluggyCategory(item, resolver);
    if (pluggyMatch) {
      results.set(item.key, {
        categoryId: pluggyMatch.category.id,
        categoryName: pluggyMatch.category.name,
        source: 'pluggy',
        confidence: pluggyMatch.confidence,
      });
      continue;
    }

    unresolved.push(item);
  }

  // Layer 4: Optional free-tier Gemini fallback
  if (unresolved.length > 0 && params.geminiConfig?.apiKey) {
    const aiOut = await classifyWithGemini({
      items: unresolved,
      resolver,
      apiKey: params.geminiConfig.apiKey,
      model: params.geminiConfig.model,
    });
    warnings.push(...aiOut.warnings);

    for (const item of unresolved) {
      const cat = aiOut.predictions.get(item.key);
      if (!cat) continue;
      results.set(item.key, {
        categoryId: cat.id,
        categoryName: cat.name,
        source: 'ai',
        confidence: 0.75,
      });
      const pattern = extractLearnedPattern(item.merchantName || item.title);
      if (pattern) {
        learnedAiRules.push({
          pattern,
          matchType: 'contains',
          type: item.type,
          categoryName: cat.name,
          source: 'ai',
        });
      }
    }
  }

  // Final fallback -> Outros
  for (const item of unresolved) {
    if (results.has(item.key)) continue;
    const fallbackCat = resolver.getFallback(item.type);
    results.set(item.key, {
      categoryId: fallbackCat ? fallbackCat.id : '',
      categoryName: fallbackCat ? fallbackCat.name : 'Outros',
      source: 'fallback',
      confidence: 0,
    });
  }

  return { results, warnings, learnedAiRules };
}
