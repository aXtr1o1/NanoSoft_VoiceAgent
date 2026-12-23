"use client";

import { useEffect, useMemo, useState } from "react";
import FilterDropdown from "./FilterDropdown";
import ConfirmModal from "./ConfirmModal";
import {
  AdminAgent,
  CreditAccount,
  Organisation,
  buildAgentShareUrl,
  getCreditStatus,
} from "./types";

type AgentsListViewProps = {
  backendUrl: string;
  deployedBaseUrl: string;
  organisations: Organisation[];
  agents: AdminAgent[];
  creditMap: Record<string, CreditAccount>;
  isLoading: boolean;
  inspectedAgent: AdminAgent | null;
  onInspectAgent: (agent: AdminAgent | null) => void;
  onCreateAgent: () => void;
  onEditAgent: (agent: AdminAgent) => void;
  onDeleteAgent: (agentId: string, userId: string) => void;
  onToggleStatus: (agent: AdminAgent) => void;
  onAllocateCredits: (agentId: string) => void;
};

function formatRelativeTime(iso: string): string {
  if (!iso) return "No activity";
  const hasTz = /([zZ]|[+-]\d{2}:\d{2})$/.test(iso.trim());
  const parsed = new Date(hasTz ? iso.trim() : `${iso.trim()}Z`).getTime();
  if (Number.isNaN(parsed)) return "No activity";
  const diffMs = Date.now() - parsed;
  if (diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days > 1 ? "s" : ""} ago`;
}

function buildPurpleCurve(
  points: number[],
  width: number,
  height: number
): { line: string; area: string; coords: Array<{ x: number; y: number }> } {
  if (points.length === 0) return { line: "", area: "", coords: [] };
  const max = Math.max(1, ...points);
  const padTop = 14;
  const padBottom = 10;
  const usableH = height - padTop - padBottom;
  const stepX = points.length > 1 ? width / (points.length - 1) : width;
  const coords = points.map((v, i) => ({
    x: i * stepX,
    y: padTop + usableH - (v / max) * usableH,
  }));
  let line = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    line += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L 0 ${height} Z`;
  return { line, area, coords };
}

type AgentAnalyticsPoint = {
  key: string;
  label: string;
  calls: number;
  duration_seconds: number;
  credits: number;
};

type AgentAnalyticsRow = {
  agent_id: string;
  last_activity?: string | null;
};

type AgentAnalyticsSummary = {
  total_calls: number;
  successful_calls: number;
  failed_calls: number;
  total_duration_seconds: number;
  avg_call_duration_seconds: number;
  total_credits_used: number;
  per_agent?: AgentAnalyticsRow[];
  timeseries: AgentAnalyticsPoint[];
};

function formatMMSS(secs: number): string {
  const s = Math.max(0, Math.round(secs || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export default function AgentsListView({
  backendUrl,
  deployedBaseUrl,
  organisations,
  agents,
  creditMap,
  isLoading,
  inspectedAgent,
  onInspectAgent,
  onCreateAgent,
  onEditAgent,
  onDeleteAgent,
  onToggleStatus,
  onAllocateCredits,
}: AgentsListViewProps) {
  const [search, setSearch] = useState("");
  const [orgFilter, setOrgFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "paused">("all");
  const [creditFilter, setCreditFilter] = useState<"all" | "healthy" | "low" | "exhausted">("all");
  const [dateFilter, setDateFilter] = useState<"30d" | "7d" | "all">("all");
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteAgent, setConfirmDeleteAgent] = useState<AdminAgent | null>(null);
  const [monitorTab, setMonitorTab] = useState<"overview" | "calls" | "credits" | "settings">("overview");
  const [usageMetric, setUsageMetric] = useState<"credits" | "calls" | "duration">("credits");
  const [agentAnalytics, setAgentAnalytics] = useState<AgentAnalyticsSummary | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!inspectedAgent || !backendUrl) {
      setAgentAnalytics(null);
      return;
    }
    const params = new URLSearchParams({
      agent_id: inspectedAgent.id,
      range: "14d",
    });
    fetch(`${backendUrl}/analytics/summary?${params.toString()}`, {
      headers: { "ngrok-skip-browser-warning": "true" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setAgentAnalytics(data))
      .catch(() => setAgentAnalytics(null));
  }, [inspectedAgent, backendUrl]);

  const filteredAgents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents.filter((a) => {
      if (orgFilter !== "all" && a.user_id !== orgFilter) return false;
      if (statusFilter === "active" && a.is_active === false) return false;
      if (statusFilter === "paused" && a.is_active !== false) return false;
      if (creditFilter !== "all") {
        const c = creditMap[a.id];
        if (!c || getCreditStatus(c) !== creditFilter) return false;
      }
      if (dateFilter !== "all") {
        const days = dateFilter === "7d" ? 7 : 30;
        const cutoff = Date.now() - days * 86400000;
        if (new Date(a.updated_at).getTime() < cutoff) return false;
      }
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.elevenlabs_agent_id.toLowerCase().includes(q) ||
        (a.organisation_name || "").toLowerCase().includes(q)
      );
    });
  }, [agents, search, orgFilter, statusFilter, creditFilter, dateFilter, creditMap]);

  const totalPages = Math.max(1, Math.ceil(filteredAgents.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedAgents = filteredAgents.slice((safePage - 1) * pageSize, safePage * pageSize);

  const copyLink = async (agent: AdminAgent) => {
    const url = buildAgentShareUrl(deployedBaseUrl, agent.elevenlabs_agent_id, agent.user_id);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(agent.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  // ── Individual Agent Monitoring View (Figma Page 6, minus SIP) ─────────────
  if (inspectedAgent) {
    const c = creditMap[inspectedAgent.id];
    const shareUrl = buildAgentShareUrl(
      deployedBaseUrl,
      inspectedAgent.elevenlabs_agent_id,
      inspectedAgent.user_id
    );
    const pctRemaining = c && c.allocated > 0 ? Math.round((c.remaining / c.allocated) * 100) : 0;
    const pts = agentAnalytics?.timeseries || [];
    const seriesValues = pts.map((p) =>
      usageMetric === "credits"
        ? Number(p.credits.toFixed(2))
        : usageMetric === "calls"
          ? p.calls
          : Math.round(p.duration_seconds)
    );
    const purpleCurve = buildPurpleCurve(seriesValues, 520, 160);
    const totalCalls = agentAnalytics?.total_calls ?? 0;
    const successCalls = agentAnalytics?.successful_calls ?? 0;
    const successRate = totalCalls > 0 ? Number(((successCalls / totalCalls) * 100).toFixed(1)) : 0;
    const circumference = 2 * Math.PI * 46;
    const successDash = `${((successRate / 100) * circumference).toFixed(1)} ${circumference.toFixed(1)}`;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <button
              onClick={() => onInspectAgent(null)}
              style={{
                padding: "7px 11px",
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                color: "var(--fg)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              ← Agents
            </button>
            <div>
              <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em" }}>
                {inspectedAgent.name}
              </h1>
              <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 2 }}>
                {inspectedAgent.elevenlabs_agent_id} · {inspectedAgent.organisation_name || "Organisation"} ·{" "}
                {inspectedAgent.agent_type === "service_provider" ? "Service Provider" : "Complaint (FM)"}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <button
              onClick={() => onToggleStatus(inspectedAgent)}
              style={{
                padding: "7px 12px",
                borderRadius: 9,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                color: inspectedAgent.is_active !== false ? "var(--status-green)" : "var(--muted)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              ● {inspectedAgent.is_active !== false ? "Agent active" : "Agent paused"}
            </button>
            <button
              onClick={() => onEditAgent(inspectedAgent)}
              style={{
                padding: "7px 12px",
                borderRadius: 9,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                color: "var(--fg)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Edit agent
            </button>
            <button
              onClick={() => onAllocateCredits(inspectedAgent.id)}
              style={{
                padding: "7px 14px",
                borderRadius: 9,
                border: "none",
                background: "var(--btn-primary-bg)",
                color: "var(--btn-primary-fg)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              + Add credits
            </button>
          </div>
        </div>

        {shareUrl && (
          <div
            className="panel"
            style={{
              padding: "10px 14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              Public Voice Agent Link:{" "}
              <a href={shareUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--fg)", textDecoration: "underline", fontWeight: 600 }}>
                {shareUrl}
              </a>
            </div>
            <button
              onClick={() => copyLink(inspectedAgent)}
              title={copiedId === inspectedAgent.id ? "Copied" : "Copy link"}
              aria-label={copiedId === inspectedAgent.id ? "Copied" : "Copy link"}
              style={{
                width: 30,
                height: 30,
                borderRadius: 7,
                border: "1px solid var(--border)",
                background: "var(--surface-2)",
                color: copiedId === inspectedAgent.id ? "#4ade80" : "var(--fg)",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              {copiedId === inspectedAgent.id ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              )}
            </button>
          </div>
        )}

        <div style={{ display: "flex", gap: 18, borderBottom: "1px solid var(--border)" }}>
          {(["overview", "calls", "credits", "settings"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setMonitorTab(tab)}
              style={{
                padding: "8px 2px 10px",
                border: "none",
                borderBottom: monitorTab === tab ? "2px solid var(--fg)" : "2px solid transparent",
                background: "transparent",
                color: monitorTab === tab ? "var(--fg)" : "var(--muted-2)",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                textTransform: "capitalize",
              }}
            >
              {tab}
            </button>
          ))}
        </div>

        {monitorTab === "overview" && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
              {[
                { dot: "#06b6d4", label: "TOTAL CREDITS ALLOCATED", value: (c?.allocated ?? 0).toLocaleString() },
                { dot: "#8b5cf6", label: "CREDITS CONSUMED", value: (c?.consumed ?? 0).toLocaleString() },
                { dot: "#22c55e", label: "REMAINING CREDITS", value: (c?.remaining ?? 0).toLocaleString(), bar: pctRemaining },
                { dot: "#ec4899", label: "ATTACHED KBS", value: String(inspectedAgent.knowledge_base_ids?.length || 0) },
                { dot: null, label: "LANGUAGE", value: (inspectedAgent.language || "en").toUpperCase() },
                { dot: null, label: "SELECTED LLM", value: inspectedAgent.selected_llm || "Default" },
                { dot: "#22c55e", label: "AGENT STATUS", value: inspectedAgent.is_active !== false ? "Active" : "Inactive" },
                {
                  dot: null,
                  label: "LAST ACTIVITY",
                  value: formatRelativeTime(
                    agentAnalytics?.per_agent?.find((r) => r.agent_id === inspectedAgent.id)?.last_activity ||
                      inspectedAgent.updated_at
                  ),
                },
              ].map((m) => (
                <div key={m.label} className="panel" style={{ padding: "14px 16px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10.5, fontWeight: 600, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
                    {m.dot && <span style={{ width: 6, height: 6, borderRadius: "50%", background: m.dot, display: "inline-block" }} />}
                    {m.label}
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 700, marginTop: 6 }}>{m.value}</div>
                  {typeof m.bar === "number" && (
                    <div style={{ height: 4, borderRadius: 99, background: "rgba(255,255,255,0.06)", marginTop: 8, overflow: "hidden" }}>
                      <div style={{ width: `${m.bar}%`, height: "100%", background: "#22c55e" }} />
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(240px, 1fr)", gap: 14 }}>
              <div className="panel" style={{ padding: 18 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 600 }}>Usage over time</div>
                    <div style={{ fontSize: 12, color: "var(--muted-2)" }}>
                      {usageMetric === "credits" ? "Credits consumed" : usageMetric === "calls" ? "Total calls" : "Call duration (seconds)"} · weekly
                    </div>
                  </div>
                  <div style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: 8, padding: 2 }}>
                    {(["credits", "calls", "duration"] as const).map((t) => (
                      <button
                        key={t}
                        onClick={() => setUsageMetric(t)}
                        style={{
                          padding: "4px 9px",
                          borderRadius: 6,
                          border: "none",
                          background: usageMetric === t ? "var(--surface-2)" : "transparent",
                          color: usageMetric === t ? "var(--fg)" : "var(--muted-2)",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          textTransform: "capitalize",
                        }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div
                  style={{ width: "100%", height: 175, position: "relative" }}
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  <svg viewBox="0 0 520 160" preserveAspectRatio="none" style={{ width: "100%", height: 148, display: "block", overflow: "visible" }}>
                    <defs>
                      <linearGradient id="purpleAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.38" />
                        <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    {[30, 68, 106, 144].map((y) => (
                      <line key={y} x1="0" y1={y} x2="520" y2={y} stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                    ))}
                    <path d={purpleCurve.area} fill="url(#purpleAreaGrad)" />
                    <path d={purpleCurve.line} fill="none" stroke="#a855f7" strokeWidth="2.5" strokeLinecap="round" />
                    {hoverIdx !== null && purpleCurve.coords[hoverIdx] && (
                      <line
                        x1={purpleCurve.coords[hoverIdx].x}
                        y1={0}
                        x2={purpleCurve.coords[hoverIdx].x}
                        y2={160}
                        stroke="rgba(168,85,247,0.5)"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                      />
                    )}
                  </svg>
                  {pts.length > 0 && (
                    <div style={{ position: "absolute", inset: "0 0 24px 0", display: "flex" }}>
                      {pts.map((_, idx) => (
                        <div
                          key={idx}
                          onMouseEnter={() => setHoverIdx(idx)}
                          style={{ flex: 1, height: "100%", cursor: "crosshair" }}
                        />
                      ))}
                    </div>
                  )}
                  {hoverIdx !== null && pts[hoverIdx] && purpleCurve.coords[hoverIdx] && (() => {
                    const pt = pts[hoverIdx];
                    const coord = purpleCurve.coords[hoverIdx];
                    const leftPct = (coord.x / 520) * 100;
                    const topPct = (coord.y / 160) * 100;
                    const alignRight = leftPct > 68;
                    return (
                      <>
                        <div
                          style={{
                            position: "absolute",
                            left: `${leftPct}%`,
                            top: `calc(${topPct}% * 0.84)`,
                            transform: "translate(-50%, -50%)",
                            width: 9,
                            height: 9,
                            borderRadius: "50%",
                            background: "#a855f7",
                            border: "2px solid var(--bg)",
                            boxShadow: "0 0 0 4px rgba(168,85,247,0.24)",
                            pointerEvents: "none",
                          }}
                        />
                        <div
                          style={{
                            position: "absolute",
                            top: 6,
                            left: alignRight ? undefined : `min(calc(${leftPct}% + 10px), calc(100% - 155px))`,
                            right: alignRight ? `calc(${100 - leftPct}% + 10px)` : undefined,
                            minWidth: 140,
                            padding: "8px 10px",
                            borderRadius: 9,
                            border: "1px solid var(--border)",
                            background: "var(--surface)",
                            boxShadow: "var(--shadow)",
                            pointerEvents: "none",
                            zIndex: 10,
                            fontSize: 11.5,
                            display: "flex",
                            flexDirection: "column",
                            gap: 3,
                          }}
                        >
                          <div style={{ fontWeight: 700, color: "var(--fg)", marginBottom: 2 }}>{pt.label}</div>
                          <div style={{ display: "flex", justifyContent: "space-between" }}>
                            <span style={{ color: "var(--muted)" }}>Credits</span>
                            <strong style={{ color: "#c084fc" }}>{pt.credits.toFixed(2)}</strong>
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between" }}>
                            <span style={{ color: "var(--muted)" }}>Calls</span>
                            <strong>{pt.calls}</strong>
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between" }}>
                            <span style={{ color: "var(--muted)" }}>Duration</span>
                            <strong>{formatMMSS(pt.duration_seconds)}</strong>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted-2)", marginTop: 4 }}>
                    {pts.map((pt, idx) => (
                      <span key={pt.key} style={{ color: hoverIdx === idx ? "var(--fg)" : "var(--muted-2)", fontWeight: hoverIdx === idx ? 600 : 400 }}>
                        {pt.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="panel" style={{ padding: 18, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ width: "100%", fontSize: 15, fontWeight: 600 }}>Call outcomes</div>
                <svg width="128" height="128" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r="46" fill="none" stroke={totalCalls > 0 ? "rgba(239,68,68,0.28)" : "rgba(255,255,255,0.08)"} strokeWidth="11" />
                  <circle
                    cx="60"
                    cy="60"
                    r="46"
                    fill="none"
                    stroke="#22c55e"
                    strokeWidth="11"
                    strokeDasharray={successDash}
                    strokeLinecap="round"
                    transform="rotate(-90 60 60)"
                  />
                  <text x="60" y="58" textAnchor="middle" fill="var(--fg)" fontSize="18" fontWeight="700">{successRate}%</text>
                  <text x="60" y="74" textAnchor="middle" fill="var(--muted-2)" fontSize="10">success</text>
                </svg>
                <div style={{ width: "100%", display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--muted)" }}>
                  <span><span style={{ color: "#22c55e" }}>●</span> Successful ({successCalls}/{totalCalls})</span>
                  <strong>{successRate}%</strong>
                </div>
              </div>
            </div>
          </>
        )}

        {monitorTab === "calls" && (
          <div className="panel" style={{ padding: 20, fontSize: 13, color: "var(--muted)" }}>
            Open <strong>Usage &amp; History</strong> in the sidebar to inspect full call transcripts and extracted FM/B2C fields for this organisation.
          </div>
        )}

        {monitorTab === "credits" && (
          <div className="panel" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>Credit Summary</div>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>
              Allocated: <strong>{(c?.allocated ?? 0).toLocaleString()}</strong> · Consumed:{" "}
              <strong>{(c?.consumed ?? 0).toLocaleString()}</strong> · Remaining:{" "}
              <strong>{(c?.remaining ?? 0).toLocaleString()}</strong>
            </div>
          </div>
        )}

        {monitorTab === "settings" && (
          <div className="panel" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 13 }}>
              <strong>ElevenLabs Agent ID:</strong>{" "}
              <code style={{ color: "var(--muted)" }}>{inspectedAgent.elevenlabs_agent_id}</code>
            </div>
            <div style={{ fontSize: 13 }}>
              <strong>Admin Custom Prompt:</strong>
              <pre
                style={{
                  marginTop: 6,
                  padding: 12,
                  borderRadius: 8,
                  background: "var(--surface-2)",
                  color: "var(--muted)",
                  whiteSpace: "pre-wrap",
                  fontSize: 12,
                }}
              >
                {inspectedAgent.system_prompt}
              </pre>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Agents List View (Figma Page 4 Exact Match) ────────────────────────────
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
      {/* Header */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em" }}>
            Agents
          </h1>
          <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>
            Create, view, edit and manage all voice agents
          </p>
        </div>
        <button
          onClick={onCreateAgent}
          style={{
            padding: "8px 16px",
            borderRadius: 9,
            border: "none",
            background: "var(--btn-primary-bg)",
            color: "var(--btn-primary-fg)",
            fontWeight: 600,
            fontSize: 12.5,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          + Create Agent
        </button>
      </div>

      {/* Single-Row Filter Bar */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <div style={{ position: "relative", flex: "1 1 220px", minWidth: 200 }}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--muted-2)", pointerEvents: "none" }}
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search by agent name, ID, link or organisation..."
            style={{
              width: "100%",
              padding: "8px 12px 8px 34px",
              borderRadius: 9,
              border: "1px solid var(--border)",
              background: "var(--surface)",
              color: "var(--fg)",
              fontSize: 12.5,
            }}
          />
        </div>

        <FilterDropdown
          value={orgFilter}
          onChange={(val) => { setOrgFilter(val); setPage(1); }}
          prefix="Organisation"
          minWidth={145}
          options={[
            { value: "all", label: "Organisation: All" },
            ...organisations.map((o) => ({ value: o.id, label: o.name })),
          ]}
        />

        <FilterDropdown
          value={statusFilter}
          onChange={(val) => { setStatusFilter(val as any); setPage(1); }}
          minWidth={118}
          options={[
            { value: "all", label: "Status: All" },
            { value: "active", label: "Status: Active" },
            { value: "paused", label: "Status: Inactive" },
          ]}
        />

        <FilterDropdown
          value={creditFilter}
          onChange={(val) => { setCreditFilter(val as any); setPage(1); }}
          minWidth={122}
          options={[
            { value: "all", label: "Credits: All" },
            { value: "healthy", label: "Credits: Healthy" },
            { value: "low", label: "Credits: Low" },
            { value: "exhausted", label: "Credits: Exhausted" },
          ]}
        />

        <FilterDropdown
          value={dateFilter}
          onChange={(val) => { setDateFilter(val as any); setPage(1); }}
          minWidth={122}
          options={[
            { value: "all", label: "All time" },
            { value: "30d", label: "Last 30 days" },
            { value: "7d", label: "Last 7 days" },
          ]}
        />
      </div>

      {/* Agents Table (edge-to-edge inside card) */}
      <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left", color: "var(--muted-2)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                <th style={{ padding: "12px 18px" }}>Agent</th>
                <th style={{ padding: "12px 14px" }}>Organisation</th>
                <th style={{ padding: "12px 14px" }}>Public Link</th>
                <th style={{ padding: "12px 14px" }}>Status</th>
                <th style={{ padding: "12px 14px" }}>Credits Remaining</th>
                <th style={{ padding: "12px 14px" }}>Last Activity</th>
                <th style={{ padding: "12px 18px", textAlign: "right" }}></th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                [0, 1, 2, 3].map((row) => (
                  <tr key={row} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "14px 18px" }}><div className="saas-skeleton" style={{ height: 14, width: 130 }} /></td>
                    <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 14, width: 100 }} /></td>
                    <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 14, width: 90 }} /></td>
                    <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 20, width: 68, borderRadius: 999 }} /></td>
                    <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 14, width: 96 }} /></td>
                    <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 14, width: 64 }} /></td>
                    <td style={{ padding: "14px 18px", textAlign: "right" }}><div className="saas-skeleton" style={{ height: 26, width: 96, marginLeft: "auto" }} /></td>
                  </tr>
                ))
              ) : pagedAgents.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: "44px 24px", textAlign: "center" }}>
                    <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 10, maxWidth: 340 }}>
                      <div style={{ width: 40, height: 40, borderRadius: 12, background: "var(--surface-2)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)" }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                          <rect x="4" y="7" width="16" height="12" rx="3" />
                          <circle cx="9.5" cy="13" r="1" fill="currentColor" />
                          <circle cx="14.5" cy="13" r="1" fill="currentColor" />
                          <path d="M12 7V4" />
                        </svg>
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 600, color: "var(--fg)" }}>No agents found</div>
                      <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Create a voice agent for one of your organisations or adjust your filters.</div>
                      <button
                        type="button"
                        onClick={onCreateAgent}
                        style={{
                          marginTop: 4,
                          padding: "8px 14px",
                          borderRadius: 9,
                          border: "none",
                          background: "var(--btn-primary-bg)",
                          color: "var(--btn-primary-fg)",
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        + Create Agent
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                pagedAgents.map((agent) => {
                  const c = creditMap[agent.id];
                  const pct = c && c.allocated > 0 ? Math.round((c.remaining / c.allocated) * 100) : 0;
                  const barColor = pct <= 0 ? "#ef4444" : pct <= 25 ? "#f59e0b" : "#06b6d4";
                  const shareUrl = buildAgentShareUrl(
                    deployedBaseUrl,
                    agent.elevenlabs_agent_id,
                    agent.user_id
                  );

                  return (
                    <tr key={agent.id} className="saas-row" style={{ borderBottom: "1px solid var(--border)" }}>
                      <td style={{ padding: "13px 18px" }}>
                        <div style={{ fontWeight: 600, color: "var(--fg)" }}>{agent.name}</div>
                        <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 2 }}>
                          {agent.elevenlabs_agent_id}
                        </div>
                      </td>
                      <td style={{ padding: "13px 14px", color: "var(--fg)" }}>
                        <div>{agent.organisation_name || "—"}</div>
                      </td>
                      <td style={{ padding: "13px 14px" }}>
                        {shareUrl ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <a
                              href={shareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ fontSize: 12, color: "var(--fg)", textDecoration: "none", fontWeight: 500 }}
                            >
                              Launch
                            </a>
                            <button
                              onClick={() => copyLink(agent)}
                              title={copiedId === agent.id ? "Copied" : "Copy link"}
                              aria-label={copiedId === agent.id ? "Copied" : "Copy link"}
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: 6,
                                border: "1px solid var(--border)",
                                background: "var(--surface-2)",
                                color: copiedId === agent.id ? "#4ade80" : "var(--muted)",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              {copiedId === agent.id ? (
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              ) : (
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                </svg>
                              )}
                            </button>
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td style={{ padding: "13px 14px" }}>
                        <button
                          onClick={() => onToggleStatus(agent)}
                          style={{
                            padding: "4px 10px",
                            borderRadius: 999,
                            border: "none",
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: "pointer",
                            background:
                              agent.is_active !== false
                                ? "rgba(34,197,94,0.12)"
                                : "rgba(148,163,184,0.14)",
                            color: agent.is_active !== false ? "var(--status-green)" : "var(--muted-2)",
                          }}
                        >
                          ● {agent.is_active !== false ? "Active" : "Inactive"}
                        </button>
                      </td>
                      <td style={{ padding: "13px 14px", minWidth: 165 }}>
                        <div style={{ height: 4, borderRadius: 99, background: "var(--border)", overflow: "hidden", marginBottom: 6 }}>
                          <div style={{ width: `${pct}%`, height: "100%", background: barColor }} />
                        </div>
                        <div style={{ fontSize: 12, color: barColor, fontWeight: 600 }}>
                          {(c?.remaining ?? 0).toLocaleString()} / {(c?.allocated ?? 0).toLocaleString()}
                        </div>
                      </td>
                      <td style={{ padding: "13px 14px", color: "var(--muted)", fontSize: 12.5 }}>
                        {formatRelativeTime(agent.updated_at)}
                      </td>
                      <td style={{ padding: "13px 18px", textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button
                            onClick={() => onInspectAgent(agent)}
                            title="Monitor agent"
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 8,
                              border: "1px solid var(--border)",
                              background: "var(--surface-2)",
                              color: "var(--fg)",
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                          </button>
                          <button
                            onClick={() => onEditAgent(agent)}
                            title="Edit agent"
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 8,
                              border: "1px solid var(--border)",
                              background: "transparent",
                              color: "var(--fg)",
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                          </button>
                          <button
                            onClick={() => setConfirmDeleteAgent(agent)}
                            title="Delete agent"
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 8,
                              border: "1px solid rgba(239,68,68,0.28)",
                              background: "transparent",
                              color: "#f87171",
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div
          style={{
            padding: "12px 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 12,
            color: "var(--muted-2)",
          }}
        >
          <span>
            Showing {filteredAgents.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
            {Math.min(safePage * pageSize, filteredAgents.length)} of {filteredAgents.length} agents
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                onClick={() => setPage(p)}
                style={{
                  minWidth: 28,
                  height: 28,
                  borderRadius: 7,
                  border: "1px solid var(--border)",
                  background: p === safePage ? "var(--btn-primary-bg)" : "var(--surface-2)",
                  color: p === safePage ? "var(--btn-primary-fg)" : "var(--muted)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      </div>
      <ConfirmModal
        open={Boolean(confirmDeleteAgent)}
        title="Delete voice agent"
        description={`Delete "${confirmDeleteAgent?.name || ""}" from ElevenLabs and the platform? This action cannot be undone.`}
        confirmLabel="Delete agent"
        danger
        onConfirm={async () => {
          if (confirmDeleteAgent) {
            await onDeleteAgent(confirmDeleteAgent.id, confirmDeleteAgent.user_id);
          }
          setConfirmDeleteAgent(null);
        }}
        onCancel={() => setConfirmDeleteAgent(null)}
      />
    </div>
  );
}
