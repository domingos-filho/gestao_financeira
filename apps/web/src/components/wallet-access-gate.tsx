import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import type { WalletLocal } from "@/lib/db";
import { useWallets } from "@/lib/wallets";
import { LoadingScreen } from "./require-auth";

/** Conforto de navegacao apenas. Quem protege os dados e o servidor, em cada pedido. */
export function WalletAccessGate({ walletId, children }: { walletId: string; children: (wallet: WalletLocal) => ReactNode }) {
  const { wallets, loading, checking } = useWallets({ refresh: true });
  const wallet = wallets.find((entry) => entry.id === walletId);
  if (wallet) return <>{children(wallet)}</>;
  if (loading || checking) return <LoadingScreen />;
  return <Navigate to="/wallets" replace />;
}
