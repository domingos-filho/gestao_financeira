import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WalletAccessGate } from "../src/components/wallet-access-gate";
import { db } from "../src/lib/db";
import { mockApi, WALLET } from "./helpers";

const entry = { wallet: { id: WALLET, name: "Casa", membersCount: 1, accounts: [] }, role: "EDITOR" };

const open = () =>
  render(
    <MemoryRouter initialEntries={["/w"]}>
      <Routes>
        <Route path="/w" element={<WalletAccessGate walletId={WALLET}>{(wallet) => <p>dentro de {wallet.name}</p>}</WalletAccessGate>} />
        <Route path="/wallets" element={<p>lista de carteiras</p>} />
      </Routes>
    </MemoryRouter>
  );

describe("WalletAccessGate", () => {
  beforeEach(() => db.wallets.clear());
  afterEach(() => vi.unstubAllGlobals());

  it("opens a wallet that was not on this device yet", async () => {
    mockApi({ "GET /wallets": () => [entry] });
    open();
    expect(await screen.findByText("dentro de Casa")).toBeInTheDocument();
  });

  it("sends the person to the list when the server does not grant the wallet", async () => {
    mockApi({ "GET /wallets": () => [] });
    open();
    expect(await screen.findByText("lista de carteiras")).toBeInTheDocument();
  });

  it("closes a wallet whose access was removed", async () => {
    await db.wallets.put({ ...entry.wallet, role: entry.role } as never);
    mockApi({ "GET /wallets": () => [] });
    open();
    expect(await screen.findByText("lista de carteiras")).toBeInTheDocument();
  });
});
