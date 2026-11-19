import { Bot, FlaskConical, Microscope, Radar, ScanSearch, ScrollText, type LucideIcon } from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  short: string;
  icon: LucideIcon;
  /** Additional path prefixes that should mark this item active. */
  match?: string[];
};

export const NAV_ITEMS: NavItem[] = [
  { href: "/laboratory", label: "Laboratory Overview", short: "Lab", icon: FlaskConical },
  { href: "/discovery", label: "Privacy Discovery", short: "Discover", icon: ScanSearch },
  { href: "/investigations", label: "Specimen Investigation", short: "Examine", icon: Microscope },
  { href: "/threats", label: "Threat Intelligence", short: "Threats", icon: Radar },
  { href: "/ai-analyst", label: "AI Security Analyst", short: "Analyst", icon: Bot },
  { href: "/audit", label: "Audit & Compliance", short: "Audit", icon: ScrollText },
];

export function isActive(item: NavItem, pathname: string): boolean {
  return [item.href, ...(item.match ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
