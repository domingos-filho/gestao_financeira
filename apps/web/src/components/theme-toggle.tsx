import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { applyTheme, getStoredTheme, isDark, toggleTheme } from "@/lib/theme";
import { Button } from "./ui/button";
import { Segmented } from "./ui/segmented";

const subscribe = (notify: () => void) => {
  window.addEventListener("uniconta:theme", notify);
  return () => window.removeEventListener("uniconta:theme", notify);
};

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getStoredTheme);
  return (
    <Segmented
      label="Tema"
      value={theme}
      onChange={applyTheme}
      options={[
        { value: "system", label: "Automático" },
        { value: "light", label: "Claro" },
        { value: "dark", label: "Escuro" }
      ]}
    />
  );
}

export function ThemeButton() {
  const dark = useSyncExternalStore(subscribe, isDark);
  const Icon = dark ? Sun : Moon;
  return (
    <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={dark ? "Usar tema claro" : "Usar tema escuro"}>
      <Icon className="h-5 w-5" aria-hidden />
    </Button>
  );
}
