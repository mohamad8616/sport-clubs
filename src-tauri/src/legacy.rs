//! The first versions of the app used the placeholder identifier "com.yourname.gymmanager",
//! so the database lived in that folder. This copies it into the new folder once.

use std::path::Path;

pub const LEGACY_IDENTIFIER: &str = "com.yourname.gymmanager";

/// Copies gym.db from the old app-data folder when the new folder has no database yet.
/// Returns Ok(true) if a copy was made. The old folder is never changed or deleted.
pub fn migrate_legacy_data(new_dir: &Path) -> std::io::Result<bool> {
    let parent = match new_dir.parent() {
        Some(p) => p,
        None => return Ok(false),
    };
    let old = parent.join(LEGACY_IDENTIFIER).join("gym.db");
    let new = new_dir.join("gym.db");
    if new.exists() || !old.exists() {
        return Ok(false);
    }
    std::fs::create_dir_all(new_dir)?;
    std::fs::copy(&old, &new)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> std::path::PathBuf {
        let p = std::env::temp_dir().join(format!("gym-legacy-{}-{}", name, std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn copies_old_database_once_and_keeps_the_original() {
        let root = temp_root("copy");
        let old_dir = root.join(LEGACY_IDENTIFIER);
        let new_dir = root.join("com.example.new");
        std::fs::create_dir_all(&old_dir).unwrap();
        std::fs::write(old_dir.join("gym.db"), b"old data").unwrap();

        assert!(migrate_legacy_data(&new_dir).unwrap());
        assert_eq!(std::fs::read(new_dir.join("gym.db")).unwrap(), b"old data");
        assert!(old_dir.join("gym.db").exists());

        // A second run must not overwrite newer data.
        std::fs::write(new_dir.join("gym.db"), b"newer data").unwrap();
        assert!(!migrate_legacy_data(&new_dir).unwrap());
        assert_eq!(std::fs::read(new_dir.join("gym.db")).unwrap(), b"newer data");
    }

    #[test]
    fn nothing_to_copy_is_fine() {
        let root = temp_root("none");
        assert!(!migrate_legacy_data(&root.join("com.example.new")).unwrap());
    }
}
