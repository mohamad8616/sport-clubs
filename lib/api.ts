import { invoke } from "@tauri-apps/api/core";

export type Lang = "en" | "fa" | "ku";
export type ClubType = "gym" | "martial_arts";

export interface AppStateInfo {
  language: Lang | null;
  setup_complete: boolean;
  club_name: string | null;
  club_type: ClubType | null;
}

export interface User {
  id: number;
  username: string;
  role: string;
}

export interface SetupInput {
  club_type: ClubType;
  club_name: string;
  username: string;
  password: string;
}

export interface Profile {
  full_name: string;
  website: string;
  email: string;
  phone: string;
  photo: string;
}

export interface Member {
  id: number;
  first_name: string;
  last_name: string;
  phone: string;
  active: boolean;
  checked_in_today: boolean;
  is_guest: boolean;
  /** The day the member was registered ("YYYY-MM-DD"). */
  created_at: string;
  /** Money this member still owes (open debts). */
  debt_total: number;
  /** Payment status: guest | paid | ending | unpaid. */
  payment_status: PaymentStatus;
  /** End date of the latest subscription, if any. */
  end_date: string | null;
  /** The class the member is assigned to, if any. */
  class_id: number | null;
}

export interface ExpiringMember {
  member_id: number;
  first_name: string;
  last_name: string;
  phone: string;
  end_date: string;
  days_left: number;
}

export interface DashboardSummary {
  total_members: number;
  active_members: number;
  checked_in_today: number;
  expiring: ExpiringMember[];
  today_sales_count: number;
  today_income: number;
  today_other_income: number;
  today_product_sales: number;
  today_product_profit: number;
  today_expenses: number;
  today_net: number;
}

export interface CheckIn {
  member_id: number;
  first_name: string;
  last_name: string;
  time: string;
}

export interface StaffUser {
  id: number;
  username: string;
  role: string;
}

export type PaymentStatus = "guest" | "paid" | "ending" | "unpaid";

export interface Billing {
  status: PaymentStatus;
  end_date: string | null;
  class_id: number | null;
  debt_total: number;
}

export interface ClassInfo {
  id: number;
  name: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  duration_minutes: number;
  member_count: number;
  /** Subscription plan used by default when a member of this class pays. */
  default_plan_key: string | null;
}

export interface ClassInput {
  name: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  default_plan_key?: string | null;
}

export interface RosterEntry {
  member_id: number;
  first_name: string;
  last_name: string;
  status: PaymentStatus;
  end_date: string | null;
  active: boolean;
  checked_in_today: boolean;
}

export interface CurrentClass {
  state: "current" | "next" | "none";
  class: ClassInfo | null;
  roster: RosterEntry[];
  now: string;
}

export interface SubscriptionRow {
  id: number;
  plan_key: string;
  months: number;
  start_date: string;
  end_date: string;
  amount: number;
  /** The payment date chosen for this sale (used for receipts and income). */
  sold_on: string;
  /** The day the sale was entered (may be later than the payment date). */
  recorded_on: string;
  sold_by: string | null;
  voided: boolean;
}

export interface DebtPaymentRow {
  id: number;
  debt_id: number;
  member_id: number;
  member_name: string;
  paid_on: string;
  amount: number;
  created_by: string | null;
  voided: boolean;
}

export interface DebtRow {
  id: number;
  member_id: number;
  member_name: string;
  title: string;
  /** The full amount owed when the debt was recorded. */
  amount: number;
  /** Sum of payments that are not voided. */
  paid: number;
  /** What is still owed. */
  remaining: number;
  incurred_on: string;
  plan_key: string | null;
  months: number | null;
  created_by: string | null;
  voided: boolean;
  settled: boolean;
  payments: DebtPaymentRow[];
}

export interface DebtsOverview {
  outstanding_total: number;
  outstanding_count: number;
  debtor_count: number;
  debts: DebtRow[];
  collected_total: number;
  collected_count: number;
  collected: DebtPaymentRow[];
}

export interface DebtInput {
  member_id: number;
  title: string;
  amount: number;
  incurred_on: string;
  plan_key?: string | null;
  months?: number | null;
}

export interface DebtPaymentInput {
  debt_id: number;
  amount: number;
  paid_on: string;
}

export interface AccountInfo {
  id: string;
  name: string;
  active: boolean;
}

export interface BadSubscription {
  id: number;
  plan_key: string;
  plan_name: string;
  months: number;
  amount: number;
  paid_on: string;
}

export interface BadDebt {
  id: number;
  title: string;
  incurred_on: string;
}

export interface BadDebtPayment {
  id: number;
  debt_id: number;
  title: string;
  paid_on: string;
  amount: number;
}

/** A member with wrong dates (in the future or before the year 2000, saved while the clock was wrong). */
export interface BadDates {
  member_id: number;
  member_name: string;
  created_at: string;
  created_at_wrong: boolean;
  subscriptions: BadSubscription[];
  debts: BadDebt[];
  debt_payments: BadDebtPayment[];
}

export interface DateFixInput {
  member_id: number;
  created_at?: string | null;
  subscriptions: { id: number; date: string }[];
  debts: { id: number; date: string }[];
  debt_payments: { id: number; date: string }[];
}

export interface AttendanceRow {
  id: number;
  date: string;
  time: string;
}

export interface MemberPaymentRow {
  id: number;
  /** "subscription" | "debt" | "service" | "product". */
  kind: "subscription" | "debt" | "service" | "product";
  date: string;
  title: string;
  plan_key: string | null;
  months: number | null;
  start_date: string | null;
  end_date: string | null;
  amount: number;
  voided: boolean;
  created_by: string | null;
}

export interface MemberHistory {
  attendance: AttendanceRow[];
  payments: MemberPaymentRow[];
  total_paid: number;
  total_attendance: number;
}

export interface ReportTotals {
  income_total: number;
  sales_count: number;
  product_sales_total: number;
  expense_total: number;
  product_profit_total: number;
  debt_collected_total: number;
  net: number;
}

export interface ReportComparison {
  from: string;
  to: string;
  current: ReportTotals;
  previous: ReportTotals;
}

export interface ClassIncome {
  class_id: number;
  name: string;
  member_count: number;
  count: number;
  amount: number;
}

export interface ReceivableItem {
  debt_id: number;
  member_id: number;
  member_name: string;
  title: string;
  remaining: number;
  incurred_on: string;
  days_old: number;
}

export interface AgingBucket {
  bucket: string;
  count: number;
  amount: number;
}

export interface ReceivablesReport {
  total: number;
  count: number;
  debtors: number;
  aging: AgingBucket[];
  items: ReceivableItem[];
}

export interface ExpenseMonth {
  jy: number;
  jm: number;
  amount: number;
  count: number;
}

export interface TopExpense {
  id: number;
  spent_on: string;
  title: string;
  category: string;
  amount: number;
}

export interface ExpenseReport {
  total: number;
  count: number;
  by_category: CategoryTotal[];
  months: ExpenseMonth[];
  top: TopExpense[];
}

export interface CashflowMonth {
  jy: number;
  jm: number;
  inflow: number;
  outflow: number;
  net: number;
}

export interface CashflowReport {
  inflow: number;
  outflow: number;
  net: number;
  months: CashflowMonth[];
}

export interface NewMember {
  member_id: number;
  name: string;
  created_at: string;
}

export interface ExpiringMemberRow {
  member_id: number;
  name: string;
  phone: string;
  end_date: string;
  days_left: number;
}

export interface MemberStats {
  new_members: NewMember[];
  new_count: number;
  renewed_count: number;
  active_count: number;
  inactive_count: number;
  expired_count: number;
  expiring: ExpiringMemberRow[];
}

export interface BusinessReports {
  report: Report;
  comparison: ReportComparison;
  income_by_class: ClassIncome[];
  receivables: ReceivablesReport;
  products: ProductReport;
  expenses: ExpenseReport;
  cashflow: CashflowReport;
  members: MemberStats;
}

export interface Plan {
  key: string;
  /** Empty for the built-in plans; custom plans have the name the manager chose. */
  name: string;
  price_toman: number;
}

export interface Expense {
  id: number;
  spent_on: string;
  title: string;
  category: string;
  amount: number;
}

export interface ExpenseInput {
  spent_on: string;
  title: string;
  category: string;
  amount: number;
}

export interface PlanIncome {
  plan_key: string;
  amount: number;
  count: number;
}

export interface CategoryTotal {
  category: string;
  amount: number;
  count: number;
}

export interface Service {
  id: number;
  name: string;
  price_toman: number;
  active: boolean;
}

export interface IncomeRow {
  id: number;
  income_on: string;
  title: string;
  member: string | null;
  quantity: number;
  amount: number;
}

export interface IncomeInput {
  income_on: string;
  service_id: number | null;
  title: string;
  member_id: number | null;
  quantity: number;
  amount: number;
}

export interface ServiceIncome {
  title: string;
  amount: number;
  count: number;
}

export interface Report {
  income_total: number;
  sales_count: number;
  income_by_plan: PlanIncome[];
  other_income_total: number;
  other_income_by_service: ServiceIncome[];
  product_sales_count: number;
  product_sales_total: number;
  product_cogs_total: number;
  product_profit_total: number;
  expense_total: number;
  expense_by_category: CategoryTotal[];
  /** Debt payments received in the range. */
  debt_collected_total: number;
  debt_collected_count: number;
  net: number;
}

export interface Product {
  id: number;
  name: string;
  category: string;
  unit: string;
  barcode: string;
  sale_price: number;
  min_stock: number;
  stock_qty: number;
  avg_cost: number | null;
  stock_value: number | null;
  active: boolean;
  low_stock: boolean;
}

export interface ProductInput {
  name: string;
  category: string;
  unit: string;
  barcode: string;
  sale_price: number;
  min_stock: number;
}

export interface PurchaseItemInput {
  product_id: number;
  quantity: number;
  unit_cost: number;
}

export interface PurchaseInput {
  purchased_on: string;
  supplier: string;
  reference: string;
  extra_cost: number;
  note: string;
  items: PurchaseItemInput[];
}

export interface PurchaseItemView {
  id: number;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_cost: number;
  extra_alloc: number;
  line_total: number;
}

export interface PurchaseRow {
  id: number;
  purchased_on: string;
  supplier: string;
  reference: string;
  extra_cost: number;
  note: string;
  items_total: number;
  total_cost: number;
  created_by: string | null;
  voided: boolean;
  items: PurchaseItemView[];
}

export interface SaleItemInput {
  product_id: number;
  quantity: number;
  unit_price: number;
}

export interface SaleInput {
  sold_on: string;
  member_id: number | null;
  customer_name: string;
  discount: number;
  note: string;
  items: SaleItemInput[];
}

export interface SaleItemView {
  id: number;
  product_id: number;
  product_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  unit_cost: number | null;
  cogs: number | null;
}

export interface SaleRow {
  id: number;
  sold_on: string;
  member: string | null;
  customer_name: string;
  subtotal: number;
  discount: number;
  total: number;
  note: string;
  created_by: string | null;
  voided: boolean;
  cogs: number | null;
  profit: number | null;
  items: SaleItemView[];
}

export interface ProductSalesTotal {
  product_id: number;
  name: string;
  quantity: number;
  revenue: number;
  cogs: number;
  profit: number;
}

export interface LowStockItem {
  product_id: number;
  name: string;
  unit: string;
  stock_qty: number;
  min_stock: number;
}

export interface ProductReport {
  revenue: number;
  cogs: number;
  gross_profit: number;
  sales_count: number;
  purchases_total: number;
  purchases_count: number;
  inventory_value: number;
  inventory_retail_value: number;
  inventory_units: number;
  top_products: ProductSalesTotal[];
  low_stock: LowStockItem[];
}

export interface StockMovement {
  id: number;
  moved_on: string;
  kind: string;
  ref_id: number;
  qty_delta: number;
  value_delta: number;
  unit_cost: number;
  balance_qty: number;
  balance_value: number;
}

export interface RecurringExpense {
  id: number;
  title: string;
  category: string;
  amount: number;
  day_of_month: number;
  active: boolean;
  last_added_month: string;
}

export interface RecurringInput {
  title: string;
  category: string;
  amount: number;
  day_of_month: number;
}

export interface AutoBackup {
  enabled: boolean;
  frequency: "daily" | "weekly";
  folder: string;
  last_backup: string;
}

export interface DebtAlert {
  id: number;
  member_id: number;
  member_name: string;
  title: string;
  remaining: number;
  incurred_on: string;
  days_old: number;
}

export interface UnrenewedAlert {
  member_id: number;
  member_name: string;
  phone: string;
  end_date: string | null;
  days_overdue: number;
}

export interface LowStockAlert {
  id: number;
  name: string;
  stock_qty: number;
  min_stock: number;
}

export interface SmartAlerts {
  old_debts: DebtAlert[];
  unrenewed: UnrenewedAlert[];
  low_stock: LowStockAlert[];
}

export interface AuditRow {
  id: number;
  at: string;
  username: string;
  action: string;
  details: string;
}

export const api = {
  getAppState: () => invoke<AppStateInfo>("get_app_state"),
  setLanguage: (language: Lang) => invoke<void>("set_language", { language }),
  completeSetup: (input: SetupInput) => invoke<User>("complete_setup", { input }),
  login: (username: string, password: string) =>
    invoke<User>("login", { username, password }),
  logout: () => invoke<void>("logout"),
  getCurrentUser: () => invoke<User | null>("get_current_user"),
  changeMyPassword: (currentPassword: string, newPassword: string) =>
    invoke<void>("change_my_password", {
      input: { current_password: currentPassword, new_password: newPassword },
    }),

  listAccounts: () => invoke<AccountInfo[]>("list_accounts"),
  createAccount: () => invoke<string>("create_account"),
  switchAccount: (id: string) => invoke<void>("switch_account", { id }),

  getTheme: () => invoke<string>("get_theme"),
  setTheme: (theme: string) => invoke<void>("set_theme", { theme }),
  getFontSize: () => invoke<string>("get_font_size"),
  setFontSize: (size: string) => invoke<void>("set_font_size", { size }),

  getProfile: () => invoke<Profile>("get_profile"),
  saveProfile: (profile: Profile) =>
    invoke<void>("save_profile", { input: profile }),

  backupDatabase: (dest: string) => invoke<void>("backup_database", { dest }),
  restoreDatabase: (src: string) => invoke<string>("restore_database", { src }),
  exportTextFile: (dest: string, content: string) =>
    invoke<void>("export_text_file", { dest, content }),

  updateClubName: (name: string) => invoke<void>("update_club_name", { name }),

  listMembers: (search: string) => invoke<Member[]>("list_members", { search }),
  createMember: (firstName: string, lastName: string, isGuest: boolean, phone = "") =>
    invoke<number>("create_member", {
      input: { first_name: firstName, last_name: lastName, is_guest: isGuest, phone },
    }),
  updateMember: (id: number, firstName: string, lastName: string, isGuest: boolean, phone = "") =>
    invoke<void>("update_member", {
      id,
      input: { first_name: firstName, last_name: lastName, is_guest: isGuest, phone },
    }),
  dashboardSummary: (days = 7) =>
    invoke<DashboardSummary>("dashboard_summary", { days }),
  setMemberActive: (id: number, active: boolean) =>
    invoke<void>("set_member_active", { id, active }),
  checkIn: (memberId: number) => invoke<void>("check_in", { memberId }),
  /** Checks in several members at once; returns the number of new check-ins. */
  checkInMany: (memberIds: number[]) => invoke<number>("check_in_many", { memberIds }),
  listTodayCheckIns: () => invoke<CheckIn[]>("list_today_check_ins"),
  memberHistory: (memberId: number) =>
    invoke<MemberHistory>("member_history", { memberId }),

  listStaff: () => invoke<StaffUser[]>("list_staff"),
  createReceptionist: (username: string, password: string) =>
    invoke<void>("create_receptionist", { input: { username, password } }),
  removeReceptionist: (id: number) => invoke<void>("remove_receptionist", { id }),
  resetReceptionistPassword: (id: number, password: string) =>
    invoke<void>("reset_receptionist_password", { input: { id, password } }),

  getMemberBilling: (memberId: number) =>
    invoke<Billing>("get_member_billing", { memberId }),
  /**
   * `paidOn` is the date the money was received ("YYYY-MM-DD"); today when omitted.
   * When `endDate` is given, the subscription ends on that date instead of `months` months later
   * (the price is the plan price times the number of months the period covers).
   */
  addSubscription: (
    memberId: number,
    months: number,
    planKey: string,
    paidOn?: string,
    endDate?: string,
    amount?: number,
  ) =>
    invoke<string>("add_subscription", {
      memberId,
      months,
      planKey,
      paidOn: paidOn ?? null,
      endDate: endDate ?? null,
      amount: amount ?? null,
    }),
  listMemberSubscriptions: (memberId: number) =>
    invoke<SubscriptionRow[]>("list_member_subscriptions", { memberId }),
  voidSubscription: (id: number) => invoke<void>("void_subscription", { id }),
  renewClassMembers: (classId: number, planKey: string, months: number) =>
    invoke<number>("renew_class_members", { classId, planKey, months }),

  listMemberDebts: (memberId: number) =>
    invoke<DebtRow[]>("list_member_debts", { memberId }),
  addDebt: (input: DebtInput) => invoke<number>("add_debt", { input }),
  /** Records a payment against a debt and returns what is still owed. */
  recordDebtPayment: (input: DebtPaymentInput) =>
    invoke<number>("record_debt_payment", { input }),
  voidDebt: (id: number) => invoke<void>("void_debt", { id }),
  voidDebtPayment: (id: number) => invoke<void>("void_debt_payment", { id }),
  debtsOverview: (from: string, to: string) =>
    invoke<DebtsOverview>("debts_overview", { from, to }),

  badDatesOverview: () => invoke<BadDates[]>("bad_dates_overview"),
  memberBadDates: (memberId: number) =>
    invoke<BadDates | null>("member_bad_dates", { memberId }),
  fixMemberDates: (input: DateFixInput) => invoke<void>("fix_member_dates", { input }),

  listClasses: () => invoke<ClassInfo[]>("list_classes"),
  createClass: (input: ClassInput) => invoke<number>("create_class", { input }),
  updateClass: (id: number, input: ClassInput) =>
    invoke<void>("update_class", { id, input }),
  deleteClass: (id: number) => invoke<void>("delete_class", { id }),
  classRoster: (classId: number) =>
    invoke<RosterEntry[]>("class_roster", { classId }),
  setMemberClass: (memberId: number, classId: number | null) =>
    invoke<void>("set_member_class", { memberId, classId }),
  currentClass: () => invoke<CurrentClass>("current_class"),

  listPlans: () => invoke<Plan[]>("list_plans"),
  createPlan: (name: string, price: number) => invoke<Plan>("create_plan", { name, price }),
  updatePlanPrice: (key: string, price: number) =>
    invoke<void>("update_plan_price", { key, price }),
  listExpenses: (from: string, to: string) =>
    invoke<Expense[]>("list_expenses", { from, to }),
  addExpense: (input: ExpenseInput) => invoke<number>("add_expense", { input }),
  deleteExpense: (id: number) => invoke<void>("delete_expense", { id }),
  report: (from: string, to: string) => invoke<Report>("report", { from, to }),
  businessReports: (from: string, to: string, prevFrom: string, prevTo: string) =>
    invoke<BusinessReports>("business_reports", { from, to, prevFrom, prevTo }),

  listServices: () => invoke<Service[]>("list_services"),
  addService: (input: { name: string; price_toman: number }) =>
    invoke<number>("add_service", { input }),
  updateServicePrice: (id: number, price: number) =>
    invoke<void>("update_service_price", { id, price }),
  setServiceActive: (id: number, active: boolean) =>
    invoke<void>("set_service_active", { id, active }),
  listIncome: (from: string, to: string) => invoke<IncomeRow[]>("list_income", { from, to }),
  addIncome: (input: IncomeInput) => invoke<number>("add_income", { input }),
  deleteIncome: (id: number) => invoke<void>("delete_income", { id }),

  listProducts: () => invoke<Product[]>("list_products"),
  createProduct: (input: ProductInput) => invoke<number>("create_product", { input }),
  updateProduct: (id: number, input: ProductInput) =>
    invoke<void>("update_product", { id, input }),
  setProductActive: (id: number, active: boolean) =>
    invoke<void>("set_product_active", { id, active }),
  addProductPurchase: (input: PurchaseInput) =>
    invoke<number>("add_product_purchase", { input }),
  voidProductPurchase: (id: number) => invoke<void>("void_product_purchase", { id }),
  listProductPurchases: (from: string, to: string) =>
    invoke<PurchaseRow[]>("list_product_purchases", { from, to }),
  addProductSale: (input: SaleInput) => invoke<number>("add_product_sale", { input }),
  voidProductSale: (id: number) => invoke<void>("void_product_sale", { id }),
  listProductSales: (from: string, to: string) =>
    invoke<SaleRow[]>("list_product_sales", { from, to }),
  getProductSale: (id: number) => invoke<SaleRow>("get_product_sale", { id }),
  productReport: (from: string, to: string) =>
    invoke<ProductReport>("product_report", { from, to }),
  listStockMovements: (productId: number) =>
    invoke<StockMovement[]>("list_stock_movements", { productId }),

  smartAlerts: () => invoke<SmartAlerts>("smart_alerts"),
  listAuditLog: (limit = 100) => invoke<AuditRow[]>("list_audit_log", { limit }),
  getAutoBackup: () => invoke<AutoBackup>("get_auto_backup"),
  setAutoBackup: (enabled: boolean, frequency: "daily" | "weekly", folder: string) =>
    invoke<void>("set_auto_backup", { enabled, frequency, folder }),
  runAutoBackup: () => invoke<string | null>("run_auto_backup"),
  listRecurringExpenses: () => invoke<RecurringExpense[]>("list_recurring_expenses"),
  addRecurringExpense: (input: RecurringInput) =>
    invoke<number>("add_recurring_expense", { input }),
  setRecurringExpenseActive: (id: number, active: boolean) =>
    invoke<void>("set_recurring_expense_active", { id, active }),
  deleteRecurringExpense: (id: number) => invoke<void>("delete_recurring_expense", { id }),
  applyRecurringExpenses: () => invoke<number>("apply_recurring_expenses"),
  getReceptionistDiscountLimit: () =>
    invoke<number>("get_receptionist_discount_limit"),
  setReceptionistDiscountLimit: (limit: number) =>
    invoke<void>("set_receptionist_discount_limit", { limit }),
};
