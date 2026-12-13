import { errorMessage } from "../app/errors";
import { Terminal } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { confirm } from "@tauri-apps/plugin-dialog";

import { FileList } from "./browser/FileList";
import { createPortal } from "react-dom";
import { LogDock } from "./browser/LogDock";
import { RemoteStatus } from "./browser/RemoteStatus";
import type { Profile } from "./browser/types";
import type { BrowserWorkspace } from "../app/workspace";
import { useRemoteDirectory } from "./browser/useRemoteDirectory";
import { useTailStream } from "./browser/useTailStream";
import { useTerminalTabs } from "./browser/useTerminal";

const TerminalDock = lazy(() =>
  import("./browser/TerminalDock").then(({ TerminalDock }) => ({
    default: TerminalDock,
  })),
);

function TerminalLoading() {
  return (
    <div className="flex min-h-[150px] flex-1 items-center justify-center bg-[#0d141b] text-xs text-[#89a1b2]">
      터미널을 불러오는 중…
    </div>
  );
}

export function Browser({
  profile,
  active,
  onCheck,
  notify,
  onCloseSession,
  workspace,
  onWorkspaceChange,
  explorerHost,
}: {
  profile: Profile;
  active: boolean;
  onCheck: () => void;
  notify: (text: string) => void;
  onCloseSession: () => void;
  workspace?: BrowserWorkspace;
  onWorkspaceChange: (workspace: BrowserWorkspace) => void;
  explorerHost: HTMLElement | null;
}) {
  // Log tabs are not restored, so every newly mounted session starts with a
  // terminal rather than restoring an empty log workspace.
  const [view, setView] = useState<"files" | "terminal">("terminal");
  const [showTerminalDock, setShowTerminalDock] = useState(
    workspace?.showTerminalDock ?? false,
  );
  const [dockHeight, setDockHeight] = useState(workspace?.dockHeight ?? 310);
  const [splitLogIds, setSplitLogIds] = useState<[string, string] | null>(null);
  const [splitRatio, setSplitRatio] = useState(50);
  const directory = useRemoteDirectory(
    profile,
    active,
    notify,
    workspace?.directoryPath,
  );
  const restoredDirectory = useRef(false);
  const tail = useTailStream(profile);
  const splitLogs = splitLogIds
    ?.map((id) => tail.logs.find((log) => log.id === id))
    .filter((log): log is (typeof tail.logs)[number] => log !== undefined);
  const hasLogSplit = splitLogs?.length === 2;
  const logTabLabel = hasLogSplit
    ? splitLogs.map((log) => log.path.split("/").pop() ?? log.path).join(" + ")
    : undefined;
  const terminals = useTerminalTabs(
    profile,
    active && (view === "terminal" || showTerminalDock),
  );
  const terminal =
    terminals.activeKey === null
      ? undefined
      : terminals.terminalFor(terminals.activeKey);

  function closeTerminal(key: number) {
    terminals.closeTerminal(key);
    if (terminals.sessions.length === 1) {
      setView("files");
      setShowTerminalDock(false);
    }
  }

  function closeSplitLogs() {
    if (splitLogIds === null) return;
    for (const id of splitLogIds) tail.closeLog(id);
    setSplitLogIds(null);
    if (
      tail.logs.every((log) => splitLogIds.includes(log.id)) &&
      terminals.sessions.length > 0
    ) {
      setView("terminal");
      setShowTerminalDock(false);
    }
  }

  useEffect(() => {
    if (!active) return;
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "t") {
        event.preventDefault();
        setView("files");
        setShowTerminalDock(true);
        return;
      }
      if (event.ctrlKey && event.key.toLowerCase() === "w") {
        event.preventDefault();
        if (tail.activeLog !== null) tail.closeLog(tail.activeLog.id);
        else onCloseSession();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [active, onCloseSession, tail]);

  useEffect(() => {
    onWorkspaceChange({
      directoryPath: directory.path,
      dockHeight,
      showTerminalDock,
      view,
    });
  }, [directory.path, dockHeight, onWorkspaceChange, showTerminalDock, view]);

  useEffect(() => {
    if (
      !active ||
      restoredDirectory.current ||
      workspace?.directoryPath === undefined
    )
      return;
    restoredDirectory.current = true;
    void directory.load(workspace.directoryPath, false, true);
    // Restore the previously-open directory once; subsequent refreshes are owned by the hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, workspace?.directoryPath]);

  async function deleteEntry(entry: Parameters<typeof tail.openFile>[0]) {
    const kind = entry.isDir ? "빈 폴더" : "파일";
    const confirmed = await confirm(
      `“${entry.name}” ${kind}을 삭제할까요? 이 작업은 되돌릴 수 없습니다.`,
      {
        title: "원격 항목 삭제",
        kind: "warning",
        okLabel: "삭제",
        cancelLabel: "취소",
      },
    );
    if (!confirmed) return;
    try {
      await invoke("delete_remote_entry", {
        profile,
        path: entry.path,
        isDirectory: entry.isDir,
      });
      notify(`${entry.name}을(를) 삭제했습니다.`);
      await directory.refresh();
    } catch (error) {
      notify(`삭제하지 못했습니다: ${errorMessage(error)}`);
    }
  }

  async function deleteEntries(entries: Parameters<typeof tail.openFile>[0][]) {
    if (
      !entries.length ||
      !(await confirm(
        `${entries.length}개 항목을 삭제할까요? 폴더는 비어 있을 때만 삭제됩니다.\n${entries.map((entry) => entry.name).join("\n")}\n이 작업은 되돌릴 수 없습니다.`,
        {
          title: "선택 항목 삭제",
          kind: "warning",
          okLabel: "삭제",
          cancelLabel: "취소",
        },
      ))
    )
      return;
    const failures: string[] = [];
    for (const entry of entries) {
      try {
        await invoke("delete_remote_entry", {
          profile,
          path: entry.path,
          isDirectory: entry.isDir,
        });
      } catch (error) {
        failures.push(`${entry.name}: ${errorMessage(error)}`);
      }
    }
    await directory.refresh();
    notify(
      `${entries.length - failures.length}개 삭제 완료${failures.length ? ` · 실패: ${failures.join(", ")}` : ""}`,
    );
  }

  async function renameEntry(entry: Parameters<typeof tail.openFile>[0]) {
    const newName = window.prompt("새 이름을 입력하세요.", entry.name)?.trim();
    if (newName === undefined || newName === "" || newName === entry.name)
      return;
    try {
      await invoke("rename_remote_entry", {
        profile,
        path: entry.path,
        newName,
      });
      notify(`${entry.name}의 이름을 ${newName}(으)로 변경했습니다.`);
      await directory.refresh();
    } catch (error) {
      notify(`이름을 변경하지 못했습니다: ${errorMessage(error)}`);
    }
  }

  async function createEntry(kind: "file" | "directory") {
    const label = kind === "file" ? "파일" : "폴더";
    const name = window.prompt(`새 ${label} 이름을 입력하세요.`)?.trim();
    if (name === undefined || name === "") return;
    try {
      await invoke(
        kind === "file" ? "create_remote_file" : "create_remote_directory",
        { profile, parentPath: directory.path, name },
      );
      notify(`${name} ${label}을(를) 생성했습니다.`);
      await directory.refresh();
    } catch (error) {
      notify(`${label}을(를) 생성하지 못했습니다: ${errorMessage(error)}`);
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      {explorerHost &&
        createPortal(
          <>
            <div className="p-2 text-xs text-[#b8c8d4]">
              <strong>{profile.name}</strong>
              <form
                className="mt-2 flex gap-1"
                onSubmit={(event) => {
                  event.preventDefault();
                  void directory.load(directory.path, true);
                }}
              >
                <input
                  aria-label="SSH Browser 경로"
                  className="min-w-0 flex-1 bg-[#101820] p-1"
                  value={directory.path}
                  onChange={(event) => directory.setPath(event.target.value)}
                />
                <button type="submit">이동</button>
                <button type="button" onClick={() => void directory.refresh()}>
                  ↻
                </button>
              </form>
            </div>
            <FileList
              key={directory.path}
              compact
              entries={directory.entries}
              loaded={directory.loaded}
              loading={directory.loading}
              onOpenDirectory={(path) => void directory.load(path, true)}
              onOpenParent={directory.parent}
              canOpenParent={directory.canOpenParent}
              onOpenFile={(entry) => {
                setView("files");
                setShowTerminalDock(false);
                void tail.openFile(entry);
              }}
              onOpenFiles={(entries) => {
                setView("files");
                setShowTerminalDock(false);
                void (async () => {
                  for (const entry of entries.filter((item) => !item.isDir))
                    await tail.openFile(entry);
                })();
              }}
              onDeleteEntry={(entry) => void deleteEntry(entry)}
              onDeleteEntries={(entries) => void deleteEntries(entries)}
              onRenameEntry={(entry) => void renameEntry(entry)}
              onCreateFile={() => void createEntry("file")}
              onCreateDirectory={() => void createEntry("directory")}
            />
          </>,
          explorerHost,
        )}
      <header className="flex h-12 items-center justify-between border-b border-[#293846] px-[18px] text-xs text-[#9fb2c2]">
        <div>
          <span className="mr-1.5 inline-block h-[7px] w-[7px] rounded-full bg-[#e5b662]" />{" "}
          {profile.username}@{profile.host}:{profile.port}
        </div>
        <div className="flex items-center gap-2">
          <button
            className={`rounded px-[9px] py-[7px] ${view === "files" ? "bg-[#263b4b] text-white" : "text-[#9fb2c2] hover:bg-[#263746]"}`}
            onClick={() => setView("files")}
          >
            로그
          </button>
          <button
            className={`flex items-center gap-1 rounded px-[9px] py-[7px] ${view === "terminal" ? "bg-[#263b4b] text-white" : "text-[#9fb2c2] hover:bg-[#263746]"}`}
            onClick={() => setView("terminal")}
          >
            <Terminal size={14} /> 터미널
          </button>
          <button
            className="rounded bg-[#236d56] px-[9px] py-[7px] text-[#effff8] hover:bg-[#359372]"
            onClick={onCheck}
          >
            연결 확인
          </button>
        </div>
      </header>
      {view === "terminal" ? (
        terminal === undefined ? (
          <TerminalLoading />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <Suspense fallback={<TerminalLoading />}>
              <TerminalDock
                key={terminals.activeKey}
                terminal={terminal}
                expanded
                onClose={() => setView("files")}
                logPath={tail.activeLog?.path}
                logTabLabel={logTabLabel}
                isLogSplit={hasLogSplit}
                onCloseLog={() => {
                  if (hasLogSplit) closeSplitLogs();
                  else if (tail.activeLog) tail.closeLog(tail.activeLog.id);
                }}
                onShowLog={
                  tail.activeLog
                    ? () => {
                        setView("files");
                        setShowTerminalDock(false);
                      }
                    : undefined
                }
                terminalTabs={terminals.sessions}
                activeTerminalKey={terminals.activeKey}
                onSelectTerminal={terminals.setActiveKey}
                onAddTerminal={terminals.addTerminal}
                onCloseTerminal={closeTerminal}
              />
            </Suspense>
          </div>
        )
      ) : (
        <>
          {showTerminalDock && terminal !== undefined ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <Suspense fallback={<TerminalLoading />}>
                <TerminalDock
                  key={terminals.activeKey}
                  terminal={terminal}
                  expanded
                  onClose={() => setShowTerminalDock(false)}
                  logPath={tail.activeLog?.path}
                  logTabLabel={logTabLabel}
                  isLogSplit={hasLogSplit}
                  onCloseLog={() => {
                    if (hasLogSplit) closeSplitLogs();
                    else if (tail.activeLog) tail.closeLog(tail.activeLog.id);
                  }}
                  onShowLog={
                    tail.activeLog
                      ? () => setShowTerminalDock(false)
                      : undefined
                  }
                  terminalTabs={terminals.sessions}
                  activeTerminalKey={terminals.activeKey}
                  onSelectTerminal={terminals.setActiveKey}
                  onAddTerminal={terminals.addTerminal}
                  onCloseTerminal={closeTerminal}
                />
              </Suspense>
            </div>
          ) : tail.activeLog ? (
            <LogDock
              expanded
              logs={tail.logs}
              activeLogId={tail.activeLog.id}
              splitLogIds={splitLogIds}
              splitRatio={splitRatio}
              setSplitRatio={setSplitRatio}
              onCloseLog={tail.closeLog}
              onCloseSplitLogs={closeSplitLogs}
              onSelectLog={tail.setActiveLogId}
              onSplitLogIdsChange={setSplitLogIds}
              onPopoutLog={(id) => void tail.popoutLog(id)}
              onOpenTerminal={() => setShowTerminalDock(true)}
              terminalTabs={terminals.sessions}
              onCloseTerminal={closeTerminal}
              onSelectTerminal={(key) => {
                terminals.setActiveKey(key);
                setShowTerminalDock(true);
              }}
              height={dockHeight}
              onHeightChange={setDockHeight}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-[#89a1b2]">
              좌측 SSH Browser에서 파일을 더블클릭하세요.
            </div>
          )}
        </>
      )}
      <RemoteStatus profile={profile} active={active} />
    </section>
  );
}
