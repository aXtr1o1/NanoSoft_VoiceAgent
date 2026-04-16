"use client";

import { useEffect, useState } from "react";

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
  userId: string
): string {
  const safeBase = (base || "").trim().replace(/\/+$/, "");
  if (!safeBase) return "";

  const params = new URLSearchParams({
    agent_id: agentId,
    user_id: userId,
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
  const [animateIn, setAnimateIn] = useState(false);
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
        background: "transparent",
      }}
    >
      <div className="dashboard-header-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h2 style={{ fontSize: 22, fontWeight: 720, margin: 0, letterSpacing: "-0.02em" }}>Dashboard</h2>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
        <div
          className="panel"
          style={{
            padding: 14,
          }}
        >
          <div style={{ color: "var(--muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Total Agents</div>
          <div style={{ fontSize: 28, fontWeight: 740 }}>{totalAgents}</div>
        </div>
        <div
          className="panel"
          style={{
            padding: 14,
          }}
        >
          <div style={{ color: "var(--muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Active Agents</div>
          <div style={{ fontSize: 28, fontWeight: 740 }}>{activeAgents}</div>
        </div>
        <div
          className="panel"
          style={{
            padding: 14,
          }}
        >
          <div style={{ color: "var(--muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Calls Today</div>
          <div style={{ fontSize: 28, fontWeight: 740 }}>{callsToday}</div>
        </div>
        <div
          className="panel"
          style={{
            padding: 14,
          }}
        >
          <div style={{ color: "var(--muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Avg Resolution</div>
          <div style={{ fontSize: 28, fontWeight: 740 }}>{avgResolution}</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }}>
        <div
          className="panel"
          style={{ padding: 16 }}
        >
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Traffic Trend (Mock)</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 96 }}>
            {trafficBars.map((value, idx) => (
              <div
                key={idx}
                style={{
                  flex: 1,
                  background: "linear-gradient(180deg, var(--fg) 0%, rgba(127,127,127,0.12) 180%)",
                  borderRadius: 10,
                  height: animateIn ? `${value}%` : "10%",
                  opacity: 0.92,
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.12)",
                  transition: `height 620ms cubic-bezier(0.2, 0.7, 0.2, 1) ${idx * 40}ms`,
                }}
              />
            ))}
          </div>
        </div>

        <div
          className="panel"
          style={{ padding: 16 }}
        >
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Data Sheet (Mock)</div>
          <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
            <tbody>
              <tr>
                <td style={{ color: "var(--muted)", padding: "7px 0" }}>Escalation Rate</td>
                <td style={{ textAlign: "right", color: "var(--fg)", fontWeight: 700 }}>4.2%</td>
              </tr>
              <tr>
                <td style={{ color: "var(--muted)", padding: "7px 0" }}>CSAT</td>
                <td style={{ textAlign: "right", color: "var(--fg)", fontWeight: 700 }}>96.1%</td>
              </tr>
              <tr>
                <td style={{ color: "var(--muted)", padding: "7px 0" }}>Fallback Rate</td>
                <td style={{ textAlign: "right", color: "var(--fg)", fontWeight: 700 }}>2.8%</td>
              </tr>
              <tr>
                <td style={{ color: "var(--muted)", padding: "7px 0" }}>Voice Errors</td>
                <td style={{ textAlign: "right", color: "var(--fg)", fontWeight: 700 }}>0.3%</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div
        className="panel"
        style={{ padding: 14 }}
      >
        <h3 style={{ margin: 0, marginBottom: 10, fontSize: 16 }}>Agents</h3>
        {!deployedBaseUrl && (
          <div
            style={{
              marginBottom: 10,
              color: "var(--muted)",
              fontSize: 12,
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 12,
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
                  borderBottom: "1px solid var(--border)",
                  background: "var(--surface)",
                }}
              >
                <th style={{ padding: "10px 8px", color: "var(--muted)" }}>Agent Name</th>
                <th style={{ padding: "10px 8px", color: "var(--muted)" }}>URL</th>
                <th style={{ padding: "10px 8px", color: "var(--muted)" }}>Created At</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td style={{ padding: "12px 8px", color: "var(--muted)" }} colSpan={3}>Loading agents...</td>
                </tr>
              ) : agents.length === 0 ? (
                <tr>
                  <td style={{ padding: "12px 8px", color: "var(--muted)" }} colSpan={3}>No agents created yet.</td>
                </tr>
              ) : (
                agents.map((agent) => {
                  const shareUrl = buildShareUrl(
                    resolvedBaseUrl,
                    agent.elevenlabs_agent_id,
                    agent.user_id
                  );
                  return (
                    <tr key={agent.id} style={{ borderBottom: "1px solid var(--border)", transition: "background 180ms ease" }}>
                      <td style={{ padding: "10px 8px", color: "var(--fg)", fontWeight: 600 }}>{agent.name}</td>
                      <td style={{ padding: "10px 8px", color: "var(--fg)" }}>
                        {shareUrl ? (
                          <a
                            href={shareUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => localStorage.setItem("ns_last_agent_name", agent.name || "")}
                            style={{ color: "var(--fg)", textDecoration: "underline", fontWeight: 600, transition: "opacity 180ms ease", opacity: 0.85 }}
                          >
                            {shareUrl}
                          </a>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td style={{ padding: "10px 8px", color: "var(--muted)" }}>{formatDate(agent.created_at)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <style jsx>{`
        /* legacy hover styles removed (monochrome theme uses global styles) */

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
