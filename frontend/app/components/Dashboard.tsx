"use client";

import { useEffect, useMemo, useState } from "react";

type DashboardAgent = {
  id: string;
  user_id: string;
  elevenlabs_agent_id: string;
  name: string;
  created_at: string;
};

type DashboardProps = {
  agents: DashboardAgent[];
  isLoading: boolean;
  deployedBaseUrl: string;
};

function normalizeClientParam(value: string | null): string {
  const normalized = String(value ?? "").trim();
  if (!normalized || normalized === '""' || normalized === "''") {
    return "";
  }
  return normalized;
}

function resolveBaseUrl(deployedBaseUrl: string): string {
  const fromEnv = (deployedBaseUrl || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  if (typeof window !== "undefined") {
    return window.location.origin.replace(/\/+$/, "");
  }
  return "";
}

function buildShareUrl(
  base: string,
  agentId: string,
  userId: string,
  clientName: string,
  clientId: string
): string {
  const safeBase = (base || "").trim().replace(/\/+$/, "");
  if (!safeBase) return "";

  const params = new URLSearchParams({
    agent_id: agentId,
    user_id: userId,
    client_name: clientName,
    client_id: clientId || userId,
  });

  return `${safeBase}/Agents?${params.toString()}`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export default function Dashboard({ agents, isLoading, deployedBaseUrl }: DashboardProps) {
  const totalAgents = agents.length;
  const activeAgents = Math.max(1, Math.round(totalAgents * 0.78));
  const callsToday = totalAgents * 9;
  const avgResolution = "01:42";
  const resolvedBaseUrl = resolveBaseUrl(deployedBaseUrl);
  const trafficBars = [30, 48, 42, 62, 70, 58, 76];
  const trafficColors = ["#38bdf8", "#2dd4bf", "#60a5fa", "#818cf8", "#a78bfa", "#22d3ee", "#7dd3fc"];
  const [animateIn, setAnimateIn] = useState(false);
  const clientNameFromUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    const params = new URL(window.location.href).searchParams;
    return normalizeClientParam(params.get("client_name"));
  }, []);
  const clientIdFromUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    const params = new URL(window.location.href).searchParams;
    return normalizeClientParam(params.get("client_id"));
  }, []);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => setAnimateIn(true));
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      className="w-full px-4 md:px-6 py-5"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 16,
        background:
          "radial-gradient(circle at 0% 0%, rgba(189, 228, 255, 0.45) 0%, rgba(219, 234, 254, 0.3) 35%, rgba(241, 245, 249, 0.55) 100%)",
      }}
    >
      <div className="dashboard-header-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h2 style={{ fontSize: 28, fontWeight: 700, margin: 0, color: "#0f172a", letterSpacing: "0.01em" }}>Dashboard</h2>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
        <div
          className="glass-card"
          style={{
            border: "1px solid rgba(148, 163, 184, 0.25)",
            borderRadius: 14,
            background: "linear-gradient(155deg, rgba(255,255,255,0.65) 0%, rgba(235,245,255,0.45) 100%)",
            padding: 14,
            color: "#0f172a",
            boxShadow: "0 14px 30px rgba(15, 23, 42, 0.08)",
            backdropFilter: "blur(12px)",
            transition: "transform 240ms ease, box-shadow 240ms ease, border-color 240ms ease",
          }}
        >
          <div style={{ color: "#475569", fontSize: 12 }}>Total Agents</div>
          <div style={{ fontSize: 28, fontWeight: 700, color: "#0f172a" }}>{totalAgents}</div>
        </div>
        <div
          className="glass-card"
          style={{
            border: "1px solid rgba(148, 163, 184, 0.25)",
            borderRadius: 14,
            background: "linear-gradient(155deg, rgba(255,255,255,0.65) 0%, rgba(236,253,245,0.46) 100%)",
            padding: 14,
            color: "#0f172a",
            boxShadow: "0 14px 30px rgba(15, 23, 42, 0.08)",
            backdropFilter: "blur(12px)",
            transition: "transform 240ms ease, box-shadow 240ms ease, border-color 240ms ease",
          }}
        >
          <div style={{ color: "#475569", fontSize: 12 }}>Active Agents</div>
          <div style={{ fontSize: 28, fontWeight: 700, color: "#0f172a" }}>{activeAgents}</div>
        </div>
        <div
          className="glass-card"
          style={{
            border: "1px solid rgba(148, 163, 184, 0.25)",
            borderRadius: 14,
            background: "linear-gradient(155deg, rgba(255,255,255,0.65) 0%, rgba(243,232,255,0.52) 100%)",
            padding: 14,
            color: "#0f172a",
            boxShadow: "0 14px 30px rgba(15, 23, 42, 0.08)",
            backdropFilter: "blur(12px)",
            transition: "transform 240ms ease, box-shadow 240ms ease, border-color 240ms ease",
          }}
        >
          <div style={{ color: "#475569", fontSize: 12 }}>Calls Today</div>
          <div style={{ fontSize: 28, fontWeight: 700, color: "#0f172a" }}>{callsToday}</div>
        </div>
        <div
          className="glass-card"
          style={{
            border: "1px solid rgba(148, 163, 184, 0.25)",
            borderRadius: 14,
            background: "linear-gradient(155deg, rgba(255,255,255,0.65) 0%, rgba(255,247,237,0.58) 100%)",
            padding: 14,
            color: "#0f172a",
            boxShadow: "0 14px 30px rgba(15, 23, 42, 0.08)",
            backdropFilter: "blur(12px)",
            transition: "transform 240ms ease, box-shadow 240ms ease, border-color 240ms ease",
          }}
        >
          <div style={{ color: "#475569", fontSize: 12 }}>Avg Resolution</div>
          <div style={{ fontSize: 28, fontWeight: 700, color: "#0f172a" }}>{avgResolution}</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }}>
        <div
          className="glass-panel"
          style={{
            border: "1px solid rgba(148, 163, 184, 0.25)",
            borderRadius: 14,
            background: "linear-gradient(155deg, rgba(255,255,255,0.72) 0%, rgba(226,232,240,0.42) 100%)",
            padding: 16,
            boxShadow: "0 16px 34px rgba(15, 23, 42, 0.08)",
            backdropFilter: "blur(12px)",
            transition: "transform 260ms ease, box-shadow 260ms ease",
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 12, color: "#1e293b" }}>Traffic Trend (Mock)</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 96 }}>
            {trafficBars.map((value, idx) => (
              <div
                key={idx}
                style={{
                  flex: 1,
                  background: `linear-gradient(180deg, ${trafficColors[idx]} 0%, rgba(15,23,42,0.72) 180%)`,
                  borderRadius: 6,
                  height: animateIn ? `${value}%` : "10%",
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.28)",
                  transition: `height 620ms cubic-bezier(0.2, 0.7, 0.2, 1) ${idx * 40}ms`,
                }}
              />
            ))}
          </div>
        </div>

        <div
          className="glass-panel"
          style={{
            border: "1px solid rgba(148, 163, 184, 0.25)",
            borderRadius: 14,
            background: "linear-gradient(155deg, rgba(255,255,255,0.72) 0%, rgba(226,232,240,0.42) 100%)",
            padding: 16,
            boxShadow: "0 16px 34px rgba(15, 23, 42, 0.08)",
            backdropFilter: "blur(12px)",
            transition: "transform 260ms ease, box-shadow 260ms ease",
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 12, color: "#1e293b" }}>Data Sheet (Mock)</div>
          <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
            <tbody>
              <tr>
                <td style={{ color: "#64748b", padding: "7px 0" }}>Escalation Rate</td>
                <td style={{ textAlign: "right", color: "#ef4444", fontWeight: 700 }}>4.2%</td>
              </tr>
              <tr>
                <td style={{ color: "#64748b", padding: "7px 0" }}>CSAT</td>
                <td style={{ textAlign: "right", color: "#22c55e", fontWeight: 700 }}>96.1%</td>
              </tr>
              <tr>
                <td style={{ color: "#64748b", padding: "7px 0" }}>Fallback Rate</td>
                <td style={{ textAlign: "right", color: "#f59e0b", fontWeight: 700 }}>2.8%</td>
              </tr>
              <tr>
                <td style={{ color: "#64748b", padding: "7px 0" }}>Voice Errors</td>
                <td style={{ textAlign: "right", color: "#0ea5e9", fontWeight: 700 }}>0.3%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div
        className="glass-panel"
        style={{
          border: "1px solid rgba(148, 163, 184, 0.25)",
          borderRadius: 14,
          background: "linear-gradient(155deg, rgba(255,255,255,0.72) 0%, rgba(226,232,240,0.42) 100%)",
          padding: 14,
          boxShadow: "0 16px 34px rgba(15, 23, 42, 0.08)",
          backdropFilter: "blur(12px)",
          transition: "transform 260ms ease, box-shadow 260ms ease",
        }}
      >
        <h3 style={{ margin: 0, marginBottom: 10, fontSize: 16, color: "#0f172a" }}>Agents</h3>
        {!deployedBaseUrl && (
          <div
            style={{
              marginBottom: 10,
              color: "#9a3412",
              fontSize: 12,
              background: "#fff7ed",
              border: "1px solid #fed7aa",
              borderRadius: 8,
              padding: "8px 10px",
              backdropFilter: "blur(6px)",
            }}
          >
            NEXT_PUBLIC_DEPLOYED_URL is missing in .env; using current site origin as fallback.
          </div>
        )}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
            <thead>
              <tr
                style={{
                  textAlign: "left",
                  borderBottom: "1px solid rgba(148, 163, 184, 0.3)",
                  background: "rgba(255, 255, 255, 0.45)",
                }}
              >
                <th style={{ padding: "10px 8px", color: "#334155" }}>Agent Name</th>
                <th style={{ padding: "10px 8px", color: "#334155" }}>URL</th>
                <th style={{ padding: "10px 8px", color: "#334155" }}>Created At</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td style={{ padding: "12px 8px", color: "#475569" }} colSpan={3}>Loading agents...</td>
                </tr>
              ) : agents.length === 0 ? (
                <tr>
                  <td style={{ padding: "12px 8px", color: "#475569" }} colSpan={3}>No agents created yet.</td>
                </tr>
              ) : (
                agents.map((agent) => {
                  const shareUrl = buildShareUrl(
                    resolvedBaseUrl,
                    agent.elevenlabs_agent_id,
                    agent.user_id,
                    clientNameFromUrl,
                    clientIdFromUrl || agent.user_id
                  );
                  return (
                    <tr key={agent.id} style={{ borderBottom: "1px solid rgba(148, 163, 184, 0.22)", transition: "background 180ms ease" }}>
                      <td style={{ padding: "10px 8px", color: "#0f172a", fontWeight: 600 }}>{agent.name}</td>
                      <td style={{ padding: "10px 8px", color: "#2563eb" }}>
                        {shareUrl ? (
                          <a
                            href={shareUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => localStorage.setItem("ns_last_agent_name", agent.name || "")}
                            style={{ color: "#2563eb", textDecoration: "underline", fontWeight: 600, transition: "color 180ms ease" }}
                          >
                            {shareUrl}
                          </a>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td style={{ padding: "10px 8px", color: "#334155" }}>{formatDate(agent.created_at)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <style jsx>{`
        .glass-card:hover {
          transform: translateY(-3px);
          box-shadow: 0 20px 40px rgba(15, 23, 42, 0.12) !important;
          border-color: rgba(59, 130, 246, 0.35) !important;
        }

        .glass-panel:hover {
          transform: translateY(-2px);
          box-shadow: 0 22px 44px rgba(15, 23, 42, 0.12) !important;
        }

        .live-dot {
          animation: pulseDot 1.8s ease-in-out infinite;
        }

        @keyframes pulseDot {
          0% {
            opacity: 0.5;
            transform: scale(0.95);
          }
          50% {
            opacity: 1;
            transform: scale(1.1);
          }
          100% {
            opacity: 0.5;
            transform: scale(0.95);
          }
        }

        @media (max-width: 640px) {
          .dashboard-header-row {
            flex-direction: column;
            align-items: flex-start;
          }
        }
      `}</style>
    </div>
  );
}
