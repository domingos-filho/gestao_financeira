import { CategoryType } from "./enums";

/** Poucas e do dia a dia. "Contas da casa" e "Cartão de crédito" existem para receber metas proprias. */
export const DEFAULT_CATEGORIES = [
  { name: "Salário", type: CategoryType.INCOME, color: "#1F9D6B", icon: "briefcase", sortOrder: 1 },
  { name: "Renda extra", type: CategoryType.INCOME, color: "#2F6BFF", icon: "sparkles", sortOrder: 2 },
  { name: "Contas da casa", type: CategoryType.EXPENSE, color: "#2F6BFF", icon: "home", sortOrder: 1 },
  { name: "Cartão de crédito", type: CategoryType.EXPENSE, color: "#7C5CE0", icon: "credit-card", sortOrder: 2 },
  { name: "Mercado", type: CategoryType.EXPENSE, color: "#1F9D6B", icon: "shopping-cart", sortOrder: 3 },
  { name: "Alimentação", type: CategoryType.EXPENSE, color: "#C77700", icon: "utensils", sortOrder: 4 },
  { name: "Transporte", type: CategoryType.EXPENSE, color: "#0E8C99", icon: "car", sortOrder: 5 },
  { name: "Saúde", type: CategoryType.EXPENSE, color: "#CF4585", icon: "heart-pulse", sortOrder: 6 },
  { name: "Educação", type: CategoryType.EXPENSE, color: "#C2571F", icon: "book-open", sortOrder: 7 },
  { name: "Lazer", type: CategoryType.EXPENSE, color: "#6B7280", icon: "ticket", sortOrder: 8 }
];
