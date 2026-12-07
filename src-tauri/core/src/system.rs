use crate::{AppError, ErrorCode};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader},
    path::Path,
    process::{Child, Stdio},
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    thread,
};

use serde::Serialize;

use crate::{
    ConnectionProfile,
    ssh::{reject_password_auth, ssh_command},
};

const STATUS_COMMAND: &str = r#"prev_total=0
prev_idle=0
while :; do
  set -- $(head -n 1 /proc/stat)
  shift
  total=0
  idle=0
  index=0
  for value in "$@"; do
    total=$((total + value))
    [ "$index" -eq 3 ] && idle=$value
    [ "$index" -eq 4 ] && idle=$((idle + value))
    index=$((index + 1))
  done
  set -- $(LC_ALL=C df -Pk / | tail -n 1)
  disk_total=$2
  disk_used=$3
  disk_percent=$5
  if [ "$prev_total" -eq 0 ]; then
    cpu=0
  else
    total_delta=$((total - prev_total))
    idle_delta=$((idle - prev_idle))
    if [ "$total_delta" -eq 0 ]; then cpu=0; else cpu=$((100 * (total_delta - idle_delta) / total_delta)); fi
  fi
  printf 'STATUS %s %s %s %s\n' "$cpu" "$disk_used" "$disk_total" "$disk_percent"
  prev_total=$total
  prev_idle=$idle
  sleep 2
done"#;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSystemStatus {
    pub cpu_percent: f64,
    pub disk_used_kb: u64,
    pub disk_total_kb: u64,
    pub disk_percent: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStatusChunk {
    pub stream_id: u64,
    pub status: RemoteSystemStatus,
}

/// Owns remote system-status stream processes outside a UI framework.
pub struct SystemStreams {
    children: Mutex<HashMap<u64, Child>>,
    next_id: AtomicU64,
}

impl SystemStreams {
    pub fn new() -> Self {
        Self {
            children: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
        }
    }
}

impl Default for SystemStreams {
    fn default() -> Self {
        Self::new()
    }
}

pub fn start_remote_system_stream<F>(
    profile: &ConnectionProfile,
    known_hosts_file: &Path,
    streams: &SystemStreams,
    emit: F,
) -> Result<u64, AppError>
where
    F: Fn(SystemStatusChunk) + Send + 'static,
{
    reject_password_auth(profile, "서버 상태 확인")?;
    let mut command = ssh_command(profile, known_hosts_file)?;
    command
        .arg(STATUS_COMMAND)
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = command.spawn().map_err(|error| {
        AppError::new(
            ErrorCode::ProcessFailure,
            format!("서버 상태 스트림을 시작하지 못했습니다: {error}"),
        )
    })?;
    let stdout = child.stdout.take().ok_or_else(|| {
        AppError::new(
            ErrorCode::Internal,
            "서버 상태 스트림 출력을 열지 못했습니다.",
        )
    })?;
    let stream_id = streams.next_id.fetch_add(1, Ordering::Relaxed);
    streams
        .children
        .lock()
        .map_err(|_| AppError::new(ErrorCode::Internal, "서버 상태 스트림을 잠글 수 없습니다."))?
        .insert(stream_id, child);
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            let Ok(status) = parse_status_line(&line) else {
                continue;
            };
            emit(SystemStatusChunk { stream_id, status });
        }
    });
    Ok(stream_id)
}

pub fn stop_remote_system_stream(stream_id: u64, streams: &SystemStreams) -> Result<(), AppError> {
    if let Some(mut child) = streams
        .children
        .lock()
        .map_err(|_| AppError::new(ErrorCode::Internal, "서버 상태 스트림을 잠글 수 없습니다."))?
        .remove(&stream_id)
    {
        let _ = child.kill();
    }
    Ok(())
}

fn parse_status_line(line: &str) -> Result<RemoteSystemStatus, AppError> {
    let fields = line.split_whitespace().collect::<Vec<_>>();
    if fields.len() != 5 || fields[0] != "STATUS" {
        return Err(AppError::new(
            ErrorCode::Validation,
            "서버 상태를 해석하지 못했습니다.",
        ));
    }
    Ok(RemoteSystemStatus {
        cpu_percent: fields[1].parse().map_err(|_| {
            AppError::new(ErrorCode::Validation, "서버 상태를 해석하지 못했습니다.")
        })?,
        disk_used_kb: fields[2].parse().map_err(|_| {
            AppError::new(ErrorCode::Validation, "서버 상태를 해석하지 못했습니다.")
        })?,
        disk_total_kb: fields[3].parse().map_err(|_| {
            AppError::new(ErrorCode::Validation, "서버 상태를 해석하지 못했습니다.")
        })?,
        disk_percent: fields[4].trim_end_matches('%').parse().map_err(|_| {
            AppError::new(ErrorCode::Validation, "서버 상태를 해석하지 못했습니다.")
        })?,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::parse_status_line;

    #[test]
    fn parses_streamed_cpu_and_root_disk_status() {
        let result = parse_status_line("STATUS 44 25000 100000 25").expect("status parses");

        assert_eq!(result.cpu_percent, 44.0);
        assert_eq!(result.disk_used_kb, 25_000);
        assert_eq!(result.disk_total_kb, 100_000);
        assert_eq!(result.disk_percent, 25.0);
    }

    #[test]
    fn rejects_malformed_or_incomplete_status_lines() {
        for invalid in [
            "STATUS 44 25000 100000",
            "STATE 44 25000 100000 25",
            "STATUS cpu 25000 100000 25",
            "STATUS 44 25000 100000 unknown%",
        ] {
            assert!(parse_status_line(invalid).is_err(), "{invalid}");
        }

        let result = parse_status_line("STATUS 0 0 100 0%").unwrap();
        assert_eq!(result.cpu_percent, 0.0);
        assert_eq!(result.disk_percent, 0.0);
    }
}
