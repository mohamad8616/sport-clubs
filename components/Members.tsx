"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api, Billing, ClassInfo, Member, MemberHistory, MemberPaymentRow, Plan, SubscriptionRow } from "@/lib/api";
import { saveCsvFile } from "@/lib/csv";
import { saveExcelFile } from "@/lib/excel";
import { useConfirm } from "@/lib/confirm";
import { useI18n } from "@/lib/i18n";
import { addDaysIso, addJalaliMonths, billedMonths, formatDate, toEnglishDigits, toPersianDigits } from "@/lib/jalali";
import { formatToman, parseMoneyInput } from "@/lib/money";
import { fullName } from "@/lib/names";
import { planLabel, planLabelByKey } from "@/lib/plans";
import { toIso } from "@/lib/period";
import { formatTime } from "@/lib/time";
import { MoneyInput, useAction, useErrorText, useSaveShortcut } from "./common";
import { useToast } from "./Toast";
import { Select } from "./Select";
import { PaymentPill } from "./Payment";
import { ReceiptData, ReceiptModal } from "./Receipt";
import { JalaliDatePicker } from "./JalaliDatePicker";
import { MemberDateFix } from "./DateFix";
import { MemberDebts } from "./Debts";
import { PrintDialog } from "./PrintDialog";

const SEARCH_KEY = "gym:members-search";
const SORT_KEY = "gym:members-sort";
const FILTER_KEY = "gym:members-filters";
/** Value of the duration dropdown that switches to a manually chosen end date. */
const MANUAL_END = "manual";
/** Value of the duration dropdown that lets the manager enter a number of days. */
const DAYS_MODE = "days";

type SortKey = "name_asc" | "name_desc" | "newest" | "oldest" | "status" | "debt";
type FilterStatus = "all" | "paid" | "ending" | "unpaid" | "guest";
type FilterActive = "all" | "active" | "inactive";
type FilterDebt = "all" | "with" | "without";

interface MemberFilters {
  status: FilterStatus;
  active: FilterActive;
  debt: FilterDebt;
  /** "all", "none" (members without a class) or a class id as text. */
  classId: string;
}

const SORT_OPTIONS: { key: SortKey; labelKey: string }[] = [
  { key: "name_asc", labelKey: "sort_name_asc" },
  { key: "name_desc", labelKey: "sort_name_desc" },
  { key: "newest", labelKey: "sort_newest" },
  { key: "oldest", labelKey: "sort_oldest" },
  { key: "status", labelKey: "sort_status" },
  { key: "debt", labelKey: "sort_debt" },
];
const SORT_KEYS = SORT_OPTIONS.map((o) => o.key);
const DEFAULT_FILTERS: MemberFilters = { status: "all", active: "all", debt: "all", classId: "all" };
/** Unpaid first, then ending soon, paid, and guests last. */
const STATUS_RANK: Record<string, number> = { unpaid: 0, ending: 1, paid: 2, guest: 3 };

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const target = Date.parse(iso);
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.parse(toIso(new Date()))) / 86400000);
}

function loadSort(): SortKey {
  try {
    const v = localStorage.getItem(SORT_KEY);
    if (v && (SORT_KEYS as string[]).includes(v)) return v as SortKey;
  } catch {
    /* session storage unavailable */
  }
  return "name_asc";
}

function loadFilters(martialArts: boolean): MemberFilters {
  try {
    const raw = localStorage.getItem(FILTER_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<MemberFilters>;
      const status = ["all", "paid", "ending", "unpaid", "guest"].includes(p.status ?? "")
        ? (p.status as FilterStatus)
        : "all";
      const active = ["all", "active", "inactive"].includes(p.active ?? "") ? (p.active as FilterActive) : "all";
      const debt = ["all", "with", "without"].includes(p.debt ?? "") ? (p.debt as FilterDebt) : "all";
      const classId =
        typeof p.classId === "string" && (p.classId === "all" || p.classId === "none" || /^\d+$/.test(p.classId))
          ? p.classId
          : "all";
      return { status, active, debt, classId: martialArts ? classId : "all" };
    }
  } catch {
    /* session storage unavailable or bad data */
  }
  return DEFAULT_FILTERS;
}

function activeFilterCount(f: MemberFilters): number {
  return (
    (f.status !== "all" ? 1 : 0) + (f.active !== "all" ? 1 : 0) + (f.debt !== "all" ? 1 : 0) + (f.classId !== "all" ? 1 : 0)
  );
}

function matchesFilters(m: Member, f: MemberFilters): boolean {
  if (f.status !== "all" && m.payment_status !== f.status) return false;
  if (f.active === "active" && !m.active) return false;
  if (f.active === "inactive" && m.active) return false;
  if (f.debt === "with" && m.debt_total <= 0) return false;
  if (f.debt === "without" && m.debt_total > 0) return false;
  if (f.classId === "none" && m.class_id !== null) return false;
  if (f.classId !== "all" && f.classId !== "none" && String(m.class_id ?? "") !== f.classId) return false;
  return true;
}

function sortMembers(list: Member[], key: SortKey, collator: Intl.Collator): Member[] {
  const byName = (a: Member, b: Member) =>
    collator.compare(`${a.last_name} ${a.first_name}`.trim(), `${b.last_name} ${b.first_name}`.trim());
  const out = [...list];
  switch (key) {
    case "name_desc":
      out.sort((a, b) => byName(b, a));
      break;
    case "newest":
      out.sort((a, b) => b.created_at.localeCompare(a.created_at) || byName(a, b));
      break;
    case "oldest":
      out.sort((a, b) => a.created_at.localeCompare(b.created_at) || byName(a, b));
      break;
    case "status":
      out.sort(
        (a, b) =>
          (STATUS_RANK[a.payment_status] ?? 9) - (STATUS_RANK[b.payment_status] ?? 9) ||
          (a.end_date ?? "").localeCompare(b.end_date ?? "") ||
          byName(a, b),
      );
      break;
    case "debt":
      out.sort((a, b) => b.debt_total - a.debt_total || byName(a, b));
      break;
    default:
      out.sort(byName);
  }
  return out;
}

function SortIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h11M3 12h7M3 18h4" />
      <path d="M17 4v16M14 17l3 3 3-3" />
    </svg>
  );
}

function FilterIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 5h18l-7 8v6l-4-2v-4z" />
    </svg>
  );
}

/**
 * Subscription duration: a preset number of months (1–24) or a manually chosen end date.
 * The end date always reflects the result (start + months); changing it switches to manual mode,
 * and the price follows the number of months the chosen period covers.
 */
function useSubscriptionDuration(startIso: string, allowManual: boolean) {
  const [value, setValue] = useState("1");
  const [manualEnd, setManualEnd] = useState("");
  const [days, setDays] = useState("30");
  const manual = allowManual && value === MANUAL_END;
  const isDays = allowManual && value === DAYS_MODE;
  const months = manual || isDays ? 1 : Number(value);
  const computedEnd = addJalaliMonths(startIso, months);
  const dayCount = Math.floor(Number(toEnglishDigits(days)));
  const daysValid = Number.isFinite(dayCount) && dayCount >= 1 && dayCount <= 3650;
  const daysEnd = daysValid ? addDaysIso(startIso, dayCount) : computedEnd;
  const customEnd = manual || isDays;

  // If the start moves past the chosen end date (payment date changed, or a running subscription
  // ends later), fall back to one month from the new start.
  useEffect(() => {
    if (manual && (!manualEnd || manualEnd <= startIso)) {
      setManualEnd(addJalaliMonths(startIso, 1));
    }
  }, [manual, manualEnd, startIso]);

  const endDate = manual && manualEnd > startIso ? manualEnd : isDays ? daysEnd : computedEnd;
  const billed = customEnd ? billedMonths(startIso, endDate) ?? 1 : months;

  function chooseValue(v: string) {
    if (v === MANUAL_END && value !== MANUAL_END) {
      // Start manual mode from the end date that is currently shown.
      setManualEnd(addJalaliMonths(startIso, Number(value) || 1));
    }
    setValue(v);
  }

  function chooseEndDate(iso: string) {
    if (iso === endDate) return;
    setValue(MANUAL_END);
    setManualEnd(iso);
  }

  return {
    value,
    setValue: chooseValue,
    manual,
    isDays,
    days,
    setDays,
    daysValid,
    customEnd,
    months,
    billed,
    endDate,
    setManualEnd,
    setEndDate: chooseEndDate,
  };
}

export function Members({
  martialArts,
  manager,
  clubName,
}: {
  martialArts: boolean;
  manager: boolean;
  clubName: string;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const toast = useToast();
  const [initialSearch] = useState(() => {
    try {
      return localStorage.getItem(SEARCH_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [members, setMembers] = useState<Member[]>([]);
  const [search, setSearch] = useState(initialSearch);
  const [sortKey, setSortKey] = useState<SortKey>(loadSort);
  const [filters, setFilters] = useState<MemberFilters>(() => loadFilters(martialArts));
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [editing, setEditing] = useState<Member | "new" | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [printList, setPrintList] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const searchSeq = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  async function load(q: string) {
    const seq = ++searchSeq.current;
    setLoading(true);
    try {
      const rows = await api.listMembers(q);
      if (seq !== searchSeq.current) return; // a newer search already finished
      setMembers(rows);
      setError("");
    } catch (e) {
      if (seq !== searchSeq.current) return;
      setError(errorText(e));
    } finally {
      if (seq === searchSeq.current) setLoading(false);
    }
  }

  useEffect(() => {
    load(initialSearch);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Classes are only needed for the class filter (martial arts clubs).
  useEffect(() => {
    if (!martialArts) return;
    api.listClasses().then(setClasses).catch(() => {});
  }, [martialArts]);

  // Quick search can send a member name here from another screen.
  useEffect(() => {
    function onQuick(e: Event) {
      const q = (e as CustomEvent<string>).detail ?? "";
      setSearch(q);
      try {
        localStorage.setItem(SEARCH_KEY, q);
      } catch {
        /* storage unavailable */
      }
      load(q);
      window.setTimeout(() => {
        const el = document.getElementById("members-search") as HTMLInputElement | null;
        el?.focus();
        el?.select();
      }, 60);
    }
    window.addEventListener("gym:members-search", onQuick);
    return () => window.removeEventListener("gym:members-search", onQuick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close the sort / filter menus on an outside click or Escape.
  useEffect(() => {
    if (!sortOpen && !filterOpen) return;
    function onDown(e: MouseEvent) {
      if (!toolbarRef.current?.contains(e.target as Node)) {
        setSortOpen(false);
        setFilterOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setSortOpen(false);
        setFilterOpen(false);
      }
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [sortOpen, filterOpen]);

  function onSearch(value: string) {
    setSearch(value);
    try {
      localStorage.setItem(SEARCH_KEY, value);
    } catch {
      /* session storage unavailable */
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => load(value), 150);
  }

  function changeSort(key: SortKey) {
    setSortKey(key);
    setSortOpen(false);
    try {
      localStorage.setItem(SORT_KEY, key);
    } catch {
      /* session storage unavailable */
    }
  }

  function changeFilters(next: MemberFilters) {
    setFilters(next);
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify(next));
    } catch {
      /* session storage unavailable */
    }
  }

  function clearFilters() {
    changeFilters({ ...DEFAULT_FILTERS });
  }

  const collator = useMemo(
    () => new Intl.Collator(lang === "en" ? "en" : "fa", { sensitivity: "base", numeric: true }),
    [lang],
  );
  const visible = useMemo(
    () => sortMembers(members.filter((m) => matchesFilters(m, filters)), sortKey, collator),
    [members, filters, sortKey, collator],
  );
  const filterCount = activeFilterCount(filters);
  const digit = (n: number) => (lang === "fa" ? toPersianDigits(n) : String(n));

  const sortLabels: Record<SortKey, string> = {
    name_asc: t("sort_name_asc"),
    name_desc: t("sort_name_desc"),
    newest: t("sort_newest"),
    oldest: t("sort_oldest"),
    status: t("sort_status"),
    debt: t("sort_debt"),
  };

  const activeChips: { key: string; label: string; clear: () => void }[] = [];
  if (filters.status !== "all") {
    activeChips.push({
      key: "status",
      label: `${t("filter_status")}: ${t(`status_${filters.status}`)}`,
      clear: () => changeFilters({ ...filters, status: "all" }),
    });
  }
  if (filters.active !== "all") {
    activeChips.push({
      key: "active",
      label: `${t("filter_membership")}: ${t(filters.active === "active" ? "status_active" : "status_inactive")}`,
      clear: () => changeFilters({ ...filters, active: "all" }),
    });
  }
  if (filters.debt !== "all") {
    activeChips.push({
      key: "debt",
      label: `${t("filter_debt")}: ${t(filters.debt === "with" ? "filter_debt_with" : "filter_debt_without")}`,
      clear: () => changeFilters({ ...filters, debt: "all" }),
    });
  }
  if (filters.classId !== "all") {
    const cls = classes.find((c) => String(c.id) === filters.classId);
    activeChips.push({
      key: "class",
      label: `${t("filter_class")}: ${filters.classId === "none" ? t("no_class") : cls?.name ?? "—"}`,
      clear: () => changeFilters({ ...filters, classId: "all" }),
    });
  }

  async function exportMembersCsv() {
    setExporting(true);
    try {
      const rows: (string | number)[][] = [
        ["ID", t("first_name"), t("last_name"), t("member_phone"), t("status_label"), t("guest_label")],
        ...visible.map((m) => [
          m.id,
          m.first_name,
          m.last_name,
          m.phone,
          m.active ? t("status_active") : t("status_inactive"),
          m.is_guest ? t("status_guest") : "",
        ]),
      ];
      await saveCsvFile(t("export_csv"), "gym-members.csv", rows);
      toast.success(t("toast_exported"));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setExporting(false);
    }
  }

  async function exportMembersExcel() {
    if (exporting) return;
    setExporting(true);
    try {
      const rows: (string | number)[][] = [
        [
          t("first_name"),
          t("last_name"),
          t("member_phone"),
          t("col_status"),
          t("col_end_date"),
          t("debt_remaining_amount"),
        ],
        ...visible.map((m) => [
          m.first_name,
          m.last_name,
          m.phone,
          t(`status_${m.payment_status}`),
          m.end_date ? formatDate(m.end_date, lang) : "",
          m.debt_total,
        ]),
      ];
      const saved = await saveExcelFile(t("export_excel"), t("members_title"), "gym-members.xls", rows);
      if (saved) toast.success(t("toast_exported"));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setExporting(false);
    }
  }

  async function toggleActive(m: Member) {
    const ok = await run(
      () => api.setMemberActive(m.id, !m.active),
      m.active ? "toast_member_deactivated" : "toast_member_activated",
    );
    if (ok) await load(search);
  }

  function closeForm() {
    setEditing(null);
    load(search);
  }

  return (
    <section className="section">
      <div className="row">
        <h1>{t("members_title")}</h1>
        <div className="inline-form">
          <button type="button" className="btn" disabled={visible.length === 0} onClick={() => setPrintList(true)}>
            {t("print_members_list")}
          </button>
          <button type="button" className="btn" disabled={exporting || visible.length === 0} onClick={exportMembersExcel}>
            {t("export_excel")}
          </button>
          <button type="button" className="btn" disabled={exporting || visible.length === 0} onClick={exportMembersCsv}>
            {t("export_csv")}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
            {t("add_member")}
          </button>
        </div>
      </div>

      {editing && (
        <MemberForm
          key={editing === "new" ? "new" : editing.id}
          member={editing === "new" ? null : editing}
          martialArts={martialArts}
          manager={manager}
          onDone={closeForm}
          onReceipt={setReceipt}
        />
      )}

      <input
        id="members-search"
        className="input"
        placeholder={t("search_members")}
        aria-label={t("search_members")}
        aria-keyshortcuts="Control+K"
        title={t("search_shortcut_hint")}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />
      <p className="muted small advanced-hint">{t("search_shortcut_hint")}</p>

      <div className="members-toolbar" ref={toolbarRef}>
        <div className="toolbar-group">
          <div className="menu-wrap">
            <button
              type="button"
              className={`btn toolbar-btn ${sortOpen ? "active" : ""}`}
              aria-haspopup="menu"
              aria-expanded={sortOpen}
              onClick={() => {
                setSortOpen((v) => !v);
                setFilterOpen(false);
              }}
            >
              <SortIcon />
              <span>
                {t("sort_by")}: {sortLabels[sortKey]}
              </span>
              <span className="caret" aria-hidden="true">▾</span>
            </button>
            {sortOpen && (
              <div className="toolbar-pop" role="menu" aria-label={t("sort_by")}>
                {SORT_OPTIONS.map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sortKey === o.key}
                    className={`sort-option ${sortKey === o.key ? "selected" : ""}`}
                    onClick={() => changeSort(o.key)}
                  >
                    <span>{t(o.labelKey)}</span>
                    {sortKey === o.key && <span className="check" aria-hidden="true">✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="menu-wrap">
            <button
              type="button"
              className={`btn toolbar-btn ${filterOpen || filterCount > 0 ? "active" : ""}`}
              aria-haspopup="dialog"
              aria-expanded={filterOpen}
              onClick={() => {
                setFilterOpen((v) => !v);
                setSortOpen(false);
              }}
            >
              <FilterIcon />
              <span>
                {t("filter_by")}
                {filterCount > 0 ? ` (${digit(filterCount)})` : ""}
              </span>
              <span className="caret" aria-hidden="true">▾</span>
            </button>
            {filterOpen && (
              <div className="toolbar-pop filter-pop" role="dialog" aria-label={t("filter_by")}>
                <div className="filter-section">
                  <span className="label-text">{t("filter_status")}</span>
                  <div className="chips">
                    {(["all", "paid", "ending", "unpaid", "guest"] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={`chip ${filters.status === s ? "on" : ""}`}
                        onClick={() => changeFilters({ ...filters, status: s })}
                      >
                        {s === "all" ? t("filter_all") : t(`status_${s}`)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="filter-section">
                  <span className="label-text">{t("filter_membership")}</span>
                  <div className="chips">
                    {(["all", "active", "inactive"] as const).map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={`chip ${filters.active === a ? "on" : ""}`}
                        onClick={() => changeFilters({ ...filters, active: a })}
                      >
                        {a === "all" ? t("filter_all") : t(a === "active" ? "status_active" : "status_inactive")}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="filter-section">
                  <span className="label-text">{t("filter_debt")}</span>
                  <div className="chips">
                    {(["all", "with", "without"] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`chip ${filters.debt === d ? "on" : ""}`}
                        onClick={() => changeFilters({ ...filters, debt: d })}
                      >
                        {d === "all" ? t("filter_all") : t(d === "with" ? "filter_debt_with" : "filter_debt_without")}
                      </button>
                    ))}
                  </div>
                </div>

                {martialArts && (
                  <div className="filter-section">
                    <label className="label-text" htmlFor="members-filter-class">{t("filter_class")}</label>
                    <Select
                      id="members-filter-class"
                      value={filters.classId}
                      ariaLabel={t("filter_class")}
                      onChange={(v) => changeFilters({ ...filters, classId: v })}
                      options={[
                        { value: "all", label: t("filter_all_classes") },
                        { value: "none", label: t("no_class") },
                        ...classes.map((c) => ({ value: String(c.id), label: c.name })),
                      ]}
                    />
                  </div>
                )}

                <div className="filter-foot">
                  <button type="button" className="btn btn-small" disabled={filterCount === 0} onClick={clearFilters}>
                    {t("clear_filters")}
                  </button>
                  <button type="button" className="btn btn-small btn-primary" onClick={() => setFilterOpen(false)}>
                    {t("close")}
                  </button>
                </div>
              </div>
            )}
          </div>

          {filterCount > 0 && (
            <button type="button" className="btn btn-small" onClick={clearFilters}>
              {t("clear_filters")}
            </button>
          )}
        </div>

        <span className="muted small">
          {t("members_showing", { shown: digit(visible.length), total: digit(members.length) })}
        </span>
      </div>

      {activeChips.length > 0 && (
        <div className="active-filters">
          {activeChips.map((c) => (
            <button
              key={c.key}
              type="button"
              className="filter-chip"
              aria-label={`${c.label} — ${t("remove")}`}
              onClick={c.clear}
            >
              <span>{c.label}</span>
              <span className="x" aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}

      {error && <p className="error">{error}</p>}

      {loading && members.length === 0 ? (
        <p className="muted">{t("loading")}</p>
      ) : members.length === 0 ? (
        <div className="stack">
          <p className="muted">{search.trim() ? t("no_members_filtered") : t("no_members")}</p>
          <div>
            {search.trim() ? (
              <button type="button" className="btn btn-small" onClick={() => onSearch("")}>
                {t("clear_search")}
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
                {t("add_first_member")}
              </button>
            )}
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="stack">
          <p className="muted">{t("no_members_filtered")}</p>
          {filterCount > 0 && (
            <div>
              <button type="button" className="btn btn-small" onClick={clearFilters}>
                {t("clear_filters")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="list">
          {visible.map((m) => (
            <div key={m.id} className="stack-item">
              <div className={`list-item ${m.active ? "" : "inactive"}`}>
                <div>
                  <strong>{fullName(m.first_name, m.last_name)}</strong>{" "}
                  <PaymentPill status={m.payment_status} />
                  {m.debt_total > 0 && (
                    <span className="pill debt">{t("debt_badge", { amount: formatToman(m.debt_total, lang) })}</span>
                  )}
                  {m.checked_in_today && <div className="muted small">{t("checked_in_today")}</div>}
                  {m.end_date && (
                    <div className="muted small">
                      {t("ends_on", { date: formatDate(m.end_date, lang) })}
                      {(() => {
                        const left = daysUntil(m.end_date);
                        return left !== null && left >= 0 && left <= 14 ? (
                          <> · {t("dash_days_left", { n: lang === "fa" ? toPersianDigits(left) : String(left) })}</>
                        ) : null;
                      })()}
                    </div>
                  )}
                </div>
                <div className="actions">
                  <span className={`pill ${m.active ? "on" : "off"}`}>
                    {m.active ? t("status_active") : t("status_inactive")}
                  </span>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => setOpenId(openId === m.id ? null : m.id)}
                  >
                    {openId === m.id ? t("hide_details") : t("details")}
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => setEditing(m)}>
                    {t("edit")}
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => toggleActive(m)}>
                    {m.active ? t("deactivate") : t("activate")}
                  </button>
                </div>
              </div>
              {openId === m.id && (
                <MemberDetails
                  member={m}
                  clubName={clubName}
                  martialArts={martialArts}
                  manager={manager}
                  onReceipt={setReceipt}
                  onMembersChanged={() => load(search)}
                />
              )}
            </div>
          ))}
        </div>
      )}
      <ReceiptModal receipt={receipt} clubName={clubName} onClose={() => setReceipt(null)} />
      {printList && (
        <PrintDialog title={t("print_members_list")} clubName={clubName} onClose={() => setPrintList(false)}>
          <p className="muted small">
            {t("members_showing", {
              shown: lang === "fa" ? toPersianDigits(visible.length) : String(visible.length),
              total: lang === "fa" ? toPersianDigits(members.length) : String(members.length),
            })}
          </p>
          <table className="table report-table">
            <thead>
              <tr>
                <th>{t("receipt_member")}</th>
                <th>{t("member_phone")}</th>
                <th>{t("class_for_member")}</th>
                <th>{t("col_status")}</th>
                <th>{t("col_end_date")}</th>
                <th className="num">{t("debt_remaining_amount")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.id}>
                  <td>{fullName(m.first_name, m.last_name)}</td>
                  <td dir="ltr">{m.phone || "—"}</td>
                  <td>{classes.find((c) => c.id === m.class_id)?.name || "—"}</td>
                  <td>{t(`status_${m.payment_status}`)}</td>
                  <td>{m.end_date ? formatDate(m.end_date, lang) : "—"}</td>
                  <td className="num">{m.debt_total > 0 ? formatToman(m.debt_total, lang) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintDialog>
      )}
    </section>
  );
}

function MemberForm({
  member,
  martialArts,
  manager,
  onDone,
  onReceipt,
}: {
  member: Member | null;
  martialArts: boolean;
  manager: boolean;
  onDone: () => void;
  onReceipt: (r: ReceiptData) => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const toast = useToast();
  const isNew = member === null;
  const [first, setFirst] = useState(member?.first_name ?? "");
  const [last, setLast] = useState(member?.last_name ?? "");
  const [phone, setPhone] = useState(member?.phone ?? "");
  const [guest, setGuest] = useState(member?.is_guest ?? false);
  const [touched, setTouched] = useState<{ first?: boolean; last?: boolean; phone?: boolean }>({});
  const firstError =
    touched.first && (first.trim() === "" || first.trim().length > 50) ? t("err_member_name") : "";
  const lastError = touched.last && last.trim().length > 50 ? t("err_member_name") : "";
  const phoneDigits = toEnglishDigits(phone).replace(/\D/g, "");
  const phoneError =
    touched.phone && phoneDigits !== "" && (phoneDigits.length < 5 || phoneDigits.length > 15)
      ? t("err_phone")
      : "";

  // Data collected only when adding a new member.
  const [plans, setPlans] = useState<Plan[]>([]);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [classId, setClassId] = useState("");
  // "none" = no subscription now, "paid" = paid subscription, "debt" = unpaid (recorded as debt).
  const [subMode, setSubMode] = useState<"none" | "paid" | "debt">("none");
  const [planKey, setPlanKey] = useState("public");
  // The payment date (or debt date) can be chosen by hand, e.g. when a payment is entered late.
  const [paidOn, setPaidOn] = useState(() => toIso(new Date()));
  const [debtOn, setDebtOn] = useState(() => toIso(new Date()));
  // An optional amount that differs from the plan price (for example a discount or a custom package).
  const [customAmount, setCustomAmount] = useState("");
  // Duration: 1–24 months by default, a number of days, or a manually chosen end date.
  const duration = useSubscriptionDuration(paidOn, subMode === "paid");
  const { months, endDate: paidEnd, billed, manual, isDays, customEnd, daysValid } = duration;

  // Set once the member has been created, so a retry never creates a second one.
  const [createdId, setCreatedId] = useState<number | null>(null);
  // Set once the subscription or debt has been saved, so a retry never records it twice.
  const [subDone, setSubDone] = useState(false);

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isNew) return;
    api.listPlans().then(setPlans).catch(() => {});
    if (martialArts && manager) api.listClasses().then(setClasses).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const today = toIso(new Date());
  const plan = plans.find((p) => p.key === planKey);
  const priceTotal = plan ? plan.price_toman * billed : 0;
  const effectiveAmount = customAmount.trim() ? parseMoneyInput(customAmount) : priceTotal;
  const selectedClass = classes.find((c) => String(c.id) === classId);
  const classDefaultPlan =
    selectedClass?.default_plan_key && plans.some((p) => p.key === selectedClass.default_plan_key)
      ? selectedClass.default_plan_key
      : null;
  const showSubscription = isNew && !guest;
  const showClass = isNew && martialArts && manager;
  const created = createdId !== null;
  const num = (n: number) => (lang === "fa" ? toPersianDigits(n) : String(n));

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setError("");

    if (member) {
      setBusy(true);
      const ok = await run(() => api.updateMember(member.id, first, last, guest, phone), "toast_member_saved");
      if (ok) onDone();
      else setBusy(false);
      return;
    }

    setTouched({ first: true, last: true, phone: true });
    if (
      first.trim() === "" ||
      first.trim().length > 50 ||
      last.trim().length > 50 ||
      (phoneDigits !== "" && (phoneDigits.length < 5 || phoneDigits.length > 15))
    ) {
      return;
    }

    if (showSubscription && subMode !== "none") {
      if (!customAmount.trim() && priceTotal <= 0) {
        setError(t("err_plan_price_not_set"));
        return;
      }
      if (customAmount.trim() && effectiveAmount <= 0) {
        setError(t("err_amount"));
        return;
      }
      if (subMode === "paid" && isDays && !daysValid) {
        setError(t("err_days"));
        return;
      }
    }

    setBusy(true);
    let id = createdId;
    if (id === null) {
      try {
        id = await api.createMember(first, last, guest, phone);
        setCreatedId(id);
      } catch (err) {
        const msg = errorText(err);
        setError(msg);
        toast.error(msg);
        setBusy(false);
        return;
      }
    }

    // The member exists now; the extra steps run one by one and can be retried.
    try {
      if (showClass && classId !== "") {
        await api.setMemberClass(id, Number(classId));
      }
      if (showSubscription && subMode === "paid" && !subDone) {
        await api.addSubscription(
          id,
          billed,
          planKey,
          paidOn,
          customEnd ? paidEnd : undefined,
          customAmount.trim() ? effectiveAmount : undefined,
        );
        setSubDone(true);
        const latest = (await api.listMemberSubscriptions(id))[0];
        if (latest) {
          onReceipt({
            id: latest.id,
            memberName: fullName(first, last),
            planKey: latest.plan_key,
            planName: planLabelByKey(t, latest.plan_key, plans),
            months: latest.months,
            amount: latest.amount,
            startDate: latest.start_date,
            endDate: latest.end_date,
            soldOn: latest.sold_on,
            soldBy: latest.sold_by,
          });
        }
      }
      if (showSubscription && subMode === "debt" && !subDone) {
        await api.addDebt({
          member_id: id,
          title: t("debt_unpaid_title", {
            plan: planLabelByKey(t, planKey, plans),
            months: t("month_option", { n: num(months) }),
          }),
          amount: effectiveAmount,
          incurred_on: debtOn,
          plan_key: planKey,
          months,
        });
        setSubDone(true);
      }
      toast.success(t("toast_member_saved"));
      onDone();
    } catch (err) {
      const msg = `${t("err_partial_member")} ${errorText(err)}`;
      setError(msg);
      toast.error(msg);
      setBusy(false);
    }
  }

  useSaveShortcut(() => void submit(), busy);

  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="subtitle">{isNew ? t("add_member") : t("edit")}</h2>

      <div className="field">
        <span className="label-text">{t("member_since")}</span>
        <div className="duration-chip">{formatDate(isNew ? today : member.created_at, lang)}</div>
        {isNew && <span className="muted small">{t("member_since_hint")}</span>}
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="member-first">{t("first_name")}</label>
          <input
            id="member-first"
            className="input"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            onBlur={() => setTouched((p) => ({ ...p, first: true }))}
            aria-invalid={!!firstError}
            aria-describedby={firstError ? "member-first-error" : undefined}
            autoFocus
            required
            disabled={created}
          />
          {firstError && (
            <p id="member-first-error" className="field-error" role="alert">
              {firstError}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="member-last">{t("last_name_optional")}</label>
          <input
            id="member-last"
            className="input"
            value={last}
            onChange={(e) => setLast(e.target.value)}
            onBlur={() => setTouched((p) => ({ ...p, last: true }))}
            aria-invalid={!!lastError}
            aria-describedby={lastError ? "member-last-error" : undefined}
            disabled={created}
          />
          {lastError && (
            <p id="member-last-error" className="field-error" role="alert">
              {lastError}
            </p>
          )}
        </div>
      </div>

      <div className="field">
        <label htmlFor="member-phone">{t("member_phone")}</label>
        <input
          id="member-phone"
          type="tel"
          inputMode="tel"
          dir="ltr"
          className="input"
          placeholder="0912..."
          value={phone}
          onChange={(e) => setPhone(toEnglishDigits(e.target.value))}
          onBlur={() => setTouched((p) => ({ ...p, phone: true }))}
          aria-invalid={!!phoneError}
          aria-describedby={phoneError ? "member-phone-error" : undefined}
          disabled={created}
        />
        {phoneError && (
          <p id="member-phone-error" className="field-error" role="alert">
            {phoneError}
          </p>
        )}
      </div>

      <label className="toggle">
        <input
          type="checkbox"
          checked={guest}
          disabled={created}
          onChange={(e) => setGuest(e.target.checked)}
        />
        <span>
          <strong>{t("guest_label")}</strong>
          <span className="muted small"> — {t("guest_hint")}</span>
        </span>
      </label>

      {member && manager && <MemberDateFix memberId={member.id} onFixed={onDone} />}

      {showClass && (
        <div className="field">
          <label htmlFor="member-class">{t("class_for_member")}</label>
          <Select
              id="member-class"
              value={classId}
              ariaLabel={t("class_for_member")}
              onChange={(v) => {
                setClassId(v);
                const key = classes.find((x) => String(x.id) === v)?.default_plan_key;
                if (key && plans.some((p) => p.key === key)) setPlanKey(key);
              }}
              options={[
                { value: "", label: t("no_class") },
                ...classes.map((c) => ({
                  value: String(c.id),
                  label: `${c.name} · ${c.weekdays.map((d) => t(`day_${d}`)).join(t("list_sep"))} ${formatTime(c.start_time, lang)}`,
                })),
              ]}
            />
          {classDefaultPlan && <span className="muted small">{t("class_default_plan_hint")}</span>}
        </div>
      )}

      {showSubscription && (
        <div className="detail-block">
          <span className="label-text">{t("subscription_now_label")}</span>
          <div className="chips" role="group" aria-label={t("subscription_now_label")}>
            {(["none", "paid", "debt"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`chip ${subMode === mode ? "on" : ""}`}
                disabled={created}
                onClick={() => {
                  setSubMode(mode);
                  // A manual end date or day count only applies to paid subscriptions; debts use whole months.
                  if (mode !== "paid" && (duration.value === MANUAL_END || duration.value === DAYS_MODE)) {
                    duration.setValue("1");
                  }
                }}
              >
                {t(mode === "none" ? "sub_none" : mode === "paid" ? "sub_paid" : "sub_unpaid")}
              </button>
            ))}
          </div>
          {subMode !== "none" && (
            <div className="grid-2">
              <div className="field">
                <label htmlFor="member-plan">{t("subscription_plan")}</label>
                <Select
                  id="member-plan"
                  value={planKey}
                  ariaLabel={t("subscription_plan")}
                  disabled={created}
                  onChange={setPlanKey}
                  options={plans.map((p) => ({ value: p.key, label: planLabel(t, p) }))}
                />
              </div>
              <div className="field">
                <label htmlFor="member-months">{t("months")}</label>
                <Select
                  id="member-months"
                  value={duration.value}
                  ariaLabel={t("months")}
                  disabled={created}
                  onChange={duration.setValue}
                  options={[
                    ...Array.from({ length: 24 }, (_, i) => ({
                      value: String(i + 1),
                      label: t("month_option", { n: num(i + 1) }),
                    })),
                    ...(subMode === "paid"
                      ? [
                          { value: DAYS_MODE, label: t("sub_days_mode") },
                          { value: MANUAL_END, label: t("sub_manual_end") },
                        ]
                      : []),
                  ]}
                />
              </div>
              {subMode === "paid" && isDays && (
                <div className="field wide">
                  <label htmlFor="member-days">{t("sub_days_count")}</label>
                  <input
                    id="member-days"
                    type="number"
                    min={1}
                    max={3650}
                    dir="ltr"
                    className="input"
                    value={duration.days}
                    disabled={created}
                    onChange={(e) => duration.setDays(toEnglishDigits(e.target.value))}
                  />
                  {!daysValid && <p className="field-error">{t("err_days")}</p>}
                  <span className="muted small">{t("sub_days_hint")}</span>
                </div>
              )}
              <div className="field wide">
                <span className="label-text">{t("price_preview")}</span>
                <div className="duration-chip">
                  {priceTotal > 0 ? formatToman(priceTotal, lang) : t("price_not_set")}
                  {customAmount.trim() && effectiveAmount > 0 && <> → {formatToman(effectiveAmount, lang)}</>}
                </div>
                {customEnd && priceTotal > 0 && (
                  <span className="muted small">{t("sub_billed_months", { n: num(billed) })}</span>
                )}
              </div>
              <div className="field wide">
                <label htmlFor="member-custom-amount">{t("custom_amount_label")}</label>
                <MoneyInput
                  id="member-custom-amount"
                  value={customAmount}
                  onChange={setCustomAmount}
                  disabled={created}
                />
                <span className="muted small">{t("custom_amount_hint")}</span>
              </div>
              {subMode === "paid" ? (
                <>
                  <div className="field wide">
                    <label htmlFor="member-paid-on">{t("payment_date")}</label>
                    <JalaliDatePicker
                      id="member-paid-on"
                      value={paidOn}
                      max={today}
                      disabled={created}
                      onChange={setPaidOn}
                    />
                    <span className="muted small">{t("payment_date_hint")}</span>
                  </div>
                  <div className="field wide">
                    <label htmlFor="member-end-on">{t("end_date")}</label>
                    <JalaliDatePicker
                      id="member-end-on"
                      value={paidEnd}
                      min={addDaysIso(paidOn, 1)}
                      max={addJalaliMonths(paidOn, 120)}
                      disabled={created}
                      onChange={duration.setEndDate}
                    />
                    {customEnd && <span className="muted small">{t("end_date_hint")}</span>}
                    <span className="muted small">
                      {t("sub_preview", {
                        start: formatDate(paidOn, lang),
                        end: formatDate(paidEnd, lang),
                      })}
                    </span>
                  </div>
                </>
              ) : (
                <div className="field wide">
                  <label htmlFor="member-debt-on">{t("debt_date")}</label>
                  <JalaliDatePicker
                    id="member-debt-on"
                    value={debtOn}
                    max={today}
                    disabled={created}
                    onChange={setDebtOn}
                  />
                  <span className="muted small">{t("debt_date_hint")}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {created && <p className="muted small">{t("member_saved_note")}</p>}
      {error && <p className="error">{error}</p>}

      <div className="row">
        <button type="button" className="btn" onClick={onDone}>
          {t("cancel")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {created ? t("retry") : t("save")}
        </button>
      </div>
    </form>
  );
}

function SubscriptionHistory({
  memberId,
  manager,
  version,
  onChanged,
  memberName,
  plans,
  onReceipt,
}: {
  memberId: number;
  manager: boolean;
  version: number;
  onChanged: () => void;
  memberName: string;
  plans: Plan[];
  onReceipt: (r: ReceiptData) => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const confirm = useConfirm();
  const run = useAction();
  const [rows, setRows] = useState<SubscriptionRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .listMemberSubscriptions(memberId)
      .then((r) => {
        setRows(r);
        setError("");
      })
      .catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, version]);

  // Rows are newest first; only the newest sale that isn't voided can be voided.
  const latestId = rows.find((r) => !r.voided)?.id;

  async function voidIt(r: SubscriptionRow) {
    if (!(await confirm(t("confirm_void_subscription"), t("void")))) return;
    const ok = await run(() => api.voidSubscription(r.id), "toast_subscription_voided");
    if (ok) onChanged();
  }

  return (
    <div className="detail-block wide">
      <div className="block-head">
        <span className="block-title">{t("history_title")}</span>
      </div>
      {rows.length === 0 ? (
        <p className="muted small">{t("no_subscriptions")}</p>
      ) : (
        <div className="history">
          {rows.map((r) => (
            <div key={r.id} className={`history-row ${r.voided ? "struck" : ""}`}>
              <div>
                <strong>
                  {planLabelByKey(t, r.plan_key, plans)} · {t("month_option", { n: lang === "fa" ? toPersianDigits(r.months) : String(r.months) })}
                </strong>{" "}
                <span className="num">{r.amount > 0 ? formatToman(r.amount, lang) : ""}</span>
                <div className="muted small">
                  {formatDate(r.start_date, lang)} → {formatDate(r.end_date, lang)} ·{" "}
                  {r.sold_by
                    ? t("sold_on_by", { date: formatDate(r.sold_on, lang), name: r.sold_by })
                    : t("sold_on", { date: formatDate(r.sold_on, lang) })}
                  {r.recorded_on && r.recorded_on !== r.sold_on && (
                    <> · {t("recorded_on", { date: formatDate(r.recorded_on, lang) })}</>
                  )}
                </div>
              </div>
              <div className="actions">
                {!r.voided && r.amount > 0 && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() =>
                      onReceipt({
                        id: r.id,
                        memberName,
                        planKey: r.plan_key,
                        planName: planLabelByKey(t, r.plan_key, plans),
                        months: r.months,
                        amount: r.amount,
                        startDate: r.start_date,
                        endDate: r.end_date,
                        soldOn: r.sold_on,
                        soldBy: r.sold_by,
                      })
                    }
                  >
                    {t("receipt_short")}
                  </button>
                )}
                {r.voided && <span className="pill off">{t("voided")}</span>}
                {manager && r.id === latestId && (
                  <button type="button" className="btn btn-small btn-danger" onClick={() => voidIt(r)}>
                    {t("void")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function MemberHistoryPanel({
  member,
  clubName,
  plans,
  version,
}: {
  member: Member;
  clubName: string;
  plans: Plan[];
  version: number;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<MemberHistory | null>(null);
  const [error, setError] = useState("");
  const [printOpen, setPrintOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .memberHistory(member.id)
      .then((h) => {
        if (cancelled) return;
        setData(h);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.id, version]);

  const numText = (n: number) => (lang === "fa" ? toPersianDigits(n) : String(n));
  const titleOf = (p: MemberPaymentRow) => {
    if (p.kind === "subscription") {
      const plan = planLabelByKey(t, p.plan_key ?? "public", plans);
      const months = p.months ? t("month_option", { n: numText(p.months) }) : "";
      return `${plan} · ${months}`;
    }
    if (p.kind === "product") return p.title || t("record_kind_product");
    return p.title;
  };
  const summary = data
    ? t("member_records_summary", {
        count: numText(data.total_attendance),
        total: formatToman(data.total_paid, lang),
      })
    : "";

  return (
    <div className="detail-block wide">
      <div className="block-head">
        <span className="block-title">{t("member_records_title")}</span>
        <button type="button" className="btn btn-small" disabled={!data} onClick={() => setPrintOpen(true)}>
          {t("print_member_records")}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted small">{t("loading")}</p>}
      {data && (
        <>
          <p className="muted small">{summary}</p>
          <div className="grid-2">
            <div>
              <h3 className="report-h3">{t("attendance_history")}</h3>
              {data.attendance.length === 0 ? (
                <p className="muted small">{t("attendance_empty")}</p>
              ) : (
                <div className="history">
                  {data.attendance.map((a) => (
                    <div key={a.id} className="history-row">
                      <span>{formatDate(a.date, lang)}</span>
                      <span className="muted small">{formatTime(a.time.slice(0, 5), lang)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h3 className="report-h3">{t("payment_history")}</h3>
              {data.payments.length === 0 ? (
                <p className="muted small">{t("payments_empty")}</p>
              ) : (
                <div className="history">
                  {data.payments.map((p) => (
                    <div key={`${p.kind}-${p.id}`} className={`history-row ${p.voided ? "struck" : ""}`}>
                      <div>
                        <strong>{titleOf(p)}</strong>
                        <div className="muted small">
                          {t(`record_kind_${p.kind}`)} · {formatDate(p.date, lang)}
                          {p.voided ? ` · ${t("voided")}` : ""}
                        </div>
                      </div>
                      <span className="num">{formatToman(p.amount, lang)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
      {printOpen && data && (
        <PrintDialog title={t("print_member_records")} clubName={clubName} onClose={() => setPrintOpen(false)}>
          <p className="muted small">
            {fullName(member.first_name, member.last_name)}
            {member.phone ? ` · ${member.phone}` : ""} · {t("member_since")}: {formatDate(member.created_at, lang)}
          </p>
          <p>
            <strong>{summary}</strong>
          </p>
          <h3 className="report-h3">{t("attendance_history")}</h3>
          {data.attendance.length === 0 ? (
            <p className="muted small">{t("attendance_empty")}</p>
          ) : (
            <table className="table report-table">
              <thead>
                <tr>
                  <th>{t("col_date")}</th>
                  <th>{t("col_time")}</th>
                </tr>
              </thead>
              <tbody>
                {data.attendance.map((a) => (
                  <tr key={a.id}>
                    <td>{formatDate(a.date, lang)}</td>
                    <td>{formatTime(a.time.slice(0, 5), lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3 className="report-h3">{t("payment_history")}</h3>
          {data.payments.length === 0 ? (
            <p className="muted small">{t("payments_empty")}</p>
          ) : (
            <table className="table report-table">
              <thead>
                <tr>
                  <th>{t("col_date")}</th>
                  <th>{t("col_kind")}</th>
                  <th>{t("col_description")}</th>
                  <th className="num">{t("col_amount")}</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={`${p.kind}-${p.id}`} className={p.voided ? "struck" : ""}>
                    <td>{formatDate(p.date, lang)}</td>
                    <td>
                      {t(`record_kind_${p.kind}`)}
                      {p.voided ? ` (${t("voided")})` : ""}
                    </td>
                    <td>{titleOf(p)}</td>
                    <td className="num">{formatToman(p.amount, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </PrintDialog>
      )}
    </div>
  );
}

function MemberDetails({
  member,
  clubName,
  martialArts,
  manager,
  onReceipt,
  onMembersChanged,
}: {
  member: Member;
  clubName: string;
  martialArts: boolean;
  manager: boolean;
  onReceipt: (r: ReceiptData) => void;
  onMembersChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const toast = useToast();
  const today = toIso(new Date());
  const [billing, setBilling] = useState<Billing | null>(null);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planKey, setPlanKey] = useState("public");
  // The day the money was received; defaults to today but can be chosen by hand.
  const [paidOn, setPaidOn] = useState(today);
  // An optional amount that differs from the plan price.
  const [customAmount, setCustomAmount] = useState("");
  // A new subscription starts when the current one ends, or on the payment date if none is running.
  const startPreview = billing?.end_date && billing.end_date > paidOn ? billing.end_date : paidOn;
  // Duration: 1–24 months by default, a number of days, or a manually chosen end date.
  const duration = useSubscriptionDuration(startPreview, true);
  const { months, endDate: endPreview, billed, manual, isDays, customEnd, daysValid } = duration;
  const [classId, setClassId] = useState<string>("");
  const [historyVersion, setHistoryVersion] = useState(0);
  const [debtVersion, setDebtVersion] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);

  async function load() {
    try {
      const b = await api.getMemberBilling(member.id);
      setBilling(b);
      setClassId(b.class_id === null ? "" : String(b.class_id));
      const planList = await api.listPlans();
      setPlans(planList);
      let classList: ClassInfo[] = [];
      if (martialArts) {
        classList = await api.listClasses();
        setClasses(classList);
      }
      // A class can set a default plan; use it when the member pays.
      const defaultKey = classList.find((c) => c.id === b.class_id)?.default_plan_key;
      setPlanKey(defaultKey && planList.some((p) => p.key === defaultKey) ? defaultKey : "public");
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.id]);

  async function addSub(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!customAmount.trim() && priceTotal <= 0) {
      toast.error(t("err_plan_price_not_set"));
      return;
    }
    if (customAmount.trim() && effectiveAmount <= 0) {
      toast.error(t("err_amount"));
      return;
    }
    if (isDays && !daysValid) {
      toast.error(t("err_days"));
      return;
    }
    setBusy(true);
    try {
      await api.addSubscription(
        member.id,
        billed,
        planKey,
        paidOn,
        customEnd ? endPreview : undefined,
        customAmount.trim() ? effectiveAmount : undefined,
      );
      toast.success(t("toast_subscription_added"));
      const latest = (await api.listMemberSubscriptions(member.id))[0];
      if (latest) {
        onReceipt({
          id: latest.id,
          memberName: fullName(member.first_name, member.last_name),
          planKey: latest.plan_key,
          planName: planLabelByKey(t, latest.plan_key, plans),
          months: latest.months,
          amount: latest.amount,
          startDate: latest.start_date,
          endDate: latest.end_date,
          soldOn: latest.sold_on,
          soldBy: latest.sold_by,
        });
      }
      setPaidOn(toIso(new Date()));
      setCustomAmount("");
      duration.setValue("1");
      duration.setManualEnd("");
      duration.setDays("30");
      await load();
      setHistoryVersion((v) => v + 1);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveClass() {
    await run(
      () => api.setMemberClass(member.id, classId === "" ? null : Number(classId)),
      classId === "" ? "toast_class_removed" : "toast_class_assigned",
    );
    await load();
  }

  function debtsChanged() {
    setDebtVersion((v) => v + 1);
    load();
    onMembersChanged();
  }

  const num = (n: number) => (lang === "fa" ? toPersianDigits(n) : String(n));
  const plan = plans.find((p) => p.key === planKey);
  const priceTotal = plan ? plan.price_toman * billed : 0;
  const effectiveAmount = customAmount.trim() ? parseMoneyInput(customAmount) : priceTotal;
  const assignedClass = classes.find((c) => String(c.id) === classId);
  const classDefaultPlan =
    assignedClass?.default_plan_key && plans.some((p) => p.key === assignedClass.default_plan_key)
      ? assignedClass.default_plan_key
      : null;

  return (
    <div className="details">
      <div className="muted small full details-meta">
        <span>
          {t("member_since")}: {formatDate(member.created_at, lang)}
        </span>
        {member.phone && (
          <span dir="ltr">
            {t("member_phone")}: {member.phone}
          </span>
        )}
        <button type="button" className="btn btn-small" onClick={() => setCardOpen(true)}>
          {t("print_member_card")}
        </button>
      </div>

      <div className="detail-block">
        <div className="block-head">
          <span className="block-title">{t("subscription_title")}</span>
          {billing && <PaymentPill status={billing.status} />}
        </div>

        {member.is_guest ? (
          <p className="muted small">{t("guest_note")}</p>
        ) : (
          <>
            {billing?.end_date && (
              <p className="muted small">
                {t("ends_on", { date: formatDate(billing.end_date, lang) })}
              </p>
            )}
            <form className="stack" onSubmit={addSub}>
              <div className="inline-form">
                <Select
                  ariaLabel={t("subscription_plan")}
                  value={planKey}
                  onChange={setPlanKey}
                  options={plans.map((p) => ({ value: p.key, label: planLabel(t, p) }))}
                />
                <Select
                  ariaLabel={t("months")}
                  value={duration.value}
                  onChange={duration.setValue}
                  options={[
                    ...Array.from({ length: 24 }, (_, i) => ({
                      value: String(i + 1),
                      label: t("month_option", { n: num(i + 1) }),
                    })),
                    { value: DAYS_MODE, label: t("sub_days_mode") },
                    { value: MANUAL_END, label: t("sub_manual_end") },
                  ]}
                />
              </div>
              {isDays && (
                <div className="field">
                  <label htmlFor={`sub-days-${member.id}`}>{t("sub_days_count")}</label>
                  <input
                    id={`sub-days-${member.id}`}
                    type="number"
                    min={1}
                    max={3650}
                    dir="ltr"
                    className="input"
                    value={duration.days}
                    onChange={(e) => duration.setDays(toEnglishDigits(e.target.value))}
                  />
                  {!daysValid && <p className="field-error">{t("err_days")}</p>}
                  <span className="muted small">{t("sub_days_hint")}</span>
                </div>
              )}
              {classDefaultPlan && (
                <span className="muted small">{t("class_default_plan_hint")}</span>
              )}
              <div className="field">
                <label htmlFor={`sub-paid-on-${member.id}`}>{t("payment_date")}</label>
                <JalaliDatePicker
                  id={`sub-paid-on-${member.id}`}
                  value={paidOn}
                  max={today}
                  onChange={setPaidOn}
                />
                <span className="muted small">{t("payment_date_hint")}</span>
              </div>
              <div className="field">
                <label htmlFor={`sub-end-on-${member.id}`}>{t("end_date")}</label>
                <JalaliDatePicker
                  id={`sub-end-on-${member.id}`}
                  value={endPreview}
                  min={addDaysIso(startPreview, 1)}
                  max={addJalaliMonths(startPreview, 120)}
                  onChange={duration.setEndDate}
                />
                {customEnd && <span className="muted small">{t("end_date_hint")}</span>}
              </div>
              <div className="field">
                <label htmlFor={`sub-custom-amount-${member.id}`}>{t("custom_amount_label")}</label>
                <MoneyInput
                  id={`sub-custom-amount-${member.id}`}
                  value={customAmount}
                  onChange={setCustomAmount}
                />
                <span className="muted small">{t("custom_amount_hint")}</span>
              </div>
              <span className="muted small">
                {t("sub_preview", {
                  start: formatDate(startPreview, lang),
                  end: formatDate(endPreview, lang),
                })}
              </span>
              <div className="row">
                <span className="muted small">
                  {priceTotal > 0 ? formatToman(priceTotal, lang) : t("price_not_set")}
                  {customAmount.trim() && effectiveAmount > 0 && <> → {formatToman(effectiveAmount, lang)}</>}
                  {customEnd && priceTotal > 0 && <> · {t("sub_billed_months", { n: num(billed) })}</>}
                </span>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {t("add_subscription")}
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      {martialArts && (
        <div className="detail-block">
          <div className="block-head">
            <span className="block-title">{t("class_assignment")}</span>
          </div>
          <div className="inline-form">
            <Select
              ariaLabel={t("class_assignment")}
              value={classId}
              disabled={!manager}
              onChange={setClassId}
              options={[
                { value: "", label: t("no_class") },
                ...classes.map((c) => ({
                  value: String(c.id),
                  label: `${c.name} · ${c.weekdays.map((d) => t(`day_${d}`)).join(t("list_sep"))} ${formatTime(c.start_time, lang)}`,
                })),
              ]}
            />
            {manager && (
              <button type="button" className="btn" onClick={saveClass}>
                {t("save")}
              </button>
            )}
          </div>
          {!manager && <p className="muted small">{t("manager_only")}</p>}
        </div>
      )}

      {!member.is_guest && (
        <SubscriptionHistory
          memberId={member.id}
          manager={manager}
          version={historyVersion}
          memberName={fullName(member.first_name, member.last_name)}
          plans={plans}
          onReceipt={onReceipt}
          onChanged={() => {
            load();
            setHistoryVersion((v) => v + 1);
          }}
        />
      )}

      <MemberDebts
        memberId={member.id}
        manager={manager}
        plans={plans}
        clubName={clubName}
        version={debtVersion}
        onChanged={debtsChanged}
      />

      <MemberHistoryPanel
        member={member}
        clubName={clubName}
        plans={plans}
        version={historyVersion + debtVersion}
      />

      {error && <p className="error">{error}</p>}

      {cardOpen && (
        <PrintDialog title={t("print_member_card")} clubName={clubName} onClose={() => setCardOpen(false)}>
          <div className="member-card">
            <div className="member-card-label">{t("membership_card")}</div>
            <div className="member-card-name">{fullName(member.first_name, member.last_name)}</div>
            <table className="table report-table">
              <tbody>
                {member.phone && (
                  <tr>
                    <td>{t("member_phone")}</td>
                    <td dir="ltr">{member.phone}</td>
                  </tr>
                )}
                <tr>
                  <td>{t("member_since")}</td>
                  <td>{formatDate(member.created_at, lang)}</td>
                </tr>
                <tr>
                  <td>{t("col_status")}</td>
                  <td>
                    <PaymentPill status={billing?.status ?? member.payment_status} />
                  </td>
                </tr>
                <tr>
                  <td>{t("col_end_date")}</td>
                  <td>{billing?.end_date ? formatDate(billing.end_date, lang) : "—"}</td>
                </tr>
                <tr>
                  <td>{t("class_for_member")}</td>
                  <td>{assignedClass?.name ?? "—"}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </PrintDialog>
      )}
    </div>
  );
}
