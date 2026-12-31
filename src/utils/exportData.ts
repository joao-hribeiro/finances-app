import { Platform } from 'react-native';
import type {
  Category,
  ExportScope,
  FixedExpense,
  FixedExpensePayment,
  Investment,
  InvestmentMovement,
  Transaction,
} from '@/types/finance';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(
  transactions: Transaction[],
  categoriesMap: Map<string, Category>
): string {
  const header = [
    'id',
    'data',
    'tipo',
    'titulo',
    'valor',
    'categoria',
    'parcelado',
    'parcela_atual',
    'total_parcelas',
    'observacoes',
  ].join(',');

  const sorted = [...transactions].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.created_at.localeCompare(b.created_at);
  });

  const rows = sorted.map((tx) => {
    const categoryName = categoriesMap.get(tx.category_id)?.name ?? '';
    return [
      escapeCsvCell(tx.id),
      escapeCsvCell(tx.date),
      escapeCsvCell(tx.type === 'income' ? 'receita' : 'despesa'),
      escapeCsvCell(tx.title),
      escapeCsvCell(Number(tx.amount).toFixed(2)),
      escapeCsvCell(categoryName),
      escapeCsvCell(tx.is_installment ? 'sim' : 'nao'),
      escapeCsvCell(tx.installment_number ?? ''),
      escapeCsvCell(tx.installment_total ?? ''),
      escapeCsvCell(tx.notes ?? ''),
    ].join(',');
  });

  // UTF-8 BOM para abrir corretamente acentos no Excel em pt-BR
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export interface JsonExportPayload {
  scope: ExportScope;
  monthKey: string | null;
  startDate?: string;
  endDate?: string;
  categories: Category[];
  transactions: Transaction[];
  fixedExpenses: FixedExpense[];
  fixedExpensePayments: FixedExpensePayment[];
  investments?: Investment[];
  investmentMovements?: InvestmentMovement[];
}

export function buildJsonContent(payload: JsonExportPayload): string {
  const investments = payload.investments ?? [];
  const investmentMovements = payload.investmentMovements ?? [];
  const data = {
    exported_at: new Date().toISOString(),
    scope: payload.scope,
    month_key: payload.scope === 'period' ? payload.monthKey : null,
    period:
      payload.scope === 'period' && payload.startDate && payload.endDate
        ? { start_date: payload.startDate, end_date: payload.endDate }
        : null,
    summary: {
      categories_count: payload.categories.length,
      transactions_count: payload.transactions.length,
      fixed_expenses_count: payload.fixedExpenses.length,
      fixed_expense_payments_count: payload.fixedExpensePayments.length,
      investments_count: investments.length,
      investment_movements_count: investmentMovements.length,
    },
    categories: payload.categories,
    transactions: payload.transactions,
    fixed_expenses: payload.fixedExpenses,
    fixed_expense_payments: payload.fixedExpensePayments,
    investments,
    investment_movements: investmentMovements,
  };
  return JSON.stringify(data, null, 2);
}

export async function exportFile(params: {
  filename: string;
  content: string;
  mimeType: string;
}): Promise<{ method: 'download' | 'share' }> {
  if (Platform.OS === 'web') {
    const blob = new Blob([params.content], { type: `${params.mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = params.filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { method: 'download' };
  }

  const [{ File, Paths }, Sharing] = await Promise.all([
    import('expo-file-system'),
    import('expo-sharing'),
  ]);

  const file = new File(Paths.cache, params.filename);
  file.create({ overwrite: true });
  await file.write(params.content, { encoding: 'utf8' });

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('O compartilhamento de arquivos não está disponível neste dispositivo.');
  }

  await Sharing.shareAsync(file.uri, {
    mimeType: params.mimeType,
    dialogTitle: `Exportar ${params.filename}`,
  });

  return { method: 'share' };
}
