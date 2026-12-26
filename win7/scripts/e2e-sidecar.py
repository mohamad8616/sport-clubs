#!/usr/bin/env python3
"""End-to-end test of the Electron sidecar JSON-lines bridge.

Exercises all 53 backend commands (plus error paths and new features) against an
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
        call("set_language", language="en")
        call("set_theme", theme="dark")
        assert call("get_theme") == "dark"
        call("set_theme", theme="light")
        assert call("get_theme") == "light"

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
        roster = call("class_roster", class_id=cid)
        assert isinstance(roster, list)
        call("set_member_class", member_id=m1, class_id=None)

        # ---- billing & subscriptions ----
        call("add_subscription", memberId=m1, months=1, planKey=plan_key)
        subs = call("list_member_subscriptions", memberId=m1)
        assert len(subs) >= 1
        bill = call("get_member_billing", memberId=m1)
        assert bill is not None
        call("update_member", id=m2, input={
            "first_name": "Ali", "last_name": "Rezaei", "is_guest": False, "phone": "",
        })
        call("add_subscription", memberId=m2, months=1, planKey=plan_key)
        subs2 = call("list_member_subscriptions", memberId=m2)
        non_voided = [s for s in subs2 if not s.get("voided_at")]
        call("void_subscription", id=non_voided[0]["id"])
        call_err("err_void_already", "void_subscription", id=non_voided[0]["id"])

        # ---- check-ins ----
        call("check_in", memberId=m1)
        call_err("err_", "check_in", memberId=m1)
        assert len(call("list_today_check_ins")) >= 1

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
        call("delete_income", id=inc_id)
        call("delete_expense", id=eid)
        assert len(call("list_expenses", **{"from": today, "to": today})) == 0

        # ---- CSV export ----
        csv_path = os.path.join(tmp, "export-test.csv")
        call("export_text_file", dest=csv_path, content="Name,City\nیوسف,تهران\n")
        raw_bytes = open(csv_path, "rb").read()
        assert raw_bytes.startswith(b"\xef\xbb\xbf"), "CSV must start with UTF-8 BOM"
        assert "یوسف" in raw_bytes.decode("utf-8-sig")
        call_err("err_export_path", "export_text_file", dest=os.path.join(tmp, "bad.exe"), content="x")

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
    "create_class", "update_class", "delete_class", "class_roster", "set_member_class",
    "current_class", "update_club_name", "list_plans", "update_plan_price", "list_expenses",
    "add_expense", "delete_expense", "report", "list_services", "add_service",
    "update_service_price", "set_service_active", "list_income", "add_income",
    "delete_income", "list_members", "create_member", "update_member", "set_member_active",
    "check_in", "list_today_check_ins", "dashboard_summary", "get_theme", "set_theme",
    "get_profile", "save_profile", "list_staff", "create_receptionist",
    "remove_receptionist", "reset_receptionist_password",
}


if __name__ == "__main__":
    main()
