import { useEffect, useMemo, useState, useRef } from "react";
import { createUserHeader } from "../api/users";

// ─── Types ───────────────────────────────────────────────────────────────────

type TurnRole = "user" | "agent" | "error";
type SessionStatus = "completed" | "escalated" | "failed" | "active";

interface Turn {
  role: TurnRole;
  text: string;
  timestamp: string;
}

interface SessionEntry {
  id: string;
  sessionRef: string;
  time: string;
  status: SessionStatus;
  duration: string;
  tokens: number;
  turns: Turn[];
}

interface Agent {
  id: string;
  organizationId?: string;
  name: string;
  label: string;
  avatarColor: string;
  avatarTextColor: string;
  sessions: SessionEntry[];
}

interface BackendAgent {
  id: string;
  organization_id?: string;
  user_id?: string;
  elevenlabs_agent_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface BackendConversation {
  id: string;
  organization_id?: string;
  user_id?: string;
  agent_id: string;
  elevenlabs_conversation_id: string;
  duration_seconds: number;
  started_at?: string | null;
  ended_at?: string | null;
  status: string;
  transcript: Array<Record<string, unknown>>;
  summary?: string | null;
  created_at: string;
}

interface DataCollectionItem {
  field_name: string;
  field_value: string | null;
}

interface BackendConversationDetail extends BackendConversation {
  data_collection?: DataCollectionItem[];
}

// ─── Sample Data ──────────────────────────────────────────────────────────────

const AGENTS: Agent[] = [];

const AVATAR_COLORS = [
  { bg: "var(--surface)", fg: "var(--fg)" },
  { bg: "var(--surface-2)", fg: "var(--fg)" },
  { bg: "var(--surface)", fg: "var(--fg)" },
  { bg: "var(--surface-2)", fg: "var(--fg)" },
  { bg: "var(--surface)", fg: "var(--fg)" },
];

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("") || "AG";
}

function formatSessionTime(value?: string | null): string {
  if (!value) return "Unknown time";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

function formatDurationShort(seconds?: number): string {
  const total = Math.max(0, Number(seconds || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m ${s}s`;
}

function normalizeStatus(status: string): SessionStatus {
  const s = String(status || "").toLowerCase();
  if (s === "completed") return "completed";
  if (s === "failed") return "failed";
  if (s === "escalated") return "escalated";
  if (s === "active" || s === "in-progress") return "active";
  return "completed";
}

function mapTurns(transcript: Array<Record<string, unknown>>): Turn[] {
  return (Array.isArray(transcript) ? transcript : []).map((t, idx) => {
    const rawRole = String((t.role as string) || "agent").toLowerCase();
    const role: TurnRole = rawRole.includes("user")
      ? "user"
      : rawRole.includes("error")
        ? "error"
        : "agent";

    const message =
      typeof t.message === "string"
        ? t.message
        : typeof t.text === "string"
          ? t.text
          : "";

    const timestamp =
      typeof t.timestamp === "string"
        ? t.timestamp
        : typeof t.time === "string"
          ? t.time
          : `Turn ${idx + 1}`;

    return {
      role,
      text: message,
      timestamp,
    };
  });
}

function estimateTokens(turns: Turn[]): number {
  const words = turns
    .map((t) => t.text)
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return words;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<SessionStatus, { label: string; bg: string; color: string }> = {
  completed: { label: "Completed", bg: "var(--surface-2)", color: "var(--fg)" },
  escalated: { label: "Escalated", bg: "var(--surface-2)", color: "var(--fg)" },
  failed: { label: "Failed", bg: "var(--surface-2)", color: "var(--fg)" },
  active: { label: "Active", bg: "var(--surface-2)", color: "var(--fg)" },
};

const DOT_COLOR: Record<TurnRole, string> = {
  user: "var(--fg)",
  agent: "var(--fg)",
  error: "var(--fg)",
};

const ROLE_LABEL: Record<TurnRole, string> = {
  user: "User",
  agent: "Agent",
  error: "Error",
};

// ─── Icons ────────────────────────────────────────────────────────────────────

function ClockIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 5v3.5l2 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function ChevronDownIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="14" height="14" viewBox="0 0 16 16" fill="none"
      style={{ color: "#c2c0b6", flexShrink: 0, transition: "transform 0.2s", transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
    >
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function DotsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
      <circle cx="3" cy="8" r="1.5" fill="currentColor" />
      <circle cx="8" cy="8" r="1.5" fill="currentColor" />
      <circle cx="13" cy="8" r="1.5" fill="currentColor" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
      <path d="M3 4h10M5 4V3a1 1 0 011-1h4a1 1 0 011 1v1M6 7v5M10 7v5M4 4v9a1 1 0 001 1h6a1 1 0 001-1V4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ConfirmationModal({
  title,
  message,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      onClick={onCancel}
      style={{
        position: "fixed", inset: 0,
        background: "rgba(0,0,0,0.72)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 2000, padding: 20,
        backdropFilter: "blur(4px)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg)",
          borderRadius: 14,
          border: "1px solid var(--border)",
          width: "100%", maxWidth: 360,
          padding: 24,
          textAlign: "center",
          boxShadow: "0 10px 40px rgba(0,0,0,0.4)",
        }}
      >
        <h3 style={{ margin: "0 0 12px 0", fontSize: 18, fontWeight: 700 }}>{title}</h3>
        <p style={{ margin: "0 0 24px 0", fontSize: 13, color: "var(--muted-2)", lineHeight: 1.6 }}>{message}</p>
        <div style={{ display: "flex", gap: 10 }}>
          <button
            onClick={onCancel}
            style={{
              flex: 1, padding: "10px", borderRadius: 8,
              border: "1px solid var(--border)", background: "var(--surface)",
              color: "var(--fg)", cursor: "pointer", fontWeight: 600, fontSize: 13
            }}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            style={{
              flex: 1, padding: "10px", borderRadius: 8,
              border: "none", background: "#ff4d4d",
              color: "white", cursor: "pointer", fontWeight: 600, fontSize: 13
            }}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── TurnItem ─────────────────────────────────────────────────────────────────

function TurnItem({ turn, isLast }: { turn: Turn; isLast: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        gap: 12,
        padding: "12px 0",
        borderBottom: isLast ? "none" : "0.5px solid var(--border)",
        position: "relative",
      }}
    >
      <div style={{ paddingTop: 3, flexShrink: 0 }}>
        <div style={{ width: 8, height: 8, borderRadius: "50%", background: DOT_COLOR[turn.role] }} />
      </div>

      {!isLast && (
        <div style={{ position: "absolute", left: 3, top: 22, bottom: -12, width: 1, background: "var(--border)" }} />
      )}

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 10, fontWeight: 600, textTransform: "uppercase" as const, letterSpacing: "0.06em", color: "var(--muted-2)", marginBottom: 4 }}>
          {ROLE_LABEL[turn.role]}
        </div>
        <div style={{ fontSize: 13, color: turn.role === "error" ? "#ff5555" : "var(--fg)", lineHeight: 1.6 }}>
          {turn.text}
        </div>
        <div style={{ fontSize: 10, color: "var(--muted-2)", marginTop: 4 }}>{turn.timestamp}</div>
      </div>
    </div>
  );
}

// ─── History Modal ────────────────────────────────────────────────────────────

function HistoryModal({
  agent,
  session,
  userId,
  onClose,
  onSessionDelete,
}: {
  agent: Agent;
  session: SessionEntry;
  userId: string;
  onClose: () => void;
  onSessionDelete: (agentId: string, sessionId: string) => void;
}) {
  const status = STATUS_CONFIG[session.status];
  const [activeTab, setActiveTab] = useState<"transcripts" | "data" | "More">("transcripts");
  const [dataCollection, setDataCollection] = useState<DataCollectionItem[]>([]);
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [dataError, setDataError] = useState("");

  useEffect(() => {
    if (!userId || !session.id) {
      return;
    }

    let cancelled = false;
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "";

    const effectiveOrgId = agent.organizationId || userId;
    if (!backendUrl || !effectiveOrgId) return;

    queueMicrotask(() => {
      if (!cancelled) {
        setIsDataLoading(true);
        setDataError("");
      }
    });

    fetch(`${backendUrl}/conversations/${encodeURIComponent(session.id)}?organization_id=${encodeURIComponent(effectiveOrgId)}`, {
      headers: createUserHeader(effectiveOrgId),
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(await res.text());
        }
        const detail = (await res.json()) as BackendConversationDetail;
        if (!cancelled) {
          setDataCollection(Array.isArray(detail.data_collection) ? detail.data_collection : []);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setDataError(err instanceof Error ? err.message : "Failed to load collected data.");
        setDataCollection([]);
      })
      .finally(() => {
        if (!cancelled) {
          setIsDataLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [session.id, userId]);

  const handleDelete = async () => {
    onSessionDelete(agent.id, session.id);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0,
        background: "rgba(0,0,0,0.65)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg)",
          borderRadius: 14,
          border: "1px solid var(--border)",
          width: "100%", maxWidth: 500,
          maxHeight: "78vh",
          display: "flex", flexDirection: "column",
          overflow: "hidden",
          boxShadow: "var(--shadow)",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        {/* Modal header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
          <div
            style={{
              width: 36, height: 36, borderRadius: "50%",
              background: agent.avatarColor, color: agent.avatarTextColor,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 12, fontWeight: 600, flexShrink: 0,
            }}
          >
            {agent.label}
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>
              {agent.name}
            </div>
            <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 2 }}>
              {session.sessionRef} · {session.time}
            </div>
          </div>

          <span style={{ fontSize: 10, fontWeight: 600, padding: "3px 8px", borderRadius: 20, background: status.bg, color: status.color, flexShrink: 0 }}>
            {status.label}
          </span>

          <button
            onClick={handleDelete}
            style={{
              width: 28, height: 28, borderRadius: "50%",
              border: "1px solid rgba(255,0,60,0.2)", background: "rgba(255,0,60,0.05)",
              color: "#ff5555", display: "flex", alignItems: "center",
              justifyContent: "center", cursor: "pointer", flexShrink: 0, padding: 0,
              marginRight: 4
            }}
            title="Delete this call"
          >
            <TrashIcon />
          </button>

          <button
            onClick={onClose}
            style={{
              width: 28, height: 28, borderRadius: "50%",
              border: "1px solid var(--border)", background: "var(--surface-2)",
              color: "var(--muted)", display: "flex", alignItems: "center",
              justifyContent: "center", cursor: "pointer", flexShrink: 0, padding: 0,
            }}
          >
            <CloseIcon />
          </button>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 8, padding: "10px 16px 8px", borderBottom: "1px solid var(--border)", flexShrink: 0 }}>
          {[
            { key: "transcripts", label: "Transcripts" },
            { key: "data", label: "Data Collected" },
            { key: "More", label: "More" },
          ].map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key as "transcripts" | "data" | "More")}
                style={{
                  border: "1px solid var(--border)",
                  background: isActive ? "var(--surface-2)" : "transparent",
                  color: isActive ? "var(--fg)" : "var(--muted-2)",
                  borderRadius: 999,
                  padding: "5px 10px",
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab content */}
        <div style={{ flex: 1, overflowY: "auto", padding: "4px 16px 10px" }}>
          {activeTab === "transcripts" && (
            <>
              {session.turns
                .filter((turn) => {
                  const txt = (turn.text || "").trim();
                  return Boolean(txt) && txt.toLowerCase() !== "(empty)";
                })
                .map((turn, i, arr) => (
                  <TurnItem key={i} turn={turn} isLast={i === arr.length - 1} />
                ))}
            </>
          )}

          {activeTab === "data" && (
            <div style={{ paddingTop: 8 }}>
              {isDataLoading && (
                <div style={{ fontSize: 12, color: "var(--muted-2)", padding: "8px 0" }}>
                  Loading collected data...
                </div>
              )}

              {!isDataLoading && !!dataError && (
                <div style={{ fontSize: 12, color: "#ff5555", padding: "8px 0" }}>
                  {dataError}
                </div>
              )}

              {!isDataLoading && !dataError && dataCollection.length === 0 && (
                <div style={{ fontSize: 12, color: "var(--muted-2)", padding: "8px 0" }}>
                  No data collected for this session.
                </div>
              )}

              {!isDataLoading && !dataError && dataCollection.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {dataCollection.map((item, idx) => (
                    <div
                      key={`${item.field_name}-${idx}`}
                      style={{
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        padding: "9px 10px",
                        background: "var(--surface)",
                      }}
                    >
                      <div style={{ fontSize: 10, color: "var(--muted-2)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 3 }}>
                        {item.field_name}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--fg)" }}>
                        {item.field_value && String(item.field_value).trim() ? item.field_value : "(empty)"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === "More" && (
            <div style={{ paddingTop: 8, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
              {[
                { label: "Duration", value: session.duration },
                { label: "Tokens", value: String(session.tokens) },
                { label: "Turns", value: String(session.turns.length) },
                { label: "Status", value: status.label },
                { label: "Session", value: session.sessionRef },
                { label: "Time", value: session.time },
              ].map((metric) => (
                <div
                  key={metric.label}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    padding: "9px 10px",
                    background: "var(--surface)",
                  }}
                >
                  <div style={{ fontSize: 10, color: "var(--muted-2)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4 }}>
                    {metric.label}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--fg)", fontWeight: 600 }}>
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

// ─── SessionRow (inside expanded agent) ──────────────────────────────────────

function SessionRow({
  session,
  index,
  onClick,
}: {
  session: SessionEntry;
  index: number;
  onClick: () => void;
}) {
  const status = STATUS_CONFIG[session.status];

  return (
    <div style={{ position: "relative", borderTop: "1px solid var(--border)" }}>
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => e.key === "Enter" && onClick()}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "var(--surface)")}
        style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "9px 14px 9px 40px",
          background: "var(--surface)",
          cursor: "pointer", userSelect: "none",
          transition: "background 0.1s",
        }}
      >
        {/* Step number */}
        <div
          style={{
            width: 18, height: 18, borderRadius: "50%",
            background: "var(--surface-2)", color: "var(--muted-2)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 10, fontWeight: 600, flexShrink: 0,
          }}
        >
          {index + 1}
        </div>

        {/* Session ref */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 500, color: "var(--fg)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {session.sessionRef}
          </div>
          <div style={{ fontSize: 10, color: "var(--muted-2)", marginTop: 1 }}>
            {session.time} · {session.turns.length} turns · {session.tokens} tokens
          </div>
        </div>

        {/* Status + duration */}
        <div style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
          <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 7px", borderRadius: 20, background: status.bg, color: status.color }}>
            {status.label}
          </span>
          <span style={{ fontSize: 10, color: "#b4b2a9", display: "flex", alignItems: "center", gap: 3 }}>
            <ClockIcon /> {session.duration}
          </span>
        </div>
      </div>
    </div>
  );
}

// ─── AgentCard ────────────────────────────────────────────────────────────────

const AGENT_MENU_ITEMS = [
  { label: "Clear history", icon: "✕", danger: true },
];

function AgentCard({
  agent,
  onSessionClick,
  onAgentDelete,
}: {
  agent: Agent;
  onSessionClick: (session: SessionEntry) => void;
  onAgentDelete: (agentId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const totalTokens = agent.sessions.reduce((sum, s) => sum + s.tokens, 0);
  const completedCount = agent.sessions.filter((s) => s.status === "completed").length;

  function handleDotsClick(e: React.MouseEvent) {
    e.stopPropagation();
    setMenuOpen((o) => !o);
  }

  return (
    <div
      style={{
        position: "relative",
        background: "var(--bg)",
        border: "1px solid var(--border)",
        borderRadius: 11,
        // Removed overflow: hidden so the menu can be visible when closed.
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Agent header row */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => e.key === "Enter" && setOpen((o) => !o)}
        onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface)")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "var(--bg)")}
        style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "12px 14px",
          cursor: "pointer", userSelect: "none",
          background: "var(--bg)",
          transition: "background 0.12s",
          borderBottom: open ? "1px solid var(--border)" : "none",
        }}
      >
        {/* Avatar */}
        <div
          style={{
            width: 34, height: 34, borderRadius: "50%",
            background: agent.avatarColor, color: agent.avatarTextColor,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 12, fontWeight: 600, flexShrink: 0,
          }}
        >
          {agent.label}
        </div>

        {/* Meta */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>
            {agent.name}
          </div>
          <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 2 }}>
            {agent.sessions.length} session{agent.sessions.length !== 1 ? "s" : ""} · {totalTokens} tokens
          </div>
        </div>

        {/* Completed pill */}
        <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 8px", borderRadius: 20, background: "var(--surface-2)", color: "var(--muted)", flexShrink: 0 }}>
          {completedCount}/{agent.sessions.length} done
        </span>

        {/* 3-dots button - show if empty (to allow quick delete) OR if expanded */}
        {(agent.sessions.length === 0 || open) && (
          <button
            onClick={handleDotsClick}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--surface-2)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            style={{
              width: 26, height: 26, borderRadius: 6,
              border: "none", background: "transparent",
              color: "var(--muted-2)",
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer", flexShrink: 0,
              transition: "background 0.1s",
              padding: 0,
            }}
            title="More options"
          >
            <DotsIcon />
          </button>
        )}

        <ChevronDownIcon open={open} />
      </div>

      {/* Dropdown menu */}
      {menuOpen && (
        <>
          <div
            onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }}
            style={{ position: "fixed", inset: 0, zIndex: 90 }}
          />
          <div
            style={{
              position: "absolute", right: 14, top: 52,
              background: "var(--bg)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              boxShadow: "var(--shadow)",
              minWidth: 160,
              zIndex: 100,
              overflow: "hidden",
              fontFamily: "system-ui, -apple-system, sans-serif",
            }}
          >
            {AGENT_MENU_ITEMS.map((item, i) => (
              <div
                key={item.label}
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  if (item.label === "Clear history") {
                    onAgentDelete(agent.id);
                  }
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = item.danger ? "rgba(255,85,85,0.12)" : "var(--surface)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "var(--bg)")}
                style={{
                  display: "flex", alignItems: "center", gap: 8,
                  padding: "8px 12px",
                  fontSize: 12, fontWeight: 500,
                  color: item.danger ? "#ff5555" : "var(--fg)",
                  cursor: "pointer",
                  background: "var(--bg)",
                  borderTop: "none",
                  transition: "background 0.1s",
                  userSelect: "none",
                }}
              >
                <span style={{ fontSize: 12, width: 16, textAlign: "center", flexShrink: 0, opacity: item.danger ? 1 : 0.6 }}>
                  {item.icon}
                </span>
                {item.label}
              </div>
            ))}
          </div>
        </>
      )}


      {/* Session list — revealed on expand */}
      {open && (
        <div>
          {agent.sessions.map((session, i) => (
            <SessionRow
              key={session.id}
              session={session}
              index={i}
              onClick={() => onSessionClick(session)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main Export ──────────────────────────────────────────────────────────────

export default function AgentHistory({ agents = AGENTS, userId, agentId }: { agents?: Agent[]; userId?: string; agentId?: string }) {
  const [selected, setSelected] = useState<{ agent: Agent; session: SessionEntry } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ type: 'agent' | 'session', agentId: string, sessionId?: string } | null>(null);
  const [fetchedAgents, setFetchedAgents] = useState<Agent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  const closedByBackRef = useRef(false);

  useEffect(() => {
    if (selected) {
      closedByBackRef.current = false;
      window.history.pushState({ modal: 'transcript' }, '', '');

      // Lock background scroll
      const scrollY = window.scrollY;
      document.body.style.position = 'fixed';
      document.body.style.top = `-${scrollY}px`;
      document.body.style.width = '100%';
      document.body.style.overflow = 'hidden';

      const handlePopState = (e: PopStateEvent) => {
        closedByBackRef.current = true;
        setSelected(null);
      };

      window.addEventListener('popstate', handlePopState);
      
      return () => {
        window.removeEventListener('popstate', handlePopState);
        
        // Unlock background scroll
        const scrollY = document.body.style.top;
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.width = '';
        document.body.style.overflow = '';
        if (scrollY) {
          window.scrollTo(0, parseInt(scrollY, 10) * -1);
        }

        if (!closedByBackRef.current) {
          try {
            window.history.back();
          } catch (e) {
            console.warn("Failed to go back in history", e);
          }
        }
      };
    }
  }, [selected]);

  const orgFilterId = userId || "";

  useEffect(() => {
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "";
    if (!backendUrl) return;
    let cancelled = false;

    queueMicrotask(() => {
      if (!cancelled) {
        setIsLoading(true);
        setLoadError("");
      }
    });

    const agentsUrl = orgFilterId
      ? `${backendUrl}/agents?organization_id=${encodeURIComponent(orgFilterId)}`
      : `${backendUrl}/agents`;
    const convsUrl = orgFilterId
      ? `${backendUrl}/conversations?organization_id=${encodeURIComponent(orgFilterId)}${agentId ? `&agent_id=${encodeURIComponent(agentId)}` : ""}`
      : `${backendUrl}/conversations${agentId ? `?agent_id=${encodeURIComponent(agentId)}` : ""}`;

    Promise.all([
      fetch(agentsUrl, {
        headers: { "ngrok-skip-browser-warning": "true" },
      }),
      fetch(convsUrl, {
        headers: { "ngrok-skip-browser-warning": "true" },
      }),
    ])
      .then(async ([agentsRes, conversationsRes]) => {
        if (!agentsRes.ok) {
          throw new Error(`Failed to load agents: ${await agentsRes.text()}`);
        }
        if (!conversationsRes.ok) {
          throw new Error(`Failed to load conversations: ${await conversationsRes.text()}`);
        }

        const backendAgents = (await agentsRes.json()) as BackendAgent[];
        const backendConversations = (await conversationsRes.json()) as BackendConversation[];

        const byAgent = new Map<string, BackendConversation[]>();
        for (const conv of backendConversations) {
          const list = byAgent.get(conv.agent_id) || [];
          list.push(conv);
          byAgent.set(conv.agent_id, list);
        }

        const scopedAgents = agentId
          ? backendAgents.filter((a) => a.id === agentId)
          : backendAgents;

        const mapped: Agent[] = scopedAgents.map((a, idx) => {
          const palette = AVATAR_COLORS[idx % AVATAR_COLORS.length];
          const conversations = (byAgent.get(a.id) || [])
            .sort((x, y) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime())
            .map((c) => {
              const turns = mapTurns(Array.isArray(c.transcript) ? c.transcript : []);
              return {
                id: c.id,
                sessionRef: `Session #${c.elevenlabs_conversation_id.slice(-6).toUpperCase()}`,
                time: formatSessionTime(c.created_at),
                status: normalizeStatus(c.status),
                duration: formatDurationShort(c.duration_seconds),
                tokens: estimateTokens(turns),
                turns:
                  turns.length > 0
                    ? turns
                    : [
                      {
                        role: "agent",
                        text: "No transcript available.",
                        timestamp: formatSessionTime(c.created_at),
                      },
                    ],
              } as SessionEntry;
            });

          return {
            id: a.id,
            organizationId: a.organization_id || a.user_id || "",
            name: a.name,
            label: initials(a.name),
            avatarColor: palette.bg,
            avatarTextColor: palette.fg,
            sessions: conversations,
          };
        });

        if (!cancelled) {
          setFetchedAgents(mapped);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : "Failed to load history.");
        setFetchedAgents([]);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [agents, orgFilterId, agentId]);

  const displayAgents = useMemo(
    () => (agents.length > 0 ? agents : fetchedAgents),
    [agents, fetchedAgents]
  );

  const handleDeleteAgent = async (agentId: string) => {
    setConfirmDelete({ type: 'agent', agentId });
  };

  const executeDeleteAgent = async (agentId: string) => {
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "";
    const targetOrgId = fetchedAgents.find((a) => a.id === agentId)?.organizationId || orgFilterId;
    if (!targetOrgId) return;
    try {
      const response = await fetch(`${backendUrl}/conversations/by-agent/${agentId}?organization_id=${encodeURIComponent(targetOrgId)}`, {
        method: "DELETE",
        headers: createUserHeader(targetOrgId),
      });

      if (response.ok) {
        setFetchedAgents(prev => prev.map(a =>
          a.id === agentId ? { ...a, sessions: [] } : a
        ));
      } else {
        console.error("Failed to clear history.");
      }
    } catch (err) {
      console.error("Clear history failed:", err);
    } finally {
      setConfirmDelete(null);
    }
  };

  const handleDeleteSession = async (agentId: string, sessionId: string) => {
    setConfirmDelete({ type: 'session', agentId, sessionId });
  };

  const executeDeleteSession = async (agentId: string, sessionId: string) => {
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "";
    const targetOrgId = fetchedAgents.find((a) => a.id === agentId)?.organizationId || orgFilterId;
    if (!targetOrgId) return;
    try {
      const response = await fetch(`${backendUrl}/conversations/${sessionId}?organization_id=${encodeURIComponent(targetOrgId)}`, {
        method: "DELETE",
        headers: createUserHeader(targetOrgId),
      });

      if (response.ok) {
        setFetchedAgents(prev =>
          prev.map(a =>
            a.id === agentId
              ? { ...a, sessions: a.sessions.filter(s => s.id !== sessionId) }
              : a
          )
        );
      } else {
        console.error("Failed to delete session.");
      }
    } catch (err) {
      console.error("Session delete failed:", err);
      console.error("Error deleting session.");
    } finally {
      setConfirmDelete(null);
    }
  };

  return (
    <div style={{ padding: "16px 0", display: "flex", flexDirection: "column", gap: 8, fontFamily: "system-ui, -apple-system, sans-serif" }}>
      {confirmDelete && (
        <ConfirmationModal
          title={confirmDelete.type === 'agent' ? "Clear History" : "Delete Call History"}
          message={confirmDelete.type === 'agent'
            ? "Are you sure you want to clear all history for this agent? This action cannot be undone."
            : "Are you sure you want to delete this specific call transcript? This action cannot be undone."
          }
          onConfirm={() => confirmDelete.type === 'agent'
            ? executeDeleteAgent(confirmDelete.agentId)
            : executeDeleteSession(confirmDelete.agentId, confirmDelete.sessionId!)
          }
          onCancel={() => setConfirmDelete(null)}
        />
      )}
      <div style={{ fontSize: 11, fontWeight: 600, color: "var(--muted-2)", letterSpacing: "0.07em", textTransform: "uppercase", paddingBottom: 6 }}>
        Agent history — {displayAgents.length} agent{displayAgents.length !== 1 ? "s" : ""}
      </div>

      {isLoading && (
        <div style={{ fontSize: 12, color: "var(--muted-2)", padding: "8px 4px" }}>
          Loading history...
        </div>
      )}

      {!isLoading && loadError && (
        <div style={{ fontSize: 12, color: "#ff5555", padding: "8px 4px" }}>
          {loadError}
        </div>
      )}

      {displayAgents.map((agent) => (
        <AgentCard
          key={agent.id}
          agent={agent}
          onSessionClick={(session) => setSelected({ agent, session })}
          onAgentDelete={handleDeleteAgent}
        />
      ))}

      {!isLoading && !loadError && displayAgents.length === 0 && (
        <div style={{ fontSize: 12, color: "var(--muted-2)", padding: "8px 4px" }}>
          No conversation history found.
        </div>
      )}

      {selected && (
        <HistoryModal
          key={selected.session.id}
          agent={selected.agent}
          session={selected.session}
          userId={selected.agent.organizationId || orgFilterId}
          onClose={() => setSelected(null)}
          onSessionDelete={handleDeleteSession}
        />
      )}
    </div>
  );
}

// ─── Re-exports ───────────────────────────────────────────────────────────────
export type { Agent, SessionEntry, Turn, TurnRole, SessionStatus };