import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeButton, ThemeToggle } from "../src/components/theme-toggle";
import { applyTheme, getStoredTheme, isDark, watchSystemTheme } from "../src/lib/theme";

const system = { matches: false, listeners: new Set<() => void>(), addEventListener: (_: string, run: () => void) => system.listeners.add(run) };
const setSystem = (dark: boolean) => {
  system.matches = dark;
  system.listeners.forEach((run) => run());
};
const barColor = () => document.querySelector('meta[name="theme-color"]')?.getAttribute("content");

describe("tema", () => {
  beforeEach(() => {
    window.localStorage.clear();
    system.listeners.clear();
    system.matches = false;
    vi.stubGlobal("matchMedia", () => system);
    document.head.innerHTML = '<meta name="theme-color" content="#F4F5F7">';
    applyTheme("system");
    watchSystemTheme();
  });

  it("follows the phone while the app is open, and stops when someone chooses", () => {
    setSystem(true);
    expect(isDark()).toBe(true);
    expect(barColor()).toBe("#0B0D11");
    applyTheme("light");
    expect([isDark(), barColor()]).toEqual([false, "#F4F5F7"]);
    setSystem(false);
    setSystem(true);
    expect(isDark()).toBe(false);
  });

  it("the quick button flips the screen and goes back to automatic when it matches the phone", async () => {
    render(<><ThemeButton /><ThemeToggle /></>);
    await userEvent.click(screen.getByRole("button", { name: "Usar tema escuro" }));
    expect(getStoredTheme()).toBe("dark");
    expect(screen.getByRole("radio", { name: "Escuro" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Usar tema claro" }));
    expect(getStoredTheme()).toBe("system");
    act(() => setSystem(true));
    expect(screen.getByRole("button", { name: "Usar tema claro" })).toBeInTheDocument();
  });
});
