/** An amount in euros the way a language writes it: whole, such as "€ 1.140", or with cents when `cents` is set. */
export const euros = (amount: number, language: string, cents = false): string =>
  new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  }).format(amount);
