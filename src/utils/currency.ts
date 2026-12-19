function addThousandsSeparator(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatBRL(
  value: number,
  options?: { showSign?: boolean; hideSymbol?: boolean }
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const roundedCents = Math.round(safe * 100);
  const isNegative = roundedCents < 0;
  const absCents = Math.abs(roundedCents);
  const intPart = Math.floor(absCents / 100).toString();
  const decPart = (absCents % 100).toString().padStart(2, '0');
  const formattedNumber = `${addThousandsSeparator(intPart)},${decPart}`;
  const symbol = options?.hideSymbol ? '' : 'R$ ';

  if (isNegative) {
    return `-${symbol}${formattedNumber}`;
  }
  if (options?.showSign && roundedCents > 0) {
    return `+${symbol}${formattedNumber}`;
  }
  return `${symbol}${formattedNumber}`;
}

export function formatCompactBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';

  if (abs === 0) return 'R$ 0';
  if (abs >= 1000000) {
    const num = (abs / 1000000).toFixed(abs >= 10000000 ? 0 : 1).replace('.', ',');
    return `${sign}R$ ${num}M`;
  }
  if (abs >= 1000) {
    const num = (abs / 1000).toFixed(abs >= 10000 ? 0 : 1).replace('.', ',').replace(',0', '');
    return `${sign}R$ ${num}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
}

export function formatPercent(value: number, decimals = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toFixed(decimals).replace('.', ',')}%`;
}

export function parseInputToCents(raw: string): number {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (!digits) return 0;
  return parseInt(digits, 10);
}

export function centsToInputDisplay(cents: number): string {
  const safeCents = Math.max(0, Math.round(Number.isFinite(cents) ? cents : 0));
  if (safeCents === 0) return '';
  const intPart = Math.floor(safeCents / 100).toString();
  const decPart = (safeCents % 100).toString().padStart(2, '0');
  return `${addThousandsSeparator(intPart)},${decPart}`;
}

export function centsToAmount(cents: number): number {
  return Number((Math.round(cents) / 100).toFixed(2));
}

export function amountToCents(amount: number): number {
  const safe = Number.isFinite(amount) ? amount : 0;
  return Math.round(safe * 100);
}
