/** An amount in whole dollars the way a language writes it, such as "$10" or "$ 10". */
export const dollars = (amount: number, language: string) =>
  new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    maximumFractionDigits: 0,
  }).format(amount);
