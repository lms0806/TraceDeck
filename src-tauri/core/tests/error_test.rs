use trace_deck_core::{AppError, ErrorCode};

#[test]
fn remote_diagnostics_have_stable_codes() {
    for (message, code) in [
        (
            "REMOTE HOST IDENTIFICATION HAS CHANGED!",
            ErrorCode::HostKeyChanged,
        ),
        ("Connection timed out", ErrorCode::Timeout),
        ("Permission denied (publickey).", ErrorCode::Authentication),
        ("Permission denied", ErrorCode::PermissionDenied),
        ("No such file or directory", ErrorCode::NotFound),
        ("unexpected remote failure", ErrorCode::ProcessFailure),
    ] {
        let error = AppError::remote(message);
        assert_eq!(error.code, code);
        assert_eq!(error.message, message);
    }
}

#[test]
fn serialized_error_exposes_code_and_message() -> Result<(), serde_json::Error> {
    let error = AppError::new(ErrorCode::Validation, "invalid path");
    assert_eq!(
        serde_json::to_value(&error)?,
        serde_json::json!({"code":"validation","message":"invalid path"})
    );
    assert_eq!(error.to_string(), "invalid path");
    Ok(())
}
