use serde::Serialize;
use std::{error::Error, fmt};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorCode {
    Validation,
    Authentication,
    HostKeyChanged,
    Timeout,
    NotFound,
    PermissionDenied,
    ProcessFailure,
    Storage,
    Internal,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    /// OpenSSH provides diagnostics on stderr rather than structured error codes.
    pub fn remote(message: impl Into<String>) -> Self {
        let message = message.into();
        let diagnostic = message.to_ascii_lowercase();
        let code = if diagnostic.contains("remote host identification has changed") {
            ErrorCode::HostKeyChanged
        } else if diagnostic.contains("connection timed out")
            || diagnostic.contains("operation timed out")
        {
            ErrorCode::Timeout
        } else if diagnostic.contains("permission denied (")
            || diagnostic.contains("authentication failed")
        {
            ErrorCode::Authentication
        } else if diagnostic.contains("permission denied") {
            ErrorCode::PermissionDenied
        } else if diagnostic.contains("no such file") || diagnostic.contains("not found") {
            ErrorCode::NotFound
        } else {
            ErrorCode::ProcessFailure
        };
        Self::new(code, message)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.message)
    }
}

impl Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        let code = match error.kind() {
            std::io::ErrorKind::NotFound => ErrorCode::NotFound,
            std::io::ErrorKind::PermissionDenied => ErrorCode::PermissionDenied,
            std::io::ErrorKind::TimedOut => ErrorCode::Timeout,
            _ => ErrorCode::Storage,
        };
        Self::new(code, error.to_string())
    }
}
