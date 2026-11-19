"use client";

import { FileText, FolderSearch, Microscope, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useDocuments, useInvestigations } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";

type Result = { id: string; kind: "Specimen" | "Investigation"; title: string; subtitle: string; href: string };

export function GlobalSearch() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const docs = useDocuments();
  const cases = useInvestigations();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo<Result[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const r: Result[] = [];
    for (const d of docs.data?.items ?? []) {
      const s = d.specimen;
      if ([s.filename, s.id, s.kind].some((v) => v.toLowerCase().includes(q)))
        r.push({
          id: s.id,
          kind: "Specimen",
          title: s.filename,
          subtitle: s.classification_status.replace("_", " "),
          href: d.investigation_id ? `/investigations/${d.investigation_id}` : `/discovery?specimen=${s.id}`,
        });
    }
    for (const { investigation: c } of cases.data?.items ?? []) {
      if ([c.id, c.title].some((v) => v.toLowerCase().includes(q)))
        r.push({ id: c.id, kind: "Investigation", title: c.id, subtitle: c.title, href: `/investigations/${c.id}` });
    }
    return r.slice(0, 8);
  }, [query, docs.data, cases.data]);

  const go = (r: Result) => {
    setOpen(false);
    setQuery("");
    router.push(r.href);
  };

  return (
    <div className="relative min-w-0 flex-1 sm:max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate" aria-hidden />
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        aria-label="Search specimens and investigations"
        placeholder="Search specimens, cases…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && results[active]) {
            go(results[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className="h-10 w-full rounded-full border border-line bg-white/90 pl-9 pr-14 text-[13px] placeholder:text-slate focus:border-lavender focus:outline-none focus:ring-2 focus:ring-lavender/40"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-porcelain px-1.5 text-[10.5px] text-slate sm:block">
        ⌘K
      </kbd>
      {open && query.trim() && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-12 z-50 overflow-hidden rounded-2xl border border-line bg-white p-1.5 shadow-[var(--shadow-lift)]"
        >
          {results.length === 0 ? (
            <li className="flex items-center gap-2 px-3 py-2.5 text-[12.5px] text-slate-strong">
              <FolderSearch className="size-4" aria-hidden /> No matching specimens or cases
            </li>
          ) : (
            results.map((r, i) => (
              <li
                key={`${r.kind}-${r.id}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  go(r);
                }}
                onMouseEnter={() => setActive(i)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2", i === active && "bg-surface-lavender")}
              >
                {r.kind === "Specimen" ? (
                  <FileText className="size-4 text-clinical-strong" aria-hidden />
                ) : (
                  <Microscope className="size-4 text-violet-strong" aria-hidden />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium">{r.title}</span>
                  <span className="block truncate text-[11.5px] text-slate-strong">
                    {r.kind} · {r.subtitle}
                  </span>
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
