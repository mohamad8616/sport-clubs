// Development smoke test, run with GYM_SMOKE=1 (optionally GYM_DATA_DIR=<empty folder>):
// exercises the renderer -> preload -> main -> sidecar path using the same invoke() the screens
// use, prints the results as JSON and quits. Not included in the packaged app.
function buildTest(tmpDir) {
  return `
(async () => {
  const inv = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  const out = {};
  const tmpDir = ${JSON.stringify(tmpDir)};
  out.state0 = await inv("get_app_state");
  await inv("set_language", { language: "en" });
  out.user = await inv("complete_setup", { input: { club_type: "gym", club_name: "Electron Test Club", username: "admin", password: "secret123" } });
  const plans = await inv("list_plans");
  out.planKeys = plans.map((p) => p.key);
  await inv("update_plan_price", { key: plans[0].key, price: 500000 });
  const id = await inv("create_member", { input: { first_name: "Ali", last_name: "Test", is_guest: false, phone: "۰۹۱۲۳۴۵۶۷۸۹" } });
  await inv("add_subscription", { memberId: id, months: 1, planKey: plans[0].key });
  out.billing = await inv("get_member_billing", { memberId: id });
  await inv("check_in", { memberId: id });
  out.checkins = await inv("list_today_check_ins");
  out.members = await inv("list_members", { search: "0912" });
  out.memberPhone = out.members.length ? out.members[0].phone : null;
  try { await inv("create_member", { input: { first_name: "Bad", last_name: "Phone", is_guest: false, phone: "abc" } }); out.phoneError = null; }
  catch (e) { out.phoneError = e; }
  out.dash = await inv("dashboard_summary", { days: 30 });

  // Change password and confirm login works with the new password.
  await inv("change_my_password", { input: { current_password: "secret123", new_password: "newSecret456" } });
  await inv("logout");
  await inv("login", { username: "admin", password: "newSecret456" });
  out.passwordChangedLoginOk = (await inv("get_current_user"))?.username === "admin";

  // CSV export through the sidecar file command.
  out.csvPath = tmpDir + "/smoke-export.csv";
  await inv("export_text_file", { dest: out.csvPath, content: "Name\\nAli\\n" });

  // Product sales & inventory: purchase (with freight), sale (with discount), report, stock card, void.
  const now = new Date();
  const today = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
  const productId = await inv("create_product", {
    input: { name: "Smoke Water", category: "beverage", unit: "bottle", barcode: "", sale_price: 15000, min_stock: 2 },
  });
  await inv("add_product_purchase", {
    input: {
      purchased_on: today, supplier: "Smoke Supplier", reference: "INV-1", extra_cost: 1000, note: "",
      items: [{ product_id: productId, quantity: 5, unit_cost: 8000 }],
    },
  });
  const smokeSaleId = await inv("add_product_sale", {
    input: {
      sold_on: today, member_id: id, customer_name: "", discount: 1000, note: "",
      items: [{ product_id: productId, quantity: 2, unit_price: 15000 }],
    },
  });
  const smokeSale = await inv("get_product_sale", { id: smokeSaleId });
  const smokeProducts = await inv("list_products");
  const smokeProduct = smokeProducts.find((p) => p.id === productId);
  out.product = {
    stock: smokeProduct.stock_qty,
    stockValue: smokeProduct.stock_value,
    avgCost: smokeProduct.avg_cost,
    saleTotal: smokeSale.total,
    saleCogs: smokeSale.cogs,
    saleProfit: smokeSale.profit,
    movements: (await inv("list_stock_movements", { productId })).length,
    report: await inv("product_report", { from: today, to: today }),
  };
  out.productReportOk =
    smokeProduct.stock_qty === 3 &&
    smokeProduct.stock_value === 24600 &&
    smokeSale.total === 29000 &&
    smokeSale.cogs === 16400 &&
    smokeSale.profit === 12600 &&
    out.product.movements === 2 &&
    out.product.report.inventory_value === 24600;
  await inv("void_product_sale", { id: smokeSaleId });
  out.productVoidRestored = (await inv("list_products")).find((p) => p.id === productId).stock_qty === 5;

  try { await inv("void_subscription", { id: 999 }); out.errorPassthrough = null; }
  catch (e) { out.errorPassthrough = e; }
  out.fullscreenBefore = await inv("plugin:window|is_fullscreen", { label: "main" });
  await inv("plugin:window|set_fullscreen", { label: "main", value: true });
  await new Promise((r) => setTimeout(r, 400));
  out.fullscreenMid = await inv("plugin:window|is_fullscreen", { label: "main" });
  await inv("plugin:window|set_fullscreen", { label: "main", value: false });
  // Real @tauri-apps/api Size.toJSON() shape: { Logical: { width, height } } (no "type" field).
  await inv("plugin:window|set_size", { label: "main", value: { Logical: { width: 1180, height: 760 } } });
  await inv("plugin:window|center", { label: "main" });
  out.fullscreenAfter = await inv("plugin:window|is_fullscreen", { label: "main" });
  out.outerWidthAfterSetSize = window.outerWidth;

  // Backup and restore round-trip (restores session to logged out, then log back in).
  out.backupPath = tmpDir + "/smoke-backup.db";
  await inv("backup_database", { dest: out.backupPath });
  await inv("create_member", { input: { first_name: "TempAfterBackup", last_name: "X", is_guest: false, phone: "" } });
  await inv("restore_database", { src: out.backupPath });
  out.loggedOutAfterRestore = (await inv("get_current_user")) === null;
  await inv("login", { username: "admin", password: "newSecret456" });
  const afterRestore = await inv("list_members", { search: "TempAfterBackup" });
  out.backupRestoreVerified = afterRestore.length === 0;

  out.href = location.href;
  out.title = document.title;
  return JSON.stringify(out);
})()
`;
}

module.exports = function runSmoke(win, app) {
  win.webContents
    .executeJavaScript(buildTest(app.getPath("temp")), true)
    .then((json) => {
      console.log("SMOKE_RESULT " + json);
    })
    .catch((err) => {
      console.error("SMOKE_FAILED " + (err && err.message ? err.message : String(err)));
    })
    .finally(() => {
      setTimeout(() => app.quit(), 300);
    });
};
