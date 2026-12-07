use std::path::Path;

use trace_deck_core::{
    AuthKind, ConnectionProfile, SystemStreams, TailStreams, TerminalSessions, logs, sftp, system,
    terminal,
};

fn profile(auth_kind: AuthKind) -> ConnectionProfile {
    ConnectionProfile {
        id: "test".into(),
        name: "Test".into(),
        host: "must-not-connect.invalid".into(),
        port: 22,
        username: "test".into(),
        group: String::new(),
        auth_kind,
        private_key_path: None,
    }
}

#[test]
fn password_authentication_is_rejected_by_every_remote_entry_point() {
    let profile = profile(AuthKind::Password);
    let hosts = Path::new("unused-known-hosts");
    let results = [
        sftp::list_directory(&profile, ".", hosts).map(|_| ()),
        sftp::delete_entry(&profile, "file", false, hosts),
        sftp::rename_entry(&profile, "file", "new", hosts),
        sftp::create_directory(&profile, ".", "new", hosts),
        sftp::create_empty_file(&profile, ".", "new", hosts),
        logs::find_log_files(&profile, ".", hosts).map(|_| ()),
        logs::read_recent_file(&profile, "file".into(), hosts).map(|_| ()),
        logs::read_for_analysis(&profile, vec![], hosts).map(|_| ()),
        logs::start_tail_stream(&profile, "file", hosts, &TailStreams::new(), |_| {}).map(|_| ()),
        system::start_remote_system_stream(&profile, hosts, &SystemStreams::new(), |_| {})
            .map(|_| ()),
        terminal::start_terminal(&profile, hosts, &TerminalSessions::new(), |_| {}).map(|_| ()),
    ];
    for result in results {
        assert!(matches!(result, Err(message) if message.message.contains("비밀번호")));
    }
}

#[test]
fn file_mutations_reject_control_characters_before_starting_a_process() {
    let profile = profile(AuthKind::Agent);
    let hosts = Path::new("unused-known-hosts");
    for invalid in ["bad\npath", "bad\rpath", "bad\0path"] {
        let results = [
            sftp::list_directory(&profile, invalid, hosts).map(|_| ()),
            sftp::delete_entry(&profile, invalid, false, hosts),
            sftp::rename_entry(&profile, invalid, "new", hosts),
            sftp::create_directory(&profile, invalid, "new", hosts),
            sftp::create_empty_file(&profile, invalid, "new", hosts),
            logs::read_recent_file(&profile, invalid.into(), hosts).map(|_| ()),
            logs::find_log_files(&profile, invalid, hosts).map(|_| ()),
            logs::start_tail_stream(&profile, invalid, hosts, &TailStreams::new(), |_| {})
                .map(|_| ()),
        ];
        for result in results {
            assert!(matches!(result, Err(message) if message.message.contains("원격 경로")));
        }
    }
}

#[test]
fn stopping_unknown_sessions_is_idempotent_and_writing_reports_closed_session() {
    let terminals = TerminalSessions::new();
    let tails = TailStreams::new();
    let systems = SystemStreams::new();
    for _ in 0..2 {
        assert!(terminal::stop_terminal(42, &terminals).is_ok());
        assert!(logs::stop_tail_stream(42, &tails).is_ok());
        assert!(system::stop_remote_system_stream(42, &systems).is_ok());
    }
    assert!(
        matches!(terminal::write_terminal(42, "test", &terminals), Err(message) if message.message.contains("종료"))
    );
    assert!(
        matches!(terminal::write_terminal(42, &"x".repeat(16 * 1024 + 1), &terminals), Err(message) if message.message.contains("16KB"))
    );
}
