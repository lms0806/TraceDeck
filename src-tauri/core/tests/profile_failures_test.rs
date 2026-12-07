use std::{
    error::Error,
    fs,
    path::PathBuf,
    sync::{Arc, Barrier},
    thread,
    time::SystemTime,
};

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

#[test]
fn concurrent_store_instances_preserve_saves_and_deletions() -> Result<(), Box<dyn Error>> {
    let directory = TestDirectory::new()?;
    let path = directory.0.join("profiles.json");
    let store = ProfileStore::new(path.clone());
    store.save(profile())?;
    let barrier = Arc::new(Barrier::new(5));
    let mut workers = Vec::new();
    for index in 0..5 {
        let path = path.clone();
        let barrier = Arc::clone(&barrier);
        workers.push(thread::spawn(move || {
            let store = ProfileStore::new(path);
            barrier.wait();
            if index == 4 {
                store.delete("test")
            } else {
                let mut item = profile();
                item.id = format!("worker-{index}");
                store.save(item)
            }
        }));
    }
    for worker in workers {
        worker.join().map_err(|_| "profile worker panicked")??;
    }
    let saved = store.list()?;
    assert_eq!(saved.len(), 4);
    assert!(saved.iter().all(|item| item.id != "test"));
    for index in 0..4 {
        assert!(
            saved
                .iter()
                .any(|item| item.id == format!("worker-{index}"))
        );
    }
    assert!(fs::read_dir(&directory.0)?.all(|entry| {
        entry.is_ok_and(|entry| {
            entry
                .path()
                .extension()
                .is_none_or(|extension| extension != "tmp")
        })
    }));
    Ok(())
}

#[cfg(target_os = "windows")]
#[test]
fn failed_replacement_preserves_original_bytes_and_cleans_temporary_files()
-> Result<(), Box<dyn Error>> {
    use std::os::windows::fs::OpenOptionsExt;

    let directory = TestDirectory::new()?;
    let path = directory.0.join("profiles.json");
    let store = ProfileStore::new(path.clone());
    store.save(profile())?;
    let original = fs::read(&path)?;
    // Allow reads/writes, but prevent replacing the destination on Windows.
    let held = fs::OpenOptions::new()
        .read(true)
        .share_mode(0x1 | 0x2)
        .open(&path)?;
    let mut changed = profile();
    changed.name = "Must not be committed".into();
    assert!(store.save(changed).is_err());
    assert_eq!(fs::read(&path)?, original);
    assert!(store.delete("test").is_err());
    assert_eq!(fs::read(&path)?, original);
    assert_eq!(fs::read_dir(&directory.0)?.count(), 2);
    drop(held);
    store.delete("test")?;
    assert!(store.list()?.is_empty());
    Ok(())
}
