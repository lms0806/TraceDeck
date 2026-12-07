use crate::{AppError, ErrorCode};
use std::{
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AuthKind {
    #[default]
    PrivateKey,
    Agent,
    Password,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionProfile {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub group: String,
    #[serde(default)]
    pub auth_kind: AuthKind,
    #[serde(default)]
    pub private_key_path: Option<String>,
}

/// Persists connection profiles without depending on a desktop UI runtime.
#[derive(Debug, Clone)]
pub struct ProfileStore {
    profile_file: PathBuf,
}

impl ProfileStore {
    pub fn new(profile_file: PathBuf) -> Self {
        Self { profile_file }
    }

    pub fn profile_file(&self) -> &Path {
        &self.profile_file
    }

    pub fn list(&self) -> Result<Vec<ConnectionProfile>, AppError> {
        let _lock = match self.lock() {
            Ok(lock) => lock,
            Err(error) if error.code == ErrorCode::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error),
        };
        self.read()
    }

    fn read(&self) -> Result<Vec<ConnectionProfile>, AppError> {
        restrict_profile_file(&self.profile_file)?;
        let content = match fs::read_to_string(&self.profile_file) {
            Ok(content) => content,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error.into()),
        };
        serde_json::from_str(&content)
            .map_err(|error| AppError::new(ErrorCode::Storage, error.to_string()))
    }

    pub fn save(&self, profile: ConnectionProfile) -> Result<(), AppError> {
        let _lock = self.lock()?;
        let mut profiles = self.read()?;
        upsert_profile(&mut profiles, profile);
        self.write(&profiles)
    }

    pub fn delete(&self, profile_id: &str) -> Result<(), AppError> {
        let _lock = self.lock()?;
        let mut profiles = self.read()?;
        profiles.retain(|profile| profile.id != profile_id);
        self.write(&profiles)
    }

    fn write(&self, profiles: &[ConnectionProfile]) -> Result<(), AppError> {
        let content = serde_json::to_string_pretty(profiles)
            .map_err(|error| AppError::new(ErrorCode::Storage, error.to_string()))?;
        let (temporary, mut file) = PendingWrite::create(&self.profile_file)?;
        // Apply the ACL before writing sensitive metadata, and before committing.
        // Any error up to rename leaves the previous profile file untouched.
        restrict_profile_file(&temporary.0)?;
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary.0, &self.profile_file).map_err(AppError::from)
    }

    fn lock(&self) -> Result<File, AppError> {
        // Lock a stable sidecar: the profile file itself is replaced on every save.
        // Keep this file in place so different store instances/processes share it.
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.profile_file.with_added_extension("lock"))?;
        lock.lock()?;
        Ok(lock)
    }
}

struct PendingWrite(PathBuf);

impl PendingWrite {
    fn create(destination: &Path) -> Result<(Self, File), AppError> {
        static NEXT_ID: AtomicU64 = AtomicU64::new(0);
        loop {
            let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
            let path = destination.with_added_extension(format!("{}.{id}.tmp", std::process::id()));
            match File::create_new(&path) {
                Ok(file) => return Ok((Self(path), file)),
                Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error.into()),
            }
        }
    }
}

impl Drop for PendingWrite {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn upsert_profile(profiles: &mut Vec<ConnectionProfile>, profile: ConnectionProfile) {
    if let Some(index) = profiles.iter().position(|item| item.id == profile.id) {
        profiles[index] = profile;
    } else {
        profiles.push(profile);
    }
}

fn restrict_profile_file(path: &Path) -> Result<(), AppError> {
    if !path.exists() {
        return Ok(());
    }
    restrict_profile_file_on_windows(path)
}

#[cfg(target_os = "windows")]
fn restrict_profile_file_on_windows(path: &Path) -> Result<(), AppError> {
    use std::process::Command;

    let account = Command::new("whoami").output().map_err(|error| {
        AppError::new(
            ErrorCode::ProcessFailure,
            format!("현재 Windows 사용자를 확인하지 못했습니다: {error}"),
        )
    })?;
    if !account.status.success() {
        return Err(AppError::new(
            ErrorCode::Validation,
            "현재 Windows 사용자를 확인하지 못했습니다.",
        ));
    }
    let account = String::from_utf8_lossy(&account.stdout).trim().to_string();
    if account.is_empty() {
        return Err(AppError::new(
            ErrorCode::Validation,
            "현재 Windows 사용자를 확인하지 못했습니다.",
        ));
    }
    let result = Command::new("icacls")
        .arg(path)
        .arg("/inheritance:r")
        .arg("/grant:r")
        .arg(format!("{account}:(F)"))
        .output()
        .map_err(|error| {
            AppError::new(
                ErrorCode::ProcessFailure,
                format!("프로필 파일 권한을 제한하지 못했습니다: {error}"),
            )
        })?;
    if result.status.success() {
        Ok(())
    } else {
        Err(AppError::new(
            ErrorCode::PermissionDenied,
            format!(
                "프로필 파일 권한을 제한하지 못했습니다: {}",
                String::from_utf8_lossy(&result.stderr).trim()
            ),
        ))
    }
}

#[cfg(not(target_os = "windows"))]
fn restrict_profile_file_on_windows(_path: &Path) -> Result<(), AppError> {
    Ok(())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::{
        fs,
        time::{SystemTime, UNIX_EPOCH},
    };

    use super::{AuthKind, ConnectionProfile, ProfileStore};

    fn profile(id: &str, name: &str) -> ConnectionProfile {
        ConnectionProfile {
            id: id.into(),
            name: name.into(),
            host: "127.0.0.1".into(),
            port: 22,
            username: "tester".into(),
            group: "Test".into(),
            auth_kind: AuthKind::PrivateKey,
            private_key_path: None,
        }
    }

    #[test]
    fn persists_updates_and_deletes_profiles() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let file = std::env::temp_dir().join(format!("trace-deck-profiles-{unique}.json"));
        let store = ProfileStore::new(file.clone());

        store.save(profile("one", "first")).unwrap();
        store.save(profile("one", "updated")).unwrap();
        store.save(profile("two", "second")).unwrap();
        assert_eq!(store.list().unwrap().len(), 2);
        assert_eq!(store.list().unwrap()[0].name, "updated");

        store.delete("one").unwrap();
        assert_eq!(store.list().unwrap().len(), 1);
        fs::remove_file(&file).unwrap();
        fs::remove_file(file.with_added_extension("lock")).unwrap();
    }

    #[test]
    fn preserves_the_existing_profile_json_shape() {
        let profile: ConnectionProfile = serde_json::from_str(
            r#"{
                "id":"prod",
                "name":"Production",
                "host":"prod.example.test",
                "port":22,
                "username":"deploy",
                "group":"Production"
            }"#,
        )
        .unwrap();
        assert_eq!(profile.auth_kind, AuthKind::PrivateKey);
        assert!(profile.private_key_path.is_none());

        let json = serde_json::to_value(profile).unwrap();
        assert_eq!(json["authKind"], "privateKey");
        assert!(json.get("privateKeyPath").is_some());
    }

    #[test]
    fn authentication_kinds_preserve_json_values_and_reject_unknown_values() {
        for (kind, value) in [
            (AuthKind::PrivateKey, "privateKey"),
            (AuthKind::Agent, "agent"),
            (AuthKind::Password, "password"),
        ] {
            let json = serde_json::json!(value);
            assert_eq!(serde_json::to_value(kind).unwrap(), json);
            assert_eq!(serde_json::from_value::<AuthKind>(json).unwrap(), kind);
        }
        for invalid in [serde_json::json!("unknown"), serde_json::Value::Null] {
            let mut json = serde_json::to_value(profile("test", "Test")).unwrap();
            json["authKind"] = invalid;
            assert!(serde_json::from_value::<ConnectionProfile>(json).is_err());
        }
    }
}
