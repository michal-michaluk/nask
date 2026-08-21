// Storybook-only stand-in for `components/SessionSidebar`, wired via a
// webpack alias in .storybook/main.ts (alias `./SessionSidebar` → this file).
//
// WHY (shallow-render decision, documented in the T5 issues log):
// AppShell's shell story cannot mount the REAL SessionSidebar: once a cwd is
// auto-selected from the stub's session list, the sidebar fetches
// `/api/worktrees?cwd=…`, AppShell fetches `/api/project-trust?cwd=…` and the
// sidebar's FileExplorer fetches `/api/files/…?type=list` — none of which the
// exact-match pact stub serves (the contract records only `type=read`). Each
// would 404 and the browser logs a "Failed to load resource" console error,
// failing the zero-console-error smoke gate. The real SessionSidebar gets its
// own full story (SessionSidebar.stories.tsx) against the stub.
//
// This stand-in is deliberately data-driven through the SAME stub: it calls
// the real `GET /api/sessions` fetch path (rewritten to the stub by
// .storybook/pact-routing.ts) and renders the recorded sessions, so the
// AppShell shell story still shows live contract data in the sidebar slot.
"use client";

import { useEffect, useState } from "react";
import type { SessionInfo } from "@/lib/types";
import { useI18n } from "@/hooks/useI18n";

interface Props {
  selectedSessionId?: string | null;
  onSelectSession?: (session: SessionInfo, isRestore?: boolean) => void;
  onNewSession?: (sessionId: string, cwd: string) => void;
  initialSessionId?: string | null;
  skipInitialProjectSelection?: boolean;
  onInitialRestoreDone?: () => void;
  refreshKey?: number;
  onSessionDeleted?: (sessionId: string) => void;
  selectedCwd?: string | null;
  onCwdChange?: (
    cwd: string | null,
    projectRoot?: string | null,
    projectKey?: string | null,
  ) => void;
  onOpenFile?: (filePath: string, fileName: string) => void;
  explorerRefreshKey?: number;
  onExplorerRefresh?: () => void;
  onAtMention?: (relativePath: string, isDir: boolean) => void;
  onAtMentions?: (relativePaths: string[]) => void;
  onBackgroundTaskDone?: () => void;
  onRunningSessionIdsChange?: (ids: Set<string>) => void;
}

export function SessionSidebar({ selectedSessionId, onSelectSession, onNewSession }: Props) {
  const { t } = useI18n();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/sessions", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { sessions?: SessionInfo[] } | null) => {
        if (active) setSessions(data?.sessions ?? []);
      })
      .catch(() => {
        if (active) setSessions([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const title = (session: SessionInfo): string =>
    session.name ?? session.firstMessage.slice(0, 50) ?? session.id.slice(0, 12);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
        padding: "12px 10px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <span style={{ fontWeight: 700, fontSize: 15, letterSpacing: "-0.01em", color: "var(--text)", fontFamily: "var(--font-mono)" }}>
          Pi Web
        </span>
        {onNewSession && (
          <button
            type="button"
            onClick={() => onNewSession(`sb-${Date.now()}`, "/Users/michal/workspace/bottega-ai-mind")}
            title={t("sidebar.new")}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              background: "var(--bg-hover)",
              border: "1px solid var(--border)",
              color: "var(--text-muted)",
              cursor: "pointer",
              height: 30,
              padding: "0 10px",
              borderRadius: 7,
              fontSize: 12,
            }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <line x1="6" y1="1" x2="6" y2="11" />
              <line x1="1" y1="6" x2="11" y2="6" />
            </svg>
            {t("sidebar.new")}
          </button>
        )}
      </div>

      <div style={{ fontSize: 11, color: "var(--text-dim)", marginBottom: 6 }}>
        {sessions === null ? t("sidebar.loading") : `${sessions.length} ${t("sidebar.messagesCount", { count: sessions.length })}`}
      </div>

      {sessions?.map((session) => {
        const selected = session.id === selectedSessionId;
        return (
          <div
            key={session.id}
            onClick={() => onSelectSession?.(session)}
            style={{
              height: 42,
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "0 8px",
              borderRadius: 6,
              cursor: "pointer",
              background: selected ? "var(--bg-selected)" : "transparent",
              borderLeft: selected ? "2px solid var(--accent)" : "2px solid transparent",
              color: "var(--text)",
              fontSize: 12,
            }}
          >
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {title(session)}
            </span>
            <span style={{ color: "var(--text-dim)", fontSize: 11, flexShrink: 0 }}>
              {session.messageCount}
            </span>
          </div>
        );
      })}

      {sessions && sessions.length === 0 && (
        <div style={{ padding: "12px 4px", color: "var(--text-muted)", fontSize: 12 }}>
          {t("sidebar.noSessions")}
        </div>
      )}

      <div style={{ marginTop: "auto", fontSize: 10, color: "var(--text-dim)", lineHeight: 1.5, paddingTop: 8 }}>
        SessionSidebar stand-in for the AppShell shell story (see issues log T5).
      </div>
    </div>
  );
}

export default SessionSidebar;
