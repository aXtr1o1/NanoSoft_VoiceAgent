"use client";

import { useEffect, useMemo, useState } from "react";
import FilterDropdown from "./admin/FilterDropdown";
import ConfirmModal from "./admin/ConfirmModal";
import { createUserHeader } from "../api/users";

type Agent = {
  id: string;
  name: string;
  elevenlabs_agent_id: string;
  organization_id?: string;
};

type DataResult = {
  field_name: string;
  field_value: string | null;
};

type TranscriptTurn = {
  role?: string;
  message?: string;
  text?: string;
  time_in_call_secs?: number;
};

type ConversationRow = {
  id: string;
  organization_id: string;
  agent_id: string;
  agent_name?: string | null;
  elevenlabs_conversation_id: string;
  sub_user_id?: string | null;
  duration_seconds: number;
  status: string;
  summary?: string | null;
  data_collection_count?: number;
  credits_used?: number | null;
  created_at: string;
};

type ConversationDetail = ConversationRow & {
  transcript?: TranscriptTurn[];
  data_collection?: DataResult[];
  cost_fiat_usd?: number | null;
  usd_to_inr_rate?: number | null;
  inr_cost?: number | null;
  margin_percent?: number | null;
  billed_amount_inr?: number | null;
  credit_value_inr?: number | null;
};

function formatDuration(secs: number): string {
  const s = Math.max(0, Math.round(secs || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export default function Logs({
  userId,
  backendUrl,
  agents,
}: {
  userId: string;
  backendUrl: string;
  agents: Agent[];
}) {
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [rangeFilter, setRangeFilter] = useState<"all" | "today" | "7d" | "14d" | "30d">("14d");
  const [search, setSearch] = useState<string>("");

  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState<boolean>(false);
  const [inspectorTab, setInspectorTab] = useState<"summary" | "data" | "billing">("summary");
  const [transcriptQuery, setTranscriptQuery] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ConversationRow | null>(null);

  const copyText = (key: string, value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
  };

  const fetchList = async () => {
    if (!backendUrl) return;
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ limit: "200" });
      if (agentFilter !== "all") params.set("agent_id", agentFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (rangeFilter !== "all") params.set("range", rangeFilter);
      if (search.trim()) params.set("search", search.trim());

      const res = await fetch(`${backendUrl}/conversations?${params.toString()}`, {
        headers: {
          "ngrok-skip-browser-warning": "true",
          ...(userId ? createUserHeader(userId) : {}),
        },
      });
      const data = await res.json();
      if (Array.isArray(data)) {
        setRows(data);
        if (selectedId && !data.some((r) => r.id === selectedId)) {
          setSelectedId(null);
          setDetail(null);
        }
      } else {
        setRows([]);
      }
    } catch {
      setRows([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchList();
    }, 180);
    return () => clearTimeout(t);
  }, [backendUrl, agentFilter, statusFilter, rangeFilter, search]);

  useEffect(() => {
    const selectedRow = rows.find((r) => r.id === selectedId);
    if (!selectedId || !selectedRow || !backendUrl) {
      setDetail(null);
      return;
    }

    let cancelled = false;
    setIsDetailLoading(true);
    const orgId = selectedRow.organization_id || userId;
    fetch(
      `${backendUrl}/conversations/${encodeURIComponent(selectedId)}?organization_id=${encodeURIComponent(orgId)}`,
      {
        headers: {
          "ngrok-skip-browser-warning": "true",
          ...(orgId ? createUserHeader(orgId) : {}),
        },
      }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setIsDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId, backendUrl, userId, rows]);

  const filteredTranscript = useMemo(() => {
    const turns = (Array.isArray(detail?.transcript) ? detail!.transcript! : []).filter(
      (t) => Boolean((t.message || t.text || "").trim())
    );
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return turns;
    return turns.filter((t) => (t.message || t.text || "").toLowerCase().includes(q));
  }, [detail, transcriptQuery]);

  const handleExportCsv = () => {
    const header = ["Conversation ID", "ElevenLabs ID", "Agent", "Status", "Duration (s)", "Fields Collected", "Credits Used", "Timestamp"];
    const body = rows.map((r) => [
      r.id,
      r.elevenlabs_conversation_id,
      r.agent_name || r.agent_id,
      r.status,
      String(r.duration_seconds ?? 0),
      String(r.data_collection_count ?? 0),
      r.credits_used != null ? String(r.credits_used) : "",
      new Date(r.created_at).toISOString(),
    ]);
    const csv = [header, ...body]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `call-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteConfirm = async () => {
    if (!confirmDelete || !backendUrl) return;
    const orgId = confirmDelete.organization_id || userId;
    try {
      const res = await fetch(
        `${backendUrl}/conversations/${encodeURIComponent(confirmDelete.id)}?organization_id=${encodeURIComponent(orgId)}`,
        {
          method: "DELETE",
          headers: {
            "ngrok-skip-browser-warning": "true",
            ...(orgId ? createUserHeader(orgId) : {}),
          },
        }
      );
      if (res.ok) {
        if (selectedId === confirmDelete.id) {
          setSelectedId(null);
          setDetail(null);
        }
        void fetchList();
      }
    } finally {
      setConfirmDelete(null);
    }
  };

  const badgeStyle = (status: string) => {
    const failed = status?.toLowerCase() === "failed" || status?.toLowerCase() === "error";
    return {
      display: "inline-flex",
      alignItems: "center",
      gap: 5,
      padding: "3px 9px",
      borderRadius: 999,
      fontSize: 11,
      fontWeight: 600,
      background: failed ? "rgba(239,68,68,0.14)" : "rgba(34,197,94,0.14)",
      color: failed ? "#f87171" : "#4ade80",
      textTransform: "capitalize" as const,
    };
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, width: "100%" }}>
      {confirmDelete && (
        <ConfirmModal
          open={Boolean(confirmDelete)}
          title="Delete call log"
          description={`Delete conversation ${confirmDelete.id} and its transcript? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={handleDeleteConfirm}
          onCancel={() => setConfirmDelete(null)}
        />
      )}

      {/* Header */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em" }}>
            Logs &amp; Transcripts
          </h1>
          <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>
            Inspect call transcripts, extracted data, and per-call credit billing
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={rows.length === 0}
          style={{
            padding: "8px 14px",
            borderRadius: 9,
            border: "1px solid var(--border)",
            background: "var(--surface)",
            color: "var(--fg)",
            fontSize: 12.5,
            fontWeight: 600,
            cursor: rows.length === 0 ? "not-allowed" : "pointer",
            opacity: rows.length === 0 ? 0.5 : 1,
          }}
        >
          Export CSV
        </button>
      </div>

      {/* Filters Toolbar */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search ID, sub user, or summary..."
          style={{
            flex: "1 1 240px",
            minWidth: 200,
            padding: "8px 12px",
            borderRadius: 9,
            border: "1px solid var(--border)",
            background: "var(--surface)",
            color: "var(--fg)",
            fontSize: 13,
          }}
        />
        <FilterDropdown
          value={agentFilter}
          onChange={(val) => setAgentFilter(val)}
          options={[
            { value: "all", label: "All agents" },
            ...agents.map((a) => ({ value: a.id, label: a.name })),
          ]}
        />
        <FilterDropdown
          value={statusFilter}
          onChange={(val) => setStatusFilter(val)}
          options={[
            { value: "all", label: "All statuses" },
            { value: "completed", label: "Completed" },
            { value: "done", label: "Done" },
            { value: "failed", label: "Failed" },
          ]}
        />
        <FilterDropdown
          value={rangeFilter}
          onChange={(val) => setRangeFilter(val as typeof rangeFilter)}
          options={[
            { value: "all", label: "All time" },
            { value: "today", label: "Today" },
            { value: "7d", label: "Last 7 days" },
            { value: "14d", label: "Last 14 days" },
            { value: "30d", label: "Last 30 days" },
          ]}
        />
      </div>

      {/* Full-width Call Logs Table */}
      <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr
                  style={{
                    borderBottom: "1px solid var(--border)",
                    textAlign: "left",
                    color: "var(--muted-2)",
                    fontSize: 11,
                    fontWeight: 500,
                    textTransform: "uppercase",
                    letterSpacing: "0.06em",
                  }}
                >
                  <th style={{ padding: "11px 16px" }}>Call / Agent</th>
                  <th style={{ padding: "11px 12px" }}>Status</th>
                  <th style={{ padding: "11px 12px" }}>Duration</th>
                  <th style={{ padding: "11px 12px" }}>Fields</th>
                  <th style={{ padding: "11px 12px" }}>Credits</th>
                  <th style={{ padding: "11px 16px", textAlign: "right" }}>Time</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "36px 16px", textAlign: "center", color: "var(--muted)" }}>
                      Loading call logs...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: "36px 16px", textAlign: "center", color: "var(--muted)" }}>
                      No conversations match the current filters.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const active = r.id === selectedId;
                    return (
                      <tr
                        key={r.id}
                        onClick={() => {
                          setInspectorTab("summary");
                          setSelectedId(r.id);
                        }}
                        style={{
                          borderBottom: "1px solid var(--border)",
                          background: active ? "var(--surface-2)" : "transparent",
                          cursor: "pointer",
                        }}
                      >
                        <td style={{ padding: "12px 16px" }}>
                          <div style={{ fontWeight: 600, color: "var(--fg)", fontSize: 13 }}>
                            {r.agent_name || r.agent_id}
                          </div>
                          <div style={{ fontSize: 11, color: "var(--muted-2)", marginTop: 2 }}>
                            {r.id}
                          </div>
                        </td>
                        <td style={{ padding: "12px 12px" }}>
                          <span style={badgeStyle(r.status)}>
                            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "currentColor" }} />
                            {r.status}
                          </span>
                        </td>
                        <td style={{ padding: "12px 12px", color: "var(--fg)", fontVariantNumeric: "tabular-nums" }}>
                          {formatDuration(r.duration_seconds)}
                        </td>
                        <td style={{ padding: "12px 12px", color: "var(--muted)" }}>
                          <span
                            style={{
                              padding: "2px 8px",
                              borderRadius: 6,
                              border: "1px solid var(--border)",
                              fontSize: 11,
                              fontWeight: 500,
                              color: "var(--fg)",
                              background: "var(--bg)",
                            }}
                          >
                            {r.data_collection_count ?? 0} fields
                          </span>
                        </td>
                        <td style={{ padding: "12px 12px", color: "var(--fg)", fontVariantNumeric: "tabular-nums" }}>
                          {r.credits_used != null ? r.credits_used.toFixed(2) : "—"}
                        </td>
                        <td style={{ padding: "12px 16px", textAlign: "right", color: "var(--muted)", fontSize: 12, whiteSpace: "nowrap" }}>
                          {new Date(r.created_at).toLocaleString()}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Centered Popup: Summary / Data / Billing (matches Add Organisation style) */}
        {selectedId && (
          <div
            onClick={() => {
              setSelectedId(null);
              setDetail(null);
            }}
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
              maxWidth: 540,
              maxHeight: "82vh",
              background: "var(--surface)",
              border: "1px solid var(--border-2)",
              borderRadius: 16,
              boxShadow: "var(--shadow)",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            {/* Inspector Header */}
            <div
              style={{
                padding: "20px 24px 14px",
                borderBottom: "1px solid var(--border)",
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: "var(--fg)" }}>
                    {detail?.agent_name || rows.find((r) => r.id === selectedId)?.agent_name || "Call"}
                  </span>
                  {detail && (
                    <span style={badgeStyle(detail.status)}>{detail.status}</span>
                  )}
                </div>
                <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 4 }}>
                  {selectedId} · {formatDuration(detail?.duration_seconds ?? 0)}
                  {detail?.credits_used != null ? ` · ${detail.credits_used.toFixed(2)} credits` : ""}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => {
                    const row = rows.find((r) => r.id === selectedId);
                    if (row) setConfirmDelete(row);
                  }}
                  style={{
                    padding: "5px 9px",
                    borderRadius: 7,
                    border: "1px solid rgba(239,68,68,0.35)",
                    background: "rgba(239,68,68,0.10)",
                    color: "#f87171",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setDetail(null);
                  }}
                  style={{
                    padding: "5px 9px",
                    borderRadius: 7,
                    border: "1px solid var(--border)",
                    background: "var(--surface-2)",
                    color: "var(--fg)",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div style={{ display: "flex", borderBottom: "1px solid var(--border)", padding: "0 20px", gap: 4 }}>
              {(
                [
                  { id: "summary", label: "Summary" },
                  { id: "data", label: `Data (${detail?.data_collection?.length ?? 0})` },
                  { id: "billing", label: "Billing & Meta" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInspectorTab(tab.id)}
                  style={{
                    padding: "10px 12px",
                    border: "none",
                    borderBottom: inspectorTab === tab.id ? "2px solid var(--fg)" : "2px solid transparent",
                    background: "transparent",
                    color: inspectorTab === tab.id ? "var(--fg)" : "var(--muted)",
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Inspector Body */}
            <div style={{ padding: "18px 24px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
              {isDetailLoading ? (
                <div style={{ fontSize: 13, color: "var(--muted)", padding: "24px 0", textAlign: "center" }}>
                  Loading call details...
                </div>
              ) : !detail ? (
                <div style={{ fontSize: 13, color: "var(--muted)", padding: "24px 0", textAlign: "center" }}>
                  Unable to load details for this call.
                </div>
              ) : inspectorTab === "summary" ? (
                detail.summary ? (
                  <div
                    style={{
                      padding: "14px 16px",
                      borderRadius: 10,
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: "var(--muted-2)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>
                      AI Summary
                    </div>
                    <div style={{ fontSize: 13, color: "var(--fg)", lineHeight: 1.55 }}>
                      {detail.summary}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: "var(--muted)", textAlign: "center", padding: "24px 0" }}>
                    No summary available for this call.
                  </div>
                )
              ) : inspectorTab === "data" ? (
                detail.data_collection && detail.data_collection.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {detail.data_collection.map((item) => (
                      <div
                        key={item.field_name}
                        style={{
                          padding: "10px 12px",
                          borderRadius: 9,
                          border: "1px solid var(--border)",
                          background: "var(--bg)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11, color: "var(--muted-2)", textTransform: "capitalize" }}>
                            {item.field_name.replace(/_/g, " ")}
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)", marginTop: 2, wordBreak: "break-word" }}>
                            {item.field_value || "—"}
                          </div>
                        </div>
                        {item.field_value && (
                          <button
                            type="button"
                            onClick={() => copyText(item.field_name, item.field_value || "")}
                            style={{
                              padding: "4px 8px",
                              borderRadius: 6,
                              border: "1px solid var(--border)",
                              background: "var(--surface-2)",
                              color: "var(--fg)",
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: "pointer",
                              flexShrink: 0,
                            }}
                          >
                            {copiedKey === item.field_name ? "Copied" : "Copy"}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: "var(--muted)", textAlign: "center", padding: "20px 0" }}>
                    No extracted data fields for this call.
                  </div>
                )
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {[
                    { label: "Conversation ID", value: detail.id, copy: true },
                    { label: "ElevenLabs ID", value: detail.elevenlabs_conversation_id, copy: true },
                    { label: "Sub User ID", value: detail.sub_user_id || "—", copy: Boolean(detail.sub_user_id) },
                    { label: "Cost (USD)", value: detail.cost_fiat_usd != null ? `$${detail.cost_fiat_usd.toFixed(6)}` : "—" },
                    { label: "USD → INR Rate", value: detail.usd_to_inr_rate != null ? `₹${detail.usd_to_inr_rate}` : "—" },
                    { label: "Raw Cost (INR)", value: detail.inr_cost != null ? `₹${detail.inr_cost.toFixed(4)}` : "—" },
                    { label: "Margin", value: detail.margin_percent != null ? `${detail.margin_percent}%` : "—" },
                    { label: "Billed Amount (INR)", value: detail.billed_amount_inr != null ? `₹${detail.billed_amount_inr.toFixed(4)}` : "—" },
                    { label: "Credits Deducted", value: detail.credits_used != null ? `${detail.credits_used.toFixed(4)} credits` : "Not deducted yet" },
                  ].map((meta) => (
                    <div
                      key={meta.label}
                      style={{
                        padding: "9px 12px",
                        borderRadius: 9,
                        border: "1px solid var(--border)",
                        background: "var(--bg)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                      }}
                    >
                      <span style={{ fontSize: 12, color: "var(--muted)" }}>{meta.label}</span>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--fg)", wordBreak: "break-all", textAlign: "right" }}>
                          {meta.value}
                        </span>
                        {meta.copy && meta.value !== "—" && (
                          <button
                            type="button"
                            onClick={() => copyText(meta.label, meta.value)}
                            style={{
                              padding: "3px 7px",
                              borderRadius: 6,
                              border: "1px solid var(--border)",
                              background: "var(--surface-2)",
                              color: "var(--fg)",
                              fontSize: 10.5,
                              fontWeight: 600,
                              cursor: "pointer",
                              flexShrink: 0,
                            }}
                          >
                            {copiedKey === meta.label ? "Copied" : "Copy"}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          </div>
        )}
    </div>
  );
}
