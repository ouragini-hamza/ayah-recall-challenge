import { Link } from "@tanstack/react-router";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useStrings } from "@/lib/i18n";
import { StarMark } from "./star-mark";

const THEME_KEY = "hifz:theme";

const NAV = [
  { to: "/", key: "practice" },
  { to: "/history", key: "history" },
  { to: "/about", key: "about" },
] as const;

function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      window.localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      /* storage unavailable */
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={toggle}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      title={dark ? "Light theme" : "Dark theme"}
      className="size-9 rounded-full border border-border/70 bg-card/70 text-muted-foreground hover:border-gold/50 hover:text-heading"
    >
      {dark ? <Sun className="size-4 text-gold" /> : <Moon className="size-4" />}
    </Button>
  );
}

export function SiteShell({ children }: { children: ReactNode }) {
  const t = useStrings();
  return (
    <div className="relative flex min-h-screen flex-col bg-background">
      {/* Ambient emerald & gold radial wash across the upper viewport */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[34rem] bg-sanctuary-glow" aria-hidden="true" />

      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-card focus:px-4 focus:py-2 focus:shadow-elevated"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-3 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="group flex items-center gap-3 rounded-xl py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-gold/35 bg-gold-soft/75 text-gold shadow-sm transition-all duration-500 group-hover:border-gold/60 group-hover:shadow-soft sm:size-10">
              <StarMark className="size-6 transition-transform duration-500 group-hover:rotate-45 sm:size-7" />
            </span>
            <span className="flex flex-col leading-none">
              <span className="whitespace-nowrap font-display text-xl font-bold tracking-tight text-heading sm:text-2xl">
                {t.app.name}
              </span>
              <span lang="ar" dir="rtl" className="font-arabic text-xs text-muted-foreground sm:text-sm">
                {t.app.subtitleAr}
              </span>
            </span>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <nav
              aria-label="Main"
              className="flex items-center gap-0.5 rounded-full border border-border/70 bg-muted/65 p-1 shadow-inner"
            >
              {NAV.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  activeOptions={{ exact: item.to === "/" }}
                  className="rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition-all hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:bg-primary data-[status=active]:text-primary-foreground data-[status=active]:shadow-soft sm:px-4 sm:text-sm"
                >
                  {t.nav[item.key]}
                </Link>
              ))}
            </nav>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main id="main" className="relative z-10 flex-1">
        {children}
      </main>

      <footer className="relative z-10 mt-auto border-t border-border/60 bg-card/40">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-7 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <StarMark className="size-4 shrink-0 text-gold/80" />
            <span>{t.app.disclaimer}</span>
          </div>
          <Link
            to="/about"
            className="w-fit font-medium text-foreground/80 underline-offset-4 transition-colors hover:text-primary hover:underline"
          >
            {t.footer.source}
          </Link>
        </div>
      </footer>
    </div>
  );
}
