"use client";

import { KeyboardEvent, useEffect, useRef, useState } from "react";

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
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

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
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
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
          className="select-trigger"
          aria-haspopup="listbox"
          aria-expanded={open}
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
          <ul className="select-menu" role="listbox" aria-label={ariaLabel}>
            {options.map((o, i) => {
              const isSelected = o.value === value;
              return (
                <li
                  key={o.value}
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
