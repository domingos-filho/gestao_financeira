import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../src/lib/auth";
import { api } from "../src/lib/api";
import { db } from "../src/lib/db";
import { failure, mockApi, row } from "./helpers";

const maria = { id: "user-1", email: "maria@example.com", name: "Maria", role: "MEMBER", defaultWalletId: "wallet-1" };

function Harness() {
  const { login, logout, user, loading, missingSetup } = useAuth();
  return (
    <div>
      <div data-testid="status">{missingSetup ? `setup:${missingSetup.join()}` : loading ? "loading" : (user?.name ?? "signed-out")}</div>
      <button type="button" onClick={() => void login("maria@example.com", "uma frase longa")}>login</button>
      <button type="button" onClick={() => void logout().catch(() => undefined)}>logout</button>
      <button type="button" onClick={() => void api("/wallets").catch(() => undefined)}>call</button>
    </div>
  );
}

const start = () => render(<AuthProvider><Harness /></AuthProvider>);
const status = (text: string) => waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent(text));

describe("AuthProvider", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await db.transactions.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("signs in and never keeps a token or password in the browser storage", async () => {
    const fetchMock = mockApi({
      "GET /auth/session": () => failure(401, "UNAUTHENTICATED"),
      "POST /auth/login": () => ({ user: maria })
    });
    start();
    await status("signed-out");
    await userEvent.click(screen.getByText("login"));
    await status("Maria");

    expect(fetchMock.mock.calls[1]?.[1]?.credentials).toBe("same-origin");
    const stored = JSON.stringify({ ...window.localStorage });
    expect(stored).not.toMatch(/token|uma frase longa/i);
  });

  it("restores the session from the HttpOnly cookie", async () => {
    mockApi({ "GET /auth/session": () => ({ user: maria }) });
    start();
    await status("Maria");
  });

  it("keeps working offline with the last user of this device", async () => {
    window.localStorage.setItem("uniconta.user", JSON.stringify(maria));
    window.localStorage.setItem("uniconta.owner", maria.id);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    start();
    await status("Maria");
  });

  it("returns to login when the server says the session ended, keeping unsent data", async () => {
    await db.transactions.put(row());
    window.localStorage.setItem("uniconta.owner", maria.id);
    mockApi({ "GET /auth/session": () => ({ user: maria }), "GET /wallets": () => failure(401, "UNAUTHENTICATED") });
    start();
    await status("Maria");
    await userEvent.click(screen.getByText("call"));
    await status("signed-out");
    expect(await db.transactions.count()).toBe(1);
  });

  it("erases the previous person's data when someone else signs in", async () => {
    await db.transactions.put(row());
    window.localStorage.setItem("uniconta.owner", "outra-pessoa");
    mockApi({ "GET /auth/session": () => ({ user: maria }) });
    start();
    await status("Maria");
    expect(await db.transactions.count()).toBe(0);
  });

  it("erases local data on logout, but not when the server could not be reached", async () => {
    await db.transactions.put(row());
    window.localStorage.setItem("uniconta.owner", maria.id);
    let online = false;
    mockApi({
      "GET /auth/session": () => ({ user: maria }),
      "POST /auth/logout": () => {
        if (!online) throw new TypeError("offline");
        return new Response(null, { status: 204 });
      }
    });
    start();
    await status("Maria");
    await userEvent.click(screen.getByText("logout"));
    await status("Maria");
    expect(await db.transactions.count()).toBe(1);

    online = true;
    await userEvent.click(screen.getByText("logout"));
    await status("signed-out");
    expect(await db.transactions.count()).toBe(0);
    expect(window.localStorage.getItem("uniconta.user")).toBeNull();
  });

  it("reports what is missing in the server setup", async () => {
    mockApi({ "GET /auth/session": () => failure(503, "SETUP_REQUIRED", { missing: ["DB"] }) });
    start();
    await status("setup:DB");
  });
});
