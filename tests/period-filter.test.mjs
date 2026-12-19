import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addDaysToIsoDate,
  buildDateRangeForPreset,
  detectPresetForRange,
  diffDaysInclusive,
  formatDateRangeDetail,
  formatDateRangeLabel,
  getCalendarGridDays,
  getMonthKeysBetween,
  isFullMonthRange,
  isSingleFullMonth,
  shiftDateRange,
} from '../src/utils/dates.ts';

describe('Utilitários de filtro de período', () => {
  const REF_DATE = '2026-12-19';

  it('calcula todos os 8 atalhos com data de referência fixa', () => {
    assert.deepEqual(buildDateRangeForPreset('this_month', REF_DATE), {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      preset: 'this_month',
    });

    assert.deepEqual(buildDateRangeForPreset('last_month', REF_DATE), {
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      preset: 'last_month',
    });

    assert.deepEqual(buildDateRangeForPreset('last_7_days', REF_DATE), {
      startDate: '2026-12-13',
      endDate: '2026-12-19',
      preset: 'last_7_days',
    });

    assert.deepEqual(buildDateRangeForPreset('last_30_days', REF_DATE), {
      startDate: '2026-11-20',
      endDate: '2026-12-19',
      preset: 'last_30_days',
    });

    assert.deepEqual(buildDateRangeForPreset('last_3_months', REF_DATE), {
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      preset: 'last_3_months',
    });

    assert.deepEqual(buildDateRangeForPreset('last_6_months', REF_DATE), {
      startDate: '2026-07-01',
      endDate: '2026-12-31',
      preset: 'last_6_months',
    });

    assert.deepEqual(buildDateRangeForPreset('this_year', REF_DATE), {
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      preset: 'this_year',
    });

    assert.deepEqual(buildDateRangeForPreset('last_year', REF_DATE), {
      startDate: '2025-01-01',
      endDate: '2025-12-31',
      preset: 'last_year',
    });
  });

  it('lida corretamente com virada de ano e ano bissexto', () => {
    const leapRef = '2024-03-05';
    assert.deepEqual(buildDateRangeForPreset('last_month', leapRef), {
      startDate: '2024-02-01',
      endDate: '2024-02-29',
      preset: 'last_month',
    });
    assert.equal(addDaysToIsoDate('2024-02-28', 2), '2024-03-01');
    assert.equal(addDaysToIsoDate('2025-02-28', 1), '2025-03-01');

    const janRef = '2026-01-10';
    assert.deepEqual(buildDateRangeForPreset('last_month', janRef), {
      startDate: '2025-12-01',
      endDate: '2025-12-31',
      preset: 'last_month',
    });
    assert.deepEqual(buildDateRangeForPreset('last_3_months', janRef), {
      startDate: '2025-11-01',
      endDate: '2026-01-31',
      preset: 'last_3_months',
    });
  });

  it('detecta presets e faz shift para períodos mensais e diários', () => {
    const thisMonth = buildDateRangeForPreset('this_month', REF_DATE);
    const prevMonth = shiftDateRange(thisMonth, -1, REF_DATE);
    assert.deepEqual(prevMonth, {
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      preset: 'last_month',
    });
    assert.deepEqual(shiftDateRange(prevMonth, 1, REF_DATE), thisMonth);

    const last3 = buildDateRangeForPreset('last_3_months', REF_DATE);
    assert.deepEqual(shiftDateRange(last3, -1, REF_DATE), {
      startDate: '2026-07-01',
      endDate: '2026-09-30',
      preset: 'custom',
    });

    const last7 = buildDateRangeForPreset('last_7_days', REF_DATE);
    assert.deepEqual(shiftDateRange(last7, -1, REF_DATE), {
      startDate: '2026-12-06',
      endDate: '2026-12-12',
      preset: 'custom',
    });

    const last30 = buildDateRangeForPreset('last_30_days', REF_DATE);
    const prev30 = shiftDateRange(last30, -1, REF_DATE);
    assert.equal(diffDaysInclusive(prev30.startDate, prev30.endDate), 30);
    assert.equal(prev30.endDate, '2026-11-19');
    assert.equal(prev30.preset, 'custom');

    const custom = {
      startDate: '2026-05-10',
      endDate: '2026-05-14',
      preset: 'custom',
    };
    const nextCustom = shiftDateRange(custom, 1, REF_DATE);
    assert.deepEqual(nextCustom, {
      startDate: '2026-05-15',
      endDate: '2026-05-19',
      preset: 'custom',
    });

    assert.equal(detectPresetForRange('2026-12-01', '2026-12-31', REF_DATE), 'this_month');
    assert.equal(detectPresetForRange('2026-12-01', '2026-12-15', REF_DATE), 'custom');
  });

  it('retorna chaves de mês, dias inclusivos e flags de mês completo', () => {
    assert.deepEqual(getMonthKeysBetween('2026-11-15', '2027-02-02'), [
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    assert.deepEqual(getMonthKeysBetween('2026-12-10', '2026-11-10'), []);

    assert.equal(diffDaysInclusive('2026-12-01', '2026-12-01'), 1);
    assert.equal(diffDaysInclusive('2026-12-13', '2026-12-19'), 7);
    assert.equal(diffDaysInclusive('2026-12-19', '2026-12-13'), 0);

    assert.equal(isFullMonthRange('2026-12-01', '2026-12-31'), true);
    assert.equal(isFullMonthRange('2026-10-01', '2026-12-31'), true);
    assert.equal(isFullMonthRange('2026-10-02', '2026-12-31'), false);
    assert.equal(isSingleFullMonth('2026-12-01', '2026-12-31'), '2026-12');
    assert.equal(isSingleFullMonth('2026-11-01', '2026-12-31'), null);
  });

  it('formata rótulos e gera grade de calendário domingo-sábado', () => {
    assert.equal(
      formatDateRangeLabel(buildDateRangeForPreset('this_month', REF_DATE)),
      'Dezembro 2026'
    );
    assert.equal(
      formatDateRangeLabel(buildDateRangeForPreset('last_7_days', REF_DATE)),
      'Últimos 7 dias'
    );
    assert.equal(
      formatDateRangeLabel(buildDateRangeForPreset('last_30_days', REF_DATE)),
      'Últimos 30 dias'
    );
    assert.equal(
      formatDateRangeLabel(buildDateRangeForPreset('last_3_months', REF_DATE)),
      'Out – Dez 2026'
    );
    assert.equal(
      formatDateRangeLabel(buildDateRangeForPreset('last_year', REF_DATE)),
      'Ano 2025'
    );
    assert.equal(
      formatDateRangeLabel({
        startDate: '2025-11-01',
        endDate: '2026-01-31',
        preset: 'custom',
      }),
      'Nov/25 – Jan/26'
    );
    assert.equal(
      formatDateRangeLabel({
        startDate: '2026-05-10',
        endDate: '2026-05-20',
        preset: 'custom',
      }),
      '10/05 – 20/05/2026'
    );
    assert.equal(
      formatDateRangeLabel(
        { startDate: '2026-05-10', endDate: '2026-05-20', preset: 'custom' },
        { compact: true }
      ),
      '10/05 – 20/05'
    );
    assert.equal(
      formatDateRangeDetail('2026-10-01', '2026-12-31'),
      '01/10/2026 a 31/12/2026'
    );

    const dec2026 = getCalendarGridDays(2026, 12);
    assert.ok(dec2026.length === 35 || dec2026.length === 42);
    assert.equal(dec2026.filter((c) => c.inMonth).length, 31);
    assert.equal(dec2026[0].iso, '2026-11-29'); // domingo antes de 1/12/2026 (terça)
    assert.equal(dec2026[2].iso, '2026-12-01');
  });
});
