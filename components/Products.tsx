"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  Member,
  Product,
  ProductReport,
  PurchaseRow,
  SaleRow,
  StockMovement,
} from "@/lib/api";
import { useConfirm } from "@/lib/confirm";
import { saveCsvFile } from "@/lib/csv";
import { useI18n } from "@/lib/i18n";
import { FA_MONTHS, formatDate, toEnglishDigits } from "@/lib/jalali";
import { formatMoneyInput, formatToman, parseMoneyInput } from "@/lib/money";
import { fullName } from "@/lib/names";
import { currentJalali, jalaliMonthBounds, toIso } from "@/lib/period";
import { num } from "@/lib/time";
import { MoneyInput, useAction, useErrorText, useSaveShortcut } from "./common";
import { ProductReceiptModal } from "./ProductReceipt";
import { Select } from "./Select";
import { useToast } from "./Toast";

const CATEGORIES = ["beverage", "sportswear", "equipment", "supplement", "other"];
const PRODUCTS_STATE_KEY = "gym:products-state";
const PRODUCTS_TAB_KEY = "gym:products-tab";

type Tab = "sell" | "products" | "purchases" | "history" | "report";

/** Restores the last selected tab and month; a quick-search jump can override the tab. */
function loadProductsState(today: { jy: number; jm: number }, manager: boolean) {
  let quickTab = "";
  let savedTab = "sell";
  let jy = today.jy;
  let jm = today.jm;
  try {
    quickTab = localStorage.getItem(PRODUCTS_TAB_KEY) ?? "";
    if (quickTab) localStorage.removeItem(PRODUCTS_TAB_KEY);
    const raw = localStorage.getItem(PRODUCTS_STATE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { tab?: string; jy?: number; jm?: number };
      if (typeof p.tab === "string") savedTab = p.tab;
      if (
        Number.isInteger(p.jy) &&
        Number.isInteger(p.jm) &&
        (p.jm as number) >= 1 &&
        (p.jm as number) <= 12 &&
        (p.jy as number) >= today.jy - 5 &&
        (p.jy as number) <= today.jy + 2
      ) {
        jy = p.jy as number;
        jm = p.jm as number;
      }
    }
  } catch {
    /* storage unavailable */
  }
  const allowed: Tab[] = manager
    ? ["sell", "products", "purchases", "history", "report"]
    : ["sell", "history"];
  const chosen = (allowed as string[]).includes(quickTab)
    ? quickTab
    : (allowed as string[]).includes(savedTab)
      ? savedTab
      : "sell";
  return { tab: chosen as Tab, jy, jm };
}

function parseQty(raw: string): number {
  const digits = toEnglishDigits(raw).replace(/[^0-9]/g, "");
  return digits ? parseInt(digits, 10) : 0;
}

/** Product sales & inventory: selling at the counter, the product catalogue, wholesale purchases,
 *  sales history and the inventory / gross-profit report. Managers see costs and profits. */
export function Products({ manager, clubName }: { manager: boolean; clubName: string }) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const today = currentJalali();
  const [initial] = useState(() => loadProductsState(today, manager));
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [jy, setJy] = useState(initial.jy);
  const [jm, setJm] = useState(initial.jm);
  const bounds = useMemo(() => jalaliMonthBounds(jy, jm), [jy, jm]);
  const [loading, setLoading] = useState(false);

  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [report, setReport] = useState<ProductReport | null>(null);
  const [receipt, setReceipt] = useState<SaleRow | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");

  const tabs: Tab[] = manager
    ? ["sell", "products", "purchases", "history", "report"]
    : ["sell", "history"];

  useEffect(() => {
    let cancelled = false;
    api
      .listProducts()
      .then((list) => {
        if (!cancelled) {
          setProducts(list);
          setError("");
        }
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (tab === "history") {
      api
        .listProductSales(bounds.from, bounds.to)
        .then((r) => {
          if (!cancelled) {
            setSales(r);
            setError("");
          }
        })
        .catch((e) => !cancelled && setError(errorText(e)))
        .finally(() => !cancelled && setLoading(false));
    } else if (tab === "purchases" && manager) {
      api
        .listProductPurchases(bounds.from, bounds.to)
        .then((r) => {
          if (!cancelled) {
            setPurchases(r);
            setError("");
          }
        })
        .catch((e) => !cancelled && setError(errorText(e)))
        .finally(() => !cancelled && setLoading(false));
    } else if (tab === "report" && manager) {
      api
        .productReport(bounds.from, bounds.to)
        .then((r) => {
          if (!cancelled) {
            setReport(r);
            setError("");
          }
        })
        .catch((e) => !cancelled && setError(errorText(e)))
        .finally(() => !cancelled && setLoading(false));
    } else {
      setLoading(false);
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, bounds.from, bounds.to, version, manager]);

  useEffect(() => {
    try {
      localStorage.setItem(PRODUCTS_STATE_KEY, JSON.stringify({ tab, jy, jm }));
    } catch {
      /* storage unavailable */
    }
  }, [tab, jy, jm]);

  useEffect(() => {
    function onQuick(e: Event) {
      const wanted = (e as CustomEvent<string>).detail;
      const allowed: Tab[] = manager
        ? ["sell", "products", "purchases", "history", "report"]
        : ["sell", "history"];
      if ((allowed as string[]).includes(wanted)) setTab(wanted as Tab);
    }
    window.addEventListener("gym:products-tab", onQuick);
    return () => window.removeEventListener("gym:products-tab", onQuick);
  }, [manager]);

  const changed = () => setVersion((v) => v + 1);
  const monthName = (m: number) => (lang === "fa" ? FA_MONTHS[m - 1] : t(`jmonth_${m}`));

  return (
    <section className="section">
      <h1>{t("products_title")}</h1>

      <div className="chips" role="tablist" aria-label={t("products_title")}>
        {tabs.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={`chip ${tab === k ? "on" : ""}`}
            onClick={() => setTab(k)}
          >
            {t(`products_tab_${k}`)}
          </button>
        ))}
      </div>

      {tab !== "sell" && (
        <div className="row">
          <span className="muted small">{t("month_label")}</span>
          <div className="inline-form">
            <Select
              ariaLabel={t("month_label")}
              value={String(jm)}
              onChange={(v) => setJm(Number(v))}
              options={Array.from({ length: 12 }, (_, i) => ({
                value: String(i + 1),
                label: monthName(i + 1),
              }))}
            />
            <Select
              ariaLabel={t("year_label")}
              value={String(jy)}
              onChange={(v) => setJy(Number(v))}
              options={[today.jy - 2, today.jy - 1, today.jy, today.jy + 1].map((y) => ({
                value: String(y),
                label: num(y, lang),
              }))}
            />
          </div>
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {loading && <p className="muted">{t("loading")}</p>}

      {tab === "sell" && (
        <SellTab products={products} manager={manager} onChanged={changed} onReceipt={setReceipt} />
      )}
      {tab === "products" && manager && <ProductsTab products={products} onChanged={changed} />}
      {tab === "purchases" && manager && (
        <PurchasesTab products={products} purchases={purchases} onChanged={changed} />
      )}
      {tab === "history" && (
        <HistoryTab
          sales={sales}
          manager={manager}
          onReceipt={setReceipt}
          onChanged={changed}
        />
      )}
      {tab === "report" && manager && <ReportTab report={report} bounds={bounds} />}

      <ProductReceiptModal sale={receipt} clubName={clubName} onClose={() => setReceipt(null)} />
    </section>
  );
}

// ===================== Sell (POS) =====================

interface CartLine {
  product_id: number;
  name: string;
  unit: string;
  qty: number;
  priceText: string;
}

function SellTab({
  products,
  manager,
  onChanged,
  onReceipt,
}: {
  products: Product[];
  manager: boolean;
  onChanged: () => void;
  onReceipt: (sale: SaleRow) => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();

  const [members, setMembers] = useState<Member[]>([]);
  const [productId, setProductId] = useState("");
  const [qtyText, setQtyText] = useState("1");
  const [priceText, setPriceText] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);

  const [date, setDate] = useState(() => toIso(new Date()));
  const [memberId, setMemberId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [discountText, setDiscountText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // Barcode field, hardware scanner input and camera scanning.
  const [scanCode, setScanCode] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  const [scanError, setScanError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimer = useRef<number | null>(null);
  const cartRef = useRef<CartLine[]>(cart);
  // Receptionists may only give a discount up to the manager's limit.
  const [discountLimit, setDiscountLimit] = useState(0);

  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  useEffect(() => {
    api.listMembers("").then(setMembers).catch(() => {});
    if (!manager) {
      api.getReceptionistDiscountLimit().then(setDiscountLimit).catch(() => {});
    }
    return () => {
      if (scanTimer.current) window.clearInterval(scanTimer.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeProducts = products.filter((p) => p.active);
  const selected = activeProducts.find((p) => String(p.id) === productId);

  function pickProduct(v: string) {
    setProductId(v);
    const p = activeProducts.find((x) => String(x.id) === v);
    if (p) setPriceText(formatMoneyInput(String(p.sale_price)));
  }

  function addItem() {
    if (!selected) return;
    const qty = parseQty(qtyText);
    if (qty < 1) {
      toast.error(t("err_product_quantity"));
      return;
    }
    const existing = cart.find((l) => l.product_id === selected.id);
    const already = existing ? existing.qty : 0;
    if (already + qty > selected.stock_qty) {
      toast.error(t("sale_not_enough_stock", { name: selected.name, n: num(selected.stock_qty, lang) }));
      return;
    }
    const nextPrice = priceText || formatMoneyInput(String(selected.sale_price));
    if (existing) {
      setCart((prev) =>
        prev.map((l) =>
          l.product_id === selected.id
            ? { ...l, qty: l.qty + qty, priceText: nextPrice }
            : l
        )
      );
    } else {
      setCart((prev) => [
        ...prev,
        {
          product_id: selected.id,
          name: selected.name,
          unit: selected.unit,
          qty,
          priceText: nextPrice,
        },
      ]);
    }
    setQtyText("1");
  }

  function addByBarcode(raw: string) {
    const code = raw.trim().toLowerCase();
    if (!code) return;
    const p = activeProducts.find((x) => x.barcode.trim().toLowerCase() === code);
    if (!p) {
      toast.error(t("scan_not_found", { code: raw.trim() }));
      return;
    }
    const existing = cartRef.current.find((l) => l.product_id === p.id);
    const already = existing ? existing.qty : 0;
    if (already + 1 > p.stock_qty) {
      toast.error(t("sale_not_enough_stock", { name: p.name, n: num(p.stock_qty, lang) }));
      return;
    }
    const nextPrice = formatMoneyInput(String(p.sale_price));
    if (existing) {
      setCart((prev) =>
        prev.map((l) => (l.product_id === p.id ? { ...l, qty: l.qty + 1 } : l))
      );
    } else {
      setCart((prev) => [
        ...prev,
        { product_id: p.id, name: p.name, unit: p.unit, qty: 1, priceText: nextPrice },
      ]);
    }
  }

  function stopCamera() {
    if (scanTimer.current) window.clearInterval(scanTimer.current);
    scanTimer.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanOpen(false);
  }

  async function startCamera() {
    setScanError("");
    type DetectorCtor = new (opts?: { formats?: string[] }) => {
      detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]>;
    };
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) {
      setScanError(t("scan_camera_unsupported"));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setScanOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);
      const detector = new Ctor({ formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"] });
      scanTimer.current = window.setInterval(async () => {
        if (!videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes.length > 0) {
            const value = codes[0].rawValue;
            stopCamera();
            addByBarcode(value);
          }
        } catch {
          /* skip unreadable frame */
        }
      }, 500);
    } catch {
      setScanError(t("scan_camera_unsupported"));
      stopCamera();
    }
  }

  function updateLine(id: number, patch: Partial<CartLine>) {
    setCart((prev) => prev.map((l) => (l.product_id === id ? { ...l, ...patch } : l)));
  }

  function removeLine(id: number) {
    setCart((prev) => prev.filter((l) => l.product_id !== id));
  }

  function clearAll() {
    setCart([]);
    setDiscountText("");
    setCustomerName("");
    setNote("");
    setMemberId("");
  }

  const subtotal = cart.reduce((s, l) => s + l.qty * parseMoneyInput(l.priceText), 0);
  const discount = parseMoneyInput(discountText);
  const discountError = discount > subtotal;
  const total = Math.max(0, subtotal - discount);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy || cart.length === 0) return;
    for (const line of cart) {
      if (line.qty < 1) {
        toast.error(t("err_product_quantity"));
        return;
      }
      const p = products.find((x) => x.id === line.product_id);
      if (p && line.qty > p.stock_qty) {
        toast.error(t("sale_not_enough_stock", { name: p.name, n: num(p.stock_qty, lang) }));
        return;
      }
    }
    if (discount > subtotal) {
      toast.error(t("err_sale_discount"));
      return;
    }
    if (!manager && discount > discountLimit) {
      toast.error(t("err_discount_limit"));
      return;
    }
    setBusy(true);
    try {
      const id = await api.addProductSale({
        sold_on: date,
        member_id: memberId === "" ? null : Number(memberId),
        customer_name: customerName.trim(),
        discount,
        note: note.trim(),
        items: cart.map((l) => ({
          product_id: l.product_id,
          quantity: l.qty,
          unit_price: parseMoneyInput(l.priceText),
        })),
      });
      const saved = await api.getProductSale(id);
      toast.success(t("toast_sale_done"));
      setCart([]);
      setDiscountText("");
      setCustomerName("");
      setNote("");
      setMemberId("");
      onReceipt(saved);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useSaveShortcut(() => void submit(), busy);

  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="subtitle">{t("sell_new")}</h2>
      <p className="muted small">{t("sell_note")}</p>

      <div className="field">
        <label htmlFor="sale-barcode">{t("product_barcode")}</label>
        <div className="inline-form">
          <input
            id="sale-barcode"
            className="input"
            dir="ltr"
            placeholder={t("sell_barcode_ph")}
            value={scanCode}
            onChange={(e) => setScanCode(toEnglishDigits(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addByBarcode(scanCode);
                setScanCode("");
              }
            }}
          />
          <button type="button" className="btn" onClick={() => void startCamera()}>
            {t("scan_camera")}
          </button>
        </div>
        <span className="muted small">{t("sell_barcode_hint")}</span>
        {scanError && <p className="field-error">{scanError}</p>}
      </div>
      {scanOpen && (
        <div className="scan-box">
          <video ref={videoRef} className="scan-video" muted playsInline />
          <button type="button" className="btn btn-small" onClick={stopCamera}>
            {t("close")}
          </button>
        </div>
      )}

      {activeProducts.length === 0 ? (
        <p className="muted">{t("products_none")}</p>
      ) : (
        <div className="grid-2">
          <div className="field">
            <label htmlFor="sale-product">{t("sale_product")}</label>
            <Select
              id="sale-product"
              value={productId}
              onChange={pickProduct}
              options={[
                { value: "", label: t("sale_pick_product") },
                ...activeProducts.map((p) => ({
                  value: String(p.id),
                  label: `${p.name} · ${t("sale_stock_short", { n: num(p.stock_qty, lang) })} · ${formatToman(p.sale_price, lang)}`,
                })),
              ]}
            />
          </div>
          <div className="field">
            <label htmlFor="sale-qty">{t("sale_quantity")}</label>
            <input
              id="sale-qty"
              className="input"
              type="number"
              min={1}
              step={1}
              dir="ltr"
              value={qtyText}
              onChange={(e) => setQtyText(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="sale-price">{t("sale_unit_price")}</label>
            <MoneyInput id="sale-price" value={priceText} onChange={setPriceText} />
          </div>
          <div className="field" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn"
              disabled={!selected}
              onClick={addItem}
            >
              {t("sale_add_item")}
            </button>
          </div>
        </div>
      )}

      <div className="detail-block">
        <h3 className="block-title">{t("sale_cart")}</h3>
        {cart.length === 0 ? (
          <p className="muted small">{t("sale_cart_empty")}</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t("sale_col_product")}</th>
                <th>{t("sale_col_qty")}</th>
                <th>{t("sale_col_price")}</th>
                <th className="num">{t("sale_col_total")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cart.map((line) => (
                <tr key={line.product_id}>
                  <td>
                    <strong>{line.name}</strong>
                    {line.unit ? <span className="muted small"> · {line.unit}</span> : null}
                  </td>
                  <td>
                    <input
                      className="input qty-input"
                      type="number"
                      min={1}
                      step={1}
                      dir="ltr"
                      aria-label={`${t("sale_col_qty")} ${line.name}`}
                      value={line.qty === 0 ? "" : line.qty}
                      onChange={(e) => {
                        const n = parseInt(e.target.value, 10);
                        updateLine(line.product_id, {
                          qty: Number.isFinite(n) && n >= 0 ? n : 0,
                        });
                      }}
                    />
                  </td>
                  <td>
                    <MoneyInput
                      className="input price-input"
                      ariaLabel={`${t("sale_col_price")} ${line.name}`}
                      value={line.priceText}
                      onChange={(v) => updateLine(line.product_id, { priceText: v })}
                    />
                  </td>
                  <td className="num">
                    {formatToman(line.qty * parseMoneyInput(line.priceText), lang)}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() => removeLine(line.product_id)}
                    >
                      {t("remove")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="sale-date">{t("sale_date")}</label>
          <input
            id="sale-date"
            className="input"
            type="date"
            dir="ltr"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="sale-member">{t("sale_member")}</label>
          <Select
            id="sale-member"
            value={memberId}
            onChange={setMemberId}
            options={[
              { value: "", label: t("sale_walk_in") },
              ...members.map((m) => ({
                value: String(m.id),
                label: fullName(m.first_name, m.last_name),
              })),
            ]}
          />
        </div>
        <div className="field">
          <label htmlFor="sale-customer">{t("sale_customer")}</label>
          <input
            id="sale-customer"
            className="input"
            placeholder={t("sale_customer_ph")}
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="sale-discount">{t("sale_discount")}</label>
          <MoneyInput id="sale-discount" value={discountText} onChange={setDiscountText} />
          {!manager && (
            <span className="muted small">
              {t("discount_limit_hint", { amount: formatToman(discountLimit, lang) })}
            </span>
          )}
        </div>
        <div className="field wide">
          <label htmlFor="sale-note">{t("sale_note")}</label>
          <input
            id="sale-note"
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>

      <div className="duration-chip">
        {t("sale_total")}: {formatToman(total, lang)}{" "}
        <span className="muted small">
          ({t("sale_subtotal")}: {formatToman(subtotal, lang)}
          {discount > 0 ? ` · ${t("sale_discount")}: ${formatToman(discount, lang)}` : ""})
        </span>
      </div>
      {discountError && <p className="error">{t("err_sale_discount")}</p>}

      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={busy || (cart.length === 0 && !discountText && !customerName && !note)}
          onClick={clearAll}
        >
          {t("sale_clear")}
        </button>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || cart.length === 0 || discountError}
        >
          {t("sale_submit")}
        </button>
      </div>
    </form>
  );
}

// ===================== Products & stock =====================

function ProductsTab({ products, onChanged }: { products: Product[]; onChanged: () => void }) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("beverage");
  const [unit, setUnit] = useState("");
  const [barcode, setBarcode] = useState("");
  const [price, setPrice] = useState("");
  const [minStock, setMinStock] = useState("0");
  const [busy, setBusy] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const nameError =
    nameTouched && (name.trim() === "" || name.trim().length > 80) ? t("err_product_name") : "";

  const [ledgerFor, setLedgerFor] = useState<number | null>(null);
  const [ledger, setLedger] = useState<Record<number, StockMovement[]>>({});
  const [ledgerError, setLedgerError] = useState("");

  function resetForm() {
    setEditingId(null);
    setName("");
    setCategory("beverage");
    setUnit("");
    setBarcode("");
    setPrice("");
    setMinStock("0");
    setNameTouched(false);
  }

  function startEdit(p: Product) {
    setEditingId(p.id);
    setName(p.name);
    setCategory(p.category);
    setUnit(p.unit);
    setBarcode(p.barcode);
    setPrice(formatMoneyInput(String(p.sale_price)));
    setMinStock(String(p.min_stock));
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setNameTouched(true);
    if (!name.trim() || name.trim().length > 80) {
      return;
    }
    const input = {
      name: name.trim(),
      category,
      unit: unit.trim(),
      barcode: barcode.trim(),
      sale_price: parseMoneyInput(price),
      min_stock: parseQty(minStock),
    };
    setBusy(true);
    try {
      if (editingId === null) {
        await api.createProduct(input);
        toast.success(t("toast_product_added"));
      } else {
        await api.updateProduct(editingId, input);
        toast.success(t("toast_product_updated"));
      }
      resetForm();
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useSaveShortcut(() => void submit(), busy);

  async function toggle(p: Product) {
    if (busy) return;
    setBusy(true);
    try {
      await api.setProductActive(p.id, !p.active);
      toast.success(t(p.active ? "toast_product_hidden" : "toast_product_shown"));
      onChanged();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggleLedger(p: Product) {
    if (ledgerFor === p.id) {
      setLedgerFor(null);
      return;
    }
    setLedgerFor(p.id);
    if (ledger[p.id]) return;
    setLedgerError("");
    try {
      const rows = await api.listStockMovements(p.id);
      setLedger((prev) => ({ ...prev, [p.id]: rows }));
    } catch (e) {
      setLedgerError(errorText(e));
    }
  }

  return (
    <>
      <form className="panel" onSubmit={submit}>
        <h2 className="subtitle">{editingId === null ? t("product_add") : t("product_edit")}</h2>
        <p className="muted small advanced-hint">{t("product_catalog_note")}</p>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="prod-name">{t("product_name")}</label>
            <input
              id="prod-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setNameTouched(true)}
              aria-invalid={!!nameError}
              aria-describedby={nameError ? "prod-name-error" : undefined}
              required
            />
            {nameError && (
              <p id="prod-name-error" className="field-error" role="alert">
                {nameError}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor="prod-category">{t("product_category")}</label>
            <Select
              id="prod-category"
              value={category}
              onChange={setCategory}
              options={CATEGORIES.map((c) => ({ value: c, label: t(`pcat_${c}`) }))}
            />
          </div>
          <div className="field">
            <label htmlFor="prod-unit">{t("product_unit")}</label>
            <input
              id="prod-unit"
              className="input"
              placeholder={t("product_unit_ph")}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="prod-barcode">{t("product_barcode")}</label>
            <input
              id="prod-barcode"
              className="input"
              dir="ltr"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="prod-price">{t("product_sale_price")}</label>
            <MoneyInput id="prod-price" value={price} onChange={setPrice} />
          </div>
          <div className="field">
            <label htmlFor="prod-min-stock">{t("product_min_stock")}</label>
            <input
              id="prod-min-stock"
              className="input"
              type="number"
              min={0}
              step={1}
              dir="ltr"
              value={minStock}
              onChange={(e) => setMinStock(e.target.value)}
            />
          </div>
        </div>
        <div className="row">
          <span />
          <div className="actions">
            {editingId !== null && (
              <button type="button" className="btn" onClick={resetForm} disabled={busy}>
                {t("cancel")}
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
              {editingId === null ? t("product_add") : t("save")}
            </button>
          </div>
        </div>
      </form>

      {products.length === 0 ? (
        <p className="muted">{t("products_none")}</p>
      ) : (
        <div className="list">
          {products.map((p) => {
            const unitLabel = p.unit || t("product_unit_default");
            return (
              <div key={p.id} className="stack-item">
                <div className={`list-item ${p.active ? "" : "inactive"}`}>
                  <div>
                    <div>
                      <strong>{p.name}</strong>{" "}
                      <span className="muted small">
                        · {t(`pcat_${p.category}`)} · {unitLabel}
                      </span>{" "}
                      {!p.active && <span className="pill off">{t("service_hidden")}</span>}
                      {p.active && p.stock_qty <= 0 && (
                        <span className="pill unpaid">{t("product_out_of_stock")}</span>
                      )}
                      {p.active && p.stock_qty > 0 && p.low_stock && (
                        <span className="pill ending">{t("product_low_stock")}</span>
                      )}
                    </div>
                    <div className="muted small">
                      {t("product_stock_line", { qty: num(p.stock_qty, lang), unit: unitLabel })} ·{" "}
                      {t("product_price_line", { price: formatToman(p.sale_price, lang) })}
                      {p.min_stock > 0
                        ? ` · ${t("product_min_line", { n: num(p.min_stock, lang), unit: unitLabel })}`
                        : ""}
                    </div>
                    {p.avg_cost !== null && p.stock_value !== null && (
                      <div className="muted small">
                        {t("product_cost_line", {
                          cost: formatToman(p.avg_cost, lang),
                          value: formatToman(p.stock_value, lang),
                        })}
                      </div>
                    )}
                    {p.barcode && (
                      <div className="muted small" dir="ltr">
                        {p.barcode}
                      </div>
                    )}
                  </div>
                  <div className="actions">
                    <button type="button" className="btn btn-small" onClick={() => startEdit(p)}>
                      {t("edit")}
                    </button>
                    <button type="button" className="btn btn-small" disabled={busy} onClick={() => toggle(p)}>
                      {p.active ? t("service_hide") : t("service_show")}
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => toggleLedger(p)}>
                      {t("product_ledger")}
                    </button>
                  </div>
                </div>
                {ledgerFor === p.id && (
                  <div className="panel">
                    <h3 className="block-title">{t("product_ledger")}</h3>
                    {ledgerError ? (
                      <p className="error">{ledgerError}</p>
                    ) : !ledger[p.id] ? (
                      <p className="muted">{t("loading")}</p>
                    ) : ledger[p.id].length === 0 ? (
                      <p className="muted">{t("product_ledger_empty")}</p>
                    ) : (
                      <table className="table ledger-table">
                        <thead>
                          <tr>
                            <th>{t("product_ledger_col_date")}</th>
                            <th>{t("product_ledger_col_type")}</th>
                            <th className="num">{t("product_ledger_col_qty")}</th>
                            <th className="num">{t("product_ledger_col_unit_cost")}</th>
                            <th className="num">{t("product_ledger_col_value")}</th>
                            <th className="num">{t("product_ledger_col_balance_qty")}</th>
                            <th className="num">{t("product_ledger_col_balance_value")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ledger[p.id].map((m) => (
                            <tr key={m.id}>
                              <td>{formatDate(m.moved_on, lang)}</td>
                              <td>
                                {t(
                                  m.kind === "purchase"
                                    ? "product_ledger_purchase"
                                    : "product_ledger_sale"
                                )}{" "}
                                <span className="muted small">#{m.ref_id}</span>
                              </td>
                              <td className="num">
                                {m.qty_delta > 0
                                  ? `+${num(m.qty_delta, lang)}`
                                  : `−${num(Math.abs(m.qty_delta), lang)}`}
                              </td>
                              <td className="num">{formatToman(m.unit_cost, lang)}</td>
                              <td className="num">
                                {m.value_delta < 0
                                  ? `−${formatToman(Math.abs(m.value_delta), lang)}`
                                  : formatToman(m.value_delta, lang)}
                              </td>
                              <td className="num">{num(m.balance_qty, lang)}</td>
                              <td className="num">{formatToman(m.balance_value, lang)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

// ===================== Wholesale purchases =====================

interface PurchaseLine {
  key: number;
  product_id: number;
  name: string;
  qty: number;
  costText: string;
}

function PurchasesTab({
  products,
  purchases,
  onChanged,
}: {
  products: Product[];
  purchases: PurchaseRow[];
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();
  const confirm = useConfirm();
  const nextKey = useRef(1);

  const [date, setDate] = useState(() => toIso(new Date()));
  const [supplier, setSupplier] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [extraText, setExtraText] = useState("");
  const [lines, setLines] = useState<PurchaseLine[]>([]);

  const [productId, setProductId] = useState("");
  const [qtyText, setQtyText] = useState("1");
  const [costText, setCostText] = useState("");
  const [busy, setBusy] = useState(false);
  const [voidingId, setVoidingId] = useState<number | null>(null);

  const activeProducts = products.filter((p) => p.active);
  const selected = activeProducts.find((p) => String(p.id) === productId);

  function pickProduct(v: string) {
    setProductId(v);
    const p = activeProducts.find((x) => String(x.id) === v);
    if (p && p.avg_cost !== null && p.avg_cost > 0) {
      setCostText(formatMoneyInput(String(p.avg_cost)));
    } else {
      setCostText("");
    }
  }

  function addLine() {
    if (!selected) return;
    const qty = parseQty(qtyText);
    if (qty < 1) {
      toast.error(t("err_product_quantity"));
      return;
    }
    const cost = parseMoneyInput(costText);
    const same = lines.find(
      (l) => l.product_id === selected.id && parseMoneyInput(l.costText) === cost
    );
    if (same) {
      setLines((prev) =>
        prev.map((l) => (l.key === same.key ? { ...l, qty: l.qty + qty } : l))
      );
    } else {
      setLines((prev) => [
        ...prev,
        {
          key: nextKey.current++,
          product_id: selected.id,
          name: selected.name,
          qty,
          costText,
        },
      ]);
    }
    setQtyText("1");
  }

  function updateLine(key: number, patch: Partial<PurchaseLine>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function removeLine(key: number) {
    setLines((prev) => prev.filter((l) => l.key !== key));
  }

  function resetForm() {
    setLines([]);
    setSupplier("");
    setReference("");
    setNote("");
    setExtraText("");
    setProductId("");
    setQtyText("1");
    setCostText("");
  }

  const itemsTotal = lines.reduce((s, l) => s + l.qty * parseMoneyInput(l.costText), 0);
  const extra = parseMoneyInput(extraText);
  const purchaseTotal = itemsTotal + extra;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy || lines.length === 0) return;
    for (const line of lines) {
      if (line.qty < 1) {
        toast.error(t("err_product_quantity"));
        return;
      }
    }
    setBusy(true);
    try {
      await api.addProductPurchase({
        purchased_on: date,
        supplier: supplier.trim(),
        reference: reference.trim(),
        extra_cost: extra,
        note: note.trim(),
        items: lines.map((l) => ({
          product_id: l.product_id,
          quantity: l.qty,
          unit_cost: parseMoneyInput(l.costText),
        })),
      });
      toast.success(t("purchase_saved"));
      resetForm();
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useSaveShortcut(() => void submit(), busy);

  async function voidPurchase(p: PurchaseRow) {
    if (voidingId !== null) return;
    if (!(await confirm(t("confirm_void_purchase"), t("void")))) return;
    setVoidingId(p.id);
    try {
      await api.voidProductPurchase(p.id);
      toast.success(t("purchase_voided"));
      onChanged();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setVoidingId(null);
    }
  }

  return (
    <>
      <form className="panel" onSubmit={submit}>
        <h2 className="subtitle">{t("purchase_new")}</h2>
        <p className="muted small">{t("purchase_note")}</p>

        {activeProducts.length === 0 ? (
          <p className="muted">{t("products_none")}</p>
        ) : (
          <>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="pur-date">{t("purchase_date")}</label>
                <input
                  id="pur-date"
                  className="input"
                  type="date"
                  dir="ltr"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pur-supplier">{t("purchase_supplier")}</label>
                <input
                  id="pur-supplier"
                  className="input"
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pur-ref">{t("purchase_reference")}</label>
                <input
                  id="pur-ref"
                  className="input"
                  dir="ltr"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pur-note">{t("purchase_note_label")}</label>
                <input
                  id="pur-note"
                  className="input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="pur-product">{t("sale_product")}</label>
                <Select
                  id="pur-product"
                  value={productId}
                  onChange={pickProduct}
                  options={[
                    { value: "", label: t("sale_pick_product") },
                    ...activeProducts.map((p) => ({
                      value: String(p.id),
                      label: `${p.name}${p.unit ? ` (${p.unit})` : ""}`,
                    })),
                  ]}
                />
              </div>
              <div className="field">
                <label htmlFor="pur-qty">{t("sale_quantity")}</label>
                <input
                  id="pur-qty"
                  className="input"
                  type="number"
                  min={1}
                  step={1}
                  dir="ltr"
                  value={qtyText}
                  onChange={(e) => setQtyText(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pur-cost">{t("purchase_unit_cost")}</label>
                <MoneyInput id="pur-cost" value={costText} onChange={setCostText} />
              </div>
              <div className="field" style={{ justifyContent: "flex-end" }}>
                <button type="button" className="btn" disabled={!selected} onClick={addLine}>
                  {t("purchase_add_item")}
                </button>
              </div>
            </div>
          </>
        )}

        <div className="detail-block">
          <h3 className="block-title">{t("purchase_items")}</h3>
          {lines.length === 0 ? (
            <p className="muted small">{t("purchase_items_empty")}</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t("sale_col_product")}</th>
                  <th>{t("sale_col_qty")}</th>
                  <th>{t("purchase_unit_cost")}</th>
                  <th className="num">{t("sale_col_total")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.key}>
                    <td>
                      <strong>{line.name}</strong>
                    </td>
                    <td>
                      <input
                        className="input qty-input"
                        type="number"
                        min={1}
                        step={1}
                        dir="ltr"
                        aria-label={`${t("sale_col_qty")} ${line.name}`}
                        value={line.qty === 0 ? "" : line.qty}
                        onChange={(e) => {
                          const n = parseInt(e.target.value, 10);
                          updateLine(line.key, {
                            qty: Number.isFinite(n) && n >= 0 ? n : 0,
                          });
                        }}
                      />
                    </td>
                    <td>
                      <MoneyInput
                        className="input price-input"
                        ariaLabel={`${t("purchase_unit_cost")} ${line.name}`}
                        value={line.costText}
                        onChange={(v) => updateLine(line.key, { costText: v })}
                      />
                    </td>
                    <td className="num">
                      {formatToman(line.qty * parseMoneyInput(line.costText), lang)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-small btn-danger"
                        onClick={() => removeLine(line.key)}
                      >
                        {t("remove")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="pur-extra">{t("purchase_extra")}</label>
            <MoneyInput id="pur-extra" value={extraText} onChange={setExtraText} />
            <span className="muted small">{t("purchase_extra_hint")}</span>
          </div>
        </div>

        <div className="duration-chip">
          {t("purchase_total")}: {formatToman(purchaseTotal, lang)}{" "}
          <span className="muted small">
            ({t("purchase_items_total")}: {formatToman(itemsTotal, lang)}
            {extra > 0 ? ` · ${t("purchase_extra_short")}: ${formatToman(extra, lang)}` : ""})
          </span>
        </div>

        <div className="row">
          <button
            type="button"
            className="btn"
            disabled={busy || lines.length === 0}
            onClick={resetForm}
          >
            {t("sale_clear")}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || lines.length === 0 || activeProducts.length === 0}
          >
            {t("purchase_save")}
          </button>
        </div>
      </form>

      <h2 className="subtitle">{t("purchases_list_title")}</h2>
      {purchases.length === 0 ? (
        <p className="muted">{t("purchases_none")}</p>
      ) : (
        <div className="list">
          {purchases.map((p) => (
            <div key={p.id} className={`list-item ${p.voided ? "struck" : ""}`}>
              <div>
                <div>
                  <strong>
                    #{p.id} · {p.supplier || t("purchase_supplier_none")}
                  </strong>{" "}
                  <span className="muted small">
                    {formatDate(p.purchased_on, lang)}
                    {p.reference ? ` · ${p.reference}` : ""}
                  </span>{" "}
                  {p.voided && <span className="pill off">{t("voided")}</span>}
                </div>
                <div className="muted small">
                  {p.items
                    .map(
                      (it) =>
                        `${it.product_name} × ${num(it.quantity, lang)} @ ${formatToman(it.unit_cost, lang)}`
                    )
                    .join(" · ")}
                </div>
                {p.extra_cost > 0 && (
                  <div className="muted small">
                    {t("purchase_extra_short")}: {formatToman(p.extra_cost, lang)} ·{" "}
                    {t("purchase_items_total")}: {formatToman(p.items_total, lang)}
                  </div>
                )}
                {p.note && <div className="muted small">{p.note}</div>}
              </div>
              <div className="actions">
                <span className="num">
                  <strong>{formatToman(p.total_cost, lang)}</strong>
                </span>
                {!p.voided && (
                  <button
                    type="button"
                    className="btn btn-small btn-danger"
                    disabled={voidingId === p.id}
                    onClick={() => voidPurchase(p)}
                  >
                    {t("void")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ===================== Sales history =====================

function HistoryTab({
  sales,
  manager,
  onReceipt,
  onChanged,
}: {
  sales: SaleRow[];
  manager: boolean;
  onReceipt: (sale: SaleRow) => void;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();
  const confirm = useConfirm();
  const [voidingId, setVoidingId] = useState<number | null>(null);

  const active = sales.filter((s) => !s.voided);
  const total = active.reduce((s, r) => s + r.total, 0);
  const profit = active.reduce((s, r) => s + (r.profit ?? 0), 0);

  async function voidSale(s: SaleRow) {
    if (voidingId !== null) return;
    if (!(await confirm(t("confirm_void_sale"), t("void")))) return;
    setVoidingId(s.id);
    try {
      await api.voidProductSale(s.id);
      toast.success(t("toast_sale_voided"));
      onChanged();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setVoidingId(null);
    }
  }

  if (sales.length === 0) {
    return <p className="muted">{t("sales_none")}</p>;
  }

  return (
    <>
      <div className="duration-chip">
        {t("sales_month_total", { total: formatToman(total, lang) })}
        {manager ? ` · ${t("sales_month_profit", { profit: formatToman(profit, lang) })}` : ""}
      </div>
      <div className="list">
        {sales.map((s) => (
          <div key={s.id} className={`list-item ${s.voided ? "struck" : ""}`}>
            <div>
              <div>
                <strong>#{s.id}</strong>{" "}
                <span className="muted small">
                  {formatDate(s.sold_on, lang)} ·{" "}
                  {s.member || s.customer_name || t("sale_walk_in")}
                </span>{" "}
                {s.voided && <span className="pill off">{t("voided")}</span>}
              </div>
              <div className="muted small">
                {s.items
                  .map((it) => `${it.product_name} × ${num(it.quantity, lang)}`)
                  .join(" · ")}
              </div>
              {s.note && <div className="muted small">{s.note}</div>}
              {s.created_by && (
                <div className="muted small">{t("sale_sold_by", { name: s.created_by })}</div>
              )}
            </div>
            <div className="actions">
              <div style={{ textAlign: "end" }}>
                <div className="num">
                  <strong>{formatToman(s.total, lang)}</strong>
                </div>
                {manager && s.profit !== null && !s.voided && (
                  <div className="muted small">
                    {t("sale_profit_short", { amount: formatToman(s.profit, lang) })}
                  </div>
                )}
              </div>
              <button type="button" className="btn btn-small" onClick={() => onReceipt(s)}>
                {t("receipt_short")}
              </button>
              {manager && !s.voided && (
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  disabled={voidingId === s.id}
                  onClick={() => voidSale(s)}
                >
                  {t("void")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ===================== Inventory report =====================

function ReportTab({
  report,
  bounds,
}: {
  report: ProductReport | null;
  bounds: { from: string; to: string };
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);

  if (!report) return <p className="muted">{t("loading")}</p>;

  const margin = report.revenue > 0 ? Math.round((report.gross_profit / report.revenue) * 100) : 0;

  async function exportCsv() {
    if (!report || exporting) return;
    setExporting(true);
    try {
      const rows: (string | number)[][] = [
        [
          t("csv_col_section"),
          t("csv_col_item"),
          t("csv_col_count"),
          t("report_revenue"),
          t("report_cogs"),
          t("report_gross_profit"),
        ],
        [
          t("products_title"),
          t("report_revenue"),
          report.sales_count,
          report.revenue,
          report.cogs,
          report.gross_profit,
        ],
        [
          t("products_title"),
          t("report_purchases"),
          report.purchases_count,
          report.purchases_total,
          "",
          "",
        ],
        [
          t("products_title"),
          t("report_inventory_value"),
          report.inventory_units,
          report.inventory_value,
          "",
          "",
        ],
        [
          t("products_title"),
          t("report_inventory_retail"),
          "",
          report.inventory_retail_value,
          "",
          "",
        ],
        ...report.top_products.map((p) => [
          t("report_top_products"),
          p.name,
          p.quantity,
          p.revenue,
          p.cogs,
          p.profit,
        ]),
      ];
      await saveCsvFile(
        t("export_csv"),
        `gym-product-report-${bounds.from}-to-${bounds.to}.csv`,
        rows
      );
      toast.success(t("toast_exported"));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <div className="row">
        <h2 className="subtitle">{t("products_tab_report")}</h2>
        <button type="button" className="btn" disabled={exporting} onClick={exportCsv}>
          {t("export_csv")}
        </button>
      </div>

      <div className="stat-grid">
        <div className="stat">
          <span className="stat-label">{t("report_revenue")}</span>
          <span className="stat-value">{formatToman(report.revenue, lang)}</span>
          <span className="muted small">
            {t("sales_count", { n: num(report.sales_count, lang) })}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">{t("report_cogs")}</span>
          <span className="stat-value">{formatToman(report.cogs, lang)}</span>
        </div>
        <div className={`stat ${report.gross_profit >= 0 ? "stat-good" : "stat-bad"}`}>
          <span className="stat-label">{t("report_gross_profit")}</span>
          <span className="stat-value">{formatToman(report.gross_profit, lang)}</span>
          <span className="muted small">{t("report_margin", { p: num(margin, lang) })}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{t("report_purchases")}</span>
          <span className="stat-value">{formatToman(report.purchases_total, lang)}</span>
          <span className="muted small">
            {t("report_purchases_count", { n: num(report.purchases_count, lang) })}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">{t("report_inventory_value")}</span>
          <span className="stat-value">{formatToman(report.inventory_value, lang)}</span>
          <span className="muted small">
            {t("report_inventory_units", { n: num(report.inventory_units, lang) })}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">{t("report_inventory_retail")}</span>
          <span className="stat-value">{formatToman(report.inventory_retail_value, lang)}</span>
          <span className="muted small">
            {t("report_potential_profit", {
              amount: formatToman(report.inventory_retail_value - report.inventory_value, lang),
            })}
          </span>
        </div>
      </div>

      <div className="panel">
        <h2 className="subtitle">{t("report_top_products")}</h2>
        {report.top_products.length === 0 ? (
          <p className="muted">{t("report_no_sales")}</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t("report_col_product")}</th>
                <th className="num">{t("report_col_qty_sold")}</th>
                <th className="num">{t("report_revenue")}</th>
                <th className="num">{t("report_cogs")}</th>
                <th className="num">{t("report_gross_profit")}</th>
              </tr>
            </thead>
            <tbody>
              {report.top_products.map((p) => (
                <tr key={p.product_id}>
                  <td>
                    <strong>{p.name}</strong>
                  </td>
                  <td className="num">{num(p.quantity, lang)}</td>
                  <td className="num">{formatToman(p.revenue, lang)}</td>
                  <td className="num">{formatToman(p.cogs, lang)}</td>
                  <td className="num">{formatToman(p.profit, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel">
        <h2 className="subtitle">{t("report_low_stock_title")}</h2>
        {report.low_stock.length === 0 ? (
          <p className="muted">{t("report_no_low_stock")}</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t("report_col_product")}</th>
                <th className="num">{t("report_col_stock")}</th>
                <th className="num">{t("report_col_min")}</th>
                <th>{t("report_col_status")}</th>
              </tr>
            </thead>
            <tbody>
              {report.low_stock.map((p) => (
                <tr key={p.product_id}>
                  <td>
                    <strong>{p.name}</strong>
                    {p.unit ? <span className="muted small"> · {p.unit}</span> : null}
                  </td>
                  <td className="num">{num(p.stock_qty, lang)}</td>
                  <td className="num">{num(p.min_stock, lang)}</td>
                  <td>
                    {p.stock_qty <= 0 ? (
                      <span className="pill unpaid">{t("product_out_of_stock")}</span>
                    ) : (
                      <span className="pill ending">{t("product_low_stock")}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
