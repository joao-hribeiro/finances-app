import type { InstallmentAmountMode, TransactionInsert } from '@/types/finance';
import { centsToAmount } from './currency';
import { addMonthsToIsoDate, formatMonthShort, getMonthKeyFromIsoDate } from './dates';
import { generateUUID } from './uuid';

export interface InstallmentPlanInput {
  title: string;
  amountCents: number;
  amountMode: InstallmentAmountMode;
  count: number;
  firstDateIso: string;
  categoryId: string;
  notes?: string | null;
}

export interface InstallmentPlanResult {
  groupId: string;
  rows: TransactionInsert[];
  totalAmount: number;
  firstInstallmentAmount: number;
  regularInstallmentAmount: number;
  startMonthLabel: string;
  endMonthLabel: string;
}

export function buildInstallmentPlan(input: InstallmentPlanInput): InstallmentPlanResult {
  const count = Math.max(2, Math.min(24, Math.floor(input.count)));
  const cleanTitle = input.title.trim();
  const cleanNotes = input.notes?.trim() ? input.notes.trim() : null;
  const groupId = generateUUID();

  let installmentCents: number[];

  if (input.amountMode === 'total') {
    const baseCents = Math.floor(input.amountCents / count);
    const remainder = input.amountCents - baseCents * count;
    installmentCents = Array.from({ length: count }, (_, idx) =>
      idx === 0 ? baseCents + remainder : baseCents
    );
  } else {
    installmentCents = Array.from({ length: count }, () => input.amountCents);
  }

  const rows: TransactionInsert[] = installmentCents.map((cents, idx) => ({
    title: cleanTitle,
    amount: centsToAmount(cents),
    type: 'expense',
    category_id: input.categoryId,
    date: addMonthsToIsoDate(input.firstDateIso, idx),
    is_installment: true,
    installment_group_id: groupId,
    installment_number: idx + 1,
    installment_total: count,
    notes: cleanNotes,
  }));

  const totalCents = installmentCents.reduce((sum, c) => sum + c, 0);
  const startMonthKey = getMonthKeyFromIsoDate(rows[0].date);
  const endMonthKey = getMonthKeyFromIsoDate(rows[rows.length - 1].date);

  return {
    groupId,
    rows,
    totalAmount: centsToAmount(totalCents),
    firstInstallmentAmount: centsToAmount(installmentCents[0]),
    regularInstallmentAmount: centsToAmount(installmentCents[installmentCents.length - 1]),
    startMonthLabel: formatMonthShort(startMonthKey, true),
    endMonthLabel: formatMonthShort(endMonthKey, true),
  };
}

export function formatTransactionDisplayTitle(tx: {
  title: string;
  is_installment: boolean;
  installment_number: number | null;
  installment_total: number | null;
}): string {
  if (tx.is_installment && tx.installment_number && tx.installment_total) {
    return `${tx.title} (${tx.installment_number}/${tx.installment_total})`;
  }
  return tx.title;
}
