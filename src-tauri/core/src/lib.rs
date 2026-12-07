//! UI-independent persistence primitives shared by TraceDeck front ends.

mod error;
pub mod logs;
mod paths;
mod profiles;
pub mod sftp;
pub mod ssh;
pub mod system;
pub mod terminal;

pub use error::{AppError, ErrorCode};
pub use logs::{LogSource, RemoteFile, TailChunk, TailStreams};
pub use paths::AppPaths;
pub use profiles::{AuthKind, ConnectionProfile, ProfileStore};
pub use sftp::RemoteEntry;
pub use system::{RemoteSystemStatus, SystemStatusChunk, SystemStreams};
pub use terminal::{TerminalChunk, TerminalSessions};
