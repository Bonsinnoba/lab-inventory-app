export const CEDI_SYMBOL = 'GH₵';
export const LAB_CURRENCY = 'GHS';

const cediAmount = new Intl.NumberFormat('en-GH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCedis(value: number | string | null | undefined): string {
  const amount = Number(value ?? 0);
  return `${amount < 0 ? '-' : ''}${CEDI_SYMBOL}${cediAmount.format(Math.abs(amount))}`;
}
