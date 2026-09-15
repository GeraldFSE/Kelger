import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#111111",
        destructive: "hsl(0 84.2% 60.2%)",
        "ink-soft": "#555555",
        canvas: "#f5f5f5",
        panel: "#FFFFFF",
        mist: "#d8d8d8",
        signal: "#111111",
        citrus: "#666666",
        coral: "#444444",
      },
      fontFamily: {
        display: ["var(--font-display)", "ui-sans-serif", "system-ui"],
        interface: ["var(--font-interface)", "ui-sans-serif", "system-ui"],
        utility: ["var(--font-utility)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        panel: "0 12px 30px rgb(0 0 0 / 0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
