import type { LucideIcon } from "lucide-react";
import {
  Baby, BookOpen, Briefcase, Car, CreditCard, Dumbbell, Fuel, Gift, HeartPulse, Home, PawPrint, Plane, Shirt,
  ShoppingCart, Smartphone, Sparkles, Tag, Ticket, Utensils, Zap
} from "lucide-react";

export type CategoryIconOption = {
  value: string;
  label: string;
  Icon: LucideIcon;
};

export const CATEGORY_ICON_OPTIONS: CategoryIconOption[] = [
  { value: "tag", label: "Geral", Icon: Tag },
  { value: "shopping-cart", label: "Compras", Icon: ShoppingCart },
  { value: "credit-card", label: "Cartão", Icon: CreditCard },
  { value: "utensils", label: "Refeições", Icon: Utensils },
  { value: "home", label: "Casa", Icon: Home },
  { value: "zap", label: "Contas da casa", Icon: Zap },
  { value: "car", label: "Transporte", Icon: Car },
  { value: "fuel", label: "Combustível", Icon: Fuel },
  { value: "heart-pulse", label: "Saúde", Icon: HeartPulse },
  { value: "dumbbell", label: "Exercício", Icon: Dumbbell },
  { value: "book-open", label: "Educação", Icon: BookOpen },
  { value: "baby", label: "Filhos", Icon: Baby },
  { value: "paw-print", label: "Animais", Icon: PawPrint },
  { value: "shirt", label: "Roupas", Icon: Shirt },
  { value: "smartphone", label: "Telefone", Icon: Smartphone },
  { value: "plane", label: "Viagem", Icon: Plane },
  { value: "gift", label: "Presentes", Icon: Gift },
  { value: "briefcase", label: "Trabalho", Icon: Briefcase },
  { value: "ticket", label: "Lazer", Icon: Ticket },
  { value: "sparkles", label: "Extra", Icon: Sparkles }
];

export const CATEGORY_COLORS = [
  { value: "#2F6BFF", label: "Azul" },
  { value: "#0E8C99", label: "Petróleo" },
  { value: "#1F9D6B", label: "Verde" },
  { value: "#C77700", label: "Âmbar" },
  { value: "#C2571F", label: "Laranja" },
  { value: "#CF4585", label: "Rosa" },
  { value: "#7C5CE0", label: "Violeta" },
  { value: "#6B7280", label: "Cinza" }
];

const CATEGORY_ICON_MAP = new Map(CATEGORY_ICON_OPTIONS.map((option) => [option.value, option.Icon]));

export function getCategoryIcon(value?: string | null): LucideIcon {
  return CATEGORY_ICON_MAP.get(value ?? "") ?? Tag;
}
