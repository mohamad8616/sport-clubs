//! Jalali (Persian) calendar helpers.
//! Dates in the database stay Gregorian ("YYYY-MM-DD"); month arithmetic is done in Jalali.

/// Gregorian date to Jalali (year, month, day).
pub fn to_jalali(gy: i32, gm: i32, gd: i32) -> (i32, i32, i32) {
    const G_D_M: [i32; 12] = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let gy2 = if gm > 2 { gy + 1 } else { gy };
    let mut days = 355666
        + 365 * gy
        + (gy2 + 3) / 4
        - (gy2 + 99) / 100
        + (gy2 + 399) / 400
        + gd
        + G_D_M[(gm - 1) as usize];
    let mut jy = -1595 + 33 * (days / 12053);
    days %= 12053;
    jy += 4 * (days / 1461);
    days %= 1461;
    if days > 365 {
        jy += (days - 1) / 365;
        days = (days - 1) % 365;
    }
    let (jm, jd) = if days < 186 {
        (1 + days / 31, 1 + days % 31)
    } else {
        (7 + (days - 186) / 30, 1 + (days - 186) % 30)
    };
    (jy, jm, jd)
}

/// Jalali date to Gregorian (year, month, day).
pub fn to_gregorian(jy: i32, jm: i32, jd: i32) -> (i32, i32, i32) {
    let jy = jy + 1595;
    let mut days = -355668
        + 365 * jy
        + (jy / 33) * 8
        + ((jy % 33) + 3) / 4
        + jd
        + if jm < 7 { (jm - 1) * 31 } else { (jm - 7) * 30 + 186 };
    let mut gy = 400 * (days / 146097);
    days %= 146097;
    if days > 36524 {
        days -= 1;
        gy += 100 * (days / 36524);
        days %= 36524;
        if days >= 365 {
            days += 1;
        }
    }
    gy += 4 * (days / 1461);
    days %= 1461;
    if days > 365 {
        gy += (days - 1) / 365;
        days = (days - 1) % 365;
    }
    let mut gd = days + 1;
    let months = [
        31,
        if is_gregorian_leap(gy) { 29 } else { 28 },
        31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
    ];
    let mut gm = 0usize;
    while gm < 11 && gd > months[gm] {
        gd -= months[gm];
        gm += 1;
    }
    (gy, gm as i32 + 1, gd)
}

fn is_gregorian_leap(y: i32) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

/// True when the Jalali year has 30 days in Esfand.
pub fn is_leap(jy: i32) -> bool {
    let (gy, gm, gd) = to_gregorian(jy, 12, 30);
    to_jalali(gy, gm, gd) == (jy, 12, 30)
}

pub fn days_in_month(jy: i32, jm: i32) -> i32 {
    match jm {
        1..=6 => 31,
        7..=11 => 30,
        _ => {
            if is_leap(jy) {
                30
            } else {
                29
            }
        }
    }
}

/// Parses a "YYYY-MM-DD" Gregorian date.
pub fn parse_iso(s: &str) -> Option<(i32, i32, i32)> {
    let parts: Vec<&str> = s.trim().split('-').collect();
    if parts.len() != 3 {
        return None;
    }
    let y: i32 = parts[0].parse().ok()?;
    let m: i32 = parts[1].parse().ok()?;
    let d: i32 = parts[2].parse().ok()?;
    if !(1..=12).contains(&m) || d < 1 {
        return None;
    }
    let max = [
        31,
        if is_gregorian_leap(y) { 29 } else { 28 },
        31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
    ][(m - 1) as usize];
    if d > max || !(1900..=2200).contains(&y) {
        return None;
    }
    Some((y, m, d))
}

pub fn format_iso(y: i32, m: i32, d: i32) -> String {
    format!("{:04}-{:02}-{:02}", y, m, d)
}

/// Adds Jalali months to a Gregorian "YYYY-MM-DD" date and returns a Gregorian date.
/// If the target month is shorter, the day is moved to the last day of that month,
/// so the result never skips a whole month.
pub fn add_months_iso(iso: &str, months: i32) -> Option<String> {
    let (gy, gm, gd) = parse_iso(iso)?;
    let (jy, jm, jd) = to_jalali(gy, gm, gd);
    let total = (jm - 1) + months;
    let ny = jy + total.div_euclid(12);
    let nm = total.rem_euclid(12) + 1;
    let nd = jd.min(days_in_month(ny, nm));
    let (y, m, d) = to_gregorian(ny, nm, nd);
    Some(format_iso(y, m, d))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_dates_convert_correctly() {
        assert_eq!(to_jalali(2026, 3, 21), (1405, 1, 1));
        assert_eq!(to_jalali(2025, 3, 21), (1404, 1, 1));
        assert_eq!(to_jalali(2026, 12, 2), (1405, 9, 11));
        assert_eq!(to_gregorian(1405, 1, 1), (2026, 3, 21));
        assert_eq!(to_gregorian(1403, 12, 30), (2025, 3, 20));
    }

    #[test]
    fn leap_years() {
        assert!(is_leap(1403));
        assert!(!is_leap(1404));
        assert!(!is_leap(1405));
        assert_eq!(days_in_month(1403, 12), 30);
        assert_eq!(days_in_month(1404, 12), 29);
        assert_eq!(days_in_month(1405, 6), 31);
        assert_eq!(days_in_month(1405, 7), 30);
    }

    #[test]
    fn round_trip_every_day_for_70_years() {
        let (mut y, mut m, mut d) = (1990, 1, 1);
        while y < 2061 {
            let (jy, jm, jd) = to_jalali(y, m, d);
            assert_eq!(to_gregorian(jy, jm, jd), (y, m, d), "{y}-{m}-{d}");
            assert!((1..=12).contains(&jm) && jd >= 1 && jd <= days_in_month(jy, jm));
            // next day
            let dim = [31, if is_gregorian_leap(y) { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][(m - 1) as usize];
            d += 1;
            if d > dim {
                d = 1;
                m += 1;
                if m > 12 {
                    m = 1;
                    y += 1;
                }
            }
        }
    }

    #[test]
    fn one_month_from_mehr_1_is_aban_1() {
        // 1 Mehr 1405 = 2026-09-23, 1 Aban 1405 = 2026-10-23
        assert_eq!(add_months_iso("2026-09-23", 1).unwrap(), "2026-10-23");
    }

    #[test]
    fn short_month_is_clamped_not_skipped() {
        // 31 Shahrivar 1405 + 1 month -> 30 Mehr 1405 (Mehr has 30 days)
        assert_eq!(to_jalali(2026, 9, 22), (1405, 6, 31));
        assert_eq!(add_months_iso("2026-09-22", 1).unwrap(), "2026-10-22");
        assert_eq!(to_jalali(2026, 10, 22), (1405, 7, 30));
    }

    #[test]
    fn year_rollover_and_twelve_months() {
        assert_eq!(add_months_iso("2026-03-21", 12).unwrap(), "2027-03-21");
        // 15 Esfand 1405 + 2 months = 15 Ordibehesht 1406
        let (gy, gm, gd) = to_gregorian(1405, 12, 15);
        let out = add_months_iso(&format_iso(gy, gm, gd), 2).unwrap();
        let (oy, om, od) = parse_iso(&out).unwrap();
        assert_eq!(to_jalali(oy, om, od), (1406, 2, 15));
    }

    #[test]
    fn leap_esfand_30_clamps_to_29_next_year() {
        let (gy, gm, gd) = to_gregorian(1403, 12, 30);
        let out = add_months_iso(&format_iso(gy, gm, gd), 12).unwrap();
        let (oy, om, od) = parse_iso(&out).unwrap();
        assert_eq!(to_jalali(oy, om, od), (1404, 12, 29));
    }

    #[test]
    fn bad_dates_are_rejected() {
        assert!(add_months_iso("2026-13-01", 1).is_none());
        assert!(add_months_iso("hello", 1).is_none());
        assert!(add_months_iso("2026-02-30", 1).is_none());
    }
}
