#!/usr/bin/env python3
"""End-to-end test of the Electron sidecar JSON-lines bridge.

Exercises all 72 backend commands (plus error paths and new features) against an
isolated temporary GYM_DATA_DIR, then checks clean shutdown on stdin EOF.

Usage: python win7/scripts/e2e-sidecar.py [path-to-gym-sidecar.exe]
"""
import datetime
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
EXE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "win7", "bin", "gym-sidecar.exe")


def main():
    tmp = tempfile.mkdtemp(prefix="gym-sidecar-e2e-")
    env = dict(os.environ, GYM_DATA_DIR=tmp)
    proc = subprocess.Popen(
        [EXE],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        env=env,
        text=True,
        encoding="utf-8",
        bufsize=1,
    )
    ready = json.loads(proc.stdout.readline())
    assert ready.get("ready") is True, f"bad ready line: {ready}"

    seq = 0
    called = set()

    def raw(cmd, args):
        nonlocal seq
        seq += 1
        called.add(cmd)
        proc.stdin.write(json.dumps({"id": seq, "cmd": cmd, "args": args}) + "\n")
        proc.stdin.flush()
        line = proc.stdout.readline()
        assert line, f"sidecar closed stdout during {cmd}"
        resp = json.loads(line)
        assert resp["id"] == seq, resp
        return resp

    def call(cmd, **args):
        resp = raw(cmd, args)
        if resp["ok"]:
            return resp["data"]
        raise AssertionError(f"{cmd} failed: {resp.get('error')}")

    def call_err(expected_prefix, cmd, **args):
        resp = raw(cmd, args)
        assert not resp["ok"], f"{cmd} expected error {expected_prefix}, got ok {resp.get('data')}"
        err = resp["error"]
        assert err.startswith(expected_prefix), f"{cmd}: expected {expected_prefix}, got {err}"
        return err

    today = datetime.date.today().isoformat()

    try:
        # ---- unauthenticated guards ----
        call_err("err_", "list_members", search="")
        assert call("get_current_user") is None

        # ---- prefs / setup / auth ----
        call("set_language", language="ku")
        assert call("get_app_state")["language"] == "ku"
        call_err("err_language", "set_language", language="ar")
        call("set_language", language="en")
        assert call("get_app_state")["language"] == "en"
        call("set_theme", theme="dark")
        assert call("get_theme") == "dark"
        call("set_theme", theme="light")
        assert call("get_theme") == "light"
        call_err("err_theme", "set_theme", theme="neon")
        assert call("get_font_size") == "medium"
        call("set_font_size", size="large")
        assert call("get_font_size") == "large"
        call("set_font_size", size="small")
        assert call("get_font_size") == "small"
        call_err("err_font_size", "set_font_size", size="huge")

        u = call(
            "complete_setup",
            input={
                "club_type": "martial_arts",
                "club_name": "Gym Test",
                "username": "owner1",
                "password": "Password123",
            },
        )
        assert u["role"] == "owner", u
        assert call("get_current_user")["username"] == "owner1"
        call("update_club_name", name="Gym Test Renamed")

        # ---- accounts (multi-club) ----
        accts = call("list_accounts")
        assert len(accts) == 1, accts
        first_id = accts[0]["id"]
        second_id = call("create_account")
        assert call("get_current_user") is None  # switching resets session
        second_id = second_id if isinstance(second_id, str) else call("list_accounts")[-1]["id"]
        st_second = call("get_app_state")
        call("complete_setup", input={
            "club_type": "gym", "club_name": "Second Club",
            "username": "owner2", "password": "Password123",
        })
        call("switch_account", id=first_id)
        call("login", username="owner1", password="Password123")
        call("switch_account", id=second_id)
        call("login", username="owner2", password="Password123")
        call("switch_account", id=first_id)
        call("login", username="owner1", password="Password123")
        _ = st_second

        # ---- profile ----
        prof = call("get_profile")
        prof.update({"full_name": "Owner Full", "email": "owner@example.com", "phone": "09120000000"})
        call("save_profile", input=prof)
        assert call("get_profile")["full_name"] == "Owner Full"

        # ---- staff & password management ----
        call("create_receptionist", input={"username": "rec1", "password": "Reception123"})
        call("create_receptionist", input={"username": "rec2", "password": "Reception123"})
        staff = call("list_staff")
        rec1_id = [s for s in staff if s["username"] == "rec1"][0]["id"]
        rec2_id = [s for s in staff if s["username"] == "rec2"][0]["id"]
        call("reset_receptionist_password", input={"id": rec1_id, "password": "NewRecept123"})
        call("remove_receptionist", id=rec2_id)
        staff_after = call("list_staff")
        assert "rec1" in [s["username"] for s in staff_after]
        assert "rec2" not in [s["username"] for s in staff_after]

        # receptionist login & permission boundaries
        call("logout")
        call("login", username="rec1", password="NewRecept123")
        assert call("get_current_user")["role"] == "receptionist"
        call_err("err_", "reset_receptionist_password", input={"id": rec1_id, "password": "Whatever123"})
        ds_rec = call("dashboard_summary", days=7)
        assert ds_rec["today_income"] == 0 and ds_rec["today_net"] == 0, ds_rec

        # change_my_password as receptionist
        call_err("err_current_password", "change_my_password", input={
            "current_password": "wrong-password", "new_password": "AnotherPass123",
        })
        call_err("err_password", "change_my_password", input={
            "current_password": "NewRecept123", "new_password": "short",
        })
        call("change_my_password", input={
            "current_password": "NewRecept123", "new_password": "AnotherPass123",
        })
        call("logout")
        call("login", username="rec1", password="AnotherPass123")
        call("logout")
        call("login", username="owner1", password="Password123")
        owner_id = call("get_current_user")["id"]
        call_err("err_receptionist_only", "reset_receptionist_password", input={
            "id": owner_id, "password": "Whatever123",
        })

        # ---- classes ----
        assert isinstance(call("list_classes"), list)
        cid = call("create_class", input={
            "name": "Karate A", "weekdays": [1, 3], "start_time": "18:00", "end_time": "19:00",
        })
        call("update_class", id=cid, input={
            "name": "Karate B", "weekdays": [2, 4], "start_time": "18:30", "end_time": "19:30",
        })
        cid2 = call("create_class", input={
            "name": "Temp Class", "weekdays": [5], "start_time": "10:00", "end_time": "11:00",
        })
        call("delete_class", id=cid2)
        assert isinstance(call("class_roster", class_id=cid), list)
        _ = call("current_class")

        # ---- plans & members ----
        plans = call("list_plans")
        plan_key = plans[0]["key"] if isinstance(plans[0], dict) and "key" in plans[0] else plans[0].get("plan_key")
        call("update_plan_price", key=plan_key, price=250000)
        assert isinstance(call("list_plans"), list)

        # ---- custom plans ----
        custom = call("create_plan", name="عمومی خردسالان", price=1500000)
        assert custom["key"] == "custom_1", custom
        assert custom["name"] == "عمومی خردسالان" and custom["price_toman"] == 1500000, custom
        call("update_plan_price", key=custom["key"], price=1200000)
        plans_now = {p["key"]: p for p in call("list_plans")}
        assert plans_now["custom_1"]["price_toman"] == 1200000, plans_now
        assert plans_now["custom_1"]["name"] == "عمومی خردسالان", plans_now
        call_err("err_plan_name", "create_plan", name="  ", price=1000)
        call_err("err_amount", "create_plan", name="Bad", price=-1)
        call_err("err_plan_not_found", "create_class", input={
            "name": "Bad Plan Class", "weekdays": [0], "start_time": "08:00", "end_time": "09:00",
            "default_plan_key": "nope",
        })

        m1 = call("create_member", input={
            "first_name": "یوسف", "last_name": "احمدی", "is_guest": False, "phone": "۰۹۱۲۳۴۵۶۷۸۹",
        })
        m2 = call("create_member", input={
            "first_name": "Ali", "last_name": "Rezaei", "is_guest": True, "phone": "",
        })
        call_err("err_phone", "create_member", input={
            "first_name": "Bad", "last_name": "Phone", "is_guest": False, "phone": "abc12",
        })
        m1_obj = [m for m in call("list_members", search="") if m["id"] == m1][0]
        assert m1_obj["phone"] == "09123456789", m1_obj
        assert len(call("list_members", search="يوسف")) >= 1  # Arabic yeh matches Persian yeh
        assert len(call("list_members", search="0912")) >= 1  # phone substring
        assert len(call("list_members", search="۰۹۱۲")) >= 1  # Persian digits in query
        call("update_member", id=m1, input={
            "first_name": "یوسف", "last_name": "احمدی", "is_guest": False, "phone": "+989123456789",
        })
        call("set_member_active", id=m2, active=False)
        call("set_member_active", id=m2, active=True)
        call("set_member_class", member_id=m1, class_id=cid)
        assert [m for m in call("list_members", search="") if m["id"] == m1][0]["class_id"] == cid
        roster = call("class_roster", class_id=cid)
        assert isinstance(roster, list)
        call("set_member_class", member_id=m1, class_id=None)

        # ---- billing & subscriptions ----
        call("add_subscription", memberId=m1, months=1, planKey=plan_key)
        subs = call("list_member_subscriptions", memberId=m1)
        assert len(subs) >= 1
        bill = call("get_member_billing", memberId=m1)
        assert bill is not None
        m1_row = [m for m in call("list_members", search="") if m["id"] == m1][0]
        assert m1_row["payment_status"] == "paid" and m1_row["end_date"] is not None, m1_row
        assert m1_row["class_id"] is None, m1_row
        call("update_member", id=m2, input={
            "first_name": "Ali", "last_name": "Rezaei", "is_guest": False, "phone": "",
        })
        call("add_subscription", memberId=m2, months=1, planKey=plan_key)
        subs2 = call("list_member_subscriptions", memberId=m2)
        non_voided = [s for s in subs2 if not s.get("voided_at")]
        call("void_subscription", id=non_voided[0]["id"])
        call_err("err_void_already", "void_subscription", id=non_voided[0]["id"])

        # ---- payment date on subscriptions ----
        # A payment made in the past but entered today: the subscription starts on the
        # payment date and the sale keeps that date for receipts and income.
        past = (datetime.date.today() - datetime.timedelta(days=200)).isoformat()
        tomorrow = (datetime.date.today() + datetime.timedelta(days=1)).isoformat()
        s4 = call("create_member", input={"first_name": "Late", "last_name": "Entry", "is_guest": False, "phone": ""})
        call("add_subscription", memberId=s4, months=1, planKey=plan_key, paidOn=past)
        s4_sub = call("list_member_subscriptions", memberId=s4)[0]
        assert s4_sub["sold_on"] == past and s4_sub["start_date"] == past, s4_sub
        assert s4_sub["recorded_on"] == today, s4_sub
        s4_row = [m for m in call("list_members", search="") if m["id"] == s4][0]
        assert s4_row["payment_status"] == "unpaid" and s4_row["end_date"] == s4_sub["end_date"], s4_row
        call_err("err_date_future", "add_subscription", memberId=s4, months=1, planKey=plan_key, paidOn=tomorrow)
        call_err("err_expense_date", "add_subscription", memberId=s4, months=1, planKey=plan_key, paidOn="2026-02-30")

        # ---- manual end date on subscriptions ----
        # The subscription ends on the chosen date and is priced by the months it covers
        # (a started month counts as a whole month): 40 days always covers 2 months.
        s5 = call("create_member", input={"first_name": "Custom", "last_name": "End", "is_guest": False, "phone": ""})
        past_date = datetime.date.fromisoformat(past)
        end_iso = (past_date + datetime.timedelta(days=40)).isoformat()
        call("add_subscription", memberId=s5, months=1, planKey=plan_key, paidOn=past, endDate=end_iso)
        s5_sub = call("list_member_subscriptions", memberId=s5)[0]
        assert s5_sub["start_date"] == past and s5_sub["end_date"] == end_iso, s5_sub
        assert s5_sub["months"] == 2 and s5_sub["amount"] == 500000, s5_sub
        assert s5_sub["sold_on"] == past, s5_sub
        call_err("err_end_date", "add_subscription", memberId=s5, months=1, planKey=plan_key, paidOn=past, endDate=past)
        call_err(
            "err_end_date", "add_subscription", memberId=s5, months=1, planKey=plan_key, paidOn=past,
            endDate=(past_date - datetime.timedelta(days=1)).isoformat(),
        )
        call_err("err_end_date", "add_subscription", memberId=s5, months=1, planKey=plan_key, paidOn=past, endDate="2026-02-30")
        call_err(
            "err_end_too_long", "add_subscription", memberId=s5, months=1, planKey=plan_key, paidOn=past,
            endDate=(past_date + datetime.timedelta(days=4200)).isoformat(),
        )

        # ---- custom day count and custom amount on subscriptions ----
        # A manager can sell 13 or 20 days and enter an amount that differs from the plan price.
        s6 = call("create_member", input={"first_name": "Short", "last_name": "Plan", "is_guest": False, "phone": ""})
        end13 = (past_date + datetime.timedelta(days=13)).isoformat()
        call("add_subscription", memberId=s6, months=1, planKey=plan_key, paidOn=past, endDate=end13, amount=345000)
        s6_sub = call("list_member_subscriptions", memberId=s6)[0]
        assert s6_sub["start_date"] == past and s6_sub["end_date"] == end13, s6_sub
        assert s6_sub["months"] == 1 and s6_sub["amount"] == 345000, s6_sub
        call_err("err_amount", "add_subscription", memberId=s6, months=1, planKey=plan_key, amount=0)
        s6b = call("create_member", input={"first_name": "Twenty", "last_name": "Days", "is_guest": False, "phone": ""})
        end20 = (past_date + datetime.timedelta(days=20)).isoformat()
        call("add_subscription", memberId=s6b, months=1, planKey=plan_key, paidOn=past, endDate=end20)
        s6b_sub = call("list_member_subscriptions", memberId=s6b)[0]
        assert s6b_sub["end_date"] == end20 and s6b_sub["months"] == 1 and s6b_sub["amount"] == 250000, s6b_sub

        # ---- class default plan and automatic payment correction ----
        other_plan = call("create_plan", name="Other Plan", price=700000)
        ccid = call("create_class", input={
            "name": "Kids Class", "weekdays": [0], "start_time": "16:00", "end_time": "17:00",
            "default_plan_key": "public",
        })
        km1 = call("create_member", input={"first_name": "Kid", "last_name": "One", "is_guest": False, "phone": ""})
        km2 = call("create_member", input={"first_name": "Kid", "last_name": "Two", "is_guest": False, "phone": ""})
        km3 = call("create_member", input={"first_name": "Vip", "last_name": "Kid", "is_guest": False, "phone": ""})
        for km in (km1, km2, km3):
            call("set_member_class", member_id=km, class_id=ccid)
        call("add_subscription", memberId=km1, months=1, planKey="public")
        call("add_subscription", memberId=km2, months=1, planKey="public")
        call("add_subscription", memberId=km3, months=1, planKey=other_plan["key"])
        call("update_class", id=ccid, input={
            "name": "Kids Class", "weekdays": [0], "start_time": "16:00", "end_time": "17:00",
            "default_plan_key": "custom_1",
        })
        km1_sub = call("list_member_subscriptions", memberId=km1)[0]
        km2_sub = call("list_member_subscriptions", memberId=km2)[0]
        km3_sub = call("list_member_subscriptions", memberId=km3)[0]
        assert km1_sub["plan_key"] == "custom_1" and km1_sub["amount"] == 1200000, km1_sub
        assert km2_sub["plan_key"] == "custom_1" and km2_sub["amount"] == 1200000, km2_sub
        assert km3_sub["plan_key"] == other_plan["key"] and km3_sub["amount"] == 700000, km3_sub
        rep_class = call("report", **{"from": today, "to": today})
        by_plan = {p["plan_key"]: p for p in rep_class["income_by_plan"]}
        assert by_plan["custom_1"]["amount"] == 2400000 and by_plan["custom_1"]["count"] == 2, by_plan
        assert call("renew_class_members", classId=ccid, planKey="custom_1", months=1) == 3
        assert len(call("list_member_subscriptions", memberId=km1)) == 2
        call_err("err_class_not_found", "renew_class_members", classId=99999, planKey="custom_1", months=1)
        call_err("err_plan_not_found", "renew_class_members", classId=ccid, planKey="nope", months=1)

        # ---- debts ----
        d1 = call("add_debt", input={
            "member_id": m1, "title": "2 months unpaid", "amount": 500000, "incurred_on": past,
        })
        d2 = call("add_debt", input={
            "member_id": m1, "title": "Plan debt", "amount": 1, "incurred_on": past,
            "plan_key": plan_key, "months": 2,
        })
        debts = call("list_member_debts", memberId=m1)
        assert len(debts) == 2, debts
        by_id = {d["id"]: d for d in debts}
        assert by_id[d1]["remaining"] == 500000 and by_id[d1]["paid"] == 0, by_id[d1]
        assert by_id[d2]["amount"] == 500000 and by_id[d2]["plan_key"] == plan_key and by_id[d2]["months"] == 2, by_id[d2]
        assert [m for m in call("list_members", search="") if m["id"] == m1][0]["debt_total"] == 1000000
        assert call("get_member_billing", memberId=m1)["debt_total"] == 1000000
        assert [m for m in call("list_members", search="") if m["id"] == s4][0]["created_at"] == today

        # Partial payment, entered later with an earlier payment date.
        assert call("record_debt_payment", input={"debt_id": d1, "amount": 200000, "paid_on": past}) == 300000
        call_err("err_debt_overpay", "record_debt_payment", input={"debt_id": d1, "amount": 400000, "paid_on": past})
        call_err("err_date_future", "record_debt_payment", input={"debt_id": d1, "amount": 100, "paid_on": tomorrow})
        call_err("err_amount", "record_debt_payment", input={"debt_id": d1, "amount": 0, "paid_on": past})
        call_err("err_debt_not_found", "record_debt_payment", input={"debt_id": 99999, "amount": 100, "paid_on": past})

        ov = call("debts_overview", **{"from": past, "to": past})
        assert ov["collected_total"] == 200000 and ov["collected_count"] == 1, ov
        assert ov["outstanding_total"] == 800000 and ov["outstanding_count"] == 2 and ov["debtor_count"] == 1, ov
        assert ov["collected"][0]["member_name"] == "یوسف احمدی", ov["collected"]

        # A debt with a live payment cannot be voided; void the payment first.
        call_err("err_debt_has_payments", "void_debt", id=d1)
        pid = call("list_member_debts", memberId=m1)
        pay_id = [d for d in pid if d["id"] == d1][0]["payments"][0]["id"]
        call("void_debt_payment", id=pay_id)
        call_err("err_payment_already_voided", "void_debt_payment", id=pay_id)
        call("void_debt", id=d1)
        call_err("err_debt_already_voided", "void_debt", id=d1)
        call_err("err_debt_voided", "record_debt_payment", input={"debt_id": d1, "amount": 100, "paid_on": past})
        assert call("debts_overview", **{"from": past, "to": past})["collected_total"] == 0

        # Settle the plan debt in full, then void that payment and settle it again.
        assert call("record_debt_payment", input={"debt_id": d2, "amount": 500000, "paid_on": past}) == 0
        call_err("err_debt_settled", "record_debt_payment", input={"debt_id": d2, "amount": 1, "paid_on": past})
        d2_row = [d for d in call("list_member_debts", memberId=m1) if d["id"] == d2][0]
        assert d2_row["settled"] and d2_row["remaining"] == 0 and d2_row["paid"] == 500000, d2_row
        call("void_debt_payment", id=d2_row["payments"][0]["id"])
        assert call("record_debt_payment", input={"debt_id": d2, "amount": 500000, "paid_on": past}) == 0
        ov2 = call("debts_overview", **{"from": past, "to": past})
        assert ov2["collected_total"] == 500000 and ov2["outstanding_total"] == 0, ov2
        assert call("debts_overview", **{"from": today, "to": today})["collected_total"] == 0

        # Invalid debts are refused.
        call_err("err_debt_title", "add_debt", input={"member_id": m1, "title": " ", "amount": 100, "incurred_on": past})
        call_err("err_date_future", "add_debt", input={"member_id": m1, "title": "x", "amount": 100, "incurred_on": tomorrow})
        call_err("err_member_not_found", "add_debt", input={"member_id": 99999, "title": "x", "amount": 100, "incurred_on": past})
        call_err("err_plan_price_not_set", "add_debt", input={
            "member_id": m1, "title": "x", "amount": 100, "incurred_on": past, "plan_key": "vip", "months": 1,
        })

        # ---- check-ins ----
        call("check_in", memberId=m1)
        call_err("err_", "check_in", memberId=m1)
        assert len(call("list_today_check_ins")) >= 1

        # ---- member record: all attendance and payments ----
        hm = call("create_member", input={"first_name": "History", "last_name": "Member", "is_guest": False, "phone": ""})
        call("check_in", memberId=hm)
        end20 = (past_date + datetime.timedelta(days=20)).isoformat()
        call("add_subscription", memberId=hm, months=1, planKey=plan_key, paidOn=past, endDate=end20, amount=777000)
        hm_debt = call("add_debt", input={"member_id": hm, "title": "History debt", "amount": 300000, "incurred_on": past})
        call("record_debt_payment", input={"debt_id": hm_debt, "amount": 120000, "paid_on": past})
        hm_hist = call("member_history", memberId=hm)
        assert hm_hist["total_attendance"] == 1 and len(hm_hist["attendance"]) == 1, hm_hist
        assert len(hm_hist["payments"]) == 2, hm_hist
        kinds = {p["kind"] for p in hm_hist["payments"]}
        assert kinds == {"subscription", "debt"}, hm_hist
        assert hm_hist["total_paid"] == 777000 + 120000, hm_hist
        hist_sub = [p for p in hm_hist["payments"] if p["kind"] == "subscription"][0]
        assert hist_sub["end_date"] == end20 and hist_sub["amount"] == 777000, hist_sub
        call_err("err_member_not_found", "member_history", memberId=99999)

        # Bulk check-in skips inactive, missing and already checked-in members.
        ci1 = call("create_member", input={"first_name": "Bulk", "last_name": "One", "is_guest": False, "phone": ""})
        ci2 = call("create_member", input={"first_name": "Bulk", "last_name": "Two", "is_guest": False, "phone": ""})
        call("set_member_active", id=ci2, active=False)
        assert call("check_in_many", memberIds=[ci1, ci2, 999999]) == 1
        assert call("check_in_many", memberIds=[ci1]) == 0
        checked_ids = [x["member_id"] for x in call("list_today_check_ins")]
        assert ci1 in checked_ids and ci2 not in checked_ids, checked_ids

        # ---- dashboard summary manager vs receptionist ----
        # Set exact end_dates in SQLite to verify expiring window boundaries
        import sqlite3
        dbs = [os.path.join(dp, f) for dp, _, fs in os.walk(tmp) for f in fs if f.endswith(".db")]
        active_db = max(dbs, key=os.path.getmtime)
        s2 = call("create_member", input={"first_name": "Mid", "last_name": "Soon", "is_guest": False, "phone": ""})
        call("add_subscription", memberId=s2, months=1, planKey=plan_key)
        s3 = call("create_member", input={"first_name": "Far", "last_name": "Future", "is_guest": False, "phone": ""})
        call("add_subscription", memberId=s3, months=1, planKey=plan_key)
        d5 = (datetime.date.today() + datetime.timedelta(days=5)).isoformat()
        d20 = (datetime.date.today() + datetime.timedelta(days=20)).isoformat()
        d40 = (datetime.date.today() + datetime.timedelta(days=40)).isoformat()
        con = sqlite3.connect(active_db)
        con.execute("UPDATE subscriptions SET end_date = ? WHERE member_id = ?", (d5, m1))
        con.execute("UPDATE subscriptions SET end_date = ? WHERE member_id = ?", (d20, s2))
        con.execute("UPDATE subscriptions SET end_date = ? WHERE member_id = ?", (d40, s3))
        con.commit()
        con.close()

        ds30 = call("dashboard_summary", days=30)
        ds7 = call("dashboard_summary", days=7)
        ds90 = call("dashboard_summary", days=90)
        assert ds30["checked_in_today"] >= 1 and ds30["total_members"] >= 4, ds30
        exp7 = {r["member_id"]: r["days_left"] for r in ds7["expiring"]}
        exp30 = {r["member_id"]: r["days_left"] for r in ds30["expiring"]}
        exp90 = {r["member_id"]: r["days_left"] for r in ds90["expiring"]}
        assert m1 in exp7 and s2 not in exp7, exp7
        assert m1 in exp30 and s2 in exp30 and s3 not in exp30, exp30
        assert m1 in exp90 and s2 in exp90 and s3 in exp90, exp90
        assert exp30[m1] == 5 and exp30[s2] == 20, exp30
        call("logout")
        call("login", username="rec1", password="AnotherPass123")
        ds_rec2 = call("dashboard_summary", days=30)
        assert ds_rec2["today_income"] == 0 and ds_rec2["today_expenses"] == 0, ds_rec2
        assert ds_rec2["total_members"] == ds30["total_members"]
        call("logout")
        call("login", username="owner1", password="Password123")

        # ---- wrong (future) dates and fixing them ----
        dfm = call("create_member", input={"first_name": "Wrong", "last_name": "Clock", "is_guest": False, "phone": ""})
        call("add_subscription", memberId=dfm, months=1, planKey=plan_key)
        df_sub = call("list_member_subscriptions", memberId=dfm)[0]
        df_debt = call("add_debt", input={"member_id": dfm, "title": "Wrong debt", "amount": 100000, "incurred_on": past})
        call("record_debt_payment", input={"debt_id": df_debt, "amount": 50000, "paid_on": past})
        df_debt_row = [d for d in call("list_member_debts", memberId=dfm) if d["id"] == df_debt][0]
        df_pay_id = df_debt_row["payments"][0]["id"]
        wrong_day = datetime.date.today() + datetime.timedelta(days=400)
        wrong = wrong_day.isoformat()
        wrong_end = (wrong_day + datetime.timedelta(days=30)).isoformat()
        con = sqlite3.connect(active_db)
        con.execute("UPDATE members SET created_at = ? WHERE id = ?", (wrong + " 10:00:00", dfm))
        con.execute(
            "UPDATE subscriptions SET paid_on = ?, start_date = ?, end_date = ? WHERE id = ?",
            (wrong, wrong, wrong_end, df_sub["id"]),
        )
        con.execute("UPDATE debts SET incurred_on = ? WHERE id = ?", (wrong, df_debt))
        con.execute("UPDATE debt_payments SET paid_on = ? WHERE id = ?", (wrong, df_pay_id))
        con.commit()
        con.close()
        bad_rows = {r["member_id"]: r for r in call("bad_dates_overview")}
        assert dfm in bad_rows, bad_rows
        assert bad_rows[dfm]["created_at_wrong"] is True, bad_rows[dfm]
        assert len(bad_rows[dfm]["subscriptions"]) == 1, bad_rows[dfm]
        assert len(bad_rows[dfm]["debts"]) == 1 and len(bad_rows[dfm]["debt_payments"]) == 1, bad_rows[dfm]
        assert call("member_bad_dates", memberId=dfm)["member_id"] == dfm
        assert call("member_bad_dates", memberId=s4) is None

        fixed_created = "2021-05-01"
        fixed_debt = "2021-05-02"
        fixed_pay = "2021-05-03"
        call("fix_member_dates", input={
            "member_id": dfm,
            "created_at": fixed_created,
            "subscriptions": [{"id": df_sub["id"], "date": fixed_created}],
            "debts": [{"id": df_debt, "date": fixed_debt}],
            "debt_payments": [{"id": df_pay_id, "date": fixed_pay}],
        })
        assert dfm not in {r["member_id"] for r in call("bad_dates_overview")}
        df_member = [m for m in call("list_members", search="") if m["id"] == dfm][0]
        assert df_member["created_at"] == fixed_created, df_member
        df_sub_after = [s for s in call("list_member_subscriptions", memberId=dfm) if s["id"] == df_sub["id"]][0]
        delta_days = (datetime.date.fromisoformat(fixed_created) - wrong_day).days
        expected_end = (datetime.date.fromisoformat(wrong_end) + datetime.timedelta(days=delta_days)).isoformat()
        assert df_sub_after["sold_on"] == fixed_created and df_sub_after["start_date"] == fixed_created, df_sub_after
        assert df_sub_after["end_date"] == expected_end, df_sub_after
        df_debt_after = [d for d in call("list_member_debts", memberId=dfm) if d["id"] == df_debt][0]
        assert df_debt_after["incurred_on"] == fixed_debt, df_debt_after
        assert df_debt_after["payments"][0]["paid_on"] == fixed_pay, df_debt_after
        # Correct dates cannot be changed, and new dates cannot be in the future.
        call_err("err_date_not_wrong", "fix_member_dates", input={
            "member_id": dfm, "created_at": fixed_created,
            "subscriptions": [], "debts": [], "debt_payments": [],
        })
        call_err("err_date_future", "fix_member_dates", input={
            "member_id": dfm, "created_at": tomorrow,
            "subscriptions": [], "debts": [], "debt_payments": [],
        })

        # Very old dates (for example 1960) are also wrong and can be fixed only once.
        oldm = call("create_member", input={"first_name": "Old", "last_name": "Clock", "is_guest": False, "phone": ""})
        con = sqlite3.connect(active_db)
        con.execute("UPDATE members SET created_at = '1960-05-01 10:00:00' WHERE id = ?", (oldm,))
        con.commit()
        con.close()
        old_bad = {r["member_id"]: r for r in call("bad_dates_overview")}
        assert oldm in old_bad and old_bad[oldm]["created_at_wrong"] is True, old_bad.get(oldm)
        call_err("err_date_too_old", "fix_member_dates", input={
            "member_id": oldm, "created_at": "1999-12-31",
            "subscriptions": [], "debts": [], "debt_payments": [],
        })
        call("fix_member_dates", input={
            "member_id": oldm, "created_at": "2022-01-01",
            "subscriptions": [], "debts": [], "debt_payments": [],
        })
        call_err("err_date_not_wrong", "fix_member_dates", input={
            "member_id": oldm, "created_at": "2023-01-01",
            "subscriptions": [], "debts": [], "debt_payments": [],
        })

        # ---- finance & services & other income ----
        sid = call("add_service", input={"name": "Water", "price_toman": 50000})
        call("update_service_price", id=sid, price=60000)
        call("set_service_active", id=sid, active=True)
        services = call("list_services")
        assert any(s["id"] == sid for s in services)
        eid = call("add_expense", input={
            "spent_on": today, "title": "Rent", "category": "other", "amount": 1000000,
        })
        assert len(call("list_expenses", **{"from": today, "to": today})) >= 1
        inc_id = call("add_income", input={
            "income_on": today, "service_id": sid, "title": "Water", "member_id": m1,
            "quantity": 2, "amount": 120000,
        })
        assert len(call("list_income", **{"from": today, "to": today})) >= 1
        rep = call("report", **{"from": today, "to": today})
        assert rep is not None
        br = call(
            "business_reports", **{"from": today, "to": today, "prevFrom": past, "prevTo": past}
        )
        for key in ("report", "comparison", "income_by_class", "receivables", "products", "expenses", "cashflow", "members"):
            assert key in br, (key, br.keys())
        assert br["income_by_class"] is not None and len(br["expenses"]["months"]) == 6, br["expenses"]
        assert len(br["cashflow"]["months"]) == 6, br["cashflow"]
        assert br["comparison"]["current"]["net"] == br["report"]["net"], br["comparison"]
        br_bad = raw("business_reports", {"from": today, "to": today, "prevFrom": today, "prevTo": past})
        assert not br_bad["ok"] and br_bad["error"].startswith("err_expense_date"), br_bad
        call("delete_income", id=inc_id)
        call("delete_expense", id=eid)
        assert len(call("list_expenses", **{"from": today, "to": today})) == 0

        # ---- recurring monthly expenses ----
        rid = call("add_recurring_expense", input={
            "title": "Auto Rent", "category": "other", "amount": 123000, "day_of_month": 1,
        })
        assert any(r["id"] == rid and r["active"] for r in call("list_recurring_expenses"))
        assert call("apply_recurring_expenses") == 1
        assert call("apply_recurring_expenses") == 0
        gen = [e for e in call("list_expenses", **{"from": today[:8] + "01", "to": today}) if e["title"] == "Auto Rent"]
        assert len(gen) == 1 and gen[0]["amount"] == 123000, gen
        for e in gen:
            call("delete_expense", id=e["id"])
        call("set_recurring_expense_active", id=rid, active=False)
        assert call("apply_recurring_expenses") == 0
        call_err("err_recurring_not_found", "set_recurring_expense_active", id=999999, active=True)
        call("delete_recurring_expense", id=rid)
        call_err("err_recurring_not_found", "delete_recurring_expense", id=rid)
        assert call("list_recurring_expenses") == []

        # ---- product sales & inventory ----
        base_rep = call("report", **{"from": today, "to": today})
        base_net = base_rep["net"]
        p1 = call("create_product", input={"name": "Water 500ml", "category": "beverage", "unit": "bottle", "barcode": "6260001", "sale_price": 10000, "min_stock": 3})
        p2 = call("create_product", input={"name": "Sports Towel", "category": "sportswear", "unit": "pcs", "barcode": "", "sale_price": 250000, "min_stock": 1})
        p3 = call("create_product", input={"name": "Jump Rope", "category": "equipment", "unit": "pcs", "barcode": "", "sale_price": 180000, "min_stock": 0})
        call("update_product", id=p3, input={"name": "Jump Rope Pro", "category": "equipment", "unit": "pcs", "barcode": "JR-1", "sale_price": 190000, "min_stock": 0})
        call_err("err_product_name", "create_product", input={"name": " ", "category": "beverage", "unit": "pcs", "sale_price": 100, "min_stock": 0})
        call_err("err_product_category", "create_product", input={"name": "X", "category": "food", "unit": "pcs", "sale_price": 100, "min_stock": 0})
        call("set_product_active", id=p3, active=False)
        assert [p for p in call("list_products") if p["id"] == p3][0]["active"] is False
        call_err("err_product_inactive", "add_product_purchase", input={
            "purchased_on": today, "supplier": "S", "reference": "", "extra_cost": 0, "note": "",
            "items": [{"product_id": p3, "quantity": 1, "unit_cost": 100}],
        })
        call("set_product_active", id=p3, active=True)

        # Wholesale purchase with freight: 10 x 6,000 = 60,000 and 2 x 150,000 = 300,000; freight 30,000
        # split by value: 5,000 (water) and 25,000 (towels) -> total cost 390,000.
        pur_id = call("add_product_purchase", input={
            "purchased_on": today, "supplier": "Drinks Co", "reference": "INV-77", "extra_cost": 30000,
            "note": "first stock",
            "items": [
                {"product_id": p1, "quantity": 10, "unit_cost": 6000},
                {"product_id": p2, "quantity": 2, "unit_cost": 150000},
            ],
        })
        purchases = call("list_product_purchases", **{"from": today, "to": today})
        pur = [x for x in purchases if x["id"] == pur_id][0]
        assert pur["items_total"] == 360000 and pur["total_cost"] == 390000, pur
        assert pur["items"][0]["extra_alloc"] == 5000 and pur["items"][0]["line_total"] == 65000, pur["items"]
        assert pur["items"][1]["extra_alloc"] == 25000 and pur["items"][1]["line_total"] == 325000, pur["items"]
        prods = {p["id"]: p for p in call("list_products")}
        assert prods[p1]["stock_qty"] == 10 and prods[p1]["stock_value"] == 65000 and prods[p1]["avg_cost"] == 6500, prods[p1]
        assert prods[p2]["stock_qty"] == 2 and prods[p2]["stock_value"] == 325000 and prods[p2]["avg_cost"] == 162500, prods[p2]
        # Buying inventory is not an expense: net profit is unchanged by the purchase.
        rep0 = call("report", **{"from": today, "to": today})
        assert rep0["expense_total"] == base_rep["expense_total"] and rep0["product_sales_total"] == 0, rep0
        assert rep0["net"] == base_net, rep0

        # Sale: 3 x 10,000 + 1 x 250,000 = 280,000, discount 10,000 -> 270,000.
        # COGS = 3 x 6,500 + 162,500 = 182,000 -> gross profit 88,000.
        sale_id = call("add_product_sale", input={
            "sold_on": today, "member_id": m1, "customer_name": "", "discount": 10000, "note": "",
            "items": [
                {"product_id": p1, "quantity": 3, "unit_price": 10000},
                {"product_id": p2, "quantity": 1, "unit_price": 250000},
            ],
        })
        s = call("get_product_sale", id=sale_id)
        assert s["subtotal"] == 280000 and s["discount"] == 10000 and s["total"] == 270000, s
        assert s["cogs"] == 182000 and s["profit"] == 88000, s
        assert s["member"] is not None and len(s["items"]) == 2, s
        prods = {p["id"]: p for p in call("list_products")}
        assert prods[p1]["stock_qty"] == 7 and prods[p1]["stock_value"] == 45500, prods[p1]
        assert prods[p2]["stock_qty"] == 1 and prods[p2]["stock_value"] == 162500, prods[p2]
        call_err("err_insufficient_stock", "add_product_sale", input={
            "sold_on": today, "member_id": None, "customer_name": "Walk-in", "discount": 0, "note": "",
            "items": [{"product_id": p1, "quantity": 8, "unit_price": 10000}],
        })
        call_err("err_sale_discount", "add_product_sale", input={
            "sold_on": today, "member_id": None, "customer_name": "", "discount": 999999, "note": "",
            "items": [{"product_id": p1, "quantity": 1, "unit_price": 10000}],
        })
        sales = call("list_product_sales", **{"from": today, "to": today})
        assert len(sales) == 1 and sales[0]["id"] == sale_id and sales[0]["cogs"] == 182000, sales

        pr = call("product_report", **{"from": today, "to": today})
        assert pr["revenue"] == 270000 and pr["cogs"] == 182000 and pr["gross_profit"] == 88000, pr
        assert pr["purchases_total"] == 390000 and pr["purchases_count"] == 1, pr
        assert pr["inventory_value"] == 45500 + 162500 and pr["inventory_units"] == 8, pr
        assert pr["inventory_retail_value"] == 7 * 10000 + 1 * 250000, pr
        tops = {x["name"]: x for x in pr["top_products"]}
        assert sum(x["revenue"] for x in pr["top_products"]) == 270000
        assert sum(x["profit"] for x in pr["top_products"]) == 88000
        assert tops["Sports Towel"]["revenue"] == 241071 and tops["Sports Towel"]["profit"] == 78571, tops
        assert tops["Water 500ml"]["revenue"] == 28929 and tops["Water 500ml"]["profit"] == 9429, tops
        low = {x["product_id"] for x in pr["low_stock"]}
        assert p2 in low and p3 in low and p1 not in low, pr["low_stock"]

        moves = call("list_stock_movements", productId=p1)
        assert len(moves) == 2 and moves[0]["kind"] == "purchase" and moves[0]["balance_qty"] == 10, moves
        assert moves[1]["kind"] == "sale" and moves[1]["qty_delta"] == -3 and moves[1]["balance_qty"] == 7 and moves[1]["balance_value"] == 45500, moves

        rep = call("report", **{"from": today, "to": today})
        assert rep["product_sales_count"] == 1 and rep["product_sales_total"] == 270000, rep
        assert rep["product_cogs_total"] == 182000 and rep["product_profit_total"] == 88000, rep
        assert rep["net"] == base_net + 88000, rep
        dsm = call("dashboard_summary", days=7)
        assert dsm["today_product_sales"] == 270000 and dsm["today_product_profit"] == 88000, dsm
        assert dsm["today_net"] == base_net + 88000, dsm

        # Receptionist: can sell, but cost/profit figures are hidden and management is forbidden.
        call("logout")
        call("login", username="rec1", password="AnotherPass123")
        assert call("get_receptionist_discount_limit") == 0
        call_err("err_discount_limit", "add_product_sale", input={
            "sold_on": today, "member_id": None, "customer_name": "Walk-in guest", "discount": 1000, "note": "",
            "items": [{"product_id": p1, "quantity": 1, "unit_price": 10000}],
        })
        rec_products = {p["id"]: p for p in call("list_products")}
        assert rec_products[p1]["avg_cost"] is None and rec_products[p1]["stock_value"] is None, rec_products[p1]
        assert rec_products[p1]["stock_qty"] == 7, rec_products[p1]
        rec_sales = call("list_product_sales", **{"from": today, "to": today})
        assert rec_sales and rec_sales[0]["cogs"] is None and rec_sales[0]["profit"] is None, rec_sales
        assert rec_sales[0]["items"][0]["cogs"] is None and rec_sales[0]["items"][0]["unit_cost"] is None, rec_sales
        assert call("get_product_sale", id=sale_id)["profit"] is None
        rec_sale_id = call("add_product_sale", input={
            "sold_on": today, "member_id": None, "customer_name": "Walk-in guest", "discount": 0, "note": "",
            "items": [{"product_id": p1, "quantity": 2, "unit_price": 10000}],
        })
        assert call("get_product_sale", id=rec_sale_id)["total"] == 20000
        call_err("err_forbidden", "create_product", input={"name": "Nope", "category": "other", "unit": "", "sale_price": 1, "min_stock": 0})
        call_err("err_forbidden", "update_product", id=p1, input={"name": "Nope", "category": "other", "unit": "", "sale_price": 1, "min_stock": 0})
        call_err("err_forbidden", "set_product_active", id=p1, active=False)
        call_err("err_forbidden", "add_product_purchase", input={
            "purchased_on": today, "supplier": "", "reference": "", "extra_cost": 0, "note": "",
            "items": [{"product_id": p1, "quantity": 1, "unit_cost": 1}],
        })
        call_err("err_forbidden", "product_report", **{"from": today, "to": today})
        call_err("err_forbidden", "list_stock_movements", productId=p1)
        call_err("err_forbidden", "void_product_sale", id=sale_id)
        call_err("err_forbidden", "list_product_purchases", **{"from": today, "to": today})
        call_err("err_forbidden", "void_product_purchase", id=pur_id)
        rec_ds = call("dashboard_summary", days=7)
        assert rec_ds["today_product_sales"] == 0 and rec_ds["today_product_profit"] == 0 and rec_ds["today_net"] == 0, rec_ds
        call("logout")
        call("login", username="owner1", password="Password123")

        # Receptionist discount limit: owner sets 5000; over the limit is refused, up to the limit is allowed.
        call("set_receptionist_discount_limit", limit=5000)
        assert call("get_receptionist_discount_limit") == 5000
        call("logout")
        call("login", username="rec1", password="AnotherPass123")
        assert call("get_receptionist_discount_limit") == 5000
        call_err("err_discount_limit", "add_product_sale", input={
            "sold_on": today, "member_id": None, "customer_name": "Walk-in guest", "discount": 5001, "note": "",
            "items": [{"product_id": p1, "quantity": 1, "unit_price": 10000}],
        })
        lim_sale = call("add_product_sale", input={
            "sold_on": today, "member_id": None, "customer_name": "Walk-in guest", "discount": 5000, "note": "",
            "items": [{"product_id": p1, "quantity": 1, "unit_price": 10000}],
        })
        assert call("get_product_sale", id=lim_sale)["total"] == 5000
        call("logout")
        call("login", username="owner1", password="Password123")
        call("void_product_sale", id=lim_sale)

        # Voiding rules: a purchase cannot be voided while its goods are sold; voiding sales restores stock.
        call_err("err_purchase_void_stock", "void_product_purchase", id=pur_id)
        call("void_product_sale", id=sale_id)
        call("void_product_sale", id=rec_sale_id)
        call_err("err_sale_voided", "void_product_sale", id=sale_id)
        prods = {p["id"]: p for p in call("list_products")}
        assert prods[p1]["stock_qty"] == 10 and prods[p1]["stock_value"] == 65000, prods[p1]
        assert prods[p2]["stock_qty"] == 2 and prods[p2]["stock_value"] == 325000, prods[p2]
        call("void_product_purchase", id=pur_id)
        call_err("err_purchase_voided", "void_product_purchase", id=pur_id)
        prods = {p["id"]: p for p in call("list_products")}
        assert prods[p1]["stock_qty"] == 0 and prods[p1]["stock_value"] == 0, prods[p1]
        assert prods[p2]["stock_qty"] == 0 and prods[p2]["stock_value"] == 0, prods[p2]
        pr_after = call("product_report", **{"from": today, "to": today})
        assert pr_after["revenue"] == 0 and pr_after["purchases_total"] == 0 and pr_after["inventory_value"] == 0, pr_after
        rep_after = call("report", **{"from": today, "to": today})
        assert rep_after["net"] == base_net and rep_after["product_sales_total"] == 0, rep_after

        # ---- smart alerts & change history ----
        alerts = call("smart_alerts")
        assert isinstance(alerts["old_debts"], list) and isinstance(alerts["unrenewed"], list), alerts
        assert any(x["id"] == p2 for x in alerts["low_stock"]), alerts["low_stock"]
        aud = call("list_audit_log", limit=300)
        actions = {r["action"] for r in aud}
        for a in ("member_created", "subscription_added", "expense_added", "expense_deleted",
                  "product_sale_added", "product_sale_voided", "recurring_added"):
            assert a in actions, (a, sorted(actions))
        assert all(r["username"] and "details" in r and "at" in r for r in aud)

        # ---- CSV export ----
        csv_path = os.path.join(tmp, "export-test.csv")
        call("export_text_file", dest=csv_path, content="Name,City\nیوسف,تهران\n")
        raw_bytes = open(csv_path, "rb").read()
        assert raw_bytes.startswith(b"\xef\xbb\xbf"), "CSV must start with UTF-8 BOM"
        assert "یوسف" in raw_bytes.decode("utf-8-sig")
        call_err("err_export_path", "export_text_file", dest=os.path.join(tmp, "bad.exe"), content="x")

        # ---- automatic backup ----
        auto_dir = os.path.join(tmp, "auto-backups")
        info = call("get_auto_backup")
        assert info["enabled"] is False and info["frequency"] == "daily" and info["folder"] == "", info
        call_err("err_backup_frequency", "set_auto_backup", enabled=True, frequency="monthly", folder=auto_dir)
        call_err("err_backup_path", "set_auto_backup", enabled=True, frequency="daily", folder="")
        call("set_auto_backup", enabled=True, frequency="daily", folder=auto_dir)
        assert call("get_auto_backup")["enabled"] is True
        auto_path = call("run_auto_backup")
        assert auto_path and os.path.getsize(auto_path) > 0, auto_path
        assert call("run_auto_backup") is None
        assert call("get_auto_backup")["last_backup"] != ""
        call("set_auto_backup", enabled=False, frequency="daily", folder=auto_dir)
        assert call("run_auto_backup") is None

        # ---- backup & restore ----
        bak = os.path.join(tmp, "backup-test.db")
        call("backup_database", dest=bak)
        assert os.path.getsize(bak) > 0
        # mutate data after backup
        call("create_member", input={"first_name": "AfterBackup", "last_name": "X", "is_guest": False, "phone": ""})
        assert any(m["first_name"] == "AfterBackup" for m in call("list_members", search="AfterBackup"))
        # restore resets session
        call("restore_database", src=bak)
        assert call("get_current_user") is None
        call("login", username="owner1", password="Password123")
        assert not any(m["first_name"] == "AfterBackup" for m in call("list_members", search="AfterBackup"))

        # ---- clean shutdown on EOF ----
        missing = set(EXPECTED_COMMANDS) - called
        assert not missing, f"commands never exercised: {sorted(missing)}"
        proc.stdin.close()
        rc = proc.wait(timeout=10)
        assert rc == 0, f"sidecar exited with {rc}: {proc.stderr.read()}"
        print(f"E2E PASSED: exercised {len(called)} commands, clean exit code 0")
    finally:
        if proc.poll() is None:
            proc.kill()
        shutil.rmtree(tmp, ignore_errors=True)


EXPECTED_COMMANDS = {
    "list_accounts", "create_account", "switch_account", "get_app_state", "set_language",
    "complete_setup", "login", "logout", "get_current_user", "change_my_password",
    "backup_database", "restore_database", "export_text_file", "get_member_billing",
    "add_subscription", "list_member_subscriptions", "void_subscription", "list_classes",
    "list_member_debts", "add_debt", "record_debt_payment", "void_debt", "void_debt_payment",
    "debts_overview",
    "create_class", "update_class", "delete_class", "class_roster", "set_member_class",
    "current_class", "update_club_name", "list_plans", "create_plan", "update_plan_price", "list_expenses",
    "add_expense", "delete_expense", "report", "list_services", "add_service",
    "update_service_price", "set_service_active", "list_income", "add_income",
    "delete_income", "list_members", "create_member", "update_member", "set_member_active",
    "check_in", "check_in_many", "list_today_check_ins", "dashboard_summary", "get_theme", "set_theme",
    "get_profile", "save_profile", "list_staff", "create_receptionist",
    "remove_receptionist", "reset_receptionist_password", "list_products", "create_product",
    "update_product", "set_product_active", "add_product_purchase", "void_product_purchase",
    "list_product_purchases", "add_product_sale", "void_product_sale", "list_product_sales",
    "get_product_sale", "product_report", "list_stock_movements",
    "bad_dates_overview", "member_bad_dates", "fix_member_dates", "business_reports",
    "get_font_size", "set_font_size", "renew_class_members", "member_history",
    "smart_alerts", "list_audit_log", "get_auto_backup", "set_auto_backup", "run_auto_backup",
    "list_recurring_expenses", "add_recurring_expense", "set_recurring_expense_active",
    "delete_recurring_expense", "apply_recurring_expenses",
    "get_receptionist_discount_limit", "set_receptionist_discount_limit",
}


if __name__ == "__main__":
    main()
