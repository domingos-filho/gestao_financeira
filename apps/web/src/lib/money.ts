const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

export const formatMoney = (cents: number) => currency.format(cents / 100).replace("-", "−");
export const formatMoneyInput = (cents: number) => (cents ? decimal.format(cents / 100) : "");
export const formatMoneyCompact = (cents: number) => compact.format(cents / 100).replace("-", "−");

/** Digitar "1234" vira 12,34: so os digitos contam, entao "1.234" nunca vira R$ 1,23. */
export function parseMoneyInput(text: string) {
  const digits = text.replace(/\D/g, "").slice(0, 12);
  return digits ? Number(digits) : 0;
}
