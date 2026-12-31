import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildInvestmentsMap,
  computeInvestmentAllocation,
  computeInvestmentPositions,
  computePeriodInvestmentSummary,
  computePortfolioSummary,
  getInvestmentCategoryMeta,
} from '../src/utils/investments.ts';

describe('Cálculos de investimentos', () => {
  const baseInvestments = [
    {
      id: 'inv-cdb',
      name: 'Reserva CDB',
      category: 'fixed_income',
      institution: 'Nubank',
      current_balance: 5400.5,
      notes: 'Liquidez diária',
      is_archived: false,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'inv-fii',
      name: 'FIIs',
      category: 'real_estate',
      institution: 'BTG',
      current_balance: 2800.0,
      notes: null,
      is_archived: false,
      created_at: '2026-02-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'inv-stocks',
      name: 'Ações antigas',
      category: 'stocks',
      institution: 'Clear',
      current_balance: 1000.0,
      notes: null,
      is_archived: true,
      created_at: '2025-01-01T00:00:00.000Z',
      updated_at: '2026-06-01T00:00:00.000Z',
    },
  ];

  const baseMovements = [
    {
      id: 'm1',
      investment_id: 'inv-cdb',
      type: 'contribution',
      amount: 4000,
      date: '2026-11-05',
      notes: null,
      created_at: '2026-11-05T10:00:00.000Z',
    },
    {
      id: 'm2',
      investment_id: 'inv-cdb',
      type: 'contribution',
      amount: 1500,
      date: '2026-12-05',
      notes: 'Aporte mensal',
      created_at: '2026-12-05T10:00:00.000Z',
    },
    {
      id: 'm3',
      investment_id: 'inv-cdb',
      type: 'redemption',
      amount: 500,
      date: '2026-12-18',
      notes: 'Resgate parcial',
      created_at: '2026-12-18T10:00:00.000Z',
    },
    {
      id: 'm4',
      investment_id: 'inv-fii',
      type: 'contribution',
      amount: 3000,
      date: '2026-12-10',
      notes: null,
      created_at: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'm5',
      investment_id: 'inv-stocks',
      type: 'contribution',
      amount: 900,
      date: '2025-06-01',
      notes: null,
      created_at: '2025-06-01T10:00:00.000Z',
    },
  ];

  it('calcula posições individuais, rendimento positivo e negativo', () => {
    const positions = computeInvestmentPositions(baseInvestments, baseMovements);
    assert.equal(positions.length, 3);

    // Ordenado por saldo desc: CDB (5400.5), FII (2800), Ações arquivadas (1000)
    assert.equal(positions[0].investment.id, 'inv-cdb');
    assert.equal(positions[0].totalContributions, 5500);
    assert.equal(positions[0].totalRedemptions, 500);
    assert.equal(positions[0].netInvested, 5000);
    assert.equal(positions[0].returnAmount, 400.5);
    assert.equal(positions[0].returnPct, 8.01);

    const fiiPos = positions.find((p) => p.investment.id === 'inv-fii');
    assert.equal(fiiPos.netInvested, 3000);
    assert.equal(fiiPos.returnAmount, -200);
    assert.equal(fiiPos.returnPct, -6.67);

    // Ativo arquivado não entra na participação da carteira ativa
    const archivedPos = positions.find((p) => p.investment.id === 'inv-stocks');
    assert.equal(archivedPos.portfolioSharePct, 0);
  });

  it('consolida patrimônio ignorando ativos arquivados', () => {
    const positions = computeInvestmentPositions(baseInvestments, baseMovements);
    const summary = computePortfolioSummary(positions);

    assert.equal(summary.activeCount, 2);
    assert.equal(summary.archivedCount, 1);
    assert.equal(summary.totalBalance, 8200.5);
    assert.equal(summary.totalContributions, 8500);
    assert.equal(summary.totalRedemptions, 500);
    assert.equal(summary.totalNetInvested, 8000);
    assert.equal(summary.totalReturn, 200.5);
    assert.equal(summary.totalReturnPct, 2.51);
  });

  it('calcula alocação por classe apenas com ativos ativos', () => {
    const positions = computeInvestmentPositions(baseInvestments, baseMovements);
    const allocation = computeInvestmentAllocation(positions);

    assert.equal(allocation.length, 2);
    assert.equal(allocation[0].category, 'fixed_income');
    assert.equal(allocation[0].balance, 5400.5);
    assert.equal(allocation[0].percentage, 65.86);
    assert.equal(allocation[1].category, 'real_estate');
    assert.equal(allocation[1].balance, 2800);
    assert.equal(allocation[1].percentage, 34.14);
  });

  it('filtra aportes, resgates e líquido corretamente no período', () => {
    const dec = computePeriodInvestmentSummary(
      baseMovements,
      '2026-12-01',
      '2026-12-31'
    );
    assert.deepEqual(dec, {
      contributions: 4500,
      redemptions: 500,
      netInvested: 4000,
      movementCount: 3,
    });

    // Saldo livre após aportes = (Receitas - Gastos) - Aplicado líquido no período
    const income = 8000;
    const expenses = 3200;
    const balance = income - expenses;
    const freeBalance = balance - dec.netInvested;
    assert.equal(balance, 4800);
    assert.equal(freeBalance, 800);
  });

  it('lida com carteira vazia, resgate maior que aporte e metadados desconhecidos', () => {
    const emptyPositions = computeInvestmentPositions([], []);
    assert.deepEqual(computePortfolioSummary(emptyPositions), {
      totalBalance: 0,
      totalContributions: 0,
      totalRedemptions: 0,
      totalNetInvested: 0,
      totalReturn: 0,
      totalReturnPct: null,
      activeCount: 0,
      archivedCount: 0,
    });
    assert.deepEqual(computeInvestmentAllocation(emptyPositions), []);

    const overRedemption = computePeriodInvestmentSummary(
      [
        {
          id: 'r1',
          investment_id: 'inv-1',
          type: 'redemption',
          amount: 1000,
          date: '2026-12-02',
          notes: null,
          created_at: '2026-12-02T10:00:00.000Z',
        },
        {
          id: 'c1',
          investment_id: 'inv-1',
          type: 'contribution',
          amount: 300,
          date: '2026-12-03',
          notes: null,
          created_at: '2026-12-03T10:00:00.000Z',
        },
      ],
      '2026-12-01',
      '2026-12-31'
    );
    assert.equal(overRedemption.netInvested, -700);

    const positionsNoContrib = computeInvestmentPositions(
      [
        {
          ...baseInvestments[0],
          current_balance: 500,
        },
      ],
      []
    );
    assert.equal(positionsNoContrib[0].returnPct, null);
    assert.equal(getInvestmentCategoryMeta('desconhecida').key, 'other');
    assert.equal(buildInvestmentsMap(baseInvestments).get('inv-fii')?.name, 'FIIs');
  });
});
