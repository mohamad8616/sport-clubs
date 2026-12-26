"use client";

import { KeyboardEvent, useEffect, useId, useRef, useState } from "react";

export interface SelectOption {
  value: string;
  label: string;
}

/**
 * A dropdown drawn by the app, so it looks the same on Windows and Linux and follows the page
 * direction (right-to-left for Persian). Keyboard: arrows, Enter, Escape.
 */
export function Select({
  id,
  value,
  options,
  onChange,
  disabled,
  ariaLabel,
  className,
}: {
  id?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const typeBuf = useRef("");
  const typeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const selected = options[selectedIndex];
  const optionId = (i: number) => `${listId}-opt-${i}`;

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      menuRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
    }
  }, [active, open]);

  useEffect(() => () => {
    if (typeTimer.current) clearTimeout(typeTimer.current);
  }, []);

  function openMenu() {
    if (disabled) return;
    // The anchor is the trigger's size, so its rect is the button's rect.
    const rect = anchorRef.current?.getBoundingClientRect();
    const spaceBelow = rect ? window.innerHeight - rect.bottom : Infinity;
    setOpenUp(spaceBelow < 280);
    setActive(selectedIndex);
    setOpen(true);
  }

  function choose(i: number) {
    const option = options[i];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(Math.max(0, options.length - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Type-to-search: single characters build a short prefix; repeating one letter cycles matches.
      e.preventDefault();
      if (typeTimer.current) clearTimeout(typeTimer.current);
      const ch = e.key.toLowerCase();
      typeBuf.current = typeBuf.current.length === 1 && typeBuf.current[0] === ch ? ch : (typeBuf.current + ch).slice(0, 20);
      const prefix = typeBuf.current;
      typeTimer.current = setTimeout(() => {
        typeBuf.current = "";
      }, 600);

      const n = options.length;
      const from = prefix.length === 1 ? active + 1 : 0;
      for (let step = 0; step < n; step++) {
        const idx = (from + step) % n;
        if (options[idx].label.toLowerCase().startsWith(prefix)) {
          setActive(idx);
          break;
        }
      }
    }
  }

  return (
    <div
      ref={wrapRef}
      className={`select-wrap ${open ? "open" : ""} ${openUp ? "open-up" : ""} ${className ?? ""}`}
      onKeyDown={onKey}
    >
      <div ref={anchorRef} className="select-anchor">
        <button
          type="button"
          id={id}
          role="combobox"
          className="select-trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open ? optionId(active) : undefined}
          aria-label={ariaLabel}
          disabled={disabled}
          onClick={() => (open ? setOpen(false) : openMenu())}
        >
          <span className="select-value">{selected?.label ?? ""}</span>
          <svg className="select-chevron" width="12" height="8" viewBox="0 0 12 8" aria-hidden="true">
            <path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {open && (
          <ul id={listId} ref={menuRef} className="select-menu" role="listbox" aria-label={ariaLabel}>
            {options.map((o, i) => {
              const isSelected = o.value === value;
              return (
                <li
                  key={o.value}
                  id={optionId(i)}
                  role="option"
                  aria-selected={isSelected}
                  className={`select-option ${i === active ? "active" : ""} ${isSelected ? "selected" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(i);
                  }}
                >
                  <span>{o.label}</span>
                  {isSelected && <span className="select-check" aria-hidden="true">✓</span>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
