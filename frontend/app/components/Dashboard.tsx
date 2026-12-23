"use client";

import { useEffect, useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";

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
  userId: string;
  backendUrl: string;
  onDeleteAgent?: (agentId: string) => void;
  onEditAgent?: (agent: DashboardAgent) => void;
  onAddAgent?: () => void;
  refreshTrigger?: number;
};

function DotsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
      <circle cx="3" cy="8" r="1.5" fill="currentColor" />
      <circle cx="8" cy="8" r="1.5" fill="currentColor" />
      <circle cx="13" cy="8" r="1.5" fill="currentColor" />
    </svg>
  );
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

  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}

export default function Dashboard({ agents, isLoading, deployedBaseUrl, userId, backendUrl, onDeleteAgent, onEditAgent, onAddAgent, showOnlyTable = false, refreshTrigger = 0 }: DashboardProps & { showOnlyTable?: boolean }) {
  const [conversations, setConversations] = useState<any[]>([]);
  const [sessionCounts, setSessionCounts] = useState<Record<string, number>>({});
  const [selectedTimeframe, setSelectedTimeframe] = useState("Daily");
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState("all");
  const chartScrollRef = useRef<HTMLDivElement>(null);
  const lineChartScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userId || !backendUrl) return;

    const fetchSessionCounts = async () => {
      setIsSyncing(true);
      try {
        const response = await fetch(`${backendUrl}/conversations?organization_id=${userId}`, {
          headers: {
            "user-id": userId,
            "ngrok-skip-browser-warning": "true",
          },
        });

        if (!response.ok) throw new Error(`Failed to fetch sessions: ${response.status}`);

        const data = await response.json();
        const list = Array.isArray(data) ? data : [];
        setConversations(list);

        const counts: Record<string, number> = {};
        list.forEach((conv: any) => {
          const aId = conv.agent_id;
          if (aId) {
            counts[aId] = (counts[aId] || 0) + 1;
          }
        });
        setSessionCounts(counts);
        setLastUpdated(new Date());
      } catch (error) {
        console.error("Dashboard sync error:", error);
      } finally {
        setIsSyncing(false);
      }
    };

    fetchSessionCounts();
  }, [userId, backendUrl, refreshTrigger]);

  // Auto-scroll chart to the end (Latest Week) on load
  useEffect(() => {
    if (chartScrollRef.current) {
      chartScrollRef.current.scrollLeft = chartScrollRef.current.scrollWidth;
    }
  }, [conversations]);

  // Auto-scroll line chart to the end on load or timeframe change
  useEffect(() => {
    if (lineChartScrollRef.current) {
      lineChartScrollRef.current.scrollLeft = lineChartScrollRef.current.scrollWidth;
    }
  }, [conversations, selectedTimeframe]);

  // Weekly Stats Logic
  const getWeeklyStats = () => {
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
    const now = new Date();
    // Get current week's Monday
    const monday = new Date(now);
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1);
    monday.setDate(diff);
    monday.setHours(0, 0, 0, 0);

    const createdStats = [0, 0, 0, 0, 0];
    const usageStats = [0, 0, 0, 0, 0];

    // Agents created this week (Mon-Fri)
    agents.forEach(agent => {
      const cDate = new Date(agent.created_at);
      if (cDate >= monday) {
        const d = cDate.getDay();
        if (d >= 1 && d <= 5) {
          createdStats[d - 1]++;
        }
      }
    });

    // All agent usage this week (Mon-Fri)
    conversations.forEach(conv => {
      const cDate = new Date(conv.created_at || conv.started_at);
      if (cDate >= monday) {
        const d = cDate.getDay();
        if (d >= 1 && d <= 5) {
          usageStats[d - 1]++;
        }
      }
    });

    return { days, createdStats, usageStats };
  };

  const { days: weekDays, createdStats, usageStats } = getWeeklyStats();
  const maxWeeklyVal = Math.max(...createdStats, ...usageStats, 1);

  const now = new Date();

  const getWeekBoundaries = (weeksAgo: number) => {
    const monday = new Date(now);
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1) - (weeksAgo * 7);
    monday.setDate(diff);
    monday.setHours(0, 0, 0, 0);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    return { start: monday, end: sunday };
  };

  // Agent Comparison Logic (Individual Agents across 14 days)
  const getAgentComparisonData = () => {
    // Generate 14 consecutive days (2 weeks)
    const allDays: Date[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      d.setHours(0, 0, 0, 0);
      allDays.push(d);
    }

    const getDayStats = (items: any[]) => {
      const daily = new Array(14).fill(0);
      items.forEach(item => {
        const cDate = new Date(item.created_at || item.started_at);
        allDays.forEach((targetDate, idx) => {
          if (cDate.toDateString() === targetDate.toDateString()) {
            daily[idx]++;
          }
        });
      });
      return daily;
    };

    const creationStats = getDayStats(agents);

    const agentDailyStats = agents.map(agent => {
      const stats = {
        name: agent.name,
        id: agent.id,
        daily: new Array(14).fill(0)
      };
      conversations.forEach(conv => {
        const cDate = new Date(conv.created_at || conv.started_at);
        const isThisAgent = conv.agent_id === agent.id || conv.agent_id === agent.elevenlabs_agent_id;
        if (isThisAgent) {
          allDays.forEach((targetDate, idx) => {
            if (cDate.toDateString() === targetDate.toDateString()) {
              stats.daily[idx]++;
            }
          });
        }
      });
      return stats;
    });

    const sortedAgents = agentDailyStats.sort((a, b) =>
      a.daily.reduce((s, v) => s + v, 0) - b.daily.reduce((s, v) => s + v, 0)
    ).reverse();

    const topAgents = sortedAgents.slice(0, 5).map((a, i) => ({
      ...a,
      color: ["#10b981", "#8b5cf6", "#f43f5e", "#06b6d4", "#f97316"][i] || "#ffffff"
    }));

    const totalUsageRow = {
      name: "Total Usage",
      id: "usage_summary",
      daily: new Array(14).fill(0).map((_, i) => agentDailyStats.reduce((sum, a) => sum + a.daily[i], 0)),
      color: "#f59e0b"
    };

    const totalCreatedRow = {
      name: "Agents Created",
      id: "creation_summary",
      daily: creationStats,
      color: "#3b82f6"
    };

    return {
      series: [totalCreatedRow, totalUsageRow, ...topAgents],
      allDays
    };
  };

  const comparisonData = getAgentComparisonData();
  const agentComparisonStats = comparisonData.series;
  const chartDays = comparisonData.allDays;
  const maxCompVal = Math.max(...agentComparisonStats.flatMap(s => s.daily), 1);

  const getTimeframeData = () => {
    const now = new Date();

    const filteredConversations = selectedAgentId === "all"
      ? conversations
      : conversations.filter(c => c.agent_id === selectedAgentId || c.elevenlabs_agent_id === selectedAgentId);

    if (selectedTimeframe === "Hours") {
      const result = [];
      for (let i = 47; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 60 * 60 * 1000);
        const label = d.toLocaleString("en-US", { hour: "numeric", hour12: true });
        const count = filteredConversations.filter(c => {
          const cd = new Date(c.created_at || c.started_at);
          return cd > new Date(d.getTime() - 30 * 60 * 1000) && cd <= new Date(d.getTime() + 30 * 60 * 1000);
        }).length;
        result.push({ count, label });
      }
      return result;
    } else if (selectedTimeframe === "Daily") {
      const result = [];
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
        const label = d.toLocaleString("en-US", { month: "short", day: "numeric" });
        const count = filteredConversations.filter(c => {
          const cd = new Date(c.created_at || c.started_at);
          return cd.toDateString() === d.toDateString();
        }).length;
        result.push({ count, label });
      }
      return result;
    } else if (selectedTimeframe === "Weekly") {
      const result = [];
      for (let i = 11; i >= 0; i--) {
        const start = new Date(now.getTime() - (i + 1) * 7 * 24 * 60 * 60 * 1000);
        const end = new Date(now.getTime() - i * 7 * 24 * 60 * 60 * 1000);
        const label = `${start.toLocaleString("en-US", { month: "short", day: "numeric" })} - ${end.toLocaleString("en-US", { month: "short", day: "numeric" })}`;
        const count = filteredConversations.filter(c => {
          const cd = new Date(c.created_at || c.started_at);
          return cd > start && cd <= end;
        }).length;
        result.push({ count, label });
      }
      return result;
    } else if (selectedTimeframe === "Monthly") {
      const result = [];
      for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const label = d.toLocaleString("en-US", { month: "long" });
        const count = filteredConversations.filter(c => {
          const cd = new Date(c.created_at || c.started_at);
          return cd.getMonth() === d.getMonth() && cd.getFullYear() === d.getFullYear();
        }).length;
        result.push({ count, label });
      }
      return result;
    }

    return new Array(7).fill(0).map((_, i) => ({ count: 0, label: "" }));
  };

  const timeframeData = getTimeframeData();
  const trafficData = timeframeData.map(d => d.count);
  const maxVal = Math.max(...trafficData, 1);
  const normalizedData = trafficData.map(v => (v / maxVal) * 80 + 10); // scale to 10-90% height

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverPos, setHoverPos] = useState({ x: 0, y: 0 });

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const percentX = (x / rect.width) * 100;
    const idx = Math.round((percentX / 100) * (normalizedData.length - 1));
    if (idx >= 0 && idx < normalizedData.length) {
      setHoverIdx(idx);
      setHoverPos({ x: (idx / (normalizedData.length - 1)) * rect.width, y: (1 - normalizedData[idx] / 100) * rect.height });
    }
  };


  const sortedAgents = [...agents].sort((a, b) => {
    const countA = (sessionCounts[a.id] || 0) + (sessionCounts[a.elevenlabs_agent_id] || 0);
    const countB = (sessionCounts[b.id] || 0) + (sessionCounts[b.elevenlabs_agent_id] || 0);
    return countB - countA;
  });

  const [animateIn, setAnimateIn] = useState(false);

  const totalAgents = agents.length;

  // Dynamic stats calculation
  const todayStr = new Date().toDateString();
  const conversationsToday = conversations.filter(c =>
    new Date(c.created_at || c.started_at).toDateString() === todayStr
  );

  const callsToday = conversationsToday.length;

  const activeAgents = agents.filter(agent =>
    conversationsToday.some(c =>
      c.agent_id === agent.id || c.agent_id === agent.elevenlabs_agent_id
    )
  ).length;

  const avgResolution = (() => {
    if (conversationsToday.length === 0) return "00:00";
    // Many conversation logs have 'duration' in seconds. If not, we fallback to a plausible average for voice agents.
    const durations = conversationsToday
      .map(c => {
        if (c.duration || c.duration_seconds) return c.duration || c.duration_seconds;

        // Dynamic fallback: Check transcript for the last message's timestamp
        if (Array.isArray(c.transcript) && c.transcript.length > 0) {
          const lastMsg = c.transcript[c.transcript.length - 1];
          // ElevenLabs transcript items often have time_in_call_secs
          if (lastMsg && typeof lastMsg.time_in_call_secs === 'number') {
            return lastMsg.time_in_call_secs;
          }
          // Rough estimate if no timestamps: 5 seconds per turn
          return c.transcript.length * 5;
        }
        return 0;
      })
      .filter(d => d > 0);

    if (durations.length === 0) return "00:00";

    const avgSeconds = durations.reduce((a, b) => a + b, 0) / durations.length;
    const mins = Math.floor(avgSeconds / 60);
    const secs = Math.floor(avgSeconds % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  })();

  const avgCallTime = (() => {
    if (conversations.length === 0) return "00:00";
    const durations = conversations
      .map(c => {
        if (c.duration || c.duration_seconds) return c.duration || c.duration_seconds;
        if (Array.isArray(c.transcript) && c.transcript.length > 0) {
          const lastMsg = c.transcript[c.transcript.length - 1];
          if (lastMsg && typeof lastMsg.time_in_call_secs === 'number') {
            return lastMsg.time_in_call_secs;
          }
          return c.transcript.length * 5;
        }
        return 0;
      })
      .filter(d => d > 0);

    const totalSeconds = durations.reduce((a, b) => a + b, 0);
    const avgSeconds = durations.length > 0 ? totalSeconds / durations.length : 0;
    
    const hours = Math.floor(avgSeconds / 3600);
    const mins = Math.floor((avgSeconds % 3600) / 60);
    const secs = Math.floor(avgSeconds % 60);
    
    if (hours > 0) {
      return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  })();

  const resolvedBaseUrl = resolveBaseUrl(deployedBaseUrl);
  const trafficBars = [30, 48, 42, 62, 70, 58, 76];

  useEffect(() => {
    const rafId = requestAnimationFrame(() => setAnimateIn(true));
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, []);

  if (showOnlyTable) {
    return (
      <div className="w-full px-4 md:px-6 py-5" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="panel" style={{ padding: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Agents</h3>
          </div>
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
                  <th style={{ padding: "10px 8px", color: "var(--muted)", width: 40 }}></th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td style={{ padding: "12px 8px", color: "var(--muted)" }} colSpan={4}>Loading agents...</td>
                  </tr>
                ) : agents.length === 0 ? (
                  <tr>
                    <td style={{ padding: "12px 8px", color: "var(--muted)" }} colSpan={4}>No agents created yet.</td>
                  </tr>
                ) : (
                  [...agents]
                    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                    .map((agent) => {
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
                          <td style={{ padding: "10px 8px", textAlign: "right", position: "relative" }}>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setMenuOpenId(menuOpenId === agent.id ? null : agent.id);
                              }}
                              onMouseEnter={(e) => e.currentTarget.style.background = "var(--surface-2)"}
                              onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                              style={{
                                width: 26, height: 26, borderRadius: 6,
                                border: "none", background: "transparent",
                                color: "var(--muted-2)",
                                display: "flex", alignItems: "center", justifyContent: "center",
                                cursor: "pointer", transition: "background 0.1s", padding: 0,
                                marginLeft: "auto"
                              }}
                            >
                              <DotsIcon />
                            </button>

                            {menuOpenId === agent.id && (
                              <>
                                <div
                                  style={{ position: "fixed", inset: 0, zIndex: 90 }}
                                  onClick={(e) => { e.stopPropagation(); setMenuOpenId(null); }}
                                />
                                <div
                                  style={{
                                    position: "absolute", right: 8, top: 32,
                                    background: "var(--bg)",
                                    border: "1px solid var(--border)",
                                    borderRadius: 8,
                                    boxShadow: "var(--shadow)",
                                    minWidth: 100,
                                    zIndex: 100,
                                    overflow: "hidden",
                                    textAlign: "left"
                                  }}
                                >
                                  <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setMenuOpenId(null);
                                      if (onEditAgent) onEditAgent(agent);
                                    }}
                                    onMouseEnter={(e) => e.currentTarget.style.background = "var(--surface-2)"}
                                    onMouseLeave={(e) => e.currentTarget.style.background = "var(--bg)"}
                                    style={{
                                      display: "flex", alignItems: "center", gap: 8,
                                      padding: "8px 12px", fontSize: 12, fontWeight: 500,
                                      color: "var(--fg)",
                                      cursor: "pointer", background: "var(--bg)",
                                      transition: "background 0.1s",
                                      borderBottom: "1px solid var(--border)"
                                    }}
                                  >
                                    <span style={{ fontSize: 12 }}>✎</span>
                                    Edit
                                  </div>
                                  <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setMenuOpenId(null);
                                      if (onDeleteAgent) onDeleteAgent(agent.id);
                                    }}
                                    onMouseEnter={(e) => e.currentTarget.style.background = "rgba(255,85,85,0.12)"}
                                    onMouseLeave={(e) => e.currentTarget.style.background = "var(--bg)"}
                                    style={{
                                      display: "flex", alignItems: "center", gap: 8,
                                      padding: "8px 12px", fontSize: 12, fontWeight: 500,
                                      color: "#ff5555",
                                      cursor: "pointer", background: "var(--bg)",
                                      transition: "background 0.1s",
                                    }}
                                  >
                                    <span style={{ fontSize: 12 }}>✕</span>
                                    Delete
                                  </div>
                                </div>
                              </>
                            )}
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
    );
  }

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
      <div
        className="dashboard-header-row"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "0 4px"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <h1 style={{ fontSize: 24, fontWeight: 900, color: "var(--fg)", margin: 0, letterSpacing: "-0.03em" }}>
            Agent Management
          </h1>
        </div>
      </div>

      <div className="stats-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
        <div
          className="panel"
          style={{
            padding: 14,
          }}
        >
          <div style={{ color: "var(--muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Total Agents</div>
          <div style={{ fontSize: 28, fontWeight: 740 }}>{isLoading ? "..." : totalAgents}</div>
        </div>
        <div
          className="panel"
          style={{
            padding: 14,
          }}
        >
          <div style={{ color: "var(--muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Active Agents</div>
          <div style={{ fontSize: 28, fontWeight: 740 }}>{isLoading || isSyncing ? "..." : activeAgents}</div>
        </div>
        <div
          className="panel"
          style={{
            padding: 14,
          }}
        >
          <div style={{ color: "var(--muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Calls Today</div>
          <div style={{ fontSize: 28, fontWeight: 740 }}>{isSyncing ? "..." : callsToday}</div>
        </div>
        <div
          className="panel"
          style={{
            padding: 14,
          }}
        >
          <div style={{ color: "var(--muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em" }}>Avg Call Time</div>
          <div style={{ fontSize: 28, fontWeight: 740 }}>{isSyncing ? "..." : avgCallTime}</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
        {/* Agent Analysis Panel */}
        <div className="panel" style={{ padding: 16 }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 12 }}>
            <div>
              <div style={{ fontWeight: 700 }}>Agent Analysis</div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2, fontWeight: 700 }}>
                Total: <span style={{ color: "var(--fg)", fontWeight: 800 }}>{trafficData.reduce((a, b) => a + b, 0)}</span> calls in this period
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {/* Agent Filter Dropdown */}
              <div style={{ position: "relative" }}>
                <select
                  value={selectedAgentId}
                  onChange={(e) => setSelectedAgentId(e.target.value)}
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--border-2)",
                    borderRadius: "999px",
                    color: "var(--fg)",
                    fontSize: 10,
                    fontWeight: 700,
                    paddingLeft: "14px",
                    paddingRight: "30px",
                    paddingTop: "4px",
                    paddingBottom: "4px",
                    outline: "none",
                    cursor: "pointer",
                    WebkitAppearance: "none",
                    transition: "all 0.2s ease"
                  }}
                >
                  <option value="all">All Agents</option>
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name || "Unnamed Agent"}
                    </option>
                  ))}
                </select>
                <div style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none", color: "var(--muted-2)", display: "flex" }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </div>
              </div>

              {/* Timeframe Dropdown */}
              <div style={{ position: "relative" }}>
                <select
                  value={selectedTimeframe}
                  onChange={(e) => setSelectedTimeframe(e.target.value)}
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--border-2)",
                    borderRadius: "999px",
                    color: "var(--fg)",
                    fontSize: 10,
                    fontWeight: 700,
                    paddingLeft: "14px",
                    paddingRight: "30px",
                    paddingTop: "4px",
                    paddingBottom: "4px",
                    outline: "none",
                    cursor: "pointer",
                    WebkitAppearance: "none",
                    transition: "all 0.2s ease"
                  }}
                >
                  <option value="Hours">Hours</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Monthly">Monthly</option>
                </select>
                <div style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none", color: "var(--muted-2)", display: "flex" }}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </div>
              </div>
            </div>
          </div>

          <div ref={lineChartScrollRef} className="no-scrollbar" style={{ overflowX: "auto", scrollSnapType: "x mandatory", paddingBottom: 20 }}>
            <div style={{
              position: "relative",
              height: 200,
              minWidth: selectedTimeframe === "Hours" || selectedTimeframe === "Daily" ? "200%" : "150%",
              overflow: "visible",
              marginTop: 10
            }}>
              {/* Grid Lines */}
              <div style={{ position: "absolute", inset: "0 0 20px 0", display: "flex", flexDirection: "column", justifyContent: "space-between", pointerEvents: "none", opacity: 0.05 }}>
                {[...Array(5)].map((_, i) => <div key={i} style={{ borderTop: "1px solid var(--fg)", width: "100%" }} />)}
              </div>

              <svg
                key={`chart-svg-${selectedTimeframe}-${selectedAgentId}-${refreshTrigger}-${!isLoading}`}
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                onMouseMove={handleMouseMove}
                onMouseLeave={() => setHoverIdx(null)}
                style={{ width: "100%", height: "80%", display: "block", cursor: "default", overflow: "visible" }}
              >
                <defs>
                  <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--fg)" stopOpacity="0.08" />
                    <stop offset="100%" stopColor="var(--fg)" stopOpacity="0" />
                  </linearGradient>
                  <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="0.3" result="blur" />
                    <feComposite in="SourceGraphic" in2="blur" operator="over" />
                  </filter>
                </defs>

                {/* Bezier Area Path */}
                <motion.path
                  key={`area-${selectedTimeframe}-${selectedAgentId}-${refreshTrigger}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.5 }}
                  transition={{ duration: 4, delay: 2 }}
                  d={`M 0,100 ${normalizedData.map((v, i, arr) => {
                    if (i === 0) return `L 0,${100 - v}`;
                    const prevX = ((i - 1) / (arr.length - 1)) * 100;
                    const currX = (i / (arr.length - 1)) * 100;
                    const midX = (prevX + currX) / 2;
                    return `C ${midX},${100 - arr[i - 1]} ${midX},${100 - v} ${currX},${100 - v}`;
                  }).join(" ")} L 100,100 Z`}
                  fill="url(#areaGradient)"
                />

                {/* Bezier Line Path - Only render when loaded to prevent double animation */}
                {!isLoading && (
                  <motion.path
                    key={`line-${selectedTimeframe}-${selectedAgentId}-${refreshTrigger}`}
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{
                      pathLength: { duration: 4, ease: [0.22, 1, 0.36, 1] },
                      opacity: { duration: 1 }
                    }}
                    d={`M 0,${100 - normalizedData[0]} ${normalizedData.map((v, i, arr) => {
                      if (i === 0) return "";
                      const prevX = ((i - 1) / (arr.length - 1)) * 100;
                      const currX = (i / (arr.length - 1)) * 100;
                      const midX = (prevX + currX) / 2;
                      return `C ${midX},${100 - arr[i - 1]} ${midX},${100 - v} ${currX},${100 - v}`;
                    }).join(" ")}`}
                    fill="none"
                    stroke="var(--fg)"
                    strokeWidth="0.6"
                    strokeOpacity="0.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#glow)"
                  />
                )}

                {hoverIdx !== null && (
                  <>
                    <ellipse
                      cx={(hoverIdx / (normalizedData.length - 1)) * 100}
                      cy={100 - normalizedData[hoverIdx]}
                      rx={0.6}
                      ry={1.2}
                      fill="var(--fg)"
                      style={{ filter: "drop-shadow(0 0 4px var(--fg))" }}
                    />
                  </>
                )}
              </svg>

              {/* X-Axis Labels */}
              <div style={{
                display: "flex",
                justifyContent: "space-between",
                marginTop: 20,
                padding: "0 4px",
                opacity: 0.8
              }}>
                {timeframeData.map((d, i) => (
                  <div key={i} style={{
                    fontSize: 10,
                    fontWeight: 800,
                    color: "var(--fg)",
                    transform: "rotate(-30deg)",
                    transformOrigin: "top left",
                    whiteSpace: "nowrap",
                    letterSpacing: "0.02em"
                  }}>
                    {i % 2 === 0 ? d.label : ""}
                  </div>
                ))}
              </div>

              {hoverIdx !== null && (
                <div
                  style={{
                    position: "absolute",
                    left: hoverPos.x,
                    top: normalizedData[hoverIdx] > 70
                      ? (hoverPos.y * 0.8 + 25) // Show below
                      : (hoverPos.y * 0.8 - 55), // Show above
                    transform: hoverIdx > normalizedData.length - 4 ? "translateX(-95%)" : hoverIdx < 3 ? "translateX(-5%)" : "translateX(-50%)",
                    background: "rgba(var(--bg-rgb), 0.9)",
                    backdropFilter: "blur(12px)",
                    border: "1px solid var(--border-2)",
                    borderRadius: 10,
                    padding: "8px 12px",
                    boxShadow: "0 10px 30px -10px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.05)",
                    pointerEvents: "none",
                    zIndex: 200,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    minWidth: 60,
                  }}
                >
                  <div style={{ fontSize: 16, fontWeight: 900, color: "var(--fg)", lineHeight: 1 }}>
                    {trafficData[hoverIdx]} <span style={{ fontSize: 10, fontWeight: 600, color: "var(--muted)" }}>Calls</span>
                  </div>
                  <div style={{
                    position: "absolute",
                    bottom: normalizedData[hoverIdx] > 70 ? "auto" : -4,
                    top: normalizedData[hoverIdx] > 70 ? -4 : "auto",
                    left: hoverIdx > normalizedData.length - 4 ? "90%" : hoverIdx < 3 ? "10%" : "50%",
                    transform: "translateX(-50%) rotate(45deg)",
                    width: 8,
                    height: 8,
                    background: "inherit",
                    borderRight: normalizedData[hoverIdx] > 70 ? "none" : "1px solid var(--border-2)",
                    borderBottom: normalizedData[hoverIdx] > 70 ? "none" : "1px solid var(--border-2)",
                    borderLeft: normalizedData[hoverIdx] > 70 ? "1px solid var(--border-2)" : "none",
                    borderTop: normalizedData[hoverIdx] > 70 ? "1px solid var(--border-2)" : "none",
                  }} />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Agent Leaderboard Panel */}
        <div className="panel" style={{ padding: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Agent Leaderboard</div>
          <div style={{ maxHeight: 240, overflowY: "auto", paddingRight: 4 }} className="hide-scrollbar">
            <table style={{ width: "100%", fontSize: 13, borderCollapse: "separate", borderSpacing: "0" }}>
              <thead style={{ position: "sticky", top: 0, zIndex: 10 }}>
                <tr>
                  <th style={{ textAlign: "left", padding: "16px 0 12px 0", color: "rgba(var(--fg-rgb), 0.6)", fontWeight: 500, background: "var(--bg)" }}>All agents</th>
                  <th style={{ textAlign: "right", padding: "16px 0 12px 0", color: "rgba(var(--fg-rgb), 0.6)", fontWeight: 500, background: "var(--bg)" }}>Usage</th>
                </tr>
              </thead>
              <tbody>
                {isLoading || isSyncing ? (
                  <tr>
                    <td colSpan={2} style={{ padding: "12px 0", color: "var(--muted)" }}>Syncing metrics...</td>
                  </tr>
                ) : sortedAgents.length === 0 ? (
                  <tr>
                    <td colSpan={2} style={{ padding: "12px 0", color: "var(--muted)" }}>No agents available.</td>
                  </tr>
                ) : (
                  sortedAgents.map((agent) => {
                    const usage = (sessionCounts[agent.id] || 0) + (sessionCounts[agent.elevenlabs_agent_id] || 0);
                    return (
                      <tr
                        key={agent.id}
                        className="leaderboard-row"
                        style={{ transition: "background 0.2s ease", cursor: "pointer" }}
                      >
                        <td style={{ color: "var(--fg)", padding: "14px 0", fontWeight: 600 }}>{agent.name}</td>
                        <td style={{ textAlign: "right", color: "var(--fg)", fontWeight: 700 }}>{usage} Calls</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {/* Agent Performance Analytics (Vertical Clustered Chart) */}
      <div
        key={`performance-panel-${refreshTrigger}-${!isLoading}`}
        className="panel"
        style={{ padding: "24px 20px" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 32 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, letterSpacing: "-0.02em" }}>Performance Analytics</div>
            <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 4 }}>
              Showing last 14 days of activity (Scroll to see more)
            </div>
          </div>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "flex-end", maxWidth: "60%" }}>
            {agentComparisonStats.map((cat) => (
              <div key={cat.id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ width: 10, height: 10, borderRadius: 3, background: cat.color }} />
                <span style={{ fontSize: 10, fontWeight: 700, color: "var(--muted)" }}>{cat.name}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Chart Area with Horizontal Scroll & 7-day Viewport */}
        <div
          ref={chartScrollRef}
          className="no-scrollbar"
          style={{
            height: 340,
            position: "relative",
            paddingBottom: 40,
            paddingTop: 20,
            overflowX: "auto",
            overflowY: "hidden",
            scrollSnapType: "x mandatory"
          }}
        >
          <div style={{
            height: "100%",
            display: "flex",
            minWidth: "200%", // 14 days total, 2 screens of 7 days
            position: "relative"
          }}>
            {/* Grid Lines (Static relative to data) */}
            {[0, 0.25, 0.5, 0.75, 1].map((p) => (
              <div key={p} style={{ position: "absolute", bottom: `${p * 100}%`, left: 0, right: 0, height: 1, borderTop: "1px dashed var(--border)", opacity: 0.3 }}>
                <span style={{ position: "absolute", left: 0, top: -7, fontSize: 9, color: "var(--muted-2)", background: "var(--surface)", padding: "0 4px", borderRadius: 2 }}>
                  {Math.round(maxCompVal * p)}
                </span>
              </div>
            ))}

            <div
              style={{ display: "flex", width: "100%", height: "100%", alignItems: "flex-end", position: "relative", zIndex: 1 }}
            >
              {chartDays.map((targetDate, dIdx) => (
                <div key={targetDate.getTime()} style={{
                  flex: "0 0 calc(100% / 14)", // Exactly 1/14th width
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  height: "100%",
                  scrollSnapAlign: "start"
                }}>
                  <div style={{ display: "flex", alignItems: "flex-end", gap: 5, height: "100%", justifyContent: "center" }}>
                    {agentComparisonStats.map((cat, idx) => {
                      const val = cat.daily[dIdx];
                      if (val <= 0) return null; // Skip rendering if no data to remove gaps
                      const height = (val / maxCompVal) * 100;
                      
                      return (
                        <div key={cat.id} style={{ position: "relative", width: 12, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
                          <motion.div
                            initial={{ opacity: 0, y: 5 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.4, delay: 2 + (dIdx * 0.05) + (cat.id.length * 0.01) }}
                            style={{
                              position: "absolute",
                              bottom: `calc(${height}% + 4px)`,
                              left: "50%",
                              transform: "translateX(-50%)",
                              fontSize: 8,
                              fontWeight: 900,
                              color: "var(--fg)",
                              zIndex: 10,
                              whiteSpace: "nowrap"
                            }}
                          >
                            {val}
                          </motion.div>
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: `${height}%`, opacity: 1 }}
                            transition={{
                              height: { duration: 2, ease: [0.4, 0, 0.2, 1], delay: (dIdx * 0.05) + (cat.id.length * 0.01) },
                              opacity: { duration: 0.4 }
                            }}
                            style={{
                              width: "100%",
                              background: cat.color,
                              borderRadius: "1px 1px 0 0",
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  {/* Date Label Only */}
                  <div style={{
                    marginTop: 16,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    width: "100%",
                  }}>
                    <div style={{
                      fontSize: 10,
                      fontWeight: 800,
                      color: targetDate.toDateString() === new Date().toDateString() ? "#3b82f6" : "var(--muted)",
                      letterSpacing: "0.02em"
                    }}>
                      {targetDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <style jsx>{`
        /* legacy hover styles removed (monochrome theme uses global styles) */

        .leaderboard-row:hover {
          background: rgba(var(--fg-rgb), 0.06);
        }

        /* Hide scrollbar for Chrome, Safari and Opera */
        .no-scrollbar::-webkit-scrollbar {
          display: none;
        }

        /* Hide scrollbar for IE, Edge and Firefox */
        .no-scrollbar {
          -ms-overflow-style: none;  /* IE and Edge */
          scrollbar-width: none;  /* Firefox */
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