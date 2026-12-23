"use client";

import { useEffect, useMemo, useState } from "react";
import FilterDropdown from "./FilterDropdown";
import {
  AdminAgent,
  CreditAccount,
  Organisation,
  getCreditStatus,
} from "./types";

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
  timeseries: AnalyticsPoint[];
};

function formatDurationMMSS(secs: number): string {
  const s = Math.max(0, Math.round(secs || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

type AdminDashboardProps = {
  backendUrl?: string;
  organisations: Organisation[];
  agents: AdminAgent[];
  creditMap: Record<string, CreditAccount>;
  totalCallsCount: number;
  isLoading: boolean;
  onCreateAgent: () => void;
  onInspectAgent: (agent: AdminAgent) => void;
  onViewAllAgents: () => void;
  onAllocateCredits: (agentId: string) => void;
};

function buildSmoothAreaPath(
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

export default function AdminDashboard({
  backendUrl = "",
  organisations,
  agents,
  creditMap,
  totalCallsCount,
  isLoading,
  onCreateAgent,
  onInspectAgent,
  onViewAllAgents,
  onAllocateCredits,
}: AdminDashboardProps) {
  const [orgFilter, setOrgFilter] = useState<string>("all");
  const [dateRange, setDateRange] = useState<"today" | "7d" | "14d" | "30d">("14d");
  const [chartMetric, setChartMetric] = useState<"calls" | "duration" | "credits">("calls");
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!backendUrl) {
      setAnalytics(null);
      return;
    }
    const params = new URLSearchParams({ range: dateRange });
    if (orgFilter && orgFilter !== "all") params.set("organization_id", orgFilter);
    fetch(`${backendUrl}/analytics/summary?${params.toString()}`, {
      headers: { "ngrok-skip-browser-warning": "true" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setAnalytics(data))
      .catch(() => setAnalytics(null));
  }, [backendUrl, orgFilter, dateRange]);

  const filteredAgents = useMemo(() => {
    if (orgFilter === "all") return agents;
    return agents.filter((a) => a.user_id === orgFilter);
  }, [agents, orgFilter]);

  const kpis = useMemo(() => {
    const totalAgents = filteredAgents.length;
    const activeAgents = filteredAgents.filter((a) => a.is_active !== false).length;
    let allocated = 0;
    let consumed = 0;
    let remaining = 0;
    let lowCount = 0;

    filteredAgents.forEach((a) => {
      const c = creditMap[a.id];
      if (!c) return;
      allocated += c.allocated;
      consumed += c.consumed;
      remaining += c.remaining;
      const st = getCreditStatus(c);
      if (st === "low" || st === "exhausted") lowCount += 1;
    });

    const consumedPct = allocated > 0 ? Math.round((consumed / allocated) * 100) : 0;
    const remainingPct = allocated > 0 ? Math.round((remaining / allocated) * 100) : 0;

    return {
      totalAgents,
      activeAgents,
      callsToday: analytics ? analytics.calls_today : totalCallsCount,
      avgCallTime: formatDurationMMSS(analytics?.avg_call_duration_seconds ?? 0),
      allocated,
      consumed,
      remaining,
      consumedPct,
      remainingPct,
      lowCount,
    };
  }, [filteredAgents, creditMap, totalCallsCount, analytics]);

  const lowCreditAgents = useMemo(() => {
    return filteredAgents
      .map((a) => ({ agent: a, credit: creditMap[a.id] }))
      .filter((item) => item.credit && getCreditStatus(item.credit) !== "healthy")
      .slice(0, 4);
  }, [filteredAgents, creditMap]);

  const chartSeries = useMemo(() => {
    const pts = analytics?.timeseries || [];
    if (pts.length === 0) {
      return [];
    }
    return pts.map((p) => {
      const value =
        chartMetric === "calls"
          ? p.calls
          : chartMetric === "duration"
            ? Math.round(p.duration_seconds)
            : Number(p.credits.toFixed(2));
      return {
        label: p.label,
        value,
        calls: p.calls,
        duration_seconds: p.duration_seconds,
        credits: p.credits,
      };
    });
  }, [analytics, chartMetric]);

  const chartTotalLabel = useMemo(() => {
    const total = chartSeries.reduce((s, d) => s + d.value, 0);
    if (chartMetric === "duration") {
      return `Total: ${formatDurationMMSS(total)} duration in this period`;
    }
    if (chartMetric === "credits") {
      return `Total: ${total.toLocaleString(undefined, { maximumFractionDigits: 2 })} credits in this period`;
    }
    return `Total: ${total.toLocaleString()} ${total === 1 ? "call" : "calls"} in this period`;
  }, [chartSeries, chartMetric]);

  const svgPaths = useMemo(
    () => buildSmoothAreaPath(chartSeries.map((d) => d.value), 560, 170),
    [chartSeries]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
      {/* Figma Page 3 Header */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em" }}>
            Overview
          </h1>
          <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>
            Consolidated information across all voice agents
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <FilterDropdown
            value={orgFilter}
            onChange={setOrgFilter}
            minWidth={150}
            options={[
              { value: "all", label: "All organisations" },
              ...organisations.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />

          <FilterDropdown
            value={dateRange}
            onChange={(val) => setDateRange(val as any)}
            minWidth={130}
            options={[
              { value: "today", label: "Today" },
              { value: "7d", label: "Last 7 days" },
              { value: "14d", label: "Last 14 days" },
              { value: "30d", label: "Last 30 days" },
            ]}
          />

          <button
            onClick={onCreateAgent}
            style={{
              padding: "8px 16px",
              borderRadius: 9,
              border: "none",
              background: "var(--btn-primary-bg)",
              color: "var(--btn-primary-fg)",
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            + Create Agent
          </button>
        </div>
      </div>

      {/* Row 1: Operational KPIs (4 Cards) */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
        {[
          { label: "TOTAL AGENTS", value: kpis.totalAgents.toString() },
          { label: "ACTIVE AGENTS", value: kpis.activeAgents.toString() },
          { label: "CALLS TODAY", value: kpis.callsToday.toString() },
          { label: "AVG CALL TIME", value: kpis.avgCallTime },
        ].map((c) => (
          <div
            key={c.label}
            className="panel"
            style={{
              padding: "16px 18px",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
              {c.label}
            </div>
            <div style={{ fontSize: 28, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em", lineHeight: 1.1 }}>
              {isLoading ? "—" : c.value}
            </div>
          </div>
        ))}
      </div>

      {/* Row 2: Credit KPIs with colored micro-dots */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
        {[
          {
            dot: "#06b6d4",
            label: "CREDITS ALLOCATED",
            value: kpis.allocated.toLocaleString(),
            sub: `Across ${kpis.totalAgents} agents`,
            subColor: "var(--muted-2)",
          },
          {
            dot: "#8b5cf6",
            label: "CREDITS CONSUMED",
            value: kpis.consumed.toLocaleString(),
            sub: `${kpis.consumedPct}% of allocated`,
            subColor: "var(--muted-2)",
          },
          {
            dot: "#22c55e",
            label: "REMAINING CREDITS",
            value: kpis.remaining.toLocaleString(),
            sub: `${kpis.remainingPct}% available`,
            subColor: "var(--status-green)",
          },
          {
            dot: "#f59e0b",
            label: "LOW-CREDIT AGENTS",
            value: kpis.lowCount.toString(),
            sub: kpis.lowCount > 0 ? "Need top-up soon" : "All balances healthy",
            subColor: kpis.lowCount > 0 ? "var(--status-amber)" : "var(--status-green)",
          },
        ].map((c) => (
          <div
            key={c.label}
            className="panel"
            style={{
              padding: "16px 18px",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: c.dot, display: "inline-block" }} />
              {c.label}
            </div>
            <div className="tabular-nums" style={{ fontSize: 26, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em", lineHeight: 1.15 }}>
              {isLoading ? "—" : c.value}
            </div>
            <div style={{ fontSize: 11.5, color: c.subColor }}>{c.sub}</div>
          </div>
        ))}
      </div>

      {/* Middle Row: Cyan Agent Analysis Curve + Low-Credit Alerts */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(280px, 1fr)", gap: 14 }}>
        {/* Agent Analysis Smooth Area Chart */}
        <div className="panel" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: "var(--fg)" }}>Agent Analysis</div>
              <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 2 }}>
                {chartTotalLabel}
              </div>
            </div>
            <div style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: 8, padding: 2, background: "var(--bg)" }}>
              {(["calls", "duration", "credits"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setChartMetric(m)}
                  style={{
                    padding: "5px 10px",
                    borderRadius: 6,
                    border: "none",
                    background: chartMetric === m ? "var(--surface-2)" : "transparent",
                    color: chartMetric === m ? "var(--fg)" : "var(--muted-2)",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    textTransform: "capitalize",
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{ width: "100%", height: 185, position: "relative" }}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            <svg viewBox="0 0 560 170" preserveAspectRatio="none" style={{ width: "100%", height: "155px", overflow: "visible", display: "block" }}>
              <defs>
                <linearGradient id="cyanAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              {[35, 75, 115, 155].map((y) => (
                <line key={y} x1="0" y1={y} x2="560" y2={y} stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
              ))}
              <path d={svgPaths.area} fill="url(#cyanAreaGrad)" />
              <path d={svgPaths.line} fill="none" stroke="#22d3ee" strokeWidth="2.5" strokeLinecap="round" />
              {hoveredIdx !== null && svgPaths.coords[hoveredIdx] && (
                <line
                  x1={svgPaths.coords[hoveredIdx].x}
                  y1={0}
                  x2={svgPaths.coords[hoveredIdx].x}
                  y2={170}
                  stroke="rgba(34,211,238,0.45)"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
              )}
            </svg>

            {/* Hover hit-zones + active dot + tooltip */}
            {chartSeries.length > 0 && (
              <div style={{ position: "absolute", inset: "0 0 28px 0", display: "flex" }}>
                {chartSeries.map((_, idx) => (
                  <div
                    key={idx}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    style={{ flex: 1, height: "100%", cursor: "crosshair" }}
                  />
                ))}
              </div>
            )}

            {hoveredIdx !== null && chartSeries[hoveredIdx] && svgPaths.coords[hoveredIdx] && (() => {
              const pt = chartSeries[hoveredIdx];
              const coord = svgPaths.coords[hoveredIdx];
              const leftPct = (coord.x / 560) * 100;
              const topPct = (coord.y / 170) * 100;
              const alignRight = leftPct > 68;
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
                      background: "#22d3ee",
                      border: "2px solid var(--bg)",
                      boxShadow: "0 0 0 4px rgba(34,211,238,0.22)",
                      pointerEvents: "none",
                    }}
                  />
                  <div
                    style={{
                      position: "absolute",
                      top: 8,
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
                      <span style={{ color: "var(--muted)" }}>Calls</span>
                      <span style={{ color: chartMetric === "calls" ? "#22d3ee" : "var(--fg)", fontWeight: 600 }}>
                        {pt.calls.toLocaleString()}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, gap: 12 }}>
                      <span style={{ color: "var(--muted)" }}>Duration</span>
                      <span style={{ color: chartMetric === "duration" ? "#22d3ee" : "var(--fg)", fontWeight: 600 }}>
                        {formatDurationMMSS(pt.duration_seconds)}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, gap: 12 }}>
                      <span style={{ color: "var(--muted)" }}>Credits</span>
                      <span style={{ color: chartMetric === "credits" ? "#22d3ee" : "var(--fg)", fontWeight: 600 }}>
                        {pt.credits.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>
                </>
              );
            })()}

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted-2)", marginTop: 4 }}>
              {chartSeries.map((pt, idx) => (
                <span
                  key={pt.label}
                  style={{
                    color: hoveredIdx === idx ? "var(--fg)" : "var(--muted-2)",
                    fontWeight: hoveredIdx === idx ? 600 : 400,
                  }}
                >
                  {pt.label}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Low-Credit Alerts */}
        <div className="panel" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--fg)" }}>Low-Credit Alerts</div>
            <span
              style={{
                padding: "3px 9px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                background: "rgba(245,158,11,0.12)",
                color: "#fbbf24",
                border: "1px solid rgba(245,158,11,0.28)",
              }}
            >
              ● {lowCreditAgents.length} agents
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
            {lowCreditAgents.length === 0 ? (
              <div style={{ fontSize: 12.5, color: "var(--muted)", padding: "20px 0" }}>
                All agents have healthy balances.
              </div>
            ) : (
              lowCreditAgents.map(({ agent, credit }) => {
                const pct = credit.allocated > 0 ? Math.round((credit.remaining / credit.allocated) * 100) : 0;
                const isExhausted = credit.remaining <= 0;
                const barColor = isExhausted ? "#ef4444" : pct <= 12 ? "#ef4444" : "#f59e0b";
                return (
                  <div key={agent.id} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>{agent.name}</div>
                        <div style={{ fontSize: 11, color: "var(--muted-2)" }}>{agent.organisation_name || "Organisation"}</div>
                      </div>
                      <span style={{ fontSize: 11.5, fontWeight: 600, color: barColor }}>
                        {isExhausted ? "Exhausted" : `${pct}% left`}
                      </span>
                    </div>
                    <div style={{ height: 4, borderRadius: 99, background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                      <div style={{ width: `${Math.max(4, pct)}%`, height: "100%", background: barColor }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <button
            type="button"
            disabled={lowCreditAgents.length === 0}
            onClick={() => {
              if (lowCreditAgents.length === 0) return;
              onAllocateCredits(lowCreditAgents[0].agent.id);
            }}
            style={{
              width: "100%",
              padding: "9px 12px",
              borderRadius: 9,
              border: "1px solid var(--border)",
              background: "var(--surface-2)",
              color: lowCreditAgents.length === 0 ? "var(--muted-2)" : "var(--fg)",
              fontSize: 12.5,
              fontWeight: 600,
              cursor: lowCreditAgents.length === 0 ? "not-allowed" : "pointer",
              opacity: lowCreditAgents.length === 0 ? 0.55 : 1,
            }}
          >
            {lowCreditAgents.length === 0 ? "All balances healthy" : "+ Allocate credits"}
          </button>
        </div>
      </div>

      {/* Agent Leaderboard */}
      <div className="panel" style={{ overflowX: "auto" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Agent Leaderboard</div>
            <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 2 }}>Top agents by usage in selected period</div>
          </div>
          <button
            type="button"
            onClick={onViewAllAgents}
            style={{
              padding: "7px 13px",
              borderRadius: 9,
              border: "1px solid var(--border)",
              background: "var(--surface-2)",
              color: "var(--fg)",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            View all agents
          </button>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left", color: "var(--muted-2)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>
              <th style={{ padding: "11px 18px" }}>Agent</th>
              <th style={{ padding: "11px 14px" }}>Organisation</th>
              <th style={{ padding: "11px 14px" }}>Type</th>
              <th style={{ padding: "11px 14px" }}>Credits Used</th>
              <th style={{ padding: "11px 14px" }}>Status</th>
              <th style={{ padding: "11px 18px", textAlign: "right" }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredAgents.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: 24, textAlign: "center", color: "var(--muted)" }}>
                  No agents created yet.
                </td>
              </tr>
            ) : (
              filteredAgents.slice(0, 6).map((agent) => {
                const c = creditMap[agent.id];
                return (
                  <tr key={agent.id} className="saas-row" style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "12px 18px" }}>
                      <div style={{ fontWeight: 600, color: "var(--fg)" }}>{agent.name}</div>
                      <div style={{ fontSize: 11, color: "var(--muted-2)" }}>{agent.elevenlabs_agent_id.slice(0, 14)}...</div>
                    </td>
                    <td style={{ padding: "12px 14px", color: "var(--muted)" }}>{agent.organisation_name || "—"}</td>
                    <td style={{ padding: "12px 14px", color: "var(--muted)" }}>
                      {agent.agent_type === "service_provider" ? "Service Provider" : "Complaint (FM)"}
                    </td>
                    <td style={{ padding: "12px 14px", fontWeight: 600 }}>{(c?.consumed ?? 0).toLocaleString()}</td>
                    <td style={{ padding: "12px 14px" }}>
                      <span
                        style={{
                          padding: "3px 9px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          background: agent.is_active !== false ? "rgba(34,197,94,0.12)" : "rgba(148,163,184,0.14)",
                          color: agent.is_active !== false ? "var(--status-green)" : "var(--muted-2)",
                        }}
                      >
                        ● {agent.is_active !== false ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td style={{ padding: "12px 18px", textAlign: "right" }}>
                      <button
                        onClick={() => onInspectAgent(agent)}
                        style={{
                          padding: "5px 11px",
                          borderRadius: 7,
                          border: "1px solid var(--border)",
                          background: "var(--surface-2)",
                          color: "var(--fg)",
                          fontSize: 12,
                          cursor: "pointer",
                        }}
                      >
                        Monitor
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
