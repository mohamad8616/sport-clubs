//! Login attempt limiting: after 5 failed attempts the account is locked for a while,
//! and each further failure doubles the lock time (60 s, 2 min, 4 min ... up to 15 min).
//! Counters are stored in SQLite so restarting the app doesn't clear them.

use rusqlite::{params, Connection, OptionalExtension};

/// Failed attempts allowed before the first lock.
pub const FREE_ATTEMPTS: i64 = 5;
const BASE_LOCK_SECS: i64 = 60;
const MAX_LOCK_SECS: i64 = 900;
/// A failure counter that was idle for this long starts again from zero.
const RESET_AFTER_SECS: i64 = 3600;
const PURGE_AFTER_SECS: i64 = 86_400;

/// The same key is used for "Owner", "owner " and "OWNER", and for names that don't exist.
pub fn key(username: &str) -> String {
    username.trim().to_lowercase().chars().take(64).collect()
}

pub fn lock_seconds(failures: i64) -> i64 {
    if failures < FREE_ATTEMPTS {
        return 0;
    }
    let exp = (failures - FREE_ATTEMPTS).min(10) as u32;
    (BASE_LOCK_SECS * 2_i64.pow(exp)).min(MAX_LOCK_SECS)
}

pub fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Seconds left on a lock, or 0 if the account isn't locked.
pub fn remaining(conn: &Connection, key: &str, now: i64) -> rusqlite::Result<i64> {
    let until: Option<i64> = conn
        .query_row(
            "SELECT locked_until FROM login_attempts WHERE username = ?1",
            params![key],
            |r| r.get(0),
        )
        .optional()?;
    Ok(until.map(|u| (u - now).max(0)).unwrap_or(0))
}

/// Records a failed attempt. Returns the new lock time in seconds (0 if not locked yet).
pub fn record_failure(conn: &Connection, key: &str, now: i64) -> rusqlite::Result<i64> {
    conn.execute(
        "DELETE FROM login_attempts WHERE last_failure < ?1",
        params![now - PURGE_AFTER_SECS],
    )?;
    let prev: Option<(i64, i64)> = conn
        .query_row(
            "SELECT failures, last_failure FROM login_attempts WHERE username = ?1",
            params![key],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let failures = match prev {
        Some((f, last)) if now - last <= RESET_AFTER_SECS => f + 1,
        _ => 1,
    };
    let lock = lock_seconds(failures);
    let locked_until = if lock > 0 { now + lock } else { 0 };
    conn.execute(
        "INSERT INTO login_attempts (username, failures, last_failure, locked_until)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(username) DO UPDATE SET
            failures = excluded.failures,
            last_failure = excluded.last_failure,
            locked_until = excluded.locked_until",
        params![key, failures, now, locked_until],
    )?;
    Ok(lock)
}

pub fn clear(conn: &Connection, key: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM login_attempts WHERE username = ?1", params![key])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c
    }

    #[test]
    fn lock_schedule() {
        assert_eq!(lock_seconds(0), 0);
        assert_eq!(lock_seconds(4), 0);
        assert_eq!(lock_seconds(5), 60);
        assert_eq!(lock_seconds(6), 120);
        assert_eq!(lock_seconds(7), 240);
        assert_eq!(lock_seconds(8), 480);
        assert_eq!(lock_seconds(9), 900);
        assert_eq!(lock_seconds(500), 900);
    }

    #[test]
    fn keys_ignore_case_and_spaces() {
        assert_eq!(key("  Owner "), "owner");
        assert_eq!(key("OWNER"), key("owner"));
        assert_eq!(key(&"a".repeat(200)).len(), 64);
    }

    #[test]
    fn fifth_failure_locks_and_lock_expires() {
        let c = conn();
        let t = 1_000_000;
        for _ in 0..4 {
            assert_eq!(record_failure(&c, "bob", t).unwrap(), 0);
        }
        assert_eq!(remaining(&c, "bob", t).unwrap(), 0);
        assert_eq!(record_failure(&c, "bob", t).unwrap(), 60);
        assert_eq!(remaining(&c, "bob", t).unwrap(), 60);
        assert_eq!(remaining(&c, "bob", t + 59).unwrap(), 1);
        assert_eq!(remaining(&c, "bob", t + 61).unwrap(), 0);
    }

    #[test]
    fn next_failure_after_lock_doubles_it() {
        let c = conn();
        let t = 2_000_000;
        for _ in 0..5 {
            record_failure(&c, "bob", t).unwrap();
        }
        assert_eq!(record_failure(&c, "bob", t + 61).unwrap(), 120);
        assert_eq!(record_failure(&c, "bob", t + 200).unwrap(), 240);
    }

    #[test]
    fn success_clears_and_idle_counter_resets() {
        let c = conn();
        let t = 3_000_000;
        for _ in 0..5 {
            record_failure(&c, "bob", t).unwrap();
        }
        clear(&c, "bob").unwrap();
        assert_eq!(remaining(&c, "bob", t).unwrap(), 0);
        assert_eq!(record_failure(&c, "bob", t).unwrap(), 0);

        for _ in 0..4 {
            record_failure(&c, "amy", t).unwrap();
        }
        // More than an hour later the counter starts again, so this is failure number 1.
        assert_eq!(record_failure(&c, "amy", t + 4000).unwrap(), 0);
    }
}
