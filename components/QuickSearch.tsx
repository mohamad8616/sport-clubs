"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, Member, Product } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fullName } from "@/lib/names";
import type { View } from "./Shell";

interface PageItem {
  view: View;
  label: string;
}

type Item =
  | { kind: "page"; key: string; label: string; sub: string; view: View }
  | { kind: "member"; key: string; label: string; sub: string; name: string }
  | { kind: "product"; key: string; label: string; sub: string };

/** Quick search for pages, members and products. Opens with Ctrl+K or /. */
export function QuickSearch({
  open,
  pages,
  onClose,
  onGo,
  onMember,
  onProduct,
}: {
  open: boolean;
  pages: PageItem[];
  onClose: () => void;
  onGo: (view: View) => void;
  onMember: (name: string) => void;
  onProduct: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 30);
    api.listProducts().then(setProducts).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .listMembers(query)
        .then((rows) => {
          if (!cancelled) setMembers(rows.slice(0, 6));
        })
        .catch(() => {});
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (s: string) => s.toLowerCase().includes(q);
    const pageItems: Item[] = pages
      .filter((p) => q === "" || match(p.label))
      .slice(0, q === "" ? 12 : 4)
      .map((p) => ({
        kind: "page",
        key: `page-${p.view}`,
        label: p.label,
        sub: t("quick_page"),
        view: p.view,
      }));
    const memberItems: Item[] =
      q === ""
        ? []
        : members.slice(0, 6).map((m) => {
            const name = fullName(m.first_name, m.last_name);
            return {
              kind: "member",
              key: `member-${m.id}`,
              label: name,
              sub: m.phone || t("quick_member"),
              name,
            };
          });
    const productItems: Item[] =
      q === ""
        ? []
        : products
            .filter((p) => match(p.name) || (p.barcode && p.barcode.toLowerCase().includes(q)))
            .slice(0, 5)
            .map((p) => ({
              kind: "product",
              key: `product-${p.id}`,
              label: p.name,
              sub: p.barcode || t("quick_product"),
            }));
    return [...pageItems, ...memberItems, ...productItems];
  }, [pages, members, products, query, t]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  if (!open) return null;

  function choose(item: Item | undefined) {
    if (!item) return;
    onClose();
    if (item.kind === "page") onGo(item.view);
    else if (item.kind === "member") onMember(item.name);
    else onProduct();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => (items.length === 0 ? 0 : (i + 1) % items.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => (items.length === 0 ? 0 : (i - 1 + items.length) % items.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(items[index]);
    }
  }

  return (
    <div className="quick-overlay" role="dialog" aria-modal="true" aria-label={t("quick_search_title")} onClick={onClose}>
      <div className="quick-box" onClick={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="input quick-input"
          placeholder={t("quick_search_placeholder")}
          aria-label={t("quick_search_title")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {items.length === 0 ? (
          <p className="muted small quick-empty">{t("quick_search_empty")}</p>
        ) : (
          <div className="quick-list" role="listbox" aria-label={t("quick_search_title")}>
            {items.map((item, i) => (
              <button
                key={item.key}
                type="button"
                role="option"
                aria-selected={i === index}
                className={`quick-item ${i === index ? "selected" : ""}`}
                onMouseEnter={() => setIndex(i)}
                onClick={() => choose(item)}
              >
                <span>{item.label}</span>
                <span className="muted small">{item.sub}</span>
              </button>
            ))}
          </div>
        )}
        <div className="quick-foot muted small">{t("quick_search_hint")}</div>
      </div>
    </div>
  );
}
