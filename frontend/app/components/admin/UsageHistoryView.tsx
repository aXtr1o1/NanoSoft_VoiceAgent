"use client";

import { useEffect, useMemo, useState } from "react";
import FilterDropdown from "./FilterDropdown";
import AgentHistory from "../Histroy";
import { AdminAgent, CreditAccount, CreditTx, Organisation } from "./types";

type AgentAnalyticsRow = {
  agent_id: string;
  agent_name: string;
  organization_id: string;
  calls: number;
  successful_calls: number;
  failed_calls: number;
  duration_seconds: number;
  avg_duration_seconds: number;
  requests: number;
  credits_used: number;
  last_activity?: string | null;
};

type AnalyticsPoint = {
  key: string;
  label: string;
  calls: number;
  duration_seconds: number;
  credits: number;
};

type AnalyticsSummary = {
  range: string;
  total_calls: number;
  calls_today: number;
  successful_calls: number;
  failed_calls: number;
  total_duration_seconds: number;
  avg_call_duration_seconds: number;
  total_credits_used: number;
  per_agent: AgentAnalyticsRow[];
  timeseries: AnalyticsPoint[];
};

function formatDurationHM(totalSecs: number): string {
  const s = Math.max(0, Math.round(totalSecs || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  return `${hrs}h ${String(mins).padStart(2, "0")}m`;
}

function formatDurationMMSS(totalSecs: number): string {
  const s = Math.max(0, Math.round(totalSecs || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

type UsageHistoryViewProps = {
  backendUrl?: string;
  userId: string;
  organisations: Organisation[];
  agents: AdminAgent[];
  creditMap: Record<string, CreditAccount>;
  transactions: CreditTx[];
};

function buildTrendPath(
  values: number[],
  width: number,
  height: number
): { line: string; area: string; coords: Array<{ x: number; y: number }> } {
  if (values.length === 0) return { line: "", area: "", coords: [] };
  const max = Math.max(1, ...values);
  const padTop = 14;
  const padBottom = 10;
  const usableH = height - padTop - padBottom;
  const stepX = values.length > 1 ? width / (values.length - 1) : width;
  const pts = values.map((v, i) => ({
    x: i * stepX,
    y: padTop + usableH - (v / max) * usableH,
  }));
  let line = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    line += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${height} L 0 ${height} Z`;
  return { line, area, coords: pts };
}

export default function UsageHistoryView({
  backendUrl = "",
  userId,
  organisations,
  agents,
  creditMap,
  transactions,
}: UsageHistoryViewProps) {
  const [orgFilter, setOrgFilter] = useState<string>("all");
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [dateRange, setDateRange] = useState<"30d" | "7d" | "14d">("30d");
  const [txTypeFilter, setTxTypeFilter] = useState<"all" | "allocation" | "consumption">("all");
  const [showTranscripts, setShowTranscripts] = useState(false);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!backendUrl) {
      setAnalytics(null);
      return;
    }
    const params = new URLSearchParams({ range: dateRange });
    if (orgFilter && orgFilter !== "all") params.set("organization_id", orgFilter);
    if (agentFilter && agentFilter !== "all") params.set("agent_id", agentFilter);
    fetch(`${backendUrl}/analytics/summary?${params.toString()}`, {
      headers: { "ngrok-skip-browser-warning": "true" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setAnalytics(data))
      .catch(() => setAnalytics(null));
  }, [backendUrl, orgFilter, agentFilter, dateRange]);

  const filteredAgents = useMemo(() => {
    return agents.filter((a) => {
      if (orgFilter !== "all" && a.user_id !== orgFilter) return false;
      if (agentFilter !== "all" && a.id !== agentFilter) return false;
      return true;
    });
  }, [agents, orgFilter, agentFilter]);

  const usageRows = useMemo(() => {
    const byAgent = new Map<string, AgentAnalyticsRow>();
    (analytics?.per_agent || []).forEach((row) => byAgent.set(row.agent_id, row));
    return filteredAgents.map((a) => {
      const row = byAgent.get(a.id);
      const calls = row?.calls ?? 0;
      const success = row?.successful_calls ?? 0;
      const failed = row?.failed_calls ?? 0;
      const dur = row?.duration_seconds ?? 0;
      const avgDur = row?.avg_duration_seconds ?? 0;
      const requests = row?.requests ?? 0;
      const credits = row?.credits_used ?? 0;
      return {
        agent: a,
        calls,
        success,
        failed,
        durationLabel: formatDurationHM(dur),
        requests,
        credits,
        avgCall: formatDurationMMSS(avgDur),
      };
    });
  }, [filteredAgents, analytics]);

  const summary = useMemo(() => {
    const calls = analytics?.total_calls ?? 0;
    const success = analytics?.successful_calls ?? 0;
    const failed = analytics?.failed_calls ?? 0;
    const credits = analytics?.total_credits_used ?? 0;
    const totalSecs = analytics?.total_duration_seconds ?? 0;
    const requests = usageRows.reduce((acc, r) => acc + r.requests, 0);
    const successRate = calls > 0 ? ((success / calls) * 100).toFixed(1) : "0.0";
    const totalAllocated = filteredAgents.reduce((acc, a) => acc + (creditMap[a.id]?.allocated ?? 0), 0);
    const consumedPct = totalAllocated > 0 ? Math.round((credits / totalAllocated) * 100) : 0;
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    return {
      calls,
      success,
      failed,
      successRate,
      durationLabel: `${hrs}h ${mins}m`,
      totalSecs,
      requests,
      credits,
      consumedPct,
    };
  }, [analytics, usageRows, filteredAgents, creditMap]);

  const trendSeries = useMemo(() => {
    const pts = analytics?.timeseries || [];
    const values = pts.map((p) => p.credits);
    if (values.length === 0) {
      return { pts: [] as AnalyticsPoint[], labels: [] as string[], line: "", area: "", coords: [] as Array<{ x: number; y: number }> };
    }
    return { pts, labels: pts.map((p) => p.label), ...buildTrendPath(values, 760, 150) };
  }, [analytics]);

  const filteredTx = useMemo(() => {
    const allowedAgentIds = new Set(filteredAgents.map((a) => a.id));
    return transactions.filter((tx) => {
      if (txTypeFilter === "allocation" && tx.type !== "allocation") return false;
      if (txTypeFilter === "consumption" && tx.type !== "consumption") return false;
      if (agentFilter !== "all" && tx.agentId !== agentFilter) return false;
      if (orgFilter !== "all" && !allowedAgentIds.has(tx.agentId)) return false;
      return true;
    });
  }, [transactions, txTypeFilter, agentFilter, orgFilter, filteredAgents]);

  const handleExportCsv = () => {
    const rows = [
      ["Agent", "Organisation", "Calls", "Success", "Failed", "Duration", "Requests", "Credits", "Avg Call"],
      ...usageRows.map((r) => [
        r.agent.name,
        r.agent.organisation_name || "",
        String(r.calls),
        String(r.success),
        String(r.failed),
        r.durationLabel,
        String(r.requests),
        String(r.credits),
        r.avgCall,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "usage-history.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  if (showTranscripts) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--fg)", margin: 0 }}>
              Conversation Transcripts
            </h1>
            <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>
              Detailed call transcripts and data collection records
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowTranscripts(false)}
            style={{
              padding: "8px 14px",
              borderRadius: 9,
              border: "1px solid var(--border)",
              background: "var(--surface)",
              color: "var(--fg)",
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            ← Back to Usage & History
          </button>
        </div>
        <AgentHistory
          userId={orgFilter !== "all" ? orgFilter : ""}
          agentId={agentFilter !== "all" ? agentFilter : ""}
        />
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
      {/* Figma Page 12 Header */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em", margin: 0 }}>
            Usage &amp; History
          </h1>
          <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>
            Consolidated usage across all agents, with credit allocation and consumption history
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <FilterDropdown
            value={orgFilter}
            onChange={(val) => { setOrgFilter(val); setAgentFilter("all"); }}
            minWidth={150}
            options={[
              { value: "all", label: "All organisations" },
              ...organisations.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />

          <FilterDropdown
            value={agentFilter}
            onChange={setAgentFilter}
            minWidth={132}
            options={[
              { value: "all", label: "All agents" },
              ...agents
                .filter((a) => orgFilter === "all" || a.user_id === orgFilter)
                .map((a) => ({ value: a.id, label: a.name })),
            ]}
          />

          <FilterDropdown
            value={dateRange}
            onChange={(val) => setDateRange(val as any)}
            minWidth={130}
            options={[
              { value: "30d", label: "Last 30 days" },
              { value: "14d", label: "Last 14 days" },
              { value: "7d", label: "Last 7 days" },
            ]}
          />

          <button
            type="button"
            onClick={() => setShowTranscripts(true)}
            style={{
              padding: "8px 14px",
              borderRadius: 9,
              border: "1px solid var(--border)",
              background: "var(--surface)",
              color: "var(--fg)",
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            Call Transcripts
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            style={{
              padding: "8px 14px",
              borderRadius: 9,
              border: "1px solid var(--border)",
              background: "var(--surface)",
              color: "var(--fg)",
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            ↓ Export
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
        <div className="panel" style={{ padding: "16px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#06b6d4" }} />
            TOTAL CALLS
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{summary.calls.toLocaleString()}</div>
          <div style={{ fontSize: 11.5, color: "var(--status-green)", marginTop: 4 }}>Across {filteredAgents.length} agents</div>
        </div>

        <div className="panel" style={{ padding: "16px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#22c55e" }} />
            SUCCESS RATE
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{summary.successRate}%</div>
          <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 4 }}>
            {summary.success.toLocaleString()} successful · {summary.failed.toLocaleString()} failed
          </div>
        </div>

        <div className="panel" style={{ padding: "16px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#a855f7" }} />
            TOTAL USAGE DURATION
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{summary.durationLabel}</div>
          <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 4 }}>
            {summary.totalSecs.toLocaleString()} sec · {summary.requests.toLocaleString()} requests
          </div>
        </div>

        <div className="panel" style={{ padding: "16px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#ec4899" }} />
            CREDITS CONSUMED
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8 }}>{summary.credits.toLocaleString()}</div>
          <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 4 }}>{summary.consumedPct}% of allocated</div>
        </div>
      </div>

      {/* Credit consumption trend */}
      <div className="panel" style={{ padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Credit consumption trend</div>
            <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 2 }}>
              {agentFilter === "all" ? "All agents" : filteredAgents[0]?.name || "Agent"} · {dateRange === "7d" ? "daily" : "weekly"}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 12, color: "var(--muted)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#a855f7" }} />
              Consumed
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#06b6d4" }} />
              Allocated
            </span>
          </div>
        </div>

        <div
          style={{ width: "100%", height: 185, position: "relative" }}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <svg viewBox="0 0 760 150" preserveAspectRatio="none" style={{ width: "100%", height: 155, display: "block", overflow: "visible" }}>
            <defs>
              <linearGradient id="usagePurpleFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9333ea" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#9333ea" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[30, 68, 106, 144].map((y) => (
              <line key={y} x1="0" y1={y} x2="760" y2={y} stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
            ))}
            <path d={trendSeries.area} fill="url(#usagePurpleFill)" />
            <path d={trendSeries.line} fill="none" stroke="#a855f7" strokeWidth="2.4" strokeLinecap="round" />
            {hoveredIdx !== null && trendSeries.coords[hoveredIdx] && (
              <line
                x1={trendSeries.coords[hoveredIdx].x}
                y1={0}
                x2={trendSeries.coords[hoveredIdx].x}
                y2={150}
                stroke="rgba(168,85,247,0.5)"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
            )}
          </svg>

          {trendSeries.pts.length > 0 && (
            <div style={{ position: "absolute", inset: "0 0 28px 0", display: "flex" }}>
              {trendSeries.pts.map((_, idx) => (
                <div
                  key={idx}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  style={{ flex: 1, height: "100%", cursor: "crosshair" }}
                />
              ))}
            </div>
          )}

          {hoveredIdx !== null && trendSeries.pts[hoveredIdx] && trendSeries.coords[hoveredIdx] && (() => {
            const pt = trendSeries.pts[hoveredIdx];
            const coord = trendSeries.coords[hoveredIdx];
            const leftPct = (coord.x / 760) * 100;
            const topPct = (coord.y / 150) * 100;
            const alignRight = leftPct > 70;
            return (
              <>
                <div
                  style={{
                    position: "absolute",
                    left: `${leftPct}%`,
                    top: `calc(${topPct}% * 0.84)`,
                    transform: "translate(-50%, -50%)",
                    width: 10,
                    height: 10,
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
                    left: alignRight ? undefined : `min(calc(${leftPct}% + 12px), calc(100% - 170px))`,
                    right: alignRight ? `calc(${100 - leftPct}% + 12px)` : undefined,
                    minWidth: 152,
                    padding: "9px 11px",
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    background: "var(--surface)",
                    boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
                    pointerEvents: "none",
                    zIndex: 10,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--fg)", marginBottom: 2 }}>
                    {pt.label}
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, gap: 12 }}>
                    <span style={{ color: "var(--muted)" }}>Credits</span>
                    <span style={{ color: "#c084fc", fontWeight: 600 }}>
                      {pt.credits.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, gap: 12 }}>
                    <span style={{ color: "var(--muted)" }}>Calls</span>
                    <span style={{ color: "var(--fg)", fontWeight: 600 }}>
                      {pt.calls.toLocaleString()}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, gap: 12 }}>
                    <span style={{ color: "var(--muted)" }}>Duration</span>
                    <span style={{ color: "var(--fg)", fontWeight: 600 }}>
                      {formatDurationMMSS(pt.duration_seconds)}
                    </span>
                  </div>
                </div>
              </>
            );
          })()}

          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted-2)", marginTop: 6 }}>
            {trendSeries.labels.map((l, idx) => (
              <span
                key={l}
                style={{
                  color: hoveredIdx === idx ? "var(--fg)" : "var(--muted-2)",
                  fontWeight: hoveredIdx === idx ? 600 : 400,
                }}
              >
                {l}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Usage by agent */}
      <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Usage by agent</div>
          <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 2 }}>
            Calls, duration, requests and credits per agent
          </div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left", color: "var(--muted-2)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                <th style={{ padding: "11px 18px" }}>Agent</th>
                <th style={{ padding: "11px 12px" }}>Organisation</th>
                <th style={{ padding: "11px 12px" }}>Calls</th>
                <th style={{ padding: "11px 12px" }}>Success</th>
                <th style={{ padding: "11px 12px" }}>Failed</th>
                <th style={{ padding: "11px 12px" }}>Duration</th>
                <th style={{ padding: "11px 12px" }}>Requests</th>
                <th style={{ padding: "11px 12px" }}>Credits</th>
                <th style={{ padding: "11px 18px" }}>Avg Call</th>
              </tr>
            </thead>
            <tbody>
              {usageRows.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: 24, textAlign: "center", color: "var(--muted)" }}>
                    No agents found.
                  </td>
                </tr>
              ) : (
                usageRows.map((r) => (
                  <tr key={r.agent.id} className="saas-row" style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 18px" }}>
                      <div style={{ fontWeight: 600, color: "var(--fg)" }}>{r.agent.name}</div>
                      <div style={{ fontSize: 11, color: "var(--muted-2)" }}>{r.agent.elevenlabs_agent_id}</div>
                    </td>
                    <td style={{ padding: "12px 12px", color: "var(--muted)" }}>{r.agent.organisation_name || "—"}</td>
                    <td style={{ padding: "12px 12px" }}>{r.calls}</td>
                    <td style={{ padding: "12px 12px", color: "var(--status-green)" }}>{r.success}</td>
                    <td style={{ padding: "12px 12px", color: "#f87171" }}>{r.failed}</td>
                    <td style={{ padding: "12px 12px" }}>{r.durationLabel}</td>
                    <td style={{ padding: "12px 12px" }}>{r.requests.toLocaleString()}</td>
                    <td style={{ padding: "12px 12px", fontWeight: 600 }}>{r.credits.toLocaleString()}</td>
                    <td style={{ padding: "12px 18px", color: "var(--muted)" }}>{r.avgCall}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
