"use client";

import { useMemo, useState } from "react";
import FilterDropdown from "./FilterDropdown";
import ConfirmModal from "./ConfirmModal";
import { AdminAgent, CreditAccount, Organisation } from "./types";

type OrganisationsViewProps = {
  backendUrl: string;
  organisations: Organisation[];
  agents: AdminAgent[];
  creditMap: Record<string, CreditAccount>;
  isLoading: boolean;
  onRefresh: () => void;
  onCreateAgentForOrg: (orgId: string) => void;
};

type VerifyEndpointItem = {
  path: string;
  ok: boolean;
  status_code?: number | null;
};

type ConnectionCheckStatus = "untested" | "verified" | "failed";

type VerifyState = {
  checking: boolean;
  reachable?: boolean;
  resolvedUrl?: string;
  statusCode?: number | null;
  message?: string;
  endpoints?: VerifyEndpointItem[];
};

export default function OrganisationsView({
  backendUrl,
  organisations,
  agents,
  creditMap,
  isLoading,
  onRefresh,
  onCreateAgentForOrg,
}: OrganisationsViewProps) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "complaint" | "service_provider">("all");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<Organisation | null>(null);
  const [confirmDeleteOrg, setConfirmDeleteOrg] = useState<Organisation | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [agentType, setAgentType] = useState<"complaint" | "service_provider">("complaint");
  const [baseUrl, setBaseUrl] = useState("");
  const [jwtToken, setJwtToken] = useState("");
  const [userIdHeader, setUserIdHeader] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionCheckStatus>("untested");
  const [verifyState, setVerifyState] = useState<VerifyState>({ checking: false });

  const filteredOrgs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return organisations.filter((org) => {
      if (typeFilter !== "all" && (org.agent_type || "complaint") !== typeFilter) return false;
      if (!q) return true;
      return (
        org.name.toLowerCase().includes(q) ||
        org.id.toLowerCase().includes(q) ||
        (org.base_url || "").toLowerCase().includes(q)
      );
    });
  }, [organisations, search, typeFilter]);

  const openCreateModal = () => {
    setEditingOrg(null);
    setName("");
    setAgentType("complaint");
    setBaseUrl("");
    setJwtToken("");
    setUserIdHeader("");
    setShowAdvanced(false);
    setFormError(null);
    setConnectionStatus("untested");
    setVerifyState({ checking: false });
    setDrawerOpen(true);
  };

  const openEditDrawer = (org: Organisation) => {
    setEditingOrg(org);
    setName(org.name || "");
    setAgentType(org.agent_type === "service_provider" ? "service_provider" : "complaint");
    setBaseUrl(org.base_url || "");
    setJwtToken(org.jwt_token || "");
    setUserIdHeader(org.user_id_header || "");
    setShowAdvanced(false);
    setFormError(null);
    setConnectionStatus("untested");
    setVerifyState({ checking: false });
    setDrawerOpen(true);
  };

  const SMARTFM_URL_TEMPLATE = (process.env.NEXT_PUBLIC_SMARTFM_BASE_URL_TEMPLATE || "").trim();

  const previewUrl = useMemo(() => {
    if (baseUrl.trim()) return baseUrl.trim();
    if (agentType === "complaint" && name.trim() && SMARTFM_URL_TEMPLATE) {
      const slug = name.trim().toLowerCase().replace(/\s+/g, "");
      return SMARTFM_URL_TEMPLATE.replace("{user_name}", slug);
    }
    return "";
  }, [baseUrl, agentType, name, SMARTFM_URL_TEMPLATE]);

  const runVerifyConnection = async (): Promise<boolean> => {
    setVerifyState({ checking: true });
    try {
      const res = await fetch(`${backendUrl}/organizations/verify-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
        body: JSON.stringify({
          name,
          agent_type: agentType,
          base_url: baseUrl || null,
          jwt_token: jwtToken || null,
          user_id_header: userIdHeader || null,
        }),
      });
      const data = await res.json();
      const ok = Boolean(data.reachable);
      setConnectionStatus(ok ? "verified" : "failed");
      setVerifyState({
        checking: false,
        reachable: ok,
        resolvedUrl: data.resolved_url,
        statusCode: data.status_code,
        message: data.message,
        endpoints: Array.isArray(data.endpoints) ? data.endpoints : undefined,
      });
      return ok;
    } catch (err: any) {
      setConnectionStatus("failed");
      setVerifyState({
        checking: false,
        reachable: false,
        message: err?.message || "Unable to verify connection",
      });
      return false;
    }
  };

  const handleVerifyConnection = async () => {
    setFormError(null);
    await runVerifyConnection();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError("Organisation name is required.");
      return;
    }
    if (agentType === "service_provider" && !baseUrl.trim()) {
      setFormError("Service URL is required for Service Provider organisations.");
      return;
    }
    if (connectionStatus === "failed") {
      setFormError(verifyState.message || "Connection verification failed. Please fix the domain and verify again.");
      return;
    }

    setSaving(true);
    setFormError(null);

    if (connectionStatus === "untested") {
      const ok = await runVerifyConnection();
      if (!ok) {
        setSaving(false);
        return;
      }
    }

    try {
      if (editingOrg) {
        const res = await fetch(`${backendUrl}/organizations/${editingOrg.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
          body: JSON.stringify({
            name: name.trim(),
            agent_type: agentType,
            base_url: baseUrl.trim() || previewUrl || null,
            jwt_token: jwtToken.trim() || null,
            user_id_header: userIdHeader.trim() || null,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || "Failed to update organisation");
        }
      } else {
        const adminId = typeof window !== "undefined" ? (localStorage.getItem("ns_admin_id") || undefined) : undefined;
        const res = await fetch(`${backendUrl}/organizations/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
          body: JSON.stringify({
            admin_id: adminId,
            name: name.trim(),
            agent_type: agentType,
            base_url: baseUrl.trim() || null,
            jwt_token: jwtToken.trim() || null,
            user_id_header: userIdHeader.trim() || null,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || "Failed to create organisation");
        }
      }

      setDrawerOpen(false);
      onRefresh();
    } catch (err: any) {
      setFormError(err?.message || "Failed to save organisation");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (org: Organisation) => {
    setConfirmDeleteOrg(org);
  };

  const executeDelete = async () => {
    if (!confirmDeleteOrg) return;
    const target = confirmDeleteOrg;
    setConfirmDeleteOrg(null);
    try {
      const res = await fetch(`${backendUrl}/organizations/${target.id}`, {
        method: "DELETE",
        headers: { "ngrok-skip-browser-warning": "true" },
      });
      if (res.ok) onRefresh();
    } catch {
      // ignore
    }
  };

  const mappedAgentsForEditing = useMemo(() => {
    if (!editingOrg) return [];
    return agents.filter((a) => a.user_id === editingOrg.id);
  }, [agents, editingOrg]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, width: "100%" }}>
      {/* Header */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: "var(--fg)", letterSpacing: "-0.02em" }}>
            Organisations
          </h1>
          <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>
            Assign or modify the organisation associated with each agent
          </p>
        </div>
        <button
          onClick={openCreateModal}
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
          + Add organisation
        </button>
      </div>

      {/* Single-Row Filter Bar */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <input
          type="text"
          className="toolbar-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search organisations..."
          style={{
            padding: "9px 12px",
            borderRadius: 9,
            border: "1px solid var(--border)",
            background: "var(--surface)",
            color: "var(--fg)",
            fontSize: 13,
          }}
        />
        <FilterDropdown
          value={typeFilter}
          onChange={(val) => setTypeFilter(val as any)}
          minWidth={145}
          options={[
            { value: "all", label: "Type: All" },
            { value: "complaint", label: "Complaint (FM)" },
            { value: "service_provider", label: "Service Provider (B2C)" },
          ]}
        />
      </div>

      {/* Table */}
      <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left", color: "var(--muted-2)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>
              <th style={{ padding: "12px 18px" }}>Organisation</th>
              <th style={{ padding: "12px 14px" }}>Type</th>
              <th style={{ padding: "12px 14px" }}>Endpoint</th>
              <th style={{ padding: "12px 14px" }}>Agents</th>
              <th style={{ padding: "12px 14px" }}>Active</th>
              <th style={{ padding: "12px 14px" }}>Credits Left</th>
              <th style={{ padding: "12px 18px", textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              [0, 1, 2, 3].map((row) => (
                <tr key={row} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "14px 18px" }}><div className="saas-skeleton" style={{ height: 14, width: 120 }} /></td>
                  <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 20, width: 92, borderRadius: 999 }} /></td>
                  <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 14, width: 190 }} /></td>
                  <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 14, width: 24 }} /></td>
                  <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 14, width: 24 }} /></td>
                  <td style={{ padding: "14px 14px" }}><div className="saas-skeleton" style={{ height: 14, width: 52 }} /></td>
                  <td style={{ padding: "14px 18px", textAlign: "right" }}><div className="saas-skeleton" style={{ height: 26, width: 130, marginLeft: "auto" }} /></td>
                </tr>
              ))
            ) : filteredOrgs.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: "44px 24px", textAlign: "center" }}>
                  <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 10, maxWidth: 340 }}>
                    <div style={{ width: 40, height: 40, borderRadius: 12, background: "var(--surface-2)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)" }}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <rect x="4" y="3" width="16" height="18" rx="2" />
                        <path d="M9 7h6M9 11h6M9 15h4" />
                      </svg>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: "var(--fg)" }}>No organisations found</div>
                    <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Create a client organisation to configure its endpoint and manage its voice agents.</div>
                    <button
                      type="button"
                      onClick={openCreateModal}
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
                      + Add organisation
                    </button>
                  </div>
                </td>
              </tr>
            ) : (
              filteredOrgs.map((org) => {
                const orgAgents = agents.filter((a) => a.user_id === org.id);
                const activeCount = orgAgents.filter((a) => a.is_active !== false).length;
                const creditsLeft = orgAgents.reduce(
                  (sum, a) => sum + (creditMap[a.id]?.remaining ?? 0),
                  0
                );
                const isComplaint = (org.agent_type || "complaint") === "complaint";

                return (
                  <tr
                    key={org.id}
                    className="saas-row"
                    style={{
                      borderBottom: "1px solid var(--border)",
                      background: drawerOpen && editingOrg?.id === org.id ? "rgba(6, 182, 212, 0.08)" : undefined,
                    }}
                  >
                    <td style={{ padding: "13px 18px" }}>
                      <div style={{ fontWeight: 600, color: "var(--fg)" }}>{org.name}</div>
                    </td>
                    <td style={{ padding: "13px 14px" }}>
                      <span
                        style={{
                          padding: "4px 9px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          background: isComplaint ? "rgba(59,130,246,0.14)" : "rgba(168,85,247,0.14)",
                          color: isComplaint ? "#60a5fa" : "#c084fc",
                        }}
                      >
                        {isComplaint ? "Complaint (FM)" : "Service Provider"}
                      </span>
                    </td>
                    <td style={{ padding: "13px 14px", maxWidth: 280 }}>
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--muted)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={org.base_url || ""}
                      >
                        {org.base_url || "—"}
                      </div>
                    </td>
                    <td style={{ padding: "13px 14px", fontWeight: 600 }}>{orgAgents.length}</td>
                    <td style={{ padding: "13px 14px" }}>
                      <span style={{ color: activeCount > 0 ? "#4ade80" : "var(--muted-2)", fontWeight: 600 }}>
                        {activeCount}
                      </span>
                    </td>
                    <td style={{ padding: "13px 14px", fontWeight: 600 }}>
                      {creditsLeft.toLocaleString()}
                    </td>
                    <td style={{ padding: "13px 18px", textAlign: "right" }}>
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          onClick={() => onCreateAgentForOrg(org.id)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: 7,
                            border: "1px solid var(--border)",
                            background: "var(--surface-2)",
                            color: "var(--fg)",
                            fontSize: 12,
                            cursor: "pointer",
                          }}
                        >
                          + Agent
                        </button>
                        <button
                          onClick={() => openEditDrawer(org)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: 7,
                            border: "1px solid var(--border)",
                            background: "transparent",
                            color: "var(--fg)",
                            fontSize: 12,
                            cursor: "pointer",
                          }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDelete(org)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: 7,
                            border: "1px solid rgba(239,68,68,0.3)",
                            background: "transparent",
                            color: "#f87171",
                            fontSize: 12,
                            cursor: "pointer",
                          }}
                        >
                          Delete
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

      {/* Centered Modal for Add / Edit Organisation */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.72)",
            backdropFilter: "blur(6px)",
            zIndex: 1200,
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
              maxHeight: "90vh",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 18,
            }}
          >
            {/* Modal Header */}
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                {!editingOrg && (
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      background: "var(--surface-2)",
                      border: "1px solid var(--border)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                      <rect x="4" y="3" width="16" height="18" rx="2" />
                      <path d="M9 7h6M9 11h6M9 15h4" />
                    </svg>
                  </div>
                )}
                <div>
                  <h2 style={{ fontSize: 17, fontWeight: 700, color: "var(--fg)" }}>
                    {editingOrg ? `Edit ${editingOrg.name}` : "Add Organisation"}
                  </h2>
                  <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                    {editingOrg
                      ? "Update organisation details and view mapped agents."
                      : "Create a client organisation to group and manage its voice agents."}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                style={{
                  width: 28,
                  height: 28,
                  border: "1px solid var(--border)",
                  background: "var(--surface-2)",
                  color: "var(--muted)",
                  borderRadius: 8,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 12,
                }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                  Organisation Name
                </label>
                <input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setConnectionStatus("untested");
                    setVerifyState({ checking: false });
                  }}
                  placeholder="Enter organisation name"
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

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                  Agent Type
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {(["complaint", "service_provider"] as const).map((t) => (
                    <button
                      type="button"
                      key={t}
                      onClick={() => {
                        setAgentType(t);
                        setConnectionStatus("untested");
                        setVerifyState({ checking: false });
                      }}
                      style={{
                        padding: "9px 12px",
                        borderRadius: 10,
                        border: agentType === t ? "1px solid var(--fg)" : "1px solid var(--border)",
                        background: agentType === t ? "var(--surface-2)" : "var(--bg)",
                        color: agentType === t ? "var(--fg)" : "var(--muted)",
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {t === "complaint" ? "Complaint (FM)" : "Service Provider"}
                    </button>
                  ))}
                </div>
              </div>

              {agentType === "service_provider" && (
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 500, color: "var(--muted)", marginBottom: 6 }}>
                    Service Endpoint URL
                  </label>
                  <input
                    value={baseUrl}
                    onChange={(e) => {
                      setBaseUrl(e.target.value);
                      setConnectionStatus("untested");
                      setVerifyState({ checking: false });
                    }}
                    placeholder="https://api.example.com"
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
              )}

              {/* Connection Verification Bar */}
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  background: "var(--bg)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: "var(--fg)" }}>
                      Connection Status
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: "var(--muted-2)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {previewUrl || "Enter organisation name to check"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleVerifyConnection}
                    disabled={verifyState.checking || (!name.trim() && !baseUrl.trim())}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 8,
                      border: "1px solid var(--border)",
                      background: "var(--surface-2)",
                      color: "var(--fg)",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {verifyState.checking ? "Verifying..." : "Verify Connection"}
                  </button>
                </div>
                {verifyState.message && (
                  <div
                    style={{
                      fontSize: 12,
                      padding: "7px 10px",
                      borderRadius: 8,
                      background: verifyState.reachable ? "rgba(34,197,94,0.12)" : "rgba(239,68,68,0.12)",
                      color: verifyState.reachable ? "#4ade80" : "#f87171",
                    }}
                  >
                    {verifyState.reachable ? "✓ " : "✕ "}
                    {verifyState.message}
                  </div>
                )}
              </div>

              {formError && (
                <div style={{ fontSize: 12, color: "#f87171" }}>{formError}</div>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  style={{
                    padding: "9px 16px",
                    borderRadius: 9,
                    border: "1px solid var(--border)",
                    background: "var(--surface-2)",
                    color: "var(--fg)",
                    fontWeight: 600,
                    fontSize: 12.5,
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    padding: "9px 18px",
                    borderRadius: 9,
                    border: "none",
                    background: "var(--btn-primary-bg)",
                    color: "var(--btn-primary-fg)",
                    fontWeight: 600,
                    fontSize: 12.5,
                    cursor: "pointer",
                  }}
                >
                  {saving ? "Saving..." : editingOrg ? "Save changes" : "Create Organisation"}
                </button>
              </div>
            </form>

            {editingOrg && (
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted-2)", marginBottom: 8 }}>
                  Mapped Agents ({mappedAgentsForEditing.length})
                </div>
                {mappedAgentsForEditing.length === 0 ? (
                  <div style={{ fontSize: 12, color: "var(--muted-2)" }}>No agents mapped yet.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {mappedAgentsForEditing.map((a) => (
                      <div
                        key={a.id}
                        style={{
                          padding: "9px 12px",
                          borderRadius: 8,
                          border: "1px solid var(--border)",
                          background: "var(--bg)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 12.5,
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>{a.name}</span>
                        <span style={{ color: a.is_active !== false ? "#4ade80" : "var(--muted-2)" }}>
                          ● {a.is_active !== false ? "Active" : "Inactive"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      <ConfirmModal
        open={Boolean(confirmDeleteOrg)}
        title="Delete organisation"
        description={`Are you sure you want to delete "${confirmDeleteOrg?.name || ""}" and all of its mapped agents and call records?`}
        confirmLabel="Delete organisation"
        danger
        onConfirm={executeDelete}
        onCancel={() => setConfirmDeleteOrg(null)}
      />
    </div>
  );
}
