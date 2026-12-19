import type { DateRange, PeriodPreset } from '../types/finance';

export const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export const MONTH_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

export function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export function getTodayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function getYesterdayIsoDate(): string {
  const now = new Date();
  now.setDate(now.getDate() - 1);
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

export function parseMonthKey(monthKey: string): { year: number; month: number } {
  const [yStr, mStr] = monthKey.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  return { year, month };
}

export function formatMonthLabel(monthKey: string): string {
  const { year, month } = parseMonthKey(monthKey);
  return `${MONTH_NAMES_PT[month - 1]} ${year}`;
}

export function formatMonthShort(monthKey: string, includeYear = false): string {
  const { year, month } = parseMonthKey(monthKey);
  const short = MONTH_SHORT_PT[month - 1];
  return includeYear ? `${short}/${year.toString().slice(-2)}` : short;
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const { year, month } = parseMonthKey(monthKey);
  const totalMonths = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth0 = ((totalMonths % 12) + 12) % 12;
  return `${nextYear}-${pad2(nextMonth0 + 1)}`;
}

export function getMonthRange(monthKey: string): { start: string; end: string } {
  const { year, month } = parseMonthKey(monthKey);
  const lastDay = daysInMonth(year, month - 1);
  return {
    start: `${year}-${pad2(month)}-01`,
    end: `${year}-${pad2(month)}-${pad2(lastDay)}`,
  };
}

export function getLastNMonthKeys(endMonthKey: string, count: number): string[] {
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    keys.push(shiftMonthKey(endMonthKey, -i));
  }
  return keys;
}

export function getMonthKeyFromIsoDate(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export function clampDayToMonth(year: number, month1: number, desiredDay: number): number {
  const maxDay = daysInMonth(year, month1 - 1);
  return Math.max(1, Math.min(desiredDay, maxDay));
}

export function addMonthsToIsoDate(isoDate: string, monthsToAdd: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const targetMonthKey = shiftMonthKey(`${year}-${pad2(month)}`, monthsToAdd);
  const { year: tYear, month: tMonth } = parseMonthKey(targetMonthKey);
  const clampedDay = clampDayToMonth(tYear, tMonth, day);
  return `${tYear}-${pad2(tMonth)}-${pad2(clampedDay)}`;
}

export function buildDateInMonth(monthKey: string, day: number): string {
  const { year, month } = parseMonthKey(monthKey);
  const clampedDay = clampDayToMonth(year, month, day);
  return `${year}-${pad2(month)}-${pad2(clampedDay)}`;
}

export function isoToBrDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function maskBrDateInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function brDateToIso(brDate: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(brDate.trim());
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  if (year < 1900 || year > 2100) return null;
  if (month < 1 || month > 12) return null;
  const maxDay = daysInMonth(year, month - 1);
  if (day < 1 || day > maxDay) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function formatDateHeaderPt(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const day = parseInt(match[3], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[1], 10);
  const monthName = MONTH_NAMES_PT[month - 1]?.toLowerCase() ?? '';
  const today = getTodayIsoDate();
  const yesterday = getYesterdayIsoDate();
  const currentYear = new Date().getFullYear();
  const datePart = year === currentYear ? `${day} de ${monthName}` : `${day} de ${monthName} ${year}`;

  if (isoDate.slice(0, 10) === today) return `Hoje · ${datePart}`;
  if (isoDate.slice(0, 10) === yesterday) return `Ontem · ${datePart}`;
  return datePart;
}

export function parseIsoDate(isoDate: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (year < 1900 || year > 2100) return null;
  if (month < 1 || month > 12) return null;
  const maxDay = daysInMonth(year, month - 1);
  if (day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return isoDate;
  const dt = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function diffDaysInclusive(startIso: string, endIso: string): number {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) return 0;
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  if (endMs < startMs) return 0;
  return Math.round((endMs - startMs) / 86400000) + 1;
}

export function getMonthKeysBetweenMonths(
  startMonthKey: string,
  endMonthKey: string,
  maxMonths = 240
): string[] {
  if (startMonthKey > endMonthKey) return [];
  const keys: string[] = [];
  let cursor = startMonthKey;
  let guard = 0;
  while (cursor <= endMonthKey && guard < maxMonths) {
    keys.push(cursor);
    cursor = shiftMonthKey(cursor, 1);
    guard += 1;
  }
  return keys;
}

export function getMonthKeysBetween(startIso: string, endIso: string): string[] {
  if (!startIso || !endIso || startIso > endIso) return [];
  return getMonthKeysBetweenMonths(
    getMonthKeyFromIsoDate(startIso),
    getMonthKeyFromIsoDate(endIso)
  );
}

export function isFullMonthRange(startIso: string, endIso: string): boolean {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) return false;
  if (startIso > endIso) return false;
  const lastDayOfEnd = daysInMonth(end.year, end.month - 1);
  return start.day === 1 && end.day === lastDayOfEnd;
}

export function isSingleFullMonth(startIso: string, endIso: string): string | null {
  if (!isFullMonthRange(startIso, endIso)) return null;
  const startKey = getMonthKeyFromIsoDate(startIso);
  const endKey = getMonthKeyFromIsoDate(endIso);
  return startKey === endKey ? startKey : null;
}

const ORDERED_PRESETS: Exclude<PeriodPreset, 'custom'>[] = [
  'this_month',
  'last_month',
  'last_7_days',
  'last_30_days',
  'last_3_months',
  'last_6_months',
  'this_year',
  'last_year',
];

export function buildDateRangeForPreset(
  preset: Exclude<PeriodPreset, 'custom'>,
  referenceDateIso?: string
): DateRange {
  const today = referenceDateIso ? referenceDateIso.slice(0, 10) : getTodayIsoDate();
  const parsedToday = parseIsoDate(today) ?? parseIsoDate(getTodayIsoDate())!;
  const currentMonth = toIsoDate(parsedToday.year, parsedToday.month, 1).slice(0, 7);

  switch (preset) {
    case 'this_month': {
      const { start, end } = getMonthRange(currentMonth);
      return { startDate: start, endDate: end, preset };
    }
    case 'last_month': {
      const { start, end } = getMonthRange(shiftMonthKey(currentMonth, -1));
      return { startDate: start, endDate: end, preset };
    }
    case 'last_7_days': {
      return { startDate: addDaysToIsoDate(today, -6), endDate: today, preset };
    }
    case 'last_30_days': {
      return { startDate: addDaysToIsoDate(today, -29), endDate: today, preset };
    }
    case 'last_3_months': {
      const start = getMonthRange(shiftMonthKey(currentMonth, -2)).start;
      const end = getMonthRange(currentMonth).end;
      return { startDate: start, endDate: end, preset };
    }
    case 'last_6_months': {
      const start = getMonthRange(shiftMonthKey(currentMonth, -5)).start;
      const end = getMonthRange(currentMonth).end;
      return { startDate: start, endDate: end, preset };
    }
    case 'this_year': {
      const start = `${parsedToday.year}-01-01`;
      const end = getMonthRange(currentMonth).end;
      return { startDate: start, endDate: end, preset };
    }
    case 'last_year': {
      const prevYear = parsedToday.year - 1;
      return { startDate: `${prevYear}-01-01`, endDate: `${prevYear}-12-31`, preset };
    }
  }
}

export function detectPresetForRange(
  startDate: string,
  endDate: string,
  referenceDateIso?: string
): PeriodPreset {
  for (const preset of ORDERED_PRESETS) {
    const candidate = buildDateRangeForPreset(preset, referenceDateIso);
    if (candidate.startDate === startDate && candidate.endDate === endDate) {
      return preset;
    }
  }
  return 'custom';
}

export function shiftDateRange(
  range: DateRange,
  direction: -1 | 1,
  referenceDateIso?: string
): DateRange {
  if (isFullMonthRange(range.startDate, range.endDate)) {
    const startMonth = getMonthKeyFromIsoDate(range.startDate);
    const endMonth = getMonthKeyFromIsoDate(range.endDate);
    const monthCount = getMonthKeysBetweenMonths(startMonth, endMonth).length || 1;
    const nextStartMonth = shiftMonthKey(startMonth, direction * monthCount);
    const nextEndMonth = shiftMonthKey(endMonth, direction * monthCount);
    const nextStart = getMonthRange(nextStartMonth).start;
    const nextEnd = getMonthRange(nextEndMonth).end;
    return {
      startDate: nextStart,
      endDate: nextEnd,
      preset: detectPresetForRange(nextStart, nextEnd, referenceDateIso),
    };
  }

  const days = diffDaysInclusive(range.startDate, range.endDate) || 1;
  const nextStart = addDaysToIsoDate(range.startDate, direction * days);
  const nextEnd = addDaysToIsoDate(range.endDate, direction * days);
  return {
    startDate: nextStart,
    endDate: nextEnd,
    preset: detectPresetForRange(nextStart, nextEnd, referenceDateIso),
  };
}

export function formatDateRangeLabel(
  range: DateRange,
  options?: { compact?: boolean }
): string {
  const compact = Boolean(options?.compact);
  const singleMonth = isSingleFullMonth(range.startDate, range.endDate);
  if (singleMonth) {
    return formatMonthLabel(singleMonth);
  }
  if (range.preset === 'last_7_days') return 'Últimos 7 dias';
  if (range.preset === 'last_30_days') return 'Últimos 30 dias';

  const start = parseIsoDate(range.startDate);
  const end = parseIsoDate(range.endDate);
  if (!start || !end) {
    return `${isoToBrDate(range.startDate)} – ${isoToBrDate(range.endDate)}`;
  }

  if (isFullMonthRange(range.startDate, range.endDate)) {
    if (start.year === end.year && start.month === 1 && end.month === 12) {
      return `Ano ${start.year}`;
    }
    if (start.year === end.year) {
      return `${MONTH_SHORT_PT[start.month - 1]} – ${MONTH_SHORT_PT[end.month - 1]} ${start.year}`;
    }
    const startKey = getMonthKeyFromIsoDate(range.startDate);
    const endKey = getMonthKeyFromIsoDate(range.endDate);
    return `${formatMonthShort(startKey, true)} – ${formatMonthShort(endKey, true)}`;
  }

  if (range.startDate === range.endDate) {
    return isoToBrDate(range.startDate);
  }

  const d1 = pad2(start.day);
  const m1 = pad2(start.month);
  const d2 = pad2(end.day);
  const m2 = pad2(end.month);

  if (start.year === end.year) {
    return compact
      ? `${d1}/${m1} – ${d2}/${m2}`
      : `${d1}/${m1} – ${d2}/${m2}/${start.year}`;
  }
  return `${d1}/${m1}/${String(start.year).slice(-2)} – ${d2}/${m2}/${String(end.year).slice(-2)}`;
}

export function formatDateRangeDetail(startDate: string, endDate: string): string {
  if (startDate === endDate) return isoToBrDate(startDate);
  return `${isoToBrDate(startDate)} a ${isoToBrDate(endDate)}`;
}

export function getCalendarGridDays(
  year: number,
  month1: number
): Array<{ iso: string; day: number; inMonth: boolean }> {
  const firstOfMonth = new Date(year, month1 - 1, 1);
  const startWeekday = firstOfMonth.getDay(); // 0 = Sunday
  const totalInMonth = daysInMonth(year, month1 - 1);
  const totalCells = startWeekday + totalInMonth > 35 ? 42 : 35;

  const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dt = new Date(year, month1 - 1, 1 - startWeekday + i);
    const cellYear = dt.getFullYear();
    const cellMonth = dt.getMonth() + 1;
    const cellDay = dt.getDate();
    cells.push({
      iso: toIsoDate(cellYear, cellMonth, cellDay),
      day: cellDay,
      inMonth: cellYear === year && cellMonth === month1,
    });
  }
  return cells;
}
