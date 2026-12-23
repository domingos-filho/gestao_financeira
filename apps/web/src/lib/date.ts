export function parseDate(value?: string) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value?: string, locale = "pt-BR") {
  const date = parseDate(value);
  if (!date) {
    return "-";
  }
  return date.toLocaleDateString(locale);
}

const pad2 = (value: number) => String(value).padStart(2, "0");

/** Dia no fuso de quem usa. toISOString() viraria o dia as 21h no Brasil. */
export function toDateInput(date: Date | string = new Date()) {
  const value = typeof date === "string" ? new Date(date) : date;
  return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
}

export const currentMonth = () => toDateInput().slice(0, 7);

/** Datas sem hora ficam ao meio-dia UTC: continuam no mesmo dia em qualquer fuso brasileiro. */
export function dateInputToIso(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00.000Z`))
    ? `${value}T12:00:00.000Z`
    : null;
}

export function formatDayHeading(day: string) {
  const today = toDateInput();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === today) return "Hoje";
  if (day === toDateInput(yesterday)) return "Ontem";
  const date = new Date(`${day}T12:00:00`);
  const text = date.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const formatShortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

/** "2026-12" vira "dezembro de 2026"; no formato curto, "dez". */
export function formatMonth(month: string, style: "long" | "name" | "short" = "long") {
  const date = new Date(`${month}-01T12:00:00`);
  if (style === "long") return date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return date.toLocaleDateString("pt-BR", { month: style === "name" ? "long" : "short" }).replace(".", "");
}
