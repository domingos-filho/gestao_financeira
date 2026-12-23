import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SyncIndicator, SyncNotice } from "../src/components/sync-indicator";

describe("SyncNotice", () => {
  it("stays quiet when all is well and offers a retry when it is not", () => {
    const { container, rerender } = render(<SyncNotice failed={false} pendingCount={2} runSync={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    const retry = vi.fn();
    rerender(<SyncNotice failed pendingCount={2} runSync={retry} />);
    expect(screen.getByRole("status")).toHaveTextContent("2 alterações estão salvas aqui.");
    screen.getByRole("button", { name: "Tentar de novo" }).click();
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe("SyncIndicator", () => {
  it("shows the last sync timestamp and success state", () => {
    const lastSyncAt = "2026-07-12T10:15:00";
    const formatted = new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(new Date(lastSyncAt));

    const { container } = render(
      <SyncIndicator
        status="idle"
        lastSyncAt={lastSyncAt}
        lastSyncResult="success"
        runSync={vi.fn()}
        compact
      />
    );

    expect(screen.getByText((content) => content.includes(formatted))).toBeInTheDocument();
    expect(container.querySelector('[data-sync-result="success"]')).toBeInTheDocument();
  });

  it("shows an error state and spins the sync button while syncing", () => {
    const { container } = render(
      <SyncIndicator
        status="syncing"
        lastSyncAt="2026-07-12T10:15:00"
        lastSyncResult="error"
        runSync={vi.fn()}
        compact
      />
    );

    expect(container.querySelector('[data-sync-result="error"]')).toBeInTheDocument();

    const button = screen.getByRole("button", { name: /sincronizar/i });
    const icon = button.querySelector("svg");
    expect(icon).toHaveClass("animate-spin");
  });
});
