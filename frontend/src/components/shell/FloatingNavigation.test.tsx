import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FloatingNavigation } from "./FloatingNavigation";
import { NAV_ITEMS, isActive } from "./nav-items";

vi.mock("next/navigation", () => ({ usePathname: () => "/investigations/CS-2026-0142" }));

function renderNav(expanded: boolean, onToggle = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FloatingNavigation expanded={expanded} onToggle={onToggle} />
    </QueryClientProvider>,
  );
  return onToggle;
}

describe("FloatingNavigation", () => {
  it("lists all six destinations with accessible names when collapsed", () => {
    renderNav(false);
    const nav = screen.getByRole("navigation", { name: "Primary" });
    for (const item of NAV_ITEMS) {
      expect(nav.querySelector(`a[href="${item.href}"]`)).toHaveAccessibleName(item.label);
    }
  });

  it("marks nested routes as the current page", () => {
    renderNav(true);
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const current = nav.querySelector('[aria-current="page"]');
    expect(current).toHaveTextContent("Specimen Investigation");
  });

  it("toggles expansion from a labelled button", async () => {
    const onToggle = renderNav(false);
    await userEvent.click(screen.getByRole("button", { name: "Expand navigation" }));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("provides settings access", () => {
    renderNav(false);
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
  });
});

describe("isActive", () => {
  it("does not match sibling prefixes", () => {
    const audit = NAV_ITEMS.find((i) => i.href === "/audit")!;
    expect(isActive(audit, "/audit")).toBe(true);
    expect(isActive(audit, "/audit/reports")).toBe(true);
    expect(isActive(audit, "/auditing")).toBe(false);
  });
});
