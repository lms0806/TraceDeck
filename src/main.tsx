import { errorMessage } from "./app/errors";
import type { FormEvent } from "react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AppWindowPlus,
  CircleDot,
  FolderOpen,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";
import "./styles.css";
import { Browser } from "./components/Browser";
import { LogPopup } from "./components/browser/LogPopup";
import { Sidebar } from "./components/app/Sidebar";
import { TabBar } from "./components/app/TabBar";
import { Panel } from "./components/ui/Panel";
import { IconButton } from "./components/ui/IconButton";
import { PrimaryButton } from "./components/ui/PrimaryButton";
import { ProfileController } from "./app/profiles";
import { parseTracing, type TracingRecord } from "./logging/tracing";
import {
  defaultWorkspace,
  loadWorkspace,
  saveWorkspace,
  type BrowserWorkspace,
} from "./app/workspace";

import type {
  ConnectionCheck,
  LogSource,
  Profile,
  RemoteEntry,
  Tab,
} from "./app/types";
const isLogFileName = (name: string) => /\.log(?:[._-].*)?$/i.test(name);
const emptyProfile = (): Profile => ({
  id: crypto.randomUUID(),
  name: "",
  host: "",
  port: 22,
  username: "",
  group: "Development",
  authKind: "privateKey",
});

function App() {
  const [sidebarTab, setSidebarTab] = useState<"sessions" | "files">(
    "sessions",
  );
  const [sshBrowserHost, setSshBrowserHost] = useState<HTMLDivElement | null>(
    null,
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const sidebarDrag = useRef<{ startX: number; width: number } | null>(null);
  const [profileController] = useState(() => new ProfileController());
  const profileState = useSyncExternalStore(
    profileController.subscribe,
    profileController.getSnapshot,
  );
  const { profiles, ready: profilesReady } = profileState;
  const [tabs, setTabs] = useState<Tab[]>(defaultWorkspace().tabs);
  const [activeId, setActiveId] = useState(defaultWorkspace().activeId);
  const [selectedId, setSelectedId] = useState(defaultWorkspace().selectedId);
  const [browserWorkspaces, setBrowserWorkspaces] = useState<
    Partial<Record<string, BrowserWorkspace>>
  >({});
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const profilesBusy =
    !profilesReady ||
    !workspaceReady ||
    profileState.loading ||
    profileState.pending !== null;
  const workspaceRestored = useRef(false);
  const [notice, setNotice] = useState(
    "서버를 선택하고 ‘폴더 열기’를 눌러 원격 파일을 확인하세요.",
  );
  const [dialog, setDialog] = useState(false);
  const [draft, setDraft] = useState(emptyProfile);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    void profileController.load();
  }, [profileController]);
  useEffect(() => {
    if (!profilesReady || workspaceRestored.current) return;
    workspaceRestored.current = true;
    void loadWorkspace()
      .then((workspace) => {
        const profileIds = new Set(profiles.map((profile) => profile.id));
        const restoredTabs = workspace.tabs.filter(
          (tab) => tab.profileId === undefined || profileIds.has(tab.profileId),
        );
        const restoredActiveId = restoredTabs.some(
          (tab) => tab.id === workspace.activeId,
        )
          ? workspace.activeId
          : "home";
        setTabs(restoredTabs);
        setActiveId(restoredActiveId);
        setSelectedId(workspace.selectedId);
        setBrowserWorkspaces(workspace.browsers);
      })
      .catch(() => undefined)
      .finally(() => setWorkspaceReady(true));
  }, [profiles, profilesReady]);
  useEffect(() => {
    if (!workspaceReady) return;
    void saveWorkspace({
      activeId,
      browsers: browserWorkspaces,
      selectedId,
      tabs,
    }).catch(() => undefined);
  }, [activeId, browserWorkspaces, selectedId, tabs, workspaceReady]);
  const updateBrowserWorkspace = useCallback(
    (profileId: string, workspace: BrowserWorkspace) => {
      setBrowserWorkspaces((current) => {
        const previous = current[profileId];
        if (
          previous?.directoryPath === workspace.directoryPath &&
          previous.dockHeight === workspace.dockHeight &&
          previous.showTerminalDock === workspace.showTerminalDock &&
          previous.view === workspace.view
        )
          return current;
        return { ...current, [profileId]: workspace };
      });
    },
    [],
  );
  function openProfile(profile: Profile) {
    setSelectedId(profile.id);
    const found = tabs.find((tab) => tab.profileId === profile.id);
    if (found) {
      setActiveId(found.id);
      return;
    }
    const id = `server-${profile.id}`;
    setTabs((all) => [
      ...all,
      { id, title: profile.name, profileId: profile.id },
    ]);
    setActiveId(id);
  }
  function closeSession(id: string) {
    setTabs((all) => all.filter((tab) => tab.id !== id));
    if (id === activeId) setActiveId("home");
  }
  function moveTab(draggedId: string, targetId: string, insertAfter: boolean) {
    if (draggedId === targetId || draggedId === "home") return;
    setTabs((current) => {
      const dragged = current.find((tab) => tab.id === draggedId);
      if (!dragged) return current;
      const withoutDragged = current.filter((tab) => tab.id !== draggedId);
      const targetIndex = withoutDragged.findIndex(
        (tab) => tab.id === targetId,
      );
      const insertAt =
        targetId === "home" ? 1 : targetIndex + Number(insertAfter);
      if (insertAt < 0) return current;
      return [
        ...withoutDragged.slice(0, insertAt),
        dragged,
        ...withoutDragged.slice(insertAt),
      ];
    });
  }
  function openAnalysis() {
    const found = tabs.find((tab) => tab.id === "analysis");
    if (!found) setTabs((all) => [...all, { id: "analysis", title: "분석" }]);
    setActiveId("analysis");
  }
  async function removeProfile(profile: Profile) {
    if (profilesBusy) return;
    if (!window.confirm(`저장된 세션 “${profile.name}”을 삭제할까요?`)) return;
    setNotice(`${profile.name} 세션을 삭제하는 중입니다…`);
    if (!(await profileController.remove(profile.id))) {
      setNotice(
        profileController.getSnapshot().mutationError ??
          "세션 삭제를 저장하지 못했습니다.",
      );
      return;
    }
    setTabs((all) => all.filter((tab) => tab.profileId !== profile.id));
    setBrowserWorkspaces((all) => {
      const remaining = { ...all };
      delete remaining[profile.id];
      return remaining;
    });
    setSelectedId((current) => (current === profile.id ? "" : current));
    setActiveId((current) =>
      current === `server-${profile.id}` ||
      tabs.some((tab) => tab.id === current && tab.profileId === profile.id)
        ? "home"
        : current,
    );
    setNotice(`${profile.name} 세션을 삭제했습니다.`);
  }
  async function check(profile: Profile) {
    setNotice("SSH 인증을 확인하는 중입니다…");
    try {
      const result = await invoke<ConnectionCheck>("check_ssh_connection", {
        profile,
      });
      setNotice(
        result.connected
          ? `연결 확인 완료: ${result.message}`
          : `연결 실패: ${result.message}`,
      );
    } catch (error) {
      setNotice(errorMessage(error));
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (profilesBusy) return;
    setSaveError(null);
    if (!draft.name || !draft.host || !draft.username) {
      setSaveError("세션 이름, 호스트, 사용자 이름을 입력하세요.");
      return;
    }
    if (!(await profileController.save(draft))) {
      setSaveError(
        profileController.getSnapshot().mutationError ??
          "프로필 저장에 실패했습니다.",
      );
      return;
    }
    setDialog(false);
    openProfile(draft);
    setDraft(emptyProfile());
  }
  return (
    <main
      className="relative grid h-screen grid-rows-[52px_1fr] bg-[#111820]"
      style={{
        gridTemplateColumns: `${sidebarOpen ? `${sidebarWidth}px` : "0px"} 6px minmax(0, 1fr)`,
      }}
    >
      <header className="col-span-3 flex items-center gap-[18px] border-b border-[#293846] bg-[#18232e] px-4">
        <IconButton
          aria-label={
            sidebarOpen ? "세션 사이드바 접기" : "세션 사이드바 펼치기"
          }
          aria-expanded={sidebarOpen}
          title={sidebarOpen ? "세션 사이드바 접기" : "세션 사이드바 펼치기"}
          onClick={() => setSidebarOpen((open) => !open)}
        >
          {sidebarOpen ? (
            <PanelLeftClose size={18} />
          ) : (
            <PanelLeftOpen size={18} />
          )}
        </IconButton>
        <div className="flex items-center gap-2 font-[750] text-white [&>svg]:text-[#50d3a1] [&>small]:ml-1 [&>small]:text-[10px] [&>small]:tracking-[1px] [&>small]:text-[#718397]">
          <CircleDot size={20} />
          <span>TraceDeck</span>
          <small>SFTP FILE BROWSER</small>
        </div>
        <PrimaryButton
          disabled={profilesBusy}
          onClick={() => {
            setSaveError(null);
            setDraft(emptyProfile());
            setDialog(true);
          }}
        >
          <AppWindowPlus aria-hidden="true" size={16} /> 새 세션
        </PrimaryButton>
      </header>
      <aside
        className={
          sidebarOpen
            ? "col-start-1 row-start-2 flex min-h-0 flex-col overflow-hidden border-r border-[#293846] bg-[#151e28]"
            : "hidden"
        }
      >
        <header
          className="flex border-b border-[#293846] text-xs text-[#b8c8d4]"
          role="tablist"
          aria-label="사이드바"
        >
          {(["sessions", "files"] as const).map((tab) => (
            <button
              key={tab}
              id={`sidebar-tab-${tab}`}
              role="tab"
              aria-selected={sidebarTab === tab}
              aria-controls={`sidebar-panel-${tab}`}
              className={`flex-1 border-b-2 p-3 ${sidebarTab === tab ? "border-[#50d3a1] bg-[#20313d] text-white" : "border-transparent hover:bg-[#20313d]"}`}
              onClick={() => setSidebarTab(tab)}
            >
              {tab === "sessions" ? "세션" : "SSH Browser"}
            </button>
          ))}
        </header>
        <div
          id="sidebar-panel-files"
          role="tabpanel"
          aria-labelledby="sidebar-tab-files"
          className={
            sidebarTab === "files" ? "flex min-h-0 flex-1 flex-col" : "hidden"
          }
        >
          <div ref={setSshBrowserHost} className="flex min-h-0 flex-1 flex-col">
            {!tabs.some(
              (tab) => tab.id === activeId && tab.profileId !== undefined,
            ) && (
              <p className="p-3 text-xs text-[#71899b]">
                SSH 세션을 선택하세요.
              </p>
            )}
          </div>
        </div>
        <div
          id="sidebar-panel-sessions"
          role="tabpanel"
          aria-labelledby="sidebar-tab-sessions"
          className={
            sidebarTab === "sessions"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "hidden"
          }
        >
          <Sidebar
            profiles={profiles}
            selectedId={selectedId}
            tabs={tabs}
            onOpenProfile={openProfile}
            onRemoveProfile={(profile) => void removeProfile(profile)}
            profilesBusy={profilesBusy}
            onCloseSession={closeSession}
            onNewSession={() => {
              if (profilesBusy) return;
              setSaveError(null);
              setDraft(emptyProfile());
              setDialog(true);
            }}
            onHome={() => setActiveId("home")}
            onAnalysis={openAnalysis}
          />
        </div>
      </aside>
      <div
        role="separator"
        aria-label="사이드바 너비 조절"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={560}
        aria-valuenow={sidebarOpen ? sidebarWidth : 0}
        tabIndex={0}
        title="드래그하여 너비 조절 · 왼쪽 끝으로 드래그하면 접기 · 더블클릭하여 복원"
        className="col-start-2 row-start-2 z-10 touch-none cursor-col-resize bg-[#293846] outline-none hover:bg-[#50d3a1] focus-visible:bg-[#50d3a1]"
        onDoubleClick={() => {
          setSidebarWidth(280);
          setSidebarOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const width =
            (sidebarOpen ? sidebarWidth : 0) +
            (event.key === "ArrowLeft" ? -20 : 20);
          setSidebarOpen(width > 160 || event.key === "ArrowRight");
          setSidebarWidth(Math.max(180, Math.min(560, width)));
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          sidebarDrag.current = {
            startX: event.clientX,
            width: sidebarOpen ? sidebarWidth : 0,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const drag = sidebarDrag.current;
          if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId))
            return;
          const width = drag.width + event.clientX - drag.startX;
          setSidebarOpen(width > 80);
          if (width > 80)
            setSidebarWidth(
              Math.max(180, Math.min(560, window.innerWidth * 0.6, width)),
            );
        }}
        onPointerUp={(event) => {
          sidebarDrag.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onLostPointerCapture={() => {
          sidebarDrag.current = null;
        }}
      />
      <section className="col-start-3 row-start-2 flex min-h-0 min-w-0 flex-col">
        {(profileState.loading || profileState.loadError !== null) && (
          <div
            role={profileState.loadError !== null ? "alert" : "status"}
            className="flex items-center gap-3 border-b border-[#405565] bg-[#17222c] px-4 py-3 text-sm text-[#e6eef4]"
          >
            <span>
              {profileState.loadError ?? "저장된 세션을 불러오는 중…"}
            </span>
            {profileState.loadError !== null && (
              <PrimaryButton
                disabled={profileState.loading}
                onClick={() => void profileController.load()}
              >
                다시 시도
              </PrimaryButton>
            )}
          </div>
        )}
        <TabBar
          tabs={tabs}
          activeId={activeId}
          onActivate={setActiveId}
          onClose={closeSession}
          onMove={moveTab}
        />
        {activeId === "home" && <Home open={openProfile} profiles={profiles} />}
        {tabs
          .filter((tab) => tab.profileId !== undefined)
          .flatMap((tab) => {
            const profile = profiles.find((item) => item.id === tab.profileId);
            if (!profile) return [];
            return (
              <div
                className={
                  tab.id === activeId ? "flex min-h-0 flex-1" : "hidden"
                }
                key={tab.id}
              >
                <Browser
                  explorerHost={tab.id === activeId ? sshBrowserHost : null}
                  profile={profile}
                  active={tab.id === activeId}
                  onCheck={() => void check(profile)}
                  onCloseSession={() => closeSession(tab.id)}
                  notify={setNotice}
                  workspace={browserWorkspaces[profile.id]}
                  onWorkspaceChange={(workspace) =>
                    updateBrowserWorkspace(profile.id, workspace)
                  }
                />
              </div>
            );
          })}
        {tabs.some((tab) => tab.id === "analysis") && (
          <div
            className={
              activeId === "analysis" ? "flex min-h-0 min-w-0 flex-1" : "hidden"
            }
          >
            <Analysis profiles={profiles} notify={setNotice} />
          </div>
        )}
      </section>
      <div className="absolute right-[18px] top-[67px] z-[5] max-w-[470px] rounded-md border border-[#3b5164] bg-[#1d2a36] px-[13px] py-2.5 text-xs text-[#bdcdda] shadow-[0_8px_22px_#0007]">
        {notice}
      </div>
      {dialog && (
        <SessionDialog
          draft={draft}
          setDraft={setDraft}
          close={() => {
            if (profileController.getSnapshot().pending !== "save")
              setDialog(false);
          }}
          submit={(event) => void save(event)}
          saving={profileState.pending === "save"}
          error={saveError}
        />
      )}
    </main>
  );
}

function Home({
  profiles,
  open,
}: {
  profiles: Profile[];
  open: (profile: Profile) => void;
}) {
  return (
    <section className="overflow-auto p-[34px]">
      <div className="flex justify-between gap-[30px] rounded-[10px] border border-[#355365] bg-[linear-gradient(120deg,#1e3f46,#192c39_65%)] p-7">
        <div>
          <p className="mb-[6px] text-[10px] font-extrabold tracking-[1.2px] text-[#59d6a5]">
            REMOTE FILE WORKSPACE
          </p>
          <h1 className="mb-2.5 max-w-[570px] text-[25px] leading-[1.35] text-[#f4fbff]">
            원격 서버 파일을 GUI로 관리하세요.
          </h1>
          <span className="text-[13px] text-[#a8bbc9]">
            서버를 선택한 뒤 SFTP 폴더 브라우저를 엽니다.
          </span>
        </div>
      </div>
      <Panel as="div" className="mt-[18px] quick-list">
        <header>
          <h2>빠른 연결</h2>
        </header>
        {profiles.map((profile) => (
          <button
            className="flex w-full items-center gap-2.5 border-0 border-b border-[#293947] bg-transparent px-0.5 py-[11px] text-left last:border-0 [&>svg]:text-[#75a4c5] [&>span]:grid [&>span]:gap-[3px] [&_strong]:text-xs [&_small]:text-[11px] [&_small]:text-[#8196a8]"
            key={profile.id}
            onClick={() => open(profile)}
          >
            <FolderOpen size={18} />
            <span>
              <strong>{profile.name}</strong>
              <small>
                {profile.username}@{profile.host}:{profile.port}
              </small>
            </span>
          </button>
        ))}
      </Panel>
    </section>
  );
}

function Analysis({
  profiles,
  notify,
}: {
  profiles: Profile[];
  notify: (text: string) => void;
}) {
  const [profileId, setProfileId] = useState("");
  const [path, setPath] = useState(".");
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [records, setRecords] = useState<TracingRecord[]>([]);
  const [selectedLevels, setSelectedLevels] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);
  const [query, setQuery] = useState("");
  const [minute, setMinute] = useState("");
  const [messageFilter, setMessageFilter] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [contextRecord, setContextRecord] = useState<TracingRecord | null>(
    null,
  );
  const profile = profiles.find((item) => item.id === profileId);
  const logFiles = entries.filter(
    (entry) => !entry.isDir && isLogFileName(entry.name),
  );
  const levelCounts = records.reduce<Record<string, number>>(
    (counts, record) => {
      counts[record.level] = (counts[record.level] ?? 0) + 1;
      return counts;
    },
    {},
  );
  const visibleRecords = records.filter(
    (record) =>
      (!selectedLevels.length || selectedLevels.includes(record.level)) &&
      (!query ||
        `${record.target} ${record.message}`
          .toLowerCase()
          .includes(query.toLowerCase())) &&
      (!minute || record.timestamp.startsWith(minute)) &&
      (!messageFilter || record.message === messageFilter) &&
      (!from || Date.parse(record.timestamp) >= Date.parse(from)) &&
      (!until || Date.parse(record.timestamp) <= Date.parse(until)),
  );
  const timeline = new Map<string, number>();
  const errors = new Map<string, { count: number; last: string }>();
  for (const record of records) {
    const time = record.timestamp.slice(0, 16);
    timeline.set(time, (timeline.get(time) ?? 0) + 1);
    if (record.level === "ERROR" || record.level === "WARN") {
      const previous = errors.get(record.message);
      errors.set(record.message, {
        count: (previous?.count ?? 0) + 1,
        last: record.timestamp,
      });
    }
  }
  const targetCounts = visibleRecords.reduce<Record<string, number>>(
    (counts, record) => {
      counts[record.target] = (counts[record.target] ?? 0) + 1;
      return counts;
    },
    {},
  );
  const sources = Object.entries(targetCounts).sort(([, a], [, b]) => b - a);

  async function loadFiles() {
    if (!profile) return;
    setScanning(true);
    try {
      const result = await invoke<RemoteEntry[]>("list_remote_directory", {
        profile,
        path,
      });
      setEntries(result);
      setSelected((current) =>
        current.filter((item) => result.some((entry) => entry.path === item)),
      );
      notify(
        `${result.filter((entry) => !entry.isDir && isLogFileName(entry.name)).length}개의 로그 파일을 찾았습니다.`,
      );
    } catch (error) {
      notify(`로그 목록을 읽지 못했습니다: ${errorMessage(error)}`);
    } finally {
      setScanning(false);
    }
  }

  async function analyze() {
    if (!profile || selected.length === 0) return;
    setScanning(true);
    try {
      const files = await invoke<LogSource[]>("read_remote_log_files", {
        profile,
        paths: selected,
      });
      const parsed = files.flatMap((file) => parseTracing(file.content));
      setRecords(parsed);
      setSelectedLevels([]);
      notify(
        `${files.length}개 파일에서 tracing 로그 ${parsed.length}건을 분석했습니다.`,
      );
    } catch (error) {
      notify(`로그 분석에 실패했습니다: ${errorMessage(error)}`);
    } finally {
      setScanning(false);
    }
  }

  return (
    <section className="min-h-0 min-w-0 flex-1 overflow-auto px-[30px] py-[26px]">
      <header className="rounded-[9px] border border-[#355365] bg-[linear-gradient(120deg,#1e3f46,#192c39_65%)] px-6 py-[22px] [&_h1]:mb-2 [&_h1]:text-[23px] [&_h1]:text-white [&_p]:mb-[6px] [&_p]:text-[10px] [&_p]:font-extrabold [&_p]:tracking-[1.2px] [&_p]:text-[#59d6a5] [&_span]:text-xs [&_span]:text-[#a8bbc9]">
        <div>
          <p>TRACEDECK LOG ANALYSIS</p>
          <h1>원격 로그 분석</h1>
          <span>
            세션과 .log 파일을 선택하면 tracing의 레벨과 코드 모듈을 집계합니다.
          </span>
        </div>
      </header>
      <section className="my-4 flex items-end gap-2.5 rounded-lg border border-[#2d3d4c] bg-[#17212b] p-[14px] [&_input]:w-full [&_input]:rounded-[5px] [&_input]:border [&_input]:border-[#3c5062] [&_input]:bg-[#101820] [&_input]:p-2 [&_input]:text-[#e6eef4] [&_label]:grid [&_label]:min-w-[230px] [&_label]:gap-1.5 [&_label]:text-[11px] [&_label]:text-[#9eb1c1] [&_select]:w-full [&_select]:rounded-[5px] [&_select]:border [&_select]:border-[#3c5062] [&_select]:bg-[#101820] [&_select]:p-2 [&_select]:text-[#e6eef4]">
        <label>
          세션
          <select
            value={profileId}
            onChange={(event) => {
              setProfileId(event.target.value);
              setEntries([]);
              setSelected([]);
              setRecords([]);
            }}
          >
            <option value="">세션 선택</option>
            {profiles.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} — {item.username}@{item.host}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1">
          로그 폴더
          <input
            value={path}
            onChange={(event) => setPath(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && void loadFiles()}
            placeholder="예: /var/log/service"
          />
        </label>
        <PrimaryButton
          disabled={!profile || scanning}
          onClick={() => void loadFiles()}
        >
          파일 찾기
        </PrimaryButton>
      </section>
      <div className="grid min-w-0 grid-cols-1 items-start gap-4 min-[1400px]:grid-cols-[minmax(0,0.65fr)_minmax(0,1.35fr)]">
        <Panel className="min-w-0 self-start [&>header]:items-center">
          <header>
            <h2>분석 대상 로그</h2>
            <span>{selected.length}개 선택</span>
          </header>
          {logFiles.length === 0 ? (
            <p className="text-xs leading-[1.55] text-[#7e96a8]">
              세션과 로그 폴더를 선택한 뒤 “파일 찾기”를 누르세요. 해당 폴더
              안의 .log 및 회전 로그 파일을 체크해 여러 개 선택할 수 있습니다.
            </p>
          ) : (
            <div className="max-h-[50vh] overflow-y-auto overflow-x-hidden">
              {logFiles.map((file) => (
                <label
                  className="flex cursor-pointer gap-[9px] border-b border-[#293947] px-[3px] py-2.5 [&>input]:accent-[#50d3a1] [&>span]:grid [&>span]:min-w-0 [&>span]:flex-1 [&>span]:gap-[3px] [&_b]:overflow-hidden [&_b]:whitespace-nowrap [&_b]:text-xs [&_b]:text-ellipsis [&_small]:overflow-hidden [&_small]:whitespace-nowrap [&_small]:text-ellipsis [&_small]:font-mono [&_small]:text-[10px] [&_small]:text-[#7c94a6]"
                  key={file.path}
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(file.path)}
                    onChange={(event) =>
                      setSelected((items) =>
                        event.target.checked
                          ? [...items, file.path]
                          : items.filter((item) => item !== file.path),
                      )
                    }
                  />
                  <span>
                    <b>{file.name}</b>
                    <small>{file.details}</small>
                  </span>
                </label>
              ))}
            </div>
          )}
          <PrimaryButton
            className="mt-[14px]"
            disabled={!profile || selected.length === 0 || scanning}
            onClick={() => void analyze()}
          >
            {scanning ? "분석 중…" : "선택 파일 분석"}
          </PrimaryButton>
          <small className="mt-[9px] block text-[10px] text-[#72899b]">
            각 파일의 최신 5,000줄만 읽습니다.
          </small>
        </Panel>
        <section className="analysis-results flex min-w-0 flex-col">
          <Panel className="order-first mb-4">
            <header>
              <h2>검색·기간</h2>
            </header>
            <div className="flex flex-wrap gap-2 text-xs">
              <input
                aria-label="분석 로그 검색"
                className="bg-[#101820] p-2"
                placeholder="메시지·코드 위치 검색"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <label>
                시작{" "}
                <input
                  type="datetime-local"
                  className="analysis-date-input"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                />
              </label>
              <label>
                종료{" "}
                <input
                  type="datetime-local"
                  className="analysis-date-input"
                  value={until}
                  onChange={(event) => setUntil(event.target.value)}
                />
              </label>
              <button
                onClick={() => {
                  setQuery("");
                  setMinute("");
                  setMessageFilter("");
                  setFrom("");
                  setUntil("");
                  setSelectedLevels([]);
                }}
              >
                필터 초기화
              </button>
            </div>
            <p className="mt-2 text-xs">
              기록 범위: {records[0]?.timestamp ?? "—"} ~{" "}
              {records.at(-1)?.timestamp ?? "—"}
            </p>
          </Panel>
          <Panel className="mb-4">
            <header>
              <h2>시간대별 발생량</h2>
              <span>분 단위 · 클릭하여 필터</span>
            </header>
            <div className="max-h-60 overflow-auto">
              {Array.from(timeline)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([time, count]) => (
                  <button
                    key={time}
                    className={`mb-1 flex w-full justify-between p-2 text-xs ${minute === time ? "bg-[#225b49]" : "bg-[#17212b]"}`}
                    onClick={() => setMinute(minute === time ? "" : time)}
                  >
                    <time>{time}</time>
                    <span>{count}건</span>
                  </button>
                ))}
            </div>
          </Panel>
          <Panel className="mb-4">
            <header>
              <h2>반복 오류·경고</h2>
            </header>
            <div className="max-h-60 overflow-auto">
              {Array.from(errors)
                .sort((a, b) => b[1].count - a[1].count)
                .slice(0, 100)
                .map(([message, group]) => (
                  <button
                    key={message}
                    className="mb-1 block w-full break-all p-2 text-left text-xs hover:bg-[#225b49]"
                    onClick={() =>
                      setMessageFilter(messageFilter === message ? "" : message)
                    }
                  >
                    {group.count}건 · 마지막 {group.last}
                    <br />
                    {message}
                  </button>
                ))}
            </div>
          </Panel>
          {contextRecord && (
            <Panel className="mb-4">
              <header>
                <h2>선택 로그 전후 문맥</h2>
                <button onClick={() => setContextRecord(null)}>닫기</button>
              </header>
              <div className="max-h-80 overflow-auto font-mono text-xs">
                {records
                  .slice(
                    Math.max(0, records.indexOf(contextRecord) - 5),
                    records.indexOf(contextRecord) + 6,
                  )
                  .map((record, index) => (
                    <div
                      key={`${record.timestamp}-${index}`}
                      className={`flex items-start gap-2 border-b border-[#293947] px-2 py-2 ${record === contextRecord ? "bg-[#263b4b] ring-1 ring-inset ring-[#50d3a1]" : ""}`}
                    >
                      <time className="shrink-0 text-[#7894aa]">
                        {record.timestamp}
                      </time>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-bold ${record.level === "ERROR" ? "bg-[#48272c] text-[#ff938c]" : record.level === "WARN" ? "bg-[#44391f] text-[#ffd47a]" : record.level === "INFO" ? "bg-[#153d32] text-[#78dba9]" : "bg-[#253344] text-[#9ac7ff]"}`}
                      >
                        {record.level}
                      </span>
                      <span className="min-w-0 whitespace-pre-wrap break-all text-[#d0e0ec]">
                        <span className="text-[#89a1b2]">
                          {record.target}:{" "}
                        </span>
                        {record.message}
                      </span>
                    </div>
                  ))}
              </div>
            </Panel>
          )}
          <div className="-order-2 mb-4 flex flex-wrap gap-2.5">
            <article className="min-w-[110px] rounded-lg border border-[#2d3d4c] bg-[#17212b] p-[13px] [&>span]:block [&>span]:text-[10px] [&>span]:font-bold [&>span]:text-[#90a4b5] [&>strong]:mt-[5px] [&>strong]:block [&>strong]:text-[21px] [&>strong]:text-[#e7f4fb]">
              <span>{selectedLevels.length ? "표시 로그" : "분석된 로그"}</span>
              <strong>{visibleRecords.length.toLocaleString()}</strong>
            </article>
            {Object.entries(levelCounts).map(([level, count]) => (
              <button
                className={`min-w-[110px] rounded-lg border p-[13px] text-left transition-colors hover:bg-[#21303c] [&>span]:block [&>span]:text-[10px] [&>span]:font-bold [&>span]:text-[#90a4b5] [&>strong]:mt-[5px] [&>strong]:block [&>strong]:text-[21px] ${level === "ERROR" ? "border-[#6a343b] [&>strong]:text-[#fa9893]" : level === "WARN" ? "border-[#705621] [&>strong]:text-[#e7b65e]" : "border-[#2b6251] [&>strong]:text-[#6fd1aa]"} ${selectedLevels.includes(level) ? "bg-[#1a3b35] shadow-[inset_0_0_0_1px_#58d6a540]" : "bg-[#17212b]"}`}
                key={level}
                aria-pressed={selectedLevels.includes(level)}
                onClick={() =>
                  setSelectedLevels((levels) =>
                    levels.includes(level)
                      ? levels.filter((item) => item !== level)
                      : [...levels, level],
                  )
                }
              >
                <span>{level}</span>
                <strong>{count.toLocaleString()}</strong>
              </button>
            ))}
          </div>
          {selectedLevels.length > 0 && (
            <div className="-order-1 -mt-[7px] mb-4 flex items-center justify-between text-[11px] text-[#90bfae]">
              <span>{selectedLevels.join(", ")} 로그만 표시 중</span>
              <button
                className="text-[11px] text-[#78dba9] underline"
                onClick={() => setSelectedLevels([])}
              >
                필터 해제
              </button>
            </div>
          )}
          <Panel className="mb-4 [&>header]:items-center">
            <header>
              <h2>코드 위치별 로그</h2>
              <span>target / module path</span>
            </header>
            {sources.length === 0 ? (
              <p className="text-xs leading-[1.55] text-[#7e96a8]">
                분석 결과가 여기에 표시됩니다.
              </p>
            ) : (
              <div>
                {sources.map(([target, count]) => (
                  <div
                    className="flex justify-between gap-3 border-b border-[#293947] py-2.5 last:border-0"
                    key={target}
                  >
                    <code>{target}</code>
                    <b>{count.toLocaleString()}건</b>
                  </div>
                ))}
              </div>
            )}
          </Panel>
          {visibleRecords.length > 0 && (
            <Panel className="mb-4 [&>header]:items-center">
              <header>
                <h2>검색 결과 {visibleRecords.length}건 · 최신 200건 표시</h2>
              </header>
              {visibleRecords
                .slice(-200)
                .reverse()
                .map((record, index) => (
                  <div
                    className="grid grid-cols-[170px_52px_minmax(170px,0.7fr)_1.3fr] items-center gap-[9px] border-b border-[#293947] py-2 font-mono text-[10px] [&>code]:overflow-hidden [&>code]:whitespace-nowrap [&>code]:text-ellipsis [&>code]:text-[#a9c9dd] [&>span]:overflow-hidden [&>span]:whitespace-nowrap [&>span]:text-ellipsis [&>span]:text-[#c5d4df] [&>time]:text-[#7894aa]"
                    key={`${record.timestamp}-${index}`}
                    onClick={() => setContextRecord(record)}
                    title="클릭하여 앞뒤 로그 확인"
                  >
                    <time>{record.timestamp}</time>
                    <em
                      className={`w-max rounded-[3px] px-1 py-0.5 not-italic font-bold ${record.level === "ERROR" ? "bg-[#4c2529] text-[#fa9893]" : record.level === "WARN" ? "bg-[#493716] text-[#e7b65e]" : "bg-[#153d32] text-[#6fd1aa]"}`}
                    >
                      {record.level}
                    </em>
                    <code>{record.target}</code>
                    <span>{record.message}</span>
                  </div>
                ))}
            </Panel>
          )}
        </section>
      </div>
    </section>
  );
}

function SessionDialog({
  draft,
  setDraft,
  close,
  submit,
  saving,
  error,
}: {
  draft: Profile;
  setDraft: (profile: Profile) => void;
  close: () => void;
  submit: (event: FormEvent) => void;
  saving: boolean;
  error: string | null;
}) {
  const update = (field: keyof Profile, value: string | number) =>
    setDraft({ ...draft, [field]: value });
  async function chooseKey() {
    const file = await open({
      multiple: false,
      directory: false,
      filters: [
        {
          name: "OpenSSH private key",
          extensions: ["pem", "key", "rsa", "ed25519"],
        },
      ],
    });
    if (typeof file === "string")
      setDraft({ ...draft, privateKeyPath: file, authKind: "privateKey" });
  }
  return (
    <div className="absolute inset-0 z-10 grid place-items-center bg-[#070b0fc9]">
      <form
        className="w-[490px] rounded-[9px] border border-[#405565] bg-[#17222c] p-5 shadow-[0_20px_70px_#000] [&_label]:mt-[14px] [&_label]:grid [&_label]:gap-1.5 [&_label]:text-[11px] [&_label]:text-[#9eb1c1] [&_input]:w-full [&_input]:rounded-[5px] [&_input]:border [&_input]:border-[#3c5062] [&_input]:bg-[#101820] [&_input]:p-[9px] [&_input]:text-xs [&_input]:text-[#e6eef4] [&_input:focus]:border-[#55cda0]"
        onSubmit={submit}
        aria-busy={saving}
      >
        <header className="mb-4 flex items-start justify-between [&_h2]:m-0 [&_h2]:text-lg [&_h2]:text-[#eff7fc]">
          <div>
            <p className="mb-[6px] text-[10px] font-extrabold tracking-[1.2px] text-[#59d6a5]">
              NEW SFTP SESSION
            </p>
            <h2>원격 서버 추가</h2>
          </div>
          <IconButton
            disabled={saving}
            className="text-[#91a5b6] hover:bg-transparent"
            onClick={close}
          >
            <X size={18} />
          </IconButton>
        </header>
        <fieldset disabled={saving} className="contents">
          <label>
            세션 이름
            <input
              autoFocus
              value={draft.name}
              onChange={(e) => update("name", e.target.value)}
            />
          </label>
          <div className="grid grid-cols-[1fr_110px] gap-3 [&_label]:mt-[14px] [&_label]:grid [&_label]:gap-1.5 [&_label]:text-[11px] [&_label]:text-[#9eb1c1]">
            <label>
              호스트
              <input
                value={draft.host}
                onChange={(e) => update("host", e.target.value)}
              />
            </label>
            <label>
              포트
              <input
                type="number"
                value={draft.port}
                onChange={(e) => update("port", Number(e.target.value))}
              />
            </label>
          </div>
          <label>
            사용자 이름
            <input
              value={draft.username}
              onChange={(e) => update("username", e.target.value)}
            />
          </label>
          <div className="mt-4 flex min-w-0 items-center gap-2 rounded-md border border-[#3c5062] bg-[#101820] p-2">
            <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap px-1 text-xs text-[#9eb1c1]">
              {draft.privateKeyPath ?? "선택한 개인키가 없습니다."}
            </span>
            <button
              className="flex flex-none items-center gap-1.5 rounded border border-[#3c695f] bg-[#17352e] px-2.5 py-1.5 text-[11px] font-bold text-[#78dfb5] hover:bg-[#21483e]"
              type="button"
              onClick={() => void chooseKey()}
            >
              <KeyRound size={14} /> 키 파일 선택
            </button>
          </div>
          <footer className="mt-5 flex justify-end gap-2">
            <button
              className="border-0 bg-transparent px-[11px] py-2 text-[#9aafbf]"
              type="button"
              onClick={close}
            >
              취소
            </button>
            <PrimaryButton type="submit">
              {saving ? "저장 중…" : "저장하고 열기"}
            </PrimaryButton>
          </footer>
        </fieldset>
        {error !== null && (
          <p role="alert" className="mt-3 text-sm text-[#ff9b94]">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
const root = document.getElementById("root");
if (!root) throw new Error("#root를 찾지 못했습니다.");
const logPopupLabel = new URLSearchParams(window.location.search).get(
  "logPopup",
);
createRoot(root).render(
  logPopupLabel !== null ? <LogPopup label={logPopupLabel} /> : <App />,
);
