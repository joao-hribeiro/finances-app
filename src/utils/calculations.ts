import type {
  Category,
  CategoryBreakdownItem,
  FixedExpense,
  FixedExpenseMonthItem,
  FixedExpensePayment,
  MonthlyEvolutionPoint,
  MonthlySummary,
  PeriodSummary,
  Transaction,
} from '@/types/finance';
import { resolveCategoryColor } from './categoryColors';
import {
  buildDateInMonth,
  formatMonthLabel,
  formatMonthShort,
  getLastNMonthKeys,
  getMonthKeyFromIsoDate,
  getMonthKeysBetween,
  getMonthRange,
} from './dates';

export function buildCategoriesMap(categories: Category[]): Map<string, Category> {
  const map = new Map<string, Category>();
  for (const cat of categories) {
    map.set(cat.id, cat);
  }
  return map;
}

export function getFixedExpensesForMonth(
  fixedExpenses: FixedExpense[],
  payments: FixedExpensePayment[],
  categoriesMap: Map<string, Category>,
  monthKey: string
): FixedExpenseMonthItem[] {
  const paymentByFixedId = new Map<string, FixedExpensePayment>();
  for (const payment of payments) {
    if (payment.month_key === monthKey) {
      paymentByFixedId.set(payment.fixed_expense_id, payment);
    }
  }

  const items: FixedExpenseMonthItem[] = [];

  for (const fe of fixedExpenses) {
    const payment = paymentByFixedId.get(fe.id) ?? null;
    const startMonthKey = fe.created_at ? getMonthKeyFromIsoDate(fe.created_at) : null;

    if (!fe.is_active) {
      // Inativos aparecem apenas em meses onde houve pagamento efetivado
      if (!payment?.is_paid) continue;
    } else if (!payment && startMonthKey && monthKey < startMonthKey) {
      // Ativos sem pagamento explícito não entram antes do mês de criação/início
      continue;
    }

    const effectiveAmount = payment ? Number(payment.amount) : Number(fe.default_amount);
    const isOverridden = payment
      ? Math.abs(Number(payment.amount) - Number(fe.default_amount)) > 0.001
      : false;

    items.push({
      fixedExpense: fe,
      category: categoriesMap.get(fe.category_id) ?? null,
      payment,
      effectiveAmount,
      isPaid: payment?.is_paid ?? false,
      paidAt: payment?.paid_at ?? null,
      isOverridden,
      monthKey,
      dueDate: buildDateInMonth(monthKey, fe.due_day),
    });
  }

  items.sort((a, b) => {
    if (a.fixedExpense.due_day !== b.fixedExpense.due_day) {
      return a.fixedExpense.due_day - b.fixedExpense.due_day;
    }
    return a.fixedExpense.title.localeCompare(b.fixedExpense.title, 'pt-BR');
  });

  return items;
}

export function computeMonthlySummary(
  transactions: Transaction[],
  fixedMonthItems: FixedExpenseMonthItem[],
  monthKey: string
): MonthlySummary {
  let totalIncome = 0;
  let eventualExpenses = 0;
  let installmentExpenses = 0;

  for (const tx of transactions) {
    if (getMonthKeyFromIsoDate(tx.date) !== monthKey) continue;
    const amount = Number(tx.amount);
    if (tx.type === 'income') {
      totalIncome += amount;
    } else if (tx.is_installment) {
      installmentExpenses += amount;
    } else {
      eventualExpenses += amount;
    }
  }

  let fixedExpensesTotal = 0;
  let fixedPaidTotal = 0;
  let fixedPendingTotal = 0;
  let fixedPaidCount = 0;

  for (const item of fixedMonthItems) {
    fixedExpensesTotal += item.effectiveAmount;
    if (item.isPaid) {
      fixedPaidTotal += item.effectiveAmount;
      fixedPaidCount += 1;
    } else {
      fixedPendingTotal += item.effectiveAmount;
    }
  }

  const totalExpenses = eventualExpenses + installmentExpenses + fixedExpensesTotal;
  const balance = totalIncome - totalExpenses;

  return {
    monthKey,
    totalIncome: round2(totalIncome),
    eventualExpenses: round2(eventualExpenses),
    installmentExpenses: round2(installmentExpenses),
    fixedExpensesTotal: round2(fixedExpensesTotal),
    fixedPaidTotal: round2(fixedPaidTotal),
    fixedPendingTotal: round2(fixedPendingTotal),
    fixedPaidCount,
    fixedTotalCount: fixedMonthItems.length,
    totalExpenses: round2(totalExpenses),
    balance: round2(balance),
  };
}

export function computeCategoryBreakdown(
  transactions: Transaction[],
  fixedMonthItems: FixedExpenseMonthItem[],
  categoriesMap: Map<string, Category>,
  monthKey: string
): CategoryBreakdownItem[] {
  const totalsByCategory = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (getMonthKeyFromIsoDate(tx.date) !== monthKey) continue;
    totalsByCategory.set(
      tx.category_id,
      (totalsByCategory.get(tx.category_id) ?? 0) + Number(tx.amount)
    );
  }

  for (const item of fixedMonthItems) {
    const catId = item.fixedExpense.category_id;
    totalsByCategory.set(catId, (totalsByCategory.get(catId) ?? 0) + item.effectiveAmount);
  }

  let grandTotal = 0;
  for (const value of totalsByCategory.values()) {
    grandTotal += value;
  }

  if (grandTotal <= 0) return [];

  const entries = Array.from(totalsByCategory.entries())
    .map(([categoryId, amount]) => {
      const cat = categoriesMap.get(categoryId);
      return {
        categoryId,
        name: cat?.name ?? 'Sem categoria',
        icon: cat?.icon ?? 'tag',
        amount: round2(amount),
        percentage: (amount / grandTotal) * 100,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return entries.map((entry, idx) => ({
    ...entry,
    color: resolveCategoryColor(categoriesMap.get(entry.categoryId), idx),
  }));
}

export function computeSixMonthEvolution(
  transactions: Transaction[],
  fixedExpenses: FixedExpense[],
  payments: FixedExpensePayment[],
  categoriesMap: Map<string, Category>,
  endMonthKey: string
): MonthlyEvolutionPoint[] {
  const monthKeys = getLastNMonthKeys(endMonthKey, 6);

  return monthKeys.map((monthKey) => {
    const fixedItems = getFixedExpensesForMonth(fixedExpenses, payments, categoriesMap, monthKey);
    const summary = computeMonthlySummary(transactions, fixedItems, monthKey);
    return {
      monthKey,
      shortLabel: formatMonthShort(monthKey),
      fullLabel: formatMonthLabel(monthKey),
      income: summary.totalIncome,
      expenses: summary.totalExpenses,
      balance: summary.balance,
    };
  });
}

export function getFixedExpensesForPeriod(
  fixedExpenses: FixedExpense[],
  payments: FixedExpensePayment[],
  categoriesMap: Map<string, Category>,
  startDate: string,
  endDate: string
): FixedExpenseMonthItem[] {
  const monthKeys = getMonthKeysBetween(startDate, endDate);
  const items: FixedExpenseMonthItem[] = [];

  for (const monthKey of monthKeys) {
    const monthItems = getFixedExpensesForMonth(fixedExpenses, payments, categoriesMap, monthKey);
    for (const item of monthItems) {
      if (item.dueDate >= startDate && item.dueDate <= endDate) {
        items.push(item);
      }
    }
  }

  return items;
}

export function computePeriodSummary(
  transactions: Transaction[],
  fixedPeriodItems: FixedExpenseMonthItem[],
  startDate: string,
  endDate: string
): PeriodSummary {
  let totalIncome = 0;
  let eventualExpenses = 0;
  let installmentExpenses = 0;

  for (const tx of transactions) {
    const txDate = tx.date.slice(0, 10);
    if (txDate < startDate || txDate > endDate) continue;
    const amount = Number(tx.amount);
    if (tx.type === 'income') {
      totalIncome += amount;
    } else if (tx.is_installment) {
      installmentExpenses += amount;
    } else {
      eventualExpenses += amount;
    }
  }

  let fixedExpensesTotal = 0;
  let fixedPaidTotal = 0;
  let fixedPendingTotal = 0;
  let fixedPaidCount = 0;

  for (const item of fixedPeriodItems) {
    fixedExpensesTotal += item.effectiveAmount;
    if (item.isPaid) {
      fixedPaidTotal += item.effectiveAmount;
      fixedPaidCount += 1;
    } else {
      fixedPendingTotal += item.effectiveAmount;
    }
  }

  const totalExpenses = eventualExpenses + installmentExpenses + fixedExpensesTotal;
  const balance = totalIncome - totalExpenses;

  return {
    startDate,
    endDate,
    monthCount: getMonthKeysBetween(startDate, endDate).length,
    totalIncome: round2(totalIncome),
    eventualExpenses: round2(eventualExpenses),
    installmentExpenses: round2(installmentExpenses),
    fixedExpensesTotal: round2(fixedExpensesTotal),
    fixedPaidTotal: round2(fixedPaidTotal),
    fixedPendingTotal: round2(fixedPendingTotal),
    fixedPaidCount,
    fixedTotalCount: fixedPeriodItems.length,
    totalExpenses: round2(totalExpenses),
    balance: round2(balance),
  };
}

export function computeCategoryBreakdownForPeriod(
  transactions: Transaction[],
  fixedPeriodItems: FixedExpenseMonthItem[],
  categoriesMap: Map<string, Category>,
  startDate: string,
  endDate: string
): CategoryBreakdownItem[] {
  const totalsByCategory = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    const txDate = tx.date.slice(0, 10);
    if (txDate < startDate || txDate > endDate) continue;
    totalsByCategory.set(
      tx.category_id,
      (totalsByCategory.get(tx.category_id) ?? 0) + Number(tx.amount)
    );
  }

  for (const item of fixedPeriodItems) {
    const catId = item.fixedExpense.category_id;
    totalsByCategory.set(catId, (totalsByCategory.get(catId) ?? 0) + item.effectiveAmount);
  }

  let grandTotal = 0;
  for (const value of totalsByCategory.values()) {
    grandTotal += value;
  }

  if (grandTotal <= 0) return [];

  const entries = Array.from(totalsByCategory.entries())
    .map(([categoryId, amount]) => {
      const cat = categoriesMap.get(categoryId);
      return {
        categoryId,
        name: cat?.name ?? 'Sem categoria',
        icon: cat?.icon ?? 'tag',
        amount: round2(amount),
        percentage: (amount / grandTotal) * 100,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return entries.map((entry, idx) => ({
    ...entry,
    color: resolveCategoryColor(categoriesMap.get(entry.categoryId), idx),
  }));
}

export function computePeriodEvolution(
  transactions: Transaction[],
  fixedExpenses: FixedExpense[],
  payments: FixedExpensePayment[],
  categoriesMap: Map<string, Category>,
  startDate: string,
  endDate: string
): MonthlyEvolutionPoint[] {
  const periodMonths = getMonthKeysBetween(startDate, endDate);

  if (periodMonths.length <= 1) {
    const anchorMonth = periodMonths[0] ?? getMonthKeyFromIsoDate(endDate);
    const monthKeys = getLastNMonthKeys(anchorMonth, 6);
    const spansYears =
      monthKeys.length > 1 && monthKeys[0].slice(0, 4) !== monthKeys[monthKeys.length - 1].slice(0, 4);

    return monthKeys.map((monthKey) => {
      const fixedItems = getFixedExpensesForMonth(fixedExpenses, payments, categoriesMap, monthKey);
      const summary = computeMonthlySummary(transactions, fixedItems, monthKey);
      return {
        monthKey,
        shortLabel: formatMonthShort(monthKey, spansYears),
        fullLabel: formatMonthLabel(monthKey),
        income: summary.totalIncome,
        expenses: summary.totalExpenses,
        balance: summary.balance,
      };
    });
  }

  const targetMonths = periodMonths.length > 12 ? periodMonths.slice(-12) : periodMonths;
  const spansMultipleYears =
    targetMonths.length > 1 &&
    targetMonths[0].slice(0, 4) !== targetMonths[targetMonths.length - 1].slice(0, 4);

  return targetMonths.map((monthKey) => {
    const monthRange = getMonthRange(monthKey);
    const effStart = monthRange.start < startDate ? startDate : monthRange.start;
    const effEnd = monthRange.end > endDate ? endDate : monthRange.end;
    const fixedItems = getFixedExpensesForPeriod(
      fixedExpenses,
      payments,
      categoriesMap,
      effStart,
      effEnd
    );
    const summary = computePeriodSummary(transactions, fixedItems, effStart, effEnd);
    return {
      monthKey,
      shortLabel: formatMonthShort(monthKey, spansMultipleYears),
      fullLabel: formatMonthLabel(monthKey),
      income: summary.totalIncome,
      expenses: summary.totalExpenses,
      balance: summary.balance,
    };
  });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
