import type { CSSProperties } from "react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from "react";
import { Columns2, File, PanelTopOpen, Search, X } from "lucide-react";

import { IconButton } from "../ui/IconButton";
import type { LogTab } from "./useTailStream";

const ansiPalette: Record<number, string> = {
  30: "#4c5967",
  31: "#ff7b72",
  32: "#78dba9",
  33: "#e9c46a",
  34: "#78b8ff",
  35: "#d2a8ff",
  36: "#72d4de",
  37: "#d9e3ec",
  90: "#718096",
  91: "#ff938c",
  92: "#8be9b0",
  93: "#ffd47a",
  94: "#9ac7ff",
  95: "#e0b4ff",
  96: "#8de8ed",
  97: "#ffffff",
};

export type LogLevelFilter = "all" | "info" | "warn" | "error";

function withoutAnsi(value: string) {
  // eslint-disable-next-line no-control-regex -- ANSI SGR sequences from terminal output.
  return value.replace(/\u001b\[[0-9;]*m/g, "");
}

export function filterLogContent(
  content: string,
  query: string,
  level: LogLevelFilter,
) {
  const normalizedQuery = query.trim().toLowerCase();
  const levelPattern =
    level === "info"
      ? /\bINFO\b/i
      : level === "warn"
        ? /\bWARN(?:ING)?\b/i
        : level === "error"
          ? /\bERROR\b/i
          : null;
  return content
    .split("\n")
    .filter((line) => {
      const plainLine = withoutAnsi(line);
      return (
        (levelPattern === null || levelPattern.test(plainLine)) &&
        (normalizedQuery.length === 0 ||
          plainLine.toLowerCase().includes(normalizedQuery))
      );
    })
    .join("\n");
}

export function LogFilterBar({
  query,
  level,
  onQueryChange,
  onLevelChange,
  inputRef,
}: {
  query: string;
  level: LogLevelFilter;
  onQueryChange: (query: string) => void;
  onLevelChange: (level: LogLevelFilter) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const levels: { id: LogLevelFilter; label: string }[] = [
    { id: "all", label: "전체" },
    { id: "info", label: "INFO" },
    { id: "warn", label: "WARN" },
    { id: "error", label: "ERROR" },
  ];

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded border border-[#344b5c] bg-[#101820] px-2 py-1 text-[#89a1b2]">
        <Search aria-hidden="true" size={13} />
        <input
          aria-label="로그 검색"
          className="min-w-0 flex-1 border-0 bg-transparent font-sans text-[11px] text-[#dce7f1] outline-none placeholder:text-[#667f91]"
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="로그 검색"
          ref={inputRef}
          value={query}
        />
        {query.length > 0 && (
          <button
            aria-label="로그 검색 지우기"
            className="rounded p-0.5 hover:bg-[#293d4d]"
            onClick={() => onQueryChange("")}
            type="button"
          >
            <X size={12} />
          </button>
        )}
      </label>
      <div className="flex shrink-0 rounded border border-[#344b5c] p-0.5">
        {levels.map((item) => (
          <button
            className={`rounded px-1.5 py-1 text-[10px] font-semibold transition-colors ${
              level === item.id
                ? "bg-[#225b49] text-[#c5f7df]"
                : "text-[#90a7b8] hover:bg-[#293d4d] hover:text-[#dce7f1]"
            }`}
            key={item.id}
            onClick={() => onLevelChange(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function AnsiLogContent({ content }: { content: string }) {
  const host = useRef<HTMLSpanElement>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 600 });
  const lines = useMemo(() => content.split("\n"), [content]);
  const lineHeight = 20;
  useLayoutEffect(() => {
    const parent = host.current?.parentElement;
    if (!parent) return;
    parent.style.whiteSpace = "pre";
    const update = () =>
      setViewport({ top: parent.scrollTop, height: parent.clientHeight });
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    parent.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      parent.removeEventListener("scroll", update);
    };
  }, []);
  const start = Math.max(0, Math.floor(viewport.top / lineHeight) - 10);
  const end = Math.min(
    lines.length,
    start + Math.ceil(viewport.height / lineHeight) + 20,
  );
  return (
    <span
      ref={host}
      style={{
        display: "block",
        height: lines.length * lineHeight,
        position: "relative",
      }}
    >
      <span
        style={{
          display: "block",
          position: "absolute",
          top: start * lineHeight,
          minWidth: "100%",
          lineHeight: `${lineHeight}px`,
        }}
      >
        <VisibleAnsiLines content={lines.slice(start, end).join("\n")} />
      </span>
    </span>
  );
}

function VisibleAnsiLines({ content }: { content: string }) {
  return (
    <>
      {content.split("\n").map((line, lineIndex) => {
        const segments: { text: string; style: CSSProperties }[] = [];
        let cursor = 0;
        let style: CSSProperties = { color: "#d0e0ec" };
        // eslint-disable-next-line no-control-regex -- ANSI SGR sequences from terminal output.
        const pattern = /\u001b\[([0-9;]*)m/g;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(line))) {
          if (match.index > cursor)
            segments.push({
              text: line.slice(cursor, match.index),
              style: { ...style },
            });
          for (const code of match[1] ? match[1].split(";").map(Number) : [0]) {
            if (code === 0) style = { color: "#d0e0ec" };
            else if (code === 1) style = { ...style, fontWeight: 700 };
            else if (code === 2) style = { ...style, opacity: 0.65 };
            else if (code === 22)
              style = { ...style, fontWeight: "normal", opacity: 1 };
            else if (code === 39) style = { ...style, color: "#d0e0ec" };
            else if (ansiPalette[code])
              style = { ...style, color: ansiPalette[code] };
          }
          cursor = pattern.lastIndex;
        }
        if (cursor < line.length)
          segments.push({ text: line.slice(cursor), style: { ...style } });
        return (
          <span key={`${lineIndex}-${line}`} className="ansi-line">
            {segments.map((segment, index) => (
              <span key={index} style={segment.style}>
                {segment.text}
              </span>
            ))}
            {"\n"}
          </span>
        );
      })}
    </>
  );
}

function LogPreview({
  log,
  focusOnShortcut = true,
}: {
  log: LogTab;
  focusOnShortcut?: boolean;
}) {
  const previewScroll = useRef<HTMLPreElement>(null);
  const stickToBottom = useRef(true);
  const autoScrolling = useRef(false);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<LogLevelFilter>("all");
  const searchInput = useRef<HTMLInputElement>(null);
  const filteredContent = useMemo(
    () => filterLogContent(log.content, query, level),
    [level, log.content, query],
  );

  useLayoutEffect(() => {
    if (!stickToBottom.current) return;
    const element = previewScroll.current;
    if (!element) return;
    autoScrolling.current = true;
    element.scrollTop = element.scrollHeight;
    const frame = requestAnimationFrame(() => {
      if (stickToBottom.current) element.scrollTop = element.scrollHeight;
      autoScrolling.current = false;
    });
    return () => cancelAnimationFrame(frame);
  }, [filteredContent]);

  useEffect(() => {
    if (!focusOnShortcut) return;
    const focusSearch = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      searchInput.current?.focus();
      searchInput.current?.select();
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [focusOnShortcut]);

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-3 border-b border-[#293d4d] px-3 py-1.5">
        <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[10px] text-[#89a1b2]">
          {log.path}
        </span>
        <LogFilterBar
          level={level}
          onLevelChange={setLevel}
          onQueryChange={setQuery}
          query={query}
          inputRef={searchInput}
        />
      </div>
      <pre
        className="m-0 min-h-0 flex-1 overflow-auto p-[12px_16px] font-mono text-xs leading-[1.55] whitespace-pre-wrap text-[#d0e0ec]"
        ref={previewScroll}
        onScroll={(event) => {
          if (autoScrolling.current) return;
          const element = event.currentTarget;
          stickToBottom.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <
            24;
        }}
      >
        {filteredContent.length > 0 ? (
          <AnsiLogContent content={filteredContent} />
        ) : (
          <span className="text-[#71899b]">일치하는 로그가 없습니다.</span>
        )}
      </pre>
    </section>
  );
}

export function LogDock({
  logs,
  activeLogId,
  splitLogIds,
  splitRatio,
  setSplitRatio,
  onCloseLog,
  onCloseSplitLogs,
  onSelectLog,
  onSplitLogIdsChange,
  onPopoutLog,
  onOpenTerminal,
  terminalTabs,
  onSelectTerminal,
  onCloseTerminal,
  height,
  expanded = false,
  onHeightChange,
}: {
  logs: LogTab[];
  activeLogId: string;
  splitLogIds: [string, string] | null;
  splitRatio: number;
  setSplitRatio: (ratio: number | ((current: number) => number)) => void;
  onCloseLog: (id: string) => void;
  onCloseSplitLogs: () => void;
  onSelectLog: (id: string) => void;
  onSplitLogIdsChange: (ids: [string, string] | null) => void;
  onPopoutLog: (id: string) => void;
  onOpenTerminal: () => void;
  terminalTabs: { key: number }[];
  onSelectTerminal: (key: number) => void;
  onCloseTerminal: (key: number) => void;
  height: number;
  expanded?: boolean;
  onHeightChange: (height: number) => void;
}) {
  const preview = logs.find((log) => log.id === activeLogId);
  const [dropSide, setDropSide] = useState<"left" | "right" | null>(null);
  const splitContainer = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const draggedLogId = useRef<string | null>(null);
  const hasMoved = useRef(false);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const stopTabDrag = useRef<(() => void) | null>(null);

  useEffect(
    () => () => {
      stopTabDrag.current?.();
    },
    [],
  );

  function beginResize(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startY = event.clientY;
    const move = (moveEvent: globalThis.PointerEvent) => {
      onHeightChange(
        Math.max(
          150,
          Math.min(
            window.innerHeight * 0.75,
            height + startY - moveEvent.clientY,
          ),
        ),
      );
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

  function getDropSide(clientX: number, clientY: number) {
    const bounds = dockRef.current?.getBoundingClientRect();
    if (
      !bounds ||
      clientX < bounds.left ||
      clientX > bounds.right ||
      clientY < bounds.top ||
      clientY > bounds.bottom
    )
      return null;
    return clientX < bounds.left + bounds.width / 2 ? "left" : "right";
  }

  function finishTabDrag(clientX: number, clientY: number) {
    const draggedId = draggedLogId.current;
    const side = getDropSide(clientX, clientY);
    const dragged = hasMoved.current;
    draggedLogId.current = null;
    hasMoved.current = false;
    pointerStart.current = null;
    setDropSide(null);
    stopTabDrag.current?.();

    if (!preview || draggedId === null || side === null || !dragged) return;

    // A user naturally drags the selected tab as well as an inactive one. In
    // that case, pair it with the first other open log instead of ignoring the
    // drop as the old implementation did.
    const otherLog = logs.find((log) => log.id !== draggedId);
    const otherId = draggedId === preview.id ? otherLog?.id : preview.id;
    if (otherId === undefined) return;

    suppressClick.current = true;
    onSplitLogIdsChange(
      side === "left" ? [draggedId, otherId] : [otherId, draggedId],
    );
  }

  function beginTabDrag(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return;
    stopTabDrag.current?.();
    draggedLogId.current = id;
    hasMoved.current = false;
    pointerStart.current = { x: event.clientX, y: event.clientY };

    const move = (moveEvent: globalThis.PointerEvent) => {
      const start = pointerStart.current;
      if (start === null || draggedLogId.current === null) return;
      if (
        Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < 6
      )
        return;
      hasMoved.current = true;
      setDropSide(getDropSide(moveEvent.clientX, moveEvent.clientY));
    };
    const end = (endEvent: globalThis.PointerEvent) => {
      finishTabDrag(endEvent.clientX, endEvent.clientY);
    };
    const cancel = () => {
      draggedLogId.current = null;
      hasMoved.current = false;
      pointerStart.current = null;
      setDropSide(null);
      stopTabDrag.current?.();
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      stopTabDrag.current = null;
    };
    stopTabDrag.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
  }

  const splitLogs = splitLogIds
    ?.map((id) => logs.find((log) => log.id === id))
    .filter((log): log is LogTab => log !== undefined);
  const splitTabLabel = splitLogs
    ?.map((log) => log.path.split("/").pop() ?? log.path)
    .join(" + ");

  if (!preview) return null;

  return (
    <section
      className={`file-preview-dock relative flex ${expanded ? "min-h-0 flex-1" : "min-h-[150px] max-h-[75vh] flex-none"} flex-col overflow-hidden border-t-[3px] border-[#3a5264] bg-[#0d141b] ${
        dropSide ? "ring-2 ring-inset ring-[#50d3a1]" : ""
      }`}
      ref={dockRef}
      style={expanded ? undefined : { height }}
    >
      {!expanded && (
        <div className="dock-resize-handle" onPointerDown={beginResize} />
      )}
      <header className="flex h-[38px] items-center justify-between border-b border-[#293d4d] px-3 text-xs text-[#ccdce7]">
        <div className="flex min-w-0 items-center gap-1">
          {logs.map((log) => {
            const isSplitLog = splitLogIds?.includes(log.id) ?? false;
            if (isSplitLog) {
              if (log.id !== splitLogIds?.[0]) return null;
              return (
                <div
                  className="flex min-w-0 items-center gap-[7px] rounded bg-[#263b4b] px-2 py-1 text-[#f1f7fb] ring-1 ring-inset ring-[#50d3a1]"
                  key="split-log-tab"
                  title="분할 보기"
                >
                  <Columns2 size={16} />
                  <span className="max-w-[280px] overflow-hidden text-ellipsis whitespace-nowrap">
                    {splitTabLabel ?? "분할 보기"}
                  </span>
                  <small className="flex items-center gap-0.5 whitespace-nowrap rounded-sm bg-[#174b3b] px-[5px] py-0.5 text-[10px] text-[#a6ffce]">
                    분할
                  </small>
                  <button
                    aria-label="분할 보기 닫기"
                    className="shrink-0 rounded p-0.5 hover:bg-[#2c6653]"
                    onClick={onCloseSplitLogs}
                    type="button"
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            }
            return (
              <div
                className={`flex min-w-0 items-center gap-1 rounded px-2 py-1 ${
                  log.id === activeLogId
                    ? "bg-[#263b4b] text-[#f1f7fb]"
                    : "text-[#9fb2c2] hover:bg-[#263746] hover:text-white"
                }`}
                key={log.id}
              >
                <button
                  aria-label={log.path}
                  className="flex min-w-0 items-center gap-[7px]"
                  onClick={() => {
                    if (suppressClick.current) {
                      suppressClick.current = false;
                      return;
                    }
                    onSelectLog(log.id);
                  }}
                  onPointerDown={(event) => beginTabDrag(event, log.id)}
                >
                  <File size={16} />
                  <span className="max-w-[220px] overflow-hidden text-ellipsis whitespace-nowrap">
                    {log.path}
                  </span>
                  <small className="whitespace-nowrap rounded-sm bg-[#153d32] px-[5px] py-0.5 text-[10px] text-[#74d6ac]">
                    {log.streamId === null ? "준비 중" : "tail -F 추적 중"}
                  </small>
                </button>
                <button
                  aria-label={`${log.path} 닫기`}
                  className="shrink-0 rounded p-0.5 hover:bg-[#3a5264]"
                  onClick={() => onCloseLog(log.id)}
                  type="button"
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
          {terminalTabs.map((tab, index) => (
            <div
              key={tab.key}
              className="flex shrink-0 items-center gap-1 rounded px-2 py-1 text-[#9fb2c2] hover:bg-[#263746] hover:text-white"
            >
              <button onClick={() => onSelectTerminal(tab.key)}>
                터미널 {index + 1}
              </button>
              <button
                aria-label={`터미널 ${index + 1} 닫기`}
                className="rounded p-0.5 hover:bg-[#405565]"
                onClick={() => onCloseTerminal(tab.key)}
              >
                <X size={12} />
              </button>
            </div>
          ))}
          {terminalTabs.length === 0 && (
            <button
              className="rounded px-2 py-1 text-[#9fb2c2] hover:bg-[#263746] hover:text-white"
              onClick={onOpenTerminal}
            >
              터미널
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          <IconButton
            aria-label="현재 로그를 새 창으로 열기"
            onClick={() => onPopoutLog(preview.id)}
            title="새 창으로 열기"
          >
            <PanelTopOpen aria-hidden="true" size={16} />
          </IconButton>
        </div>
      </header>
      {splitLogs?.length === 2 ? (
        <div
          className="grid min-h-0 flex-1"
          ref={splitContainer}
          style={{
            gridTemplateColumns: `minmax(0, ${splitRatio}fr) 7px minmax(0, ${100 - splitRatio}fr)`,
          }}
        >
          <LogPreview
            focusOnShortcut={splitLogs[0].id === activeLogId}
            key={splitLogs[0].id}
            log={splitLogs[0]}
          />
          <div
            aria-label="좌우 로그 너비 조절"
            aria-orientation="vertical"
            aria-valuemin={15}
            aria-valuemax={85}
            aria-valuenow={Math.round(splitRatio)}
            className="touch-none cursor-col-resize bg-[#243746] outline-none hover:bg-[#50d3a1] focus-visible:bg-[#50d3a1]"
            role="separator"
            tabIndex={0}
            onDoubleClick={() => setSplitRatio(50)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return;
              event.preventDefault();
              setSplitRatio((ratio) =>
                Math.max(
                  15,
                  Math.min(85, ratio + (event.key === "ArrowLeft" ? -2 : 2)),
                ),
              );
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId))
                return;
              const bounds = splitContainer.current?.getBoundingClientRect();
              if (!bounds || bounds.width <= 7) return;
              setSplitRatio(
                Math.max(
                  15,
                  Math.min(
                    85,
                    ((event.clientX - bounds.left - 3.5) / (bounds.width - 7)) *
                      100,
                  ),
                ),
              );
            }}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
          />
          <LogPreview
            focusOnShortcut={splitLogs[1].id === activeLogId}
            key={splitLogs[1].id}
            log={splitLogs[1]}
          />
        </div>
      ) : (
        <LogPreview key={preview.id} log={preview} />
      )}
      {dropSide && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 top-[46px] flex bg-[#0b171ed9] p-3">
          <div
            className={`flex flex-1 items-center justify-center border-2 text-xs font-bold ${
              dropSide === "left"
                ? "border-[#50d3a1] bg-[#174b3b] text-[#a6ffce]"
                : "border-[#496373] text-[#86a0b1]"
            }`}
          >
            왼쪽으로 분할
          </div>
          <div
            className={`flex flex-1 items-center justify-center border-y-2 border-r-2 text-xs font-bold ${
              dropSide === "right"
                ? "border-[#50d3a1] bg-[#174b3b] text-[#a6ffce]"
                : "border-[#496373] text-[#86a0b1]"
            }`}
          >
            오른쪽으로 분할
          </div>
        </div>
      )}
    </section>
  );
}
