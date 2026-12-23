import type { Config } from "tailwindcss";

const token = (name: string) => `var(--${name})`;

const config: Config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      ...Object.fromEntries(
        [
          "ground", "sheet", "raised", "well", "ink", "muted", "line", "control",
          "action", "action-ink", "action-soft",
          "income", "warn", "warn-soft", "danger", "danger-soft", "bar-warn", "bar-over"
        ].map((name) => [name, token(name)])
      )
    },
    fontFamily: { sans: ['"Figtree Variable"', "system-ui", "sans-serif"] },
    fontSize: {
      xs: ["0.8125rem", { lineHeight: "1.15rem" }],
      sm: ["0.9375rem", { lineHeight: "1.35rem" }],
      base: ["1.0625rem", { lineHeight: "1.6rem" }],
      lg: ["1.25rem", { lineHeight: "1.65rem" }],
      xl: ["1.5rem", { lineHeight: "1.85rem", letterSpacing: "-0.01em" }],
      "2xl": ["2.75rem", { lineHeight: "3rem", letterSpacing: "-0.03em" }]
    },
    borderRadius: { none: "0", sm: "8px", DEFAULT: "12px", lg: "18px", full: "9999px" },
    extend: { transitionTimingFunction: { out: "cubic-bezier(0.22, 1, 0.36, 1)" } }
  },
  plugins: []
};

export default config;
