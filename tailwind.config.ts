import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./extension/**/*.{js,ts,jsx,tsx,html}",
  ],
  theme: {
    extend: {
      spacing: {
        /** Midpoint between h-7 (28px) and h-8 (32px) — filled CTA height. */
        7.5: "1.875rem",
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        brand: ["var(--font-geist-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        wordmark: ["'Duplet Rounded'", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
      },
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        brand: {
          DEFAULT: "hsl(var(--brand))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          "1": "hsl(var(--chart-1))",
          "2": "hsl(var(--chart-2))",
          "3": "hsl(var(--chart-3))",
          "4": "hsl(var(--chart-4))",
          "5": "hsl(var(--chart-5))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
      },
      transitionTimingFunction: {
        "apple-out": "var(--ease-apple-out)",
        "apple-snappy": "var(--ease-apple-snappy)",
        "apple-sheet": "var(--ease-apple-sheet)",
      },
      keyframes: {
        // prompt-kit Loader `wave` variant
        wave: {
          "0%, 100%": { transform: "scaleY(1)" },
          "50%": { transform: "scaleY(0.6)" },
        },
        // prompt-kit TextShimmer
        shimmer: {
          "0%": { backgroundPosition: "200% 50%" },
          "100%": { backgroundPosition: "-200% 50%" },
        },
        // Shared skeleton sweep (placeholder bars)
        "skeleton-shimmer": {
          "0%": { transform: "translateX(-100%)" },
          "100%": { transform: "translateX(100%)" },
        },
        // Matches WAVE_CYCLE_MS (1900) — dashed AI frame crawl
        "wavy-dash": {
          to: { strokeDashoffset: "-24" },
        },
      },
      animation: {
        wave: "wave 1.425s ease-in-out infinite",
        shimmer: "shimmer 2.85s infinite linear",
        "skeleton-shimmer": "skeleton-shimmer 1.4s ease-in-out infinite",
        "wavy-dash": "wavy-dash 1.9s linear infinite",
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
