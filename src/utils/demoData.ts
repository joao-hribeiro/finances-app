import type {
  Category,
  FixedExpense,
  FixedExpensePayment,
  Investment,
  InvestmentMovement,
  Transaction,
} from '@/types/finance';
import { amountToCents } from './currency';
import {
  buildDateInMonth,
  getCurrentMonthKey,
  getLastNMonthKeys,
  shiftMonthKey,
} from './dates';
import { buildInstallmentPlan } from './installments';
import { generateUUID } from './uuid';

export interface LocalDatabaseState {
  categories: Category[];
  transactions: Transaction[];
  fixedExpenses: FixedExpense[];
  fixedExpensePayments: FixedExpensePayment[];
  investments: Investment[];
  investmentMovements: InvestmentMovement[];
}

const DEFAULT_CATEGORY_SPECS: {
  name: string;
  type: 'expense' | 'income';
  icon: string;
  color: string;
}[] = [
  // Despesas
  { name: 'Alimentação', type: 'expense', icon: 'utensils', color: '#EA580C' },
  { name: 'Moradia', type: 'expense', icon: 'home', color: '#2563EB' },
  { name: 'Transporte', type: 'expense', icon: 'car', color: '#0D9488' },
  { name: 'Saúde', type: 'expense', icon: 'heart-pulse', color: '#E11D48' },
  { name: 'Lazer', type: 'expense', icon: 'gamepad-2', color: '#7C3AED' },
  { name: 'Assinaturas', type: 'expense', icon: 'repeat', color: '#4F46E5' },
  { name: 'Educação', type: 'expense', icon: 'graduation-cap', color: '#0284C7' },
  { name: 'Outros', type: 'expense', icon: 'circle-dot', color: '#64748B' },
  // Receitas
  { name: 'Salário', type: 'income', icon: 'wallet', color: '#16A34A' },
  { name: 'Freelance', type: 'income', icon: 'laptop', color: '#059669' },
  { name: 'Rendimentos', type: 'income', icon: 'trending-up', color: '#0D9488' },
  { name: 'Outros', type: 'income', icon: 'circle-dot', color: '#64748B' },
];

export function createDefaultCategories(): Category[] {
  const nowIso = new Date().toISOString();
  return DEFAULT_CATEGORY_SPECS.map((spec) => ({
    id: generateUUID(),
    name: spec.name,
    type: spec.type,
    icon: spec.icon,
    color: spec.color,
    is_archived: false,
    created_at: nowIso,
  }));
}

export function createEmptyDatabase(): LocalDatabaseState {
  return {
    categories: createDefaultCategories(),
    transactions: [],
    fixedExpenses: [],
    fixedExpensePayments: [],
    investments: [],
    investmentMovements: [],
  };
}

export function createDemoDataset(baseMonthKey?: string): LocalDatabaseState {
  const currentMonth = baseMonthKey ?? getCurrentMonthKey();
  const months = getLastNMonthKeys(currentMonth, 6);
  const nowIso = new Date().toISOString();

  const categories = createDefaultCategories();
  const findCat = (name: string, type: 'expense' | 'income'): string => {
    const match = categories.find((c) => c.name === name && c.type === type);
    return match ? match.id : categories[0].id;
  };

  const catFood = findCat('Alimentação', 'expense');
  const catHome = findCat('Moradia', 'expense');
  const catTransport = findCat('Transporte', 'expense');
  const catHealth = findCat('Saúde', 'expense');
  const catLeisure = findCat('Lazer', 'expense');
  const catSubs = findCat('Assinaturas', 'expense');
  const catEdu = findCat('Educação', 'expense');
  const catSalary = findCat('Salário', 'income');
  const catFreelance = findCat('Freelance', 'income');
  const catYield = findCat('Rendimentos', 'income');

  // Gastos Fixos
  const fixedCreatedAt = `${months[0]}-01T00:00:00.000Z`;
  const fixedExpenses: FixedExpense[] = [
    {
      id: generateUUID(),
      title: 'Aluguel',
      default_amount: 1650,
      category_id: catHome,
      due_day: 5,
      is_active: true,
      created_at: fixedCreatedAt,
    },
    {
      id: generateUUID(),
      title: 'Internet Fibra',
      default_amount: 119.9,
      category_id: catHome,
      due_day: 10,
      is_active: true,
      created_at: fixedCreatedAt,
    },
    {
      id: generateUUID(),
      title: 'Energia Elétrica',
      default_amount: 185,
      category_id: catHome,
      due_day: 15,
      is_active: true,
      created_at: fixedCreatedAt,
    },
    {
      id: generateUUID(),
      title: 'Academia',
      default_amount: 110,
      category_id: catHealth,
      due_day: 20,
      is_active: true,
      created_at: fixedCreatedAt,
    },
    {
      id: generateUUID(),
      title: 'Streaming & Música',
      default_amount: 64.9,
      category_id: catSubs,
      due_day: 22,
      is_active: true,
      created_at: fixedCreatedAt,
    },
  ];

  // Pagamentos dos gastos fixos nos últimos 6 meses
  const fixedExpensePayments: FixedExpensePayment[] = [];
  months.forEach((monthKey, mIdx) => {
    const isCurrent = mIdx === months.length - 1;
    fixedExpenses.forEach((fe, fIdx) => {
      // Simula energia elétrica variável (ajustada no mês atual)
      const isPower = fe.title === 'Energia Elétrica';
      const amount = isPower
        ? isCurrent
          ? 228.4
          : Number((fe.default_amount + ((mIdx % 3) - 1) * 18.5).toFixed(2))
        : fe.default_amount;

      // No mês atual, deixa os 2 últimos como pendentes para demonstrar o checkbox
      const isPaid = isCurrent ? fIdx < 3 : true;
      if (!isPaid && !isPower) return;

      fixedExpensePayments.push({
        id: generateUUID(),
        fixed_expense_id: fe.id,
        month_key: monthKey,
        amount,
        is_paid: isPaid,
        paid_at: isPaid ? `${buildDateInMonth(monthKey, Math.min(fe.due_day, 18))}T12:00:00.000Z` : null,
      });
    });
  });

  const transactions: Transaction[] = [];

  const pushTx = (tx: Omit<Transaction, 'id' | 'created_at'>) => {
    transactions.push({
      ...tx,
      id: generateUUID(),
      created_at: `${tx.date}T12:00:00.000Z`,
    });
  };

  // Receitas + eventuais nos 6 meses
  const foodSamples = [42.5, 58, 39.9, 64.2, 48, 52.8];
  const marketSamples = [412.8, 385.2, 449.5, 398.1, 426.7, 368.4];
  const uberSamples = [28.4, 34.9, 22.5, 41.2, 26.8, 31.5];

  months.forEach((monthKey, idx) => {
    // Salário mensal
    pushTx({
      title: 'Salário mensal',
      amount: 5400,
      type: 'income',
      category_id: catSalary,
      date: buildDateInMonth(monthKey, 5),
      is_installment: false,
      installment_group_id: null,
      installment_number: null,
      installment_total: null,
      notes: null,
    });

    // Rendimentos mensais
    pushTx({
      title: 'Rendimentos reserva',
      amount: Number((185 + idx * 14.2).toFixed(2)),
      type: 'income',
      category_id: catYield,
      date: buildDateInMonth(monthKey, 12),
      is_installment: false,
      installment_group_id: null,
      installment_number: null,
      installment_total: null,
      notes: 'CDB liquidez diária',
    });

    // Freelance em meses alternados e no atual
    if (idx % 2 === 1 || idx === months.length - 1) {
      pushTx({
        title: 'Projeto freelance',
        amount: idx === months.length - 1 ? 1200 : 850,
        type: 'income',
        category_id: catFreelance,
        date: buildDateInMonth(monthKey, 14),
        is_installment: false,
        installment_group_id: null,
        installment_number: null,
        installment_total: null,
        notes: 'Entrega de interface',
      });
    }

    // Eventuais
    pushTx({
      title: 'Supermercado',
      amount: marketSamples[idx],
      type: 'expense',
      category_id: catFood,
      date: buildDateInMonth(monthKey, 7),
      is_installment: false,
      installment_group_id: null,
      installment_number: null,
      installment_total: null,
      notes: 'Compras do mês',
    });

    pushTx({
      title: 'Almoço trabalho',
      amount: foodSamples[idx],
      type: 'expense',
      category_id: catFood,
      date: buildDateInMonth(monthKey, 11),
      is_installment: false,
      installment_group_id: null,
      installment_number: null,
      installment_total: null,
      notes: null,
    });

    pushTx({
      title: 'Uber',
      amount: uberSamples[idx],
      type: 'expense',
      category_id: catTransport,
      date: buildDateInMonth(monthKey, 13),
      is_installment: false,
      installment_group_id: null,
      installment_number: null,
      installment_total: null,
      notes: null,
    });

    pushTx({
      title: 'Cinema e jantar',
      amount: Number((138 + (idx % 3) * 24).toFixed(2)),
      type: 'expense',
      category_id: catLeisure,
      date: buildDateInMonth(monthKey, 16),
      is_installment: false,
      installment_group_id: null,
      installment_number: null,
      installment_total: null,
      notes: null,
    });

    if (idx % 2 === 0) {
      pushTx({
        title: 'Farmácia',
        amount: 76.5,
        type: 'expense',
        category_id: catHealth,
        date: buildDateInMonth(monthKey, 18),
        is_installment: false,
        installment_group_id: null,
        installment_number: null,
        installment_total: null,
        notes: null,
      });
    }

    if (idx === months.length - 1) {
      pushTx({
        title: 'Café da tarde',
        amount: 24.9,
        type: 'expense',
        category_id: catFood,
        date: buildDateInMonth(monthKey, 17),
        is_installment: false,
        installment_group_id: null,
        installment_number: null,
        installment_total: null,
        notes: null,
      });
      pushTx({
        title: 'Livro técnico',
        amount: 89.9,
        type: 'expense',
        category_id: catEdu,
        date: buildDateInMonth(monthKey, 9),
        is_installment: false,
        installment_group_id: null,
        installment_number: null,
        installment_total: null,
        notes: null,
      });
    }
  });

  // Compras parceladas (com parcelas passadas, atual e futuras)
  const notebookPlan = buildInstallmentPlan({
    title: 'Notebook',
    amountCents: amountToCents(3899),
    amountMode: 'total',
    count: 10,
    firstDateIso: buildDateInMonth(shiftMonthKey(currentMonth, -3), 10),
    categoryId: catEdu,
    notes: 'Parcelamento cartão final 4021',
  });
  for (const row of notebookPlan.rows) {
    pushTx(row);
  }

  const sneakerPlan = buildInstallmentPlan({
    title: 'Tênis corrida',
    amountCents: amountToCents(499.9),
    amountMode: 'total',
    count: 3,
    firstDateIso: buildDateInMonth(shiftMonthKey(currentMonth, -1), 15),
    categoryId: catLeisure,
    notes: 'Loja esportiva',
  });
  for (const row of sneakerPlan.rows) {
    pushTx(row);
  }

  transactions.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.created_at.localeCompare(a.created_at);
  });

  const invCdbId = generateUUID();
  const invTesouroId = generateUUID();
  const invFiisId = generateUUID();
  const invCreatedAt = `${shiftMonthKey(currentMonth, -3)}-01T10:00:00.000Z`;

  const investments: Investment[] = [
    {
      id: invCdbId,
      name: 'Reserva Nubank CDB 100% CDI',
      category: 'fixed_income',
      institution: 'Nubank',
      current_balance: 8420.5,
      notes: 'Liquidez diária',
      is_archived: false,
      created_at: invCreatedAt,
      updated_at: nowIso,
    },
    {
      id: invTesouroId,
      name: 'Tesouro Selic 2029',
      category: 'fixed_income',
      institution: 'Tesouro Direto',
      current_balance: 5280.15,
      notes: 'Objetivo médio prazo',
      is_archived: false,
      created_at: invCreatedAt,
      updated_at: nowIso,
    },
    {
      id: invFiisId,
      name: 'Carteira FIIs (HGLG11 / MXRF11)',
      category: 'real_estate',
      institution: 'BTG Pactual',
      current_balance: 3145.8,
      notes: 'Renda mensal em dividendos',
      is_archived: false,
      created_at: invCreatedAt,
      updated_at: nowIso,
    },
  ];

  const m2 = shiftMonthKey(currentMonth, -2);
  const m1 = shiftMonthKey(currentMonth, -1);

  const investmentMovements: InvestmentMovement[] = ([
    {
      id: generateUUID(),
      investment_id: invCdbId,
      type: 'contribution',
      amount: 5500,
      date: buildDateInMonth(m2, 5),
      notes: 'Saldo inicial da reserva',
      created_at: nowIso,
    },
    {
      id: generateUUID(),
      investment_id: invTesouroId,
      type: 'contribution',
      amount: 3500,
      date: buildDateInMonth(m2, 12),
      notes: null,
      created_at: nowIso,
    },
    {
      id: generateUUID(),
      investment_id: invFiisId,
      type: 'contribution',
      amount: 1950,
      date: buildDateInMonth(m2, 18),
      notes: 'Primeiras cotas',
      created_at: nowIso,
    },
    {
      id: generateUUID(),
      investment_id: invCdbId,
      type: 'contribution',
      amount: 1500,
      date: buildDateInMonth(m1, 6),
      notes: 'Aporte mensal',
      created_at: nowIso,
    },
    {
      id: generateUUID(),
      investment_id: invTesouroId,
      type: 'contribution',
      amount: 1000,
      date: buildDateInMonth(m1, 10),
      notes: null,
      created_at: nowIso,
    },
    {
      id: generateUUID(),
      investment_id: invFiisId,
      type: 'contribution',
      amount: 650,
      date: buildDateInMonth(m1, 20),
      notes: 'Reinvestimento',
      created_at: nowIso,
    },
    {
      id: generateUUID(),
      investment_id: invCdbId,
      type: 'contribution',
      amount: 1200,
      date: buildDateInMonth(currentMonth, 5),
      notes: 'Aporte mensal',
      created_at: nowIso,
    },
    {
      id: generateUUID(),
      investment_id: invTesouroId,
      type: 'contribution',
      amount: 600,
      date: buildDateInMonth(currentMonth, 12),
      notes: null,
      created_at: nowIso,
    },
    {
      id: generateUUID(),
      investment_id: invFiisId,
      type: 'contribution',
      amount: 450,
      date: buildDateInMonth(currentMonth, 15),
      notes: 'Aporte FIIs',
      created_at: nowIso,
    },
  ] as InvestmentMovement[]).sort((a, b) => b.date.localeCompare(a.date));

  return {
    categories,
    transactions,
    fixedExpenses,
    fixedExpensePayments,
    investments,
    investmentMovements,
  };
}
