"use client";

import { useEffect, useMemo, useState } from "react";
import FilterDropdown from "./FilterDropdown";
import {
  AdminAgent,
  CreditAccount,
  CreditTx,
  Organisation,
  getCreditStatus,
} from "./types";

type CreditsViewProps = {
  organisations?: Organisation[];
  agents: AdminAgent[];
  creditMap: Record<string, CreditAccount>;
  transactions: CreditTx[];
  initialSelectedAgentId?: string | null;
  initialStatusFilter?: "all" | "healthy" | "low" | "exhausted";
  onTopUp: (agentId: string, amount: number, note: string) => void;
  onUpdateSettings?: (agentId: string, settings: { lowThresholdPct: number; blockOnZero: boolean }) => void;
};

export default function CreditsView({
  organisations = [],
  agents,
  creditMap,
  transactions,
  initialSelectedAgentId,
  initialStatusFilter = "all",
  onTopUp,
  onUpdateSettings,
}: CreditsViewProps) {
  const [orgFilter, setOrgFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "healthy" | "low" | "exhausted">(initialStatusFilter);

  // Modal state — only shown when the user clicks the respective button
  const [allocateAgentId, setAllocateAgentId] = useState<string | null>(initialSelectedAgentId || null);
  const [allocateTab, setAllocateTab] = useState<"allocate" | "rules">("allocate");
  const [historyAgentId, setHistoryAgentId] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<"all" | "consumption" | "allocation">("all");

  const [topUpAmount, setTopUpAmount] = useState<number>(25000);
  const [topUpNote, setTopUpNote] = useState<string>("Monthly top-up approved by NanoSoft billing.");
  const [editLowPct, setEditLowPct] = useState<number>(20);
  const [editBlockOnZero, setEditBlockOnZero] = useState<boolean>(true);

  useEffect(() => {
    setStatusFilter(initialStatusFilter || "all");
  }, [initialStatusFilter]);

  useEffect(() => {
    if (initialSelectedAgentId) {
      setAllocateAgentId(initialSelectedAgentId);
    }
  }, [initialSelectedAgentId]);

  const orgScopedAgents = useMemo(() => {
    if (orgFilter === "all") return agents;
    return agents.filter((a) => a.user_id === orgFilter);
  }, [agents, orgFilter]);

  const filteredAgents = useMemo(() => {
    return orgScopedAgents.filter((a) => {
      const c = creditMap[a.id];
      if (!c) return statusFilter === "all";
      if (statusFilter === "all") return true;
      return getCreditStatus(c) === statusFilter;
    });
  }, [orgScopedAgents, creditMap, statusFilter]);

  const totals = useMemo(() => {
    let allocated = 0;
    let consumed = 0;
    let remaining = 0;
    let needTopUp = 0;
    orgScopedAgents.forEach((a) => {
      const c = creditMap[a.id];
      if (!c) return;
      allocated += c.allocated;
      consumed += c.consumed;
      remaining += c.remaining;
      const st = getCreditStatus(c);
      if (st === "low" || st === "exhausted") needTopUp += 1;
    });
    const consumedPct = allocated > 0 ? Math.round((consumed / allocated) * 100) : 0;
    const remainingPct = allocated > 0 ? Math.round((remaining / allocated) * 100) : 0;
    return { allocated, consumed, remaining, needTopUp, consumedPct, remainingPct };
  }, [orgScopedAgents, creditMap]);

  const allocateAgent = useMemo(
    () => agents.find((a) => a.id === allocateAgentId) || null,
    [agents, allocateAgentId]
  );
  const allocateCredit = allocateAgent ? creditMap[allocateAgent.id] : undefined;

  useEffect(() => {
    if (allocateCredit) {
      setEditLowPct(allocateCredit.lowThresholdPct ?? 20);
      setEditBlockOnZero(allocateCredit.blockOnZero ?? true);
    }
  }, [allocateAgentId, allocateCredit?.lowThresholdPct, allocateCredit?.blockOnZero]);

  const historyAgent = useMemo(
    () => agents.find((a) => a.id === historyAgentId) || null,
    [agents, historyAgentId]
  );
  const historyCredit = historyAgent ? creditMap[historyAgent.id] : undefined;

  const agentTransactions = useMemo(() => {
    if (!historyAgentId) return [];
    return transactions.filter((tx) => {
      if (tx.agentId !== historyAgentId) return false;
      if (historyFilter !== "all" && tx.type !== historyFilter) return false;
      return true;
    });
  }, [transactions, historyAgentId, historyFilter]);

  const handleOpenAllocate = (agentId: string) => {
    setAllocateTab("allocate");
    setTopUpAmount(25000);
    setTopUpNote("Monthly top-up approved by NanoSoft billing.");
    setAllocateAgentId(agentId);
  };

  const handleOpenHistory = (agentId: string) => {
    setHistoryFilter("all");
    setHistoryAgentId(agentId);
  };

  const handleExportCsv = () => {
    const rows = [
      ["Agent", "Organisation", "Allocated", "Used", "Remaining", "Status"],
      ...filteredAgents.map((a) => {
        const c = creditMap[a.id];
        return [
          a.name,
          a.organisation_name || "",
          String(c?.allocated ?? 0),
          String(c?.consumed ?? 0),
          String(c?.remaining ?? 0),
          c ? getCreditStatus(c) : "exhausted",
        ];
      }),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "credit-balances.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
      {/* Header */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em", margin: 0 }}>
            Credit Management
          </h1>
          <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>
            Allocate, add, modify and monitor credits for each agent
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <FilterDropdown
            value={orgFilter}
            onChange={setOrgFilter}
            minWidth={150}
            options={[
              { value: "all", label: "All organisations" },
              ...organisations.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />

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
            TOTAL ALLOCATED
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8, letterSpacing: "-0.02em" }}>
            {totals.allocated.toLocaleString()}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 4 }}>
            Across {orgScopedAgents.length} agents
          </div>
        </div>

        <div className="panel" style={{ padding: "16px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#a855f7" }} />
            TOTAL CONSUMED
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8, letterSpacing: "-0.02em" }}>
            {totals.consumed.toLocaleString()}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 4 }}>
            {totals.consumedPct}% of allocated
          </div>
        </div>

        <div className="panel" style={{ padding: "16px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#22c55e" }} />
            TOTAL REMAINING
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8, letterSpacing: "-0.02em" }}>
            {totals.remaining.toLocaleString()}
          </div>
          <div style={{ fontSize: 11.5, color: "#4ade80", marginTop: 4 }}>
            {totals.remainingPct}% available
          </div>
        </div>

        <div className="panel" style={{ padding: "16px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, letterSpacing: "0.06em", color: "var(--muted-2)" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#f59e0b" }} />
            NEED TOP-UP
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, marginTop: 8, letterSpacing: "-0.02em" }}>
            {totals.needTopUp}
          </div>
          <div style={{ fontSize: 11.5, color: "#f59e0b", marginTop: 4 }}>
            Low or exhausted balances
          </div>
        </div>
      </div>

      {/* Full-width Agent Credit Balances Table */}
      <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div
          style={{
            padding: "16px 18px",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
          }}
        >
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--fg)" }}>
              Agent credit balances
            </div>
            <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 2 }}>
              Independent balance per agent · updates in near real time
            </div>
          </div>

          <div style={{ display: "flex", gap: 4, background: "var(--bg)", padding: 3, borderRadius: 9, border: "1px solid var(--border)" }}>
            {(["all", "healthy", "low", "exhausted"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                style={{
                  padding: "5px 10px",
                  borderRadius: 7,
                  border: "none",
                  background: statusFilter === st ? "var(--surface-2)" : "transparent",
                  color: statusFilter === st ? "var(--fg)" : "var(--muted)",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  textTransform: "capitalize",
                }}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left", color: "var(--muted-2)", fontSize: 11, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                <th style={{ padding: "11px 18px" }}>Agent</th>
                <th style={{ padding: "11px 12px" }}>Allocated</th>
                <th style={{ padding: "11px 12px" }}>Used</th>
                <th style={{ padding: "11px 12px" }}>Remaining</th>
                <th style={{ padding: "11px 12px" }}>Status</th>
                <th style={{ padding: "11px 18px", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredAgents.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 28, textAlign: "center", color: "var(--muted)" }}>
                    No agents match this filter.
                  </td>
                </tr>
              ) : (
                filteredAgents.map((agent) => {
                  const c = creditMap[agent.id];
                  const st = c ? getCreditStatus(c) : "exhausted";
                  const pct = c && c.allocated > 0 ? Math.round((c.remaining / c.allocated) * 100) : 0;
                  const barColor = st === "exhausted" ? "#ef4444" : st === "low" ? "#f59e0b" : "#06b6d4";

                  return (
                    <tr
                      key={agent.id}
                      className="saas-row"
                      style={{ borderBottom: "1px solid var(--border)" }}
                    >
                      <td style={{ padding: "13px 18px" }}>
                        <div style={{ fontWeight: 600, color: "var(--fg)" }}>{agent.name}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 2 }}>
                          {agent.organisation_name || "Unassigned"}
                        </div>
                      </td>
                      <td style={{ padding: "13px 12px", fontVariantNumeric: "tabular-nums" }}>
                        {(c?.allocated ?? 0).toLocaleString()}
                      </td>
                      <td style={{ padding: "13px 12px", fontVariantNumeric: "tabular-nums" }}>
                        {(c?.consumed ?? 0).toLocaleString()}
                      </td>
                      <td style={{ padding: "13px 12px", fontVariantNumeric: "tabular-nums" }}>
                        <div style={{ fontWeight: 600, color: st === "exhausted" ? "#f87171" : st === "low" ? "#fbbf24" : "var(--fg)", marginBottom: 4 }}>
                          {(c?.remaining ?? 0).toLocaleString()}
                        </div>
                        <div style={{ width: 96, height: 4, borderRadius: 999, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                          <div style={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: "100%", background: barColor }} />
                        </div>
                      </td>
                      <td style={{ padding: "13px 12px" }}>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "3px 10px",
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 600,
                            textTransform: "capitalize",
                            background:
                              st === "healthy"
                                ? "rgba(34,197,94,0.12)"
                                : st === "low"
                                  ? "rgba(245,158,11,0.12)"
                                  : "rgba(239,68,68,0.12)",
                            color: st === "healthy" ? "#4ade80" : st === "low" ? "#fbbf24" : "#f87171",
                          }}
                        >
                          <span style={{ width: 5, height: 5, borderRadius: "50%", background: "currentColor" }} />
                          {st}
                        </span>
                      </td>
                      <td style={{ padding: "13px 18px", textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                          <button
                            type="button"
                            onClick={() => handleOpenHistory(agent.id)}
                            style={{
                              padding: "6px 12px",
                              borderRadius: 8,
                              border: "1px solid var(--border)",
                              background: "var(--bg)",
                              color: "var(--fg)",
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            History
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenAllocate(agent.id)}
                            style={{
                              padding: "6px 12px",
                              borderRadius: 8,
                              border: "none",
                              background: "var(--btn-primary-bg)",
                              color: "var(--btn-primary-fg)",
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            Allocate credits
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
      </div>

      {/* Centered Modal: Allocate Credits (matches Add Organisation style) */}
      {allocateAgent && (
        <div
          onClick={() => setAllocateAgentId(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            backdropFilter: "blur(4px)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 460,
              background: "var(--surface)",
              border: "1px solid var(--border-2)",
              borderRadius: 16,
              boxShadow: "var(--shadow)",
              padding: 24,
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            {/* Modal Header */}
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700, color: "var(--fg)", margin: 0 }}>
                  Allocate credits
                </h2>
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                  {allocateAgent.name} · Current balance:{" "}
                  <strong style={{ color: "var(--fg)" }}>{(allocateCredit?.remaining ?? 0).toLocaleString()}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAllocateAgentId(null)}
                style={{
                  width: 28,
                  height: 28,
                  border: "1px solid var(--border)",
                  background: "var(--surface-2)",
                  color: "var(--muted)",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                ✕
              </button>
            </div>

            {/* Compact Tab Switcher (keeps modal short, matches clean SaaS layout) */}
            {onUpdateSettings && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, background: "var(--bg)", padding: 3, borderRadius: 10, border: "1px solid var(--border)" }}>
                {(["allocate", "rules"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setAllocateTab(tab)}
                    style={{
                      padding: "7px 10px",
                      borderRadius: 7,
                      border: "none",
                      background: allocateTab === tab ? "var(--surface-2)" : "transparent",
                      color: allocateTab === tab ? "var(--fg)" : "var(--muted)",
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {tab === "allocate" ? "Credits" : "Alert Rules"}
                  </button>
                ))}
              </div>
            )}

            {allocateTab === "allocate" ? (
              <>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                    Credits to add
                  </label>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      padding: "0 12px",
                    }}
                  >
                    <input
                      type="number"
                      min={1}
                      value={topUpAmount}
                      onChange={(e) => setTopUpAmount(Math.max(0, Number(e.target.value) || 0))}
                      style={{
                        flex: 1,
                        border: "none",
                        background: "transparent",
                        padding: "10px 0",
                        fontSize: 13.5,
                        fontWeight: 600,
                        color: "var(--fg)",
                        outline: "none",
                      }}
                    />
                    <span style={{ fontSize: 12, color: "var(--muted-2)", flexShrink: 0 }}>credits</span>
                  </div>

                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    {[10000, 25000, 50000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTopUpAmount(amt)}
                        style={{
                          flex: 1,
                          padding: "6px 8px",
                          borderRadius: 8,
                          border: topUpAmount === amt ? "none" : "1px solid var(--border)",
                          background: topUpAmount === amt ? "var(--btn-primary-bg)" : "var(--bg)",
                          color: topUpAmount === amt ? "var(--btn-primary-fg)" : "var(--muted)",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        +{amt.toLocaleString()}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                    Reason / note
                  </label>
                  <input
                    value={topUpNote}
                    onChange={(e) => setTopUpNote(e.target.value)}
                    placeholder="Reason for this update"
                    style={{
                      width: "100%",
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      color: "var(--fg)",
                      fontSize: 13,
                    }}
                  />
                </div>

                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: 12.5,
                  }}
                >
                  <span style={{ color: "var(--muted)" }}>New remaining balance</span>
                  <span style={{ fontWeight: 700, color: "#4ade80", fontVariantNumeric: "tabular-nums" }}>
                    {Math.max(0, (allocateCredit?.remaining ?? 0) + topUpAmount).toLocaleString()} credits
                  </span>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 2 }}>
                  <button
                    type="button"
                    onClick={() => setAllocateAgentId(null)}
                    style={{
                      padding: "9px 16px",
                      borderRadius: 9,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      color: "var(--fg)",
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={topUpAmount <= 0}
                    onClick={() => {
                      onTopUp(allocateAgent.id, topUpAmount, topUpNote);
                      setAllocateAgentId(null);
                    }}
                    style={{
                      padding: "9px 16px",
                      borderRadius: 9,
                      border: "none",
                      background: "var(--btn-primary-bg)",
                      color: "var(--btn-primary-fg)",
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: topUpAmount <= 0 ? "not-allowed" : "pointer",
                      opacity: topUpAmount <= 0 ? 0.5 : 1,
                    }}
                  >
                    Confirm top-up
                  </button>
                </div>
              </>
            ) : (
              onUpdateSettings && (
                <>
                  <div>
                    <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                      Low-credit alert threshold (% remaining)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={editLowPct}
                      onChange={(e) => setEditLowPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: 10,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                        color: "var(--fg)",
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    />
                  </div>

                  <div
                    style={{
                      padding: "11px 12px",
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--fg)" }}>Block calls on zero</div>
                      <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 2 }}>
                        Pause new calls automatically when remaining balance hits 0.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditBlockOnZero((v) => !v)}
                      aria-label="Block calls on zero"
                      style={{
                        width: 36,
                        height: 20,
                        borderRadius: 999,
                        border: "none",
                        background: editBlockOnZero ? "#22c55e" : "var(--surface-2)",
                        position: "relative",
                        cursor: "pointer",
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          position: "absolute",
                          top: 2.5,
                          left: editBlockOnZero ? 18 : 2.5,
                          width: 15,
                          height: 15,
                          borderRadius: "50%",
                          background: "#fff",
                          transition: "left 0.15s ease",
                        }}
                      />
                    </button>
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 2 }}>
                    <button
                      type="button"
                      onClick={() => setAllocateAgentId(null)}
                      style={{
                        padding: "9px 16px",
                        borderRadius: 9,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                        color: "var(--fg)",
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings(allocateAgent.id, {
                          lowThresholdPct: editLowPct,
                          blockOnZero: editBlockOnZero,
                        });
                        setAllocateAgentId(null);
                      }}
                      style={{
                        padding: "9px 16px",
                        borderRadius: 9,
                        border: "none",
                        background: "var(--btn-primary-bg)",
                        color: "var(--btn-primary-fg)",
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Save rules
                    </button>
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}

      {/* Centered Modal: Per-Agent Credit Consumption & Transaction History (compact Add-Org style) */}
      {historyAgent && (
        <div
          onClick={() => setHistoryAgentId(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            backdropFilter: "blur(4px)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 600,
              maxHeight: "82vh",
              background: "var(--surface)",
              border: "1px solid var(--border-2)",
              borderRadius: 16,
              boxShadow: "var(--shadow)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: "20px 24px 14px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
              }}
            >
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700, color: "var(--fg)", margin: 0 }}>
                  {historyAgent.name} — Credit History
                </h2>
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                  Allocated {(historyCredit?.allocated ?? 0).toLocaleString()} · Used {(historyCredit?.consumed ?? 0).toLocaleString()} · Remaining {(historyCredit?.remaining ?? 0).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryAgentId(null)}
                style={{
                  width: 28,
                  height: 28,
                  border: "1px solid var(--border)",
                  background: "var(--surface-2)",
                  color: "var(--muted)",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                ✕
              </button>
            </div>

            {/* Filter pills */}
            <div
              style={{
                padding: "10px 24px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                gap: 6,
                flexWrap: "wrap",
              }}
            >
              {(["all", "consumption", "allocation"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setHistoryFilter(t)}
                  style={{
                    padding: "5px 10px",
                    borderRadius: 7,
                    border: historyFilter === t ? "1px solid var(--fg)" : "1px solid var(--border)",
                    background: historyFilter === t ? "var(--surface-2)" : "var(--bg)",
                    color: historyFilter === t ? "var(--fg)" : "var(--muted)",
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

            {/* Transactions Table */}
            <div style={{ overflowY: "auto", flex: 1 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left", color: "var(--muted-2)", fontSize: 10.5, fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    <th style={{ padding: "10px 24px" }}>Date</th>
                    <th style={{ padding: "10px 10px" }}>Type</th>
                    <th style={{ padding: "10px 10px" }}>Amount</th>
                    <th style={{ padding: "10px 10px" }}>Balance</th>
                    <th style={{ padding: "10px 24px" }}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {agentTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: 28, textAlign: "center", color: "var(--muted)" }}>
                        No transactions found for this filter.
                      </td>
                    </tr>
                  ) : (
                    agentTransactions.map((tx) => {
                      const isDeduction = tx.type === "consumption" || tx.amount < 0;
                      const displayAmt = Math.abs(tx.amount).toLocaleString(undefined, { maximumFractionDigits: 4 });
                      return (
                        <tr key={tx.id} title={tx.note || ""} style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={{ padding: "11px 24px", color: "var(--muted)", whiteSpace: "nowrap" }}>
                            {tx.createdAt}
                          </td>
                          <td style={{ padding: "11px 10px", textTransform: "capitalize", fontWeight: 600, color: "var(--fg)" }}>
                            {tx.type}
                          </td>
                          <td
                            style={{
                              padding: "11px 10px",
                              fontWeight: 600,
                              fontVariantNumeric: "tabular-nums",
                              color: isDeduction ? "#f87171" : "#4ade80",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {isDeduction ? `-${displayAmt}` : `+${displayAmt}`}
                          </td>
                          <td style={{ padding: "11px 10px", fontVariantNumeric: "tabular-nums", color: "var(--fg)" }}>
                            {tx.balanceAfter.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                          </td>
                          <td style={{ padding: "11px 24px", fontVariantNumeric: "tabular-nums", color: "var(--muted)" }}>
                            {tx.billedAmountInr != null ? `₹${tx.billedAmountInr.toFixed(2)}` : "—"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
