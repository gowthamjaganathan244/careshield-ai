"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, ChevronsRight, Settings, ShieldPlus } from "lucide-react";
import { cn } from "@/lib/cn";
import { NAV_ITEMS, isActive } from "./nav-items";
import { IdentityBadge } from "./IdentityBadge";

type Props = { expanded: boolean; onToggle: () => void };

/** Reads the current path (must render inside <Suspense> for dynamic routes). */
export function FloatingNavigation(props: Props) {
  const pathname = usePathname() ?? "/";
  return <FloatingNavigationView {...props} pathname={pathname} />;
}

/** Fixed, detached, rounded navigation rail (desktop/tablet) and floating dock (mobile). */
export function FloatingNavigationView({ expanded, onToggle, pathname }: Props & { pathname: string }) {

  return (
    <>
      <nav
        aria-label="Primary"
        className={cn(
          "fixed left-4 top-4 bottom-4 z-40 hidden md:flex flex-col",
          "rounded-[var(--radius-rail)] border border-white/70 bg-white/72 backdrop-blur-xl",
          "shadow-[var(--shadow-rail)] ring-1 ring-line/60",
          "transition-[width] duration-200 ease-[var(--ease-lab)]",
          expanded ? "w-[232px]" : "w-[72px]",
        )}
      >
        <div className={cn("flex items-center gap-3 px-4 pt-5 pb-4", !expanded && "justify-center px-0")}>
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-violet to-clinical text-white shadow-sm">
            <ShieldPlus className="size-5" strokeWidth={1.75} aria-hidden />
          </span>
          {expanded && (
            <span className="leading-tight">
              <span className="block text-[15px] font-semibold tracking-tight">CareShield AI</span>
              <span className="block text-[11px] text-slate-strong">The Privacy Laboratory</span>
            </span>
          )}
        </div>

        <ul className="mt-2 flex flex-1 flex-col gap-1 px-3">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item, pathname);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={expanded ? undefined : item.label}
                  title={expanded ? undefined : item.label}
                  className={cn(
                    "group flex h-11 items-center gap-3 rounded-2xl px-3 text-[13.5px] font-medium",
                    "transition-colors duration-150",
                    !expanded && "justify-center px-0",
                    active
                      ? "bg-surface-lavender text-violet-strong ring-1 ring-lavender/40"
                      : "text-slate-strong hover:bg-surface-blue/70 hover:text-ink",
                  )}
                >
                  <Icon className="size-[19px] shrink-0" strokeWidth={1.75} aria-hidden />
                  {expanded && <span className="truncate">{item.label}</span>}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-col gap-1 border-t border-line/80 px-3 py-3">
          <Link
            href="/settings"
            aria-current={pathname.startsWith("/settings") ? "page" : undefined}
            aria-label={expanded ? undefined : "Settings"}
            title={expanded ? undefined : "Settings"}
            className={cn(
              "flex h-10 items-center gap-3 rounded-2xl px-3 text-[13px] text-slate-strong hover:bg-surface-blue/70 hover:text-ink",
              !expanded && "justify-center px-0",
              pathname.startsWith("/settings") && "bg-surface-lavender text-violet-strong",
            )}
          >
            <Settings className="size-[18px]" strokeWidth={1.75} aria-hidden />
            {expanded && <span>Settings</span>}
          </Link>
          <IdentityBadge compact={!expanded} />
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse navigation" : "Expand navigation"}
            className={cn(
              "flex h-9 items-center gap-3 rounded-2xl px-3 text-[12px] text-slate hover:bg-surface-blue/70 hover:text-ink",
              !expanded && "justify-center px-0",
            )}
          >
            {expanded ? <ChevronsLeft className="size-4" aria-hidden /> : <ChevronsRight className="size-4" aria-hidden />}
            {expanded && <span>Collapse</span>}
          </button>
        </div>
      </nav>

      {/* Mobile: floating dock detached from the viewport edges */}
      <nav
        aria-label="Primary mobile"
        className="fixed inset-x-3 bottom-3 z-40 rounded-[22px] border border-white/70 bg-white/85 px-1.5 py-1.5 shadow-[var(--shadow-rail)] ring-1 ring-line/60 backdrop-blur-xl md:hidden"
      >
        <ul className="grid grid-cols-6">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item, pathname);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  className={cn(
                    "flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-medium",
                    active ? "bg-surface-lavender text-violet-strong" : "text-slate-strong",
                  )}
                >
                  <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
                  <span aria-hidden>{item.short}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
