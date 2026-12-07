use std::{error::Error, fs, path::PathBuf, time::SystemTime};

use trace_deck_core::{AuthKind, ConnectionProfile, ProfileStore};

struct TestDirectory(PathBuf);

impl TestDirectory {
    fn new() -> Result<Self, Box<dyn Error>> {
        let unique = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)?
            .as_nanos();
        let path =
            std::env::temp_dir().join(format!("tracedeck-test-{}-{unique}", std::process::id()));
        fs::create_dir(&path)?;
        Ok(Self(path))
    }
}

impl Drop for TestDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn profile() -> ConnectionProfile {
    ConnectionProfile {
        id: "test".into(),
        name: "Test".into(),
        host: "example.invalid".into(),
        port: 22,
        username: "tester".into(),
        group: String::new(),
        auth_kind: AuthKind::Agent,
        private_key_path: None,
    }
}

#[test]
fn corrupt_storage_is_reported_and_never_overwritten_by_mutations() -> Result<(), Box<dyn Error>> {
    let directory = TestDirectory::new()?;
    let path = directory.0.join("profiles.json");
    let corrupt = b"[{ interrupted write";
    fs::write(&path, corrupt)?;
    let store = ProfileStore::new(path.clone());
    assert!(store.list().is_err());
    assert!(store.save(profile()).is_err());
    assert!(store.delete("test").is_err());
    assert_eq!(fs::read(path)?, corrupt);
    Ok(())
}

#[test]
fn missing_parent_reports_save_failure_without_creating_a_partial_profile()
-> Result<(), Box<dyn Error>> {
    let directory = TestDirectory::new()?;
    let path = directory.0.join("missing").join("profiles.json");
    let store = ProfileStore::new(path.clone());
    assert!(store.list()?.is_empty());
    assert!(store.save(profile()).is_err());
    assert!(!path.exists());
    Ok(())
}

#[test]
fn deleting_unknown_id_preserves_saved_profiles() -> Result<(), Box<dyn Error>> {
    let directory = TestDirectory::new()?;
    let store = ProfileStore::new(directory.0.join("profiles.json"));
    store.save(profile())?;
    store.delete("unknown")?;
    let saved = store.list()?;
    assert_eq!(saved.len(), 1);
    assert_eq!(saved[0].id, "test");
    assert_eq!(saved[0].auth_kind, AuthKind::Agent);
    Ok(())
}
