import { ChevronDown, Plus, Settings } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { WalletLocal } from "@/lib/db";
import { analysisNav, isRouteActive, lastWallet, walletNav, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useWallets } from "@/lib/wallets";
import { BrandMark } from "./brand-logo";
import { ThemeButton } from "./theme-toggle";

type LinkProps = NavItem & { active: boolean; attention?: boolean };

const Dot = () => <span role="img" aria-label="precisa de atenção" className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-bar-over" />;

function RailLink({ href, label, Icon, active, attention }: LinkProps) {
  return (
    <Link
      to={href}
      aria-current={active ? "page" : undefined}
      className={cn("flex h-11 items-center gap-3 rounded px-3 transition-colors duration-150", active ? "bg-action-soft font-bold text-action" : "text-muted hover:bg-well hover:text-ink")}
    >
      <span className="relative">
        <Icon className="h-5 w-5" aria-hidden />
        {attention && <Dot />}
      </span>
      {label}
    </Link>
  );
}

function TabLink({ href, label, Icon, active, attention }: LinkProps) {
  return (
    <Link
      to={href}
      aria-current={active ? "page" : undefined}
      className={cn("flex min-w-0 flex-1 flex-col items-center justify-center gap-1 pb-1.5 pt-2.5 text-[0.75rem] leading-none", active ? "font-bold text-action" : "text-muted")}
    >
      <span className="relative">
        <Icon className="h-6 w-6" strokeWidth={active ? 2.25 : 1.75} aria-hidden />
        {attention && <Dot />}
      </span>
      {label}
    </Link>
  );
}

function WalletSwitcher({ wallet, className }: { wallet: WalletLocal; className?: string }) {
  const { wallets } = useWallets();
  const navigate = useNavigate();
  if (wallets.length < 2) return <p className={cn("truncate text-base font-bold", className)}>{wallet.name}</p>;
  return (
    <div className={cn("relative", className)}>
      <select
        aria-label="Trocar de carteira"
        value={wallet.id}
        onChange={(event) => navigate(`/wallets/${event.target.value}`)}
        className="h-11 max-w-full appearance-none truncate [field-sizing:content] lg:w-full rounded bg-transparent pl-2 pr-8 text-base font-bold hover:bg-well"
      >
        {wallets.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.name}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 top-3.5 h-4 w-4 text-muted" aria-hidden />
    </div>
  );
}

type AppShellProps = { wallet?: WalletLocal; syncStatus?: ReactNode; syncNotice?: ReactNode; onCreate?: () => void; goalsNeedAttention?: boolean; children: ReactNode };

export function AppShell({ wallet: opened, syncStatus, syncNotice, onCreate, goalsNeedAttention, children }: AppShellProps) {
  const { pathname } = useLocation();
  const { wallets } = useWallets();
  // Em Ajustes nao ha carteira aberta, mas o menu continua levando de volta para a ultima.
  const wallet = opened ?? wallets.find((entry) => entry.id === lastWallet());
  const items = wallet ? walletNav(wallet.id).map((item) => ({ ...item, active: isRouteActive(pathname, item.href), attention: item.label === "Metas" && goalsNeedAttention })) : [];
  const analysis = wallet && analysisNav(wallet.id);
  const settings = { href: "/settings", label: "Ajustes", Icon: Settings, active: pathname === "/settings" };

  return (
    <div className="min-h-dvh lg:pl-60">
      <a href="#conteudo" className="sr-only z-50 rounded bg-action px-4 py-3 font-bold text-action-ink focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Ir para o conteúdo
      </a>

      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-line px-3 py-5 lg:flex">
        <div className="flex items-center justify-between pl-2">
          <Link to="/" className="rounded">
            <BrandMark />
          </Link>
          <ThemeButton />
        </div>
        {wallet && <WalletSwitcher wallet={wallet} className="mt-6 px-1" />}
        <nav aria-label="Principal" className="mt-3 grid gap-1">
          {items.map((item) => (
            <RailLink key={item.href} {...item} />
          ))}
          {analysis && <RailLink {...analysis} active={isRouteActive(pathname, analysis.href)} />}
        </nav>
        <nav aria-label="Conta" className="mt-auto">
          <RailLink {...settings} />
        </nav>
        {syncStatus && <div className="mt-3 border-t border-line px-3 pt-3 text-muted">{syncStatus}</div>}
      </aside>

      <header className="sticky top-0 z-20 bg-ground pt-[env(safe-area-inset-top)] lg:hidden">
        <div className="flex h-14 items-center gap-2 pl-4 pr-1.5">
          <Link to="/" className="rounded">
            <BrandMark wordmark={!wallet} />
          </Link>
          {wallet && <WalletSwitcher wallet={wallet} className="min-w-0" />}
          <div className="ml-auto flex">
            <ThemeButton />
            <Link to="/settings" aria-label="Ajustes" className="grid h-11 w-11 place-items-center rounded hover:bg-well">
              <Settings className="h-5 w-5" aria-hidden />
            </Link>
          </div>
        </div>
        {syncNotice}
      </header>

      <main id="conteudo" tabIndex={-1} className="mx-auto max-w-[60rem] px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-3 outline-none sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
        {children}
      </main>

      {wallet && (
        <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-sheet px-1 pb-[env(safe-area-inset-bottom)] lg:hidden">
          {items.slice(0, 2).map((item) => (
            <TabLink key={item.href} {...item} />
          ))}
          {onCreate && (
            <button type="button" onClick={onCreate} aria-label="Novo lançamento" className="mx-1 my-1.5 grid h-12 w-14 shrink-0 place-items-center rounded-lg bg-action text-action-ink transition-transform duration-150 active:scale-95">
              <Plus className="h-6 w-6" aria-hidden />
            </button>
          )}
          {items.slice(2).map((item) => (
            <TabLink key={item.href} {...item} />
          ))}
        </nav>
      )}
    </div>
  );
}
