"use client";

import { Suspense, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useStoredValue } from "@/lib/useStoredValue";
import { EnvironmentStatus } from "./EnvironmentStatus";
import { FloatingNavigation, FloatingNavigationView } from "./FloatingNavigation";
import { GlobalSearch } from "./GlobalSearch";
import { IdentitySwitcher } from "./IdentitySwitcher";

const NAV_KEY = "careshield.navExpanded";

export function AppShell({ children }: { children: ReactNode }) {
  const [stored, setStored] = useStoredValue(NAV_KEY, "0");
  const expanded = stored === "1";
  const toggle = () => setStored(expanded ? "0" : "1");

  return (
    <div className="min-h-screen overflow-x-clip">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <Suspense fallback={<FloatingNavigationView expanded={expanded} onToggle={toggle} pathname="" />}>
        <FloatingNavigation expanded={expanded} onToggle={toggle} />
      </Suspense>
      <div
        className={cn(
          "transition-[padding] duration-200 ease-[var(--ease-lab)]",
          expanded ? "md:pl-[264px]" : "md:pl-[104px]",
        )}
      >
        <header className="sticky top-0 z-30 flex items-center gap-3 px-4 pt-4 pb-3 md:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[20px] sm:gap-3 border border-white/70 bg-white/70 px-3 py-2 shadow-[var(--shadow-panel)] backdrop-blur-xl">
            <GlobalSearch />
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <IdentitySwitcher />
              <EnvironmentStatus />
            </div>
          </div>
        </header>
        <main id="main" className="px-4 pb-28 md:px-6 md:pb-8">
          {children}
        </main>
      </div>
    </div>
  );
}
