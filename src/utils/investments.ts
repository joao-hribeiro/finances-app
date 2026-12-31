import type {
  Investment,
  InvestmentAllocationItem,
  InvestmentCategory,
  InvestmentMovement,
  InvestmentPositionItem,
  PeriodInvestmentSummary,
  PortfolioSummary,
} from '@/types/finance';

export interface InvestmentCategoryMeta {
  key: InvestmentCategory;
  label: string;
  shortLabel: string;
  icon: string;
  color: string;
}

export const INVESTMENT_CATEGORIES: InvestmentCategoryMeta[] = [
  {
    key: 'fixed_income',
    label: 'Renda Fixa',
    shortLabel: 'Renda Fixa',
    icon: 'landmark',
    color: '#2563EB',
  },
  {
    key: 'stocks',
    label: 'Ações',
    shortLabel: 'Ações',
    icon: 'trending-up',
    color: '#059669',
  },
  {
    key: 'real_estate',
    label: 'Fundos Imobiliários',
    shortLabel: 'FIIs',
    icon: 'building-2',
    color: '#7C3AED',
  },
  {
    key: 'funds',
    label: 'Fundos',
    shortLabel: 'Fundos',
    icon: 'briefcase',
    color: '#0D9488',
  },
  {
    key: 'crypto',
    label: 'Criptomoedas',
    shortLabel: 'Cripto',
    icon: 'coins',
    color: '#D97706',
  },
  {
    key: 'pension',
    label: 'Previdência',
    shortLabel: 'Previdência',
    icon: 'shield',
    color: '#4F46E5',
  },
  {
    key: 'other',
    label: 'Outros',
    shortLabel: 'Outros',
    icon: 'circle-dot',
    color: '#64748B',
  },
];

const CATEGORY_META_MAP: Record<InvestmentCategory, InvestmentCategoryMeta> =
  INVESTMENT_CATEGORIES.reduce(
    (acc, item) => {
      acc[item.key] = item;
      return acc;
    },
    {} as Record<InvestmentCategory, InvestmentCategoryMeta>
  );

export function getInvestmentCategoryMeta(
  category: InvestmentCategory | string | null | undefined
): InvestmentCategoryMeta {
  if (category && category in CATEGORY_META_MAP) {
    return CATEGORY_META_MAP[category as InvestmentCategory];
  }
  return CATEGORY_META_MAP.other;
}

export function buildInvestmentsMap(investments: Investment[]): Map<string, Investment> {
  const map = new Map<string, Investment>();
  for (const inv of investments) {
    map.set(inv.id, inv);
  }
  return map;
}

export function computeInvestmentPositions(
  investments: Investment[],
  movements: InvestmentMovement[]
): InvestmentPositionItem[] {
  const totalsById = new Map<string, { contributions: number; redemptions: number }>();

  for (const mov of movements) {
    const entry = totalsById.get(mov.investment_id) ?? {
      contributions: 0,
      redemptions: 0,
    };
    const amount = Number(mov.amount) || 0;
    if (mov.type === 'contribution') {
      entry.contributions += amount;
    } else if (mov.type === 'redemption') {
      entry.redemptions += amount;
    }
    totalsById.set(mov.investment_id, entry);
  }

  let totalActiveBalance = 0;
  for (const inv of investments) {
    if (!inv.is_archived) {
      totalActiveBalance += Math.max(0, Number(inv.current_balance) || 0);
    }
  }

  const positions = investments.map((inv): InvestmentPositionItem => {
    const totals = totalsById.get(inv.id) ?? { contributions: 0, redemptions: 0 };
    const totalContributions = round2(totals.contributions);
    const totalRedemptions = round2(totals.redemptions);
    const netInvested = round2(totalContributions - totalRedemptions);
    const currentBalance = round2(Math.max(0, Number(inv.current_balance) || 0));
    const returnAmount = round2(currentBalance - netInvested);
    const returnPct =
      netInvested > 0 ? round2((returnAmount / netInvested) * 100) : null;
    const portfolioSharePct =
      !inv.is_archived && totalActiveBalance > 0
        ? round2((currentBalance / totalActiveBalance) * 100)
        : 0;

    return {
      investment: inv,
      totalContributions,
      totalRedemptions,
      netInvested,
      currentBalance,
      returnAmount,
      returnPct,
      portfolioSharePct,
    };
  });

  positions.sort((a, b) => {
    if (b.currentBalance !== a.currentBalance) {
      return b.currentBalance - a.currentBalance;
    }
    return a.investment.name.localeCompare(b.investment.name, 'pt-BR');
  });

  return positions;
}

export function computePortfolioSummary(
  positions: InvestmentPositionItem[]
): PortfolioSummary {
  let totalBalance = 0;
  let totalContributions = 0;
  let totalRedemptions = 0;
  let activeCount = 0;
  let archivedCount = 0;

  for (const pos of positions) {
    if (pos.investment.is_archived) {
      archivedCount += 1;
      continue;
    }
    activeCount += 1;
    totalBalance += pos.currentBalance;
    totalContributions += pos.totalContributions;
    totalRedemptions += pos.totalRedemptions;
  }

  totalBalance = round2(totalBalance);
  totalContributions = round2(totalContributions);
  totalRedemptions = round2(totalRedemptions);
  const totalNetInvested = round2(totalContributions - totalRedemptions);
  const totalReturn = round2(totalBalance - totalNetInvested);
  const totalReturnPct =
    totalNetInvested > 0 ? round2((totalReturn / totalNetInvested) * 100) : null;

  return {
    totalBalance,
    totalContributions,
    totalRedemptions,
    totalNetInvested,
    totalReturn,
    totalReturnPct,
    activeCount,
    archivedCount,
  };
}

export function computeInvestmentAllocation(
  positions: InvestmentPositionItem[]
): InvestmentAllocationItem[] {
  const byCategory = new Map<
    InvestmentCategory,
    { balance: number; count: number }
  >();

  let totalBalance = 0;

  for (const pos of positions) {
    if (pos.investment.is_archived) continue;
    if (pos.currentBalance <= 0) continue;
    const cat = pos.investment.category;
    const entry = byCategory.get(cat) ?? { balance: 0, count: 0 };
    entry.balance += pos.currentBalance;
    entry.count += 1;
    byCategory.set(cat, entry);
    totalBalance += pos.currentBalance;
  }

  if (totalBalance <= 0) return [];

  return Array.from(byCategory.entries())
    .map(([category, { balance, count }]) => {
      const meta = getInvestmentCategoryMeta(category);
      const roundedBalance = round2(balance);
      return {
        category,
        label: meta.shortLabel,
        color: meta.color,
        icon: meta.icon,
        balance: roundedBalance,
        percentage: round2((roundedBalance / totalBalance) * 100),
        count,
      };
    })
    .sort((a, b) => b.balance - a.balance);
}

export function computePeriodInvestmentSummary(
  movements: InvestmentMovement[],
  startDate: string,
  endDate: string
): PeriodInvestmentSummary {
  let contributions = 0;
  let redemptions = 0;
  let movementCount = 0;

  for (const mov of movements) {
    const movDate = mov.date.slice(0, 10);
    if (movDate < startDate || movDate > endDate) continue;
    const amount = Number(mov.amount) || 0;
    if (mov.type === 'contribution') {
      contributions += amount;
    } else if (mov.type === 'redemption') {
      redemptions += amount;
    }
    movementCount += 1;
  }

  const roundedContributions = round2(contributions);
  const roundedRedemptions = round2(redemptions);

  return {
    contributions: roundedContributions,
    redemptions: roundedRedemptions,
    netInvested: round2(roundedContributions - roundedRedemptions),
    movementCount,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
