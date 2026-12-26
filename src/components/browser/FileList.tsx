import {
  File,
  FileArchive,
  FileCode2,
  FileJson,
  FileKey,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  FolderUp,
  HardDrive,
  Pencil,
  Trash2,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import type { RemoteEntry } from "./types";

function FileTypeIcon({ name }: { name: string }) {
  const normalized = name.toLowerCase();
  const extension = normalized.split(".").pop() ?? "";
  const iconProps = { "aria-hidden": true, size: 16 };

  if (
    normalized.endsWith(".log") ||
    /\.log\.\d+$/.test(normalized) ||
    ["txt", "md", "out", "err"].includes(extension)
  )
    return <FileText {...iconProps} className="text-[#78b8ff]" />;
  if (["json", "jsonc", "json5"].includes(extension))
    return <FileJson {...iconProps} className="text-[#e9c46a]" />;
  if (
    [
      "rs",
      "ts",
      "tsx",
      "js",
      "jsx",
      "mjs",
      "cjs",
      "css",
      "html",
      "htm",
      "yml",
      "yaml",
      "toml",
      "xml",
      "sh",
    ].includes(extension)
  )
    return <FileCode2 {...iconProps} className="text-[#d2a8ff]" />;
  if (["zip", "tar", "gz", "bz2", "xz", "7z", "rar"].includes(extension))
    return <FileArchive {...iconProps} className="text-[#e7bc66]" />;
  if (["key", "pem", "pub", "ppk", "p12", "pfx"].includes(extension))
    return <FileKey {...iconProps} className="text-[#72d4de]" />;
  return <File {...iconProps} />;
}

export function FileList({
  entries,
  loaded,
  loading,
  onOpenDirectory,
  onOpenParent,
  canOpenParent,
  onOpenFile,
  onDeleteEntry,
  onRenameEntry,
  onCreateFile,
  onCreateDirectory,
  onOpenFiles,
  onDeleteEntries,
  compact = false,
}: {
  entries: RemoteEntry[];
  loaded: boolean;
  loading: boolean;
  onOpenDirectory: (path: string) => void;
  onOpenParent: () => void;
  canOpenParent: boolean;
  onOpenFile: (entry: RemoteEntry) => void;
  onDeleteEntry: (entry: RemoteEntry) => void;
  onRenameEntry: (entry: RemoteEntry) => void;
  onCreateFile: () => void;
  onCreateDirectory: () => void;
  onOpenFiles: (entries: RemoteEntry[]) => void;
  onDeleteEntries: (entries: RemoteEntry[]) => void;
  compact?: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef(0);
  const listRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedEntries = entries.filter((entry) =>
    selected.includes(entry.path),
  );
  const [contextMenu, setContextMenu] = useState<{
    entry?: RemoteEntry;
    x: number;
    y: number;
  } | null>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu || !contextMenu) return;
    const position = () => {
      const bounds = menu.getBoundingClientRect();
      const margin = 8;
      menu.style.left = `${Math.max(margin, Math.min(contextMenu.x, window.innerWidth - bounds.width - margin))}px`;
      menu.style.top = `${Math.max(margin, Math.min(contextMenu.y, window.innerHeight - bounds.height - margin))}px`;
    };
    position();
    window.addEventListener("resize", position);
    return () => window.removeEventListener("resize", position);
  }, [contextMenu]);

  return (
    <div
      className={
        compact
          ? "ssh-file-browser flex min-h-0 flex-1 flex-col"
          : "grid min-h-0 flex-1 grid-cols-[220px_1fr]"
      }
      onClick={() => setContextMenu(null)}
    >
      <aside
        className={
          compact ? "hidden" : "border-r border-[#293846] bg-[#151e28] p-[13px]"
        }
      >
        <header className="mb-2.5 flex items-center gap-[7px] text-xs text-[#a9bdcc]">
          <FolderTree size={16} /> 위치
        </header>
        <button
          className="flex w-full gap-[7px] rounded bg-transparent p-2 text-left text-xs text-[#b8c8d4] hover:bg-[#243341]"
          onClick={() => onOpenDirectory(".")}
        >
          <Folder size={16} /> 홈
        </button>
        <button
          className="flex w-full gap-[7px] rounded bg-transparent p-2 text-left text-xs text-[#b8c8d4] hover:bg-[#243341]"
          onClick={() => onOpenDirectory("/")}
        >
          <HardDrive size={16} /> /
        </button>
        <p className="mx-[6px] my-[18px] text-[10px] leading-normal text-[#72899b]">
          목록은 변경된 경우에만 갱신됩니다.
        </p>
      </aside>
      <section
        ref={listRef}
        className="min-w-0 overflow-auto bg-[#111920]"
        onPointerDown={(event) => {
          if (
            event.button !== 0 ||
            (event.target as HTMLElement).closest("button")
          )
            return;
          const startY = event.clientY;
          const base = event.ctrlKey ? selected : [];
          const move = (next: PointerEvent) => {
            const paths = Array.from(
              listRef.current?.querySelectorAll<HTMLElement>("[data-path]") ??
                [],
            )
              .filter((row) => {
                const bounds = row.getBoundingClientRect();
                return (
                  bounds.bottom >= Math.min(startY, next.clientY) &&
                  bounds.top <= Math.max(startY, next.clientY)
                );
              })
              .map((row) => row.dataset.path ?? "");
            setSelected([...new Set([...base, ...paths])]);
          };
          const stop = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
          };
          window.addEventListener("pointermove", move);
          window.addEventListener("pointerup", stop, { once: true });
        }}
        onContextMenu={(event) => {
          if ((event.target as HTMLElement).closest("[data-entry]")) return;
          event.preventDefault();
          setContextMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        <header className="border-b border-[#293846] px-[15px] py-2.5 text-[10px] tracking-[.7px] text-[#71879a]">
          <div className="mb-2 flex items-center gap-3">
            <span>
              {selectedEntries.length}개 선택 · Ctrl/Shift 클릭 또는 빈 공간에서
              드래그
            </span>
            <button
              disabled={!selectedEntries.length}
              onClick={() => onOpenFiles(selectedEntries)}
            >
              선택 파일 열기
            </button>
            <button
              disabled={!selectedEntries.length}
              onClick={() => onDeleteEntries(selectedEntries)}
            >
              선택 삭제
            </button>
          </div>
          <div className="grid grid-cols-[minmax(240px,1fr)_minmax(280px,1.4fr)] gap-[15px]">
            <span>이름</span>
            <span>권한 · 소유자 · 크기</span>
          </div>
        </header>
        {loaded && (
          <button
            className="grid w-full grid-cols-[minmax(240px,1fr)_minmax(280px,1.4fr)] gap-[15px] border-0 border-b border-[#1e2b36] bg-transparent px-[15px] py-[9px] text-left text-[#cbd8e2] hover:bg-[#1b2a35] disabled:cursor-not-allowed disabled:opacity-45 [&>span]:flex [&>span]:items-center [&>span]:gap-2 [&_b]:text-xs [&_b]:font-[550]"
            disabled={loading || !canOpenParent}
            onClick={onOpenParent}
            title="상위 폴더"
          >
            <span>
              <FolderUp className="text-[#e7bc66]" size={16} />
              <b>..</b>
            </span>
            <small className="font-mono text-[10px] text-[#7c94a6]">
              상위 폴더
            </small>
          </button>
        )}
        {loaded && !loading && entries.length === 0 && (
          <div className="grid min-h-[250px] place-content-center justify-items-center gap-[9px] p-[25px] text-center text-xs text-[#7e96a8] [&>strong]:text-[13px] [&>strong]:text-[#b9cad6] [&>svg]:text-[#5f8099]">
            <FolderOpen size={32} />
            <strong>폴더가 비어 있거나 읽을 수 없습니다.</strong>
          </div>
        )}
        {entries.map((entry, index) => (
          <button
            className="grid w-full grid-cols-[minmax(240px,1fr)_minmax(280px,1.4fr)] gap-[15px] border-0 border-b border-[#1e2b36] bg-transparent px-[15px] py-[9px] text-left text-[#cbd8e2] hover:bg-[#1b2a35] [&>span]:flex [&>span]:items-center [&>span]:gap-2 [&_b]:text-xs [&_b]:font-[550] [&_small]:overflow-hidden [&_small]:text-ellipsis [&_small]:whitespace-nowrap [&_small]:font-mono [&_small]:text-[10px] [&_small]:text-[#7c94a6]"
            key={entry.path}
            data-entry
            data-path={entry.path}
            style={{
              backgroundColor: selected.includes(entry.path)
                ? "#234b50"
                : undefined,
            }}
            onClick={(event) => {
              if (event.shiftKey) {
                setSelected(
                  entries
                    .slice(
                      Math.min(anchor.current, index),
                      Math.max(anchor.current, index) + 1,
                    )
                    .map((item) => item.path),
                );
              } else if (event.ctrlKey || event.metaKey) {
                setSelected((current) =>
                  current.includes(entry.path)
                    ? current.filter((path) => path !== entry.path)
                    : [...current, entry.path],
                );
                anchor.current = index;
              } else {
                setSelected([entry.path]);
                anchor.current = index;
              }
            }}
            onDoubleClick={() =>
              entry.isDir ? onOpenDirectory(entry.path) : onOpenFile(entry)
            }
            onContextMenu={(event) => {
              event.preventDefault();
              if (!selected.includes(entry.path)) setSelected([entry.path]);
              setContextMenu({
                entry,
                x: event.clientX,
                y: event.clientY,
              });
            }}
            title={entry.details}
          >
            <span>
              {entry.isDir ? (
                <Folder className="text-[#e7bc66]" size={16} />
              ) : (
                <FileTypeIcon name={entry.name} />
              )}
              <b>{entry.name}</b>
            </span>
            <small>{entry.details}</small>
          </button>
        ))}
      </section>
      {contextMenu && (
        <div
          ref={menuRef}
          className="fixed z-20 max-h-[calc(100vh-16px)] min-w-[132px] overflow-y-auto rounded-md border border-[#405565] bg-[#1a2631] p-1 shadow-[0_10px_25px_#0008]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          {contextMenu.entry ? (
            <>
              <button
                className="w-full px-2.5 py-2 text-left text-xs"
                onClick={() => {
                  onOpenFiles(selectedEntries);
                  setContextMenu(null);
                }}
              >
                선택 파일 열기
              </button>
              <button
                className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs text-[#d6e4ed] hover:bg-[#294052]"
                onClick={() => {
                  onRenameEntry(contextMenu.entry!);
                  setContextMenu(null);
                }}
              >
                <Pencil aria-hidden="true" size={14} />
                이름 변경
              </button>
              <button
                className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs text-[#ffaaa5] hover:bg-[#41272a]"
                onClick={() => {
                  if (selectedEntries.length > 1)
                    onDeleteEntries(selectedEntries);
                  else onDeleteEntry(contextMenu.entry!);
                  setContextMenu(null);
                }}
              >
                <Trash2 aria-hidden="true" size={14} />
                삭제
              </button>
            </>
          ) : (
            <>
              <button
                className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs text-[#d6e4ed] hover:bg-[#294052]"
                onClick={() => {
                  onCreateFile();
                  setContextMenu(null);
                }}
              >
                <FilePlus aria-hidden="true" size={14} />새 파일
              </button>
              <button
                className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-xs text-[#d6e4ed] hover:bg-[#294052]"
                onClick={() => {
                  onCreateDirectory();
                  setContextMenu(null);
                }}
              >
                <FolderPlus aria-hidden="true" size={14} />새 폴더
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
