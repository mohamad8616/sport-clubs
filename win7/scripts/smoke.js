// Development smoke test, run with GYM_SMOKE=1 (optionally GYM_DATA_DIR=<empty folder>):
// exercises the renderer -> preload -> main -> sidecar path using the same invoke() the screens
// use, prints the results as JSON and quits. Not included in the packaged app.
const TEST = `
(async () => {
  const inv = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  const out = {};
  out.state0 = await inv("get_app_state");
  await inv("set_language", { language: "en" });
  out.user = await inv("complete_setup", { input: { club_type: "gym", club_name: "Electron Test Club", username: "admin", password: "secret123" } });
  const plans = await inv("list_plans");
  out.planKeys = plans.map((p) => p.key);
  await inv("update_plan_price", { key: plans[0].key, price: 500000 });
  const id = await inv("create_member", { input: { first_name: "Ali", last_name: "Test", is_guest: false } });
  await inv("add_subscription", { memberId: id, months: 1, planKey: plans[0].key });
  out.billing = await inv("get_member_billing", { memberId: id });
  await inv("check_in", { memberId: id });
  out.checkins = await inv("list_today_check_ins");
  out.members = await inv("list_members", { search: "" });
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
  out.href = location.href;
  out.title = document.title;
  return JSON.stringify(out);
})()
`;

module.exports = function runSmoke(win, app) {
  win.webContents
    .executeJavaScript(TEST, true)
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
