export const THEME_STORAGE_KEY = "uniconta.theme";
export type ThemeMode = "light" | "dark" | "system";

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");

export function getStoredTheme(): ThemeMode {
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : "system";
}

export const isDark = () => document.documentElement.classList.contains("dark");

/** A barra de status do celular usa a mesma cor do fundo da tela. Os valores repetem --ground. */
function paint() {
  const mode = getStoredTheme();
  const dark = mode === "dark" || (mode === "system" && systemDark().matches);
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0B0D11" : "#F4F5F7");
  window.dispatchEvent(new Event("uniconta:theme"));
}

export function applyTheme(mode: ThemeMode) {
  if (mode === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
  else window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  if (document.startViewTransition) document.startViewTransition(paint);
  else paint();
}

/** Botao rapido: vai para o oposto do que esta na tela. Se isso for o do aparelho, volta a acompanha-lo. */
export function toggleTheme() {
  const next = isDark() ? "light" : "dark";
  applyTheme((next === "dark") === systemDark().matches ? "system" : next);
}

/** O celular pode trocar de tema sozinho ao anoitecer, com o app aberto. */
export function watchSystemTheme() {
  systemDark().addEventListener("change", paint);
}
