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
