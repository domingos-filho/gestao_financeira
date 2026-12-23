import { CalendarClock, Home, List, Target, type LucideIcon } from "lucide-react";

export function isRouteActive(pathname: string, href: string) {
  return pathname === href;
}

export type NavItem = { href: string; label: string; Icon: LucideIcon };

export function walletNav(walletId: string): NavItem[] {
  const base = `/wallets/${walletId}`;
  return [
    { href: base, label: "Início", Icon: Home },
    { href: `${base}/transactions`, label: "Lançamentos", Icon: List },
    { href: `${base}/upcoming`, label: "Próximos", Icon: CalendarClock },
    { href: `${base}/goals`, label: "Metas", Icon: Target }
  ];
}

const LAST_WALLET = "uniconta.wallet";
export const rememberWallet = (id: string) => window.localStorage.setItem(LAST_WALLET, id);
export const lastWallet = () => window.localStorage.getItem(LAST_WALLET);
