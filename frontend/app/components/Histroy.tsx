import { useState } from "react";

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
  name: string;
  label: string;
  avatarColor: string;
  avatarTextColor: string;
  sessions: SessionEntry[];
}

// ─── Sample Data ──────────────────────────────────────────────────────────────

const AGENTS: Agent[] = [
  {
    id: "support",
    name: "Support Agent",
    label: "SA",
    avatarColor: "#E6F1FB",
    avatarTextColor: "#185FA5",
    sessions: [
      {
        id: "s1-a1",
        sessionRef: "Session #1042",
        time: "Today, 9:14 AM",
        status: "completed",
        duration: "2m 34s",
        tokens: 312,
        turns: [
          { role: "user",  text: "Hi, I need to reset my account password.",                                    timestamp: "9:14:02 AM" },
          { role: "agent", text: "Sure! Let me verify your identity first. Can you confirm your email address?", timestamp: "9:14:05 AM" },
          { role: "agent", text: "Identity confirmed. A password reset link has been sent to your inbox.",        timestamp: "9:14:22 AM" },
          { role: "user",  text: "Got it, thanks!",                                                              timestamp: "9:16:36 AM" },
        ],
      },
      {
        id: "s2-a1",
        sessionRef: "Session #1043",
        time: "Yesterday, 3:40 PM",
        status: "completed",
        duration: "3m 10s",
        tokens: 390,
        turns: [
          { role: "user",  text: "My subscription renewal failed yesterday.",                            timestamp: "3:40:05 PM" },
          { role: "agent", text: "I can see the renewal attempt failed due to an expired card on file.", timestamp: "3:40:12 PM" },
          { role: "user",  text: "How do I update my payment method?",                                   timestamp: "3:41:00 PM" },
          { role: "agent", text: "Go to Settings → Billing → Update Payment Method and add a new card.", timestamp: "3:41:10 PM" },
          { role: "user",  text: "Done! It worked now.",                                                 timestamp: "3:43:15 PM" },
        ],
      },
    ],
  },
  {
    id: "booking",
    name: "Booking Agent",
    label: "BA",
    avatarColor: "#E1F5EE",
    avatarTextColor: "#0F6E56",
    sessions: [
      {
        id: "s1-a2",
        sessionRef: "Session #1042",
        time: "Today, 10:02 AM",
        status: "escalated",
        duration: "5m 11s",
        tokens: 489,
        turns: [
          { role: "user",  text: "I want to change my flight booking to next Tuesday.",                                   timestamp: "10:02:10 AM" },
          { role: "agent", text: "Your fare class doesn't allow free date changes. A $120 fee applies. Shall I proceed?", timestamp: "10:02:18 AM" },
          { role: "user",  text: "That's too much. I want to speak to a human agent.",                                    timestamp: "10:05:30 AM" },
          { role: "agent", text: "Understood. Escalating you to a human agent now.",                                      timestamp: "10:07:21 AM" },
        ],
      },
    ],
  },
  {
    id: "billing",
    name: "Billing Agent",
    label: "BL",
    avatarColor: "#FCEBEB",
    avatarTextColor: "#A32D2D",
    sessions: [
      {
        id: "s1-a3",
        sessionRef: "Session #1042",
        time: "Today, 11:47 AM",
        status: "failed",
        duration: "0m 52s",
        tokens: 141,
        turns: [
          { role: "user",  text: "Show me my last 3 invoices please.",                                                                       timestamp: "11:47:00 AM" },
          { role: "error", text: "503 Service Unavailable — billing API timed out after 30s",                                                timestamp: "11:47:33 AM" },
          { role: "agent", text: "I'm unable to retrieve your invoices right now due to a service issue. Please try again in a few minutes.", timestamp: "11:47:52 AM" },
        ],
      },
      {
        id: "s2-a3",
        sessionRef: "Session #1043",
        time: "Yesterday, 3:51 PM",
        status: "completed",
        duration: "1m 48s",
        tokens: 210,
        turns: [
          { role: "user",  text: "I need a receipt for my last payment.",                                  timestamp: "3:51:00 PM" },
          { role: "agent", text: "Your receipt for $99.00 on March 28 has been sent to your email.",       timestamp: "3:51:10 PM" },
          { role: "user",  text: "Thanks!",                                                                timestamp: "3:52:48 PM" },
        ],
      },
    ],
  },
  {
    id: "analytics",
    name: "Analytics Agent",
    label: "AA",
    avatarColor: "#F3EFFE",
    avatarTextColor: "#534AB7",
    sessions: [
      {
        id: "s1-a4",
        sessionRef: "Session #1042",
        time: "Today, 12:01 PM",
        status: "completed",
        duration: "1m 20s",
        tokens: 275,
        turns: [
          { role: "user",  text: "Can you pull last week's sales summary?",                          timestamp: "12:01:00 PM" },
          { role: "agent", text: "Sure! Fetching the sales data for last week.",                     timestamp: "12:01:03 PM" },
          { role: "agent", text: "Total revenue: $48,200 across 312 orders. Growth is up 14% WoW.", timestamp: "12:01:18 PM" },
          { role: "user",  text: "Great, thanks!",                                                  timestamp: "12:02:20 PM" },
        ],
      },
      {
        id: "s2-a4",
        sessionRef: "Session #1043",
        time: "Yesterday, 3:53 PM",
        status: "failed",
        duration: "0m 38s",
        tokens: 88,
        turns: [
          { role: "user",  text: "Show me a breakdown of traffic sources this month.",                          timestamp: "3:53:10 PM" },
          { role: "error", text: "Analytics service unavailable — data pipeline timeout",                       timestamp: "3:53:48 PM" },
          { role: "agent", text: "I'm sorry, the analytics service is temporarily down. Please retry shortly.", timestamp: "3:53:50 PM" },
        ],
      },
    ],
  },
  {
    id: "onboarding",
    name: "Onboarding Agent",
    label: "OA",
    avatarColor: "#FAEEDA",
    avatarTextColor: "#854F0B",
    sessions: [
      {
        id: "s2-a5",
        sessionRef: "Session #1043",
        time: "Yesterday, 3:44 PM",
        status: "active",
        duration: "7m 05s",
        tokens: 620,
        turns: [
          { role: "user",  text: "I just signed up. Where do I start?",                                            timestamp: "3:44:00 PM" },
          { role: "agent", text: "Welcome! I'll walk you through the setup. First, let's configure your workspace.", timestamp: "3:44:08 PM" },
          { role: "user",  text: "Okay, I've set the workspace name.",                                             timestamp: "3:45:30 PM" },
          { role: "agent", text: "Perfect. Next, invite your team members from the Members tab.",                  timestamp: "3:45:40 PM" },
        ],
      },
    ],
  },
];

// ─── Constants ────────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<SessionStatus, { label: string; bg: string; color: string }> = {
  completed: { label: "Completed", bg: "#EAF3DE", color: "#3B6D11" },
  escalated: { label: "Escalated", bg: "#FAEEDA", color: "#854F0B" },
  failed:    { label: "Failed",    bg: "#FCEBEB", color: "#A32D2D" },
  active:    { label: "Active",    bg: "#E6F1FB", color: "#185FA5" },
};

const DOT_COLOR: Record<TurnRole, string> = {
  user:  "#378ADD",
  agent: "#1D9E75",
  error: "#E24B4A",
};

const ROLE_LABEL: Record<TurnRole, string> = {
  user:  "User",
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
      <circle cx="3"  cy="8" r="1.5" fill="currentColor" />
      <circle cx="8"  cy="8" r="1.5" fill="currentColor" />
      <circle cx="13" cy="8" r="1.5" fill="currentColor" />
    </svg>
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
        borderBottom: isLast ? "none" : "0.5px solid #f2efe9",
        position: "relative",
      }}
    >
      <div style={{ paddingTop: 3, flexShrink: 0 }}>
        <div style={{ width: 8, height: 8, borderRadius: "50%", background: DOT_COLOR[turn.role] }} />
      </div>

      {!isLast && (
        <div style={{ position: "absolute", left: 3, top: 22, bottom: -12, width: 1, background: "#ebe8e2" }} />
      )}

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 10, fontWeight: 600, textTransform: "uppercase" as const, letterSpacing: "0.06em", color: "#b4b2a9", marginBottom: 4 }}>
          {ROLE_LABEL[turn.role]}
        </div>
        <div style={{ fontSize: 13, color: turn.role === "error" ? "#A32D2D" : "#2c2c2a", lineHeight: 1.6 }}>
          {turn.text}
        </div>
        <div style={{ fontSize: 10, color: "#c2c0b6", marginTop: 4 }}>{turn.timestamp}</div>
      </div>
    </div>
  );
}

// ─── History Modal ────────────────────────────────────────────────────────────

function HistoryModal({
  agent,
  session,
  onClose,
}: {
  agent: Agent;
  session: SessionEntry;
  onClose: () => void;
}) {
  const status = STATUS_CONFIG[session.status];

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0,
        background: "rgba(28,26,22,0.38)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 1000, padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#ffffff",
          borderRadius: 14,
          border: "0.5px solid #dedad2",
          width: "100%", maxWidth: 500,
          maxHeight: "78vh",
          display: "flex", flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 12px 40px rgba(0,0,0,0.13)",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        {/* Modal header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 16px", borderBottom: "0.5px solid #ede9e2", flexShrink: 0 }}>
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
            <div style={{ fontSize: 13, fontWeight: 600, color: "#1a1a18" }}>
              {agent.name}
            </div>
            <div style={{ fontSize: 11, color: "#888780", marginTop: 2 }}>
              {session.sessionRef} · {session.time}
            </div>
          </div>

          <span style={{ fontSize: 10, fontWeight: 600, padding: "3px 8px", borderRadius: 20, background: status.bg, color: status.color, flexShrink: 0 }}>
            {status.label}
          </span>

          <button
            onClick={onClose}
            style={{
              width: 28, height: 28, borderRadius: "50%",
              border: "0.5px solid #dedad2", background: "#f7f5f0",
              color: "#888780", display: "flex", alignItems: "center",
              justifyContent: "center", cursor: "pointer", flexShrink: 0, padding: 0,
            }}
          >
            <CloseIcon />
          </button>
        </div>

        {/* Scrollable turns */}
        <div style={{ flex: 1, overflowY: "auto", padding: "4px 16px 8px" }}>
          {session.turns.map((turn, i) => (
            <TurnItem key={i} turn={turn} isLast={i === session.turns.length - 1} />
          ))}
        </div>

        {/* Stats footer */}
        <div style={{ display: "flex", borderTop: "0.5px solid #ede9e2", flexShrink: 0 }}>
          {[
            { value: session.turns.length, label: "Turns"    },
            { value: session.tokens,       label: "Tokens"   },
            { value: session.duration,     label: "Duration" },
          ].map((s, i, arr) => (
            <div
              key={s.label}
              style={{
                flex: 1, textAlign: "center" as const, padding: "10px 4px",
                borderRight: i < arr.length - 1 ? "0.5px solid #ede9e2" : "none",
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 600, color: "#1a1a18" }}>{s.value}</div>
              <div style={{ fontSize: 10, color: "#b4b2a9", marginTop: 2 }}>{s.label}</div>
            </div>
          ))}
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
    <div style={{ position: "relative", borderTop: "0.5px solid #f0ede6" }}>
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => e.key === "Enter" && onClick()}
        onMouseEnter={(e) => (e.currentTarget.style.background = "#f7f5f1")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "#faf9f7")}
        style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "9px 14px 9px 40px",
          background: "#faf9f7",
          cursor: "pointer", userSelect: "none",
          transition: "background 0.1s",
        }}
      >
        {/* Step number */}
        <div
          style={{
            width: 18, height: 18, borderRadius: "50%",
            background: "#eae8e2", color: "#888780",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 10, fontWeight: 600, flexShrink: 0,
          }}
        >
          {index + 1}
        </div>

        {/* Session ref */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 500, color: "#2c2c2a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {session.sessionRef}
          </div>
          <div style={{ fontSize: 10, color: "#b4b2a9", marginTop: 1 }}>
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
  { label: "Edit",         icon: "✎"  },
  { label: "Retry agent",  icon: "↺"  },
  { label: "Delete",       icon: "✕", danger: true },
];

function AgentCard({
  agent,
  onSessionClick,
}: {
  agent: Agent;
  onSessionClick: (session: SessionEntry) => void;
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
        background: "#ffffff",
        border: "0.5px solid #dedad2",
        borderRadius: 11,
        overflow: "hidden",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Agent header row */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => e.key === "Enter" && setOpen((o) => !o)}
        onMouseEnter={(e) => (e.currentTarget.style.background = "#faf9f7")}
        onMouseLeave={(e) => (e.currentTarget.style.background = "#ffffff")}
        style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "12px 14px",
          cursor: "pointer", userSelect: "none",
          background: "#ffffff",
          transition: "background 0.12s",
          borderBottom: open ? "0.5px solid #ede9e2" : "none",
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
          <div style={{ fontSize: 13, fontWeight: 600, color: "#1a1a18" }}>
            {agent.name}
          </div>
          <div style={{ fontSize: 11, color: "#888780", marginTop: 2 }}>
            {agent.sessions.length} session{agent.sessions.length !== 1 ? "s" : ""} · {totalTokens} tokens
          </div>
        </div>

        {/* Completed pill */}
        <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 8px", borderRadius: 20, background: "#EAF3DE", color: "#3B6D11", flexShrink: 0 }}>
          {completedCount}/{agent.sessions.length} done
        </span>

        {/* 3-dots button */}
        <button
          onClick={handleDotsClick}
          onMouseEnter={(e) => (e.currentTarget.style.background = "#eae8e2")}
          onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          style={{
            width: 26, height: 26, borderRadius: 6,
            border: "none", background: "transparent",
            color: "#b4b2a9",
            display: "flex", alignItems: "center", justifyContent: "center",
            cursor: "pointer", flexShrink: 0,
            transition: "background 0.1s",
            padding: 0,
          }}
          title="More options"
        >
          <DotsIcon />
        </button>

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
              background: "#ffffff",
              border: "0.5px solid #dedad2",
              borderRadius: 8,
              boxShadow: "0 4px 16px rgba(0,0,0,0.10)",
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
                onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }}
                onMouseEnter={(e) => (e.currentTarget.style.background = item.danger ? "#fff5f5" : "#faf9f7")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "#ffffff")}
                style={{
                  display: "flex", alignItems: "center", gap: 8,
                  padding: "8px 12px",
                  fontSize: 12, fontWeight: 500,
                  color: item.danger ? "#A32D2D" : "#2c2c2a",
                  cursor: "pointer",
                  background: "#ffffff",
                  borderTop: i === AGENT_MENU_ITEMS.length - 1 ? "0.5px solid #f0ede6" : "none",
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

export default function AgentHistory({ agents = AGENTS }: { agents?: Agent[] }) {
  const [selected, setSelected] = useState<{ agent: Agent; session: SessionEntry } | null>(null);

  return (
    <div style={{ padding: "16px 0", display: "flex", flexDirection: "column", gap: 8, fontFamily: "system-ui, -apple-system, sans-serif" }}>
      {/* Section label */}
      <div style={{ fontSize: 11, fontWeight: 600, color: "#b4b2a9", letterSpacing: "0.07em", textTransform: "uppercase", paddingBottom: 6 }}>
        Agent history — {agents.length} agent{agents.length !== 1 ? "s" : ""}
      </div>

      {/* Agent cards */}
      {agents.map((agent) => (
        <AgentCard
          key={agent.id}
          agent={agent}
          onSessionClick={(session) => setSelected({ agent, session })}
        />
      ))}

      {/* History modal */}
      {selected && (
        <HistoryModal
          agent={selected.agent}
          session={selected.session}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

// ─── Re-exports ───────────────────────────────────────────────────────────────
export type { Agent, SessionEntry, Turn, TurnRole, SessionStatus };