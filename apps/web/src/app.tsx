import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { RequireAuth } from "./components/require-auth";
import { WalletLayout } from "./components/wallet-layout";
import { AuthProvider } from "./lib/auth";
import { ToastProvider } from "./lib/toast";
import { AnalysisPage } from "@/pages/analysis";
import { CategoriesPage } from "./pages/categories";
import { GoalsPage } from "./pages/goals";
import { LoginPage } from "./pages/login";
import { OverviewPage } from "./pages/overview";
import { SettingsPage } from "./pages/settings";
import { TransactionsPage } from "./pages/transactions";
import { UpcomingPage } from "./pages/upcoming";
import { UsersPage } from "./pages/users";
import { HomePage, WalletsPage } from "./pages/wallets";

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth />}>
              <Route index element={<HomePage />} />
              <Route path="/wallets" element={<WalletsPage />} />
              <Route path="/wallets/manage" element={<Navigate to="/wallets" replace />} />
              <Route path="/users" element={<UsersPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/wallets/:walletId" element={<WalletLayout />}>
                <Route index element={<OverviewPage />} />
                <Route path="transactions" element={<TransactionsPage />} />
                <Route path="analysis" element={<AnalysisPage />} />
                <Route path="upcoming" element={<UpcomingPage />} />
                <Route path="goals" element={<GoalsPage />} />
                <Route path="categories" element={<CategoriesPage />} />
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
