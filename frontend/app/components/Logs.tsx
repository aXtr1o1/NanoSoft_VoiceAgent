"use client";

import { useEffect, useState } from "react";
import { createUserHeader } from "../api/users";

type Agent = {
  id: string;
  name: string;
  elevenlabs_agent_id: string;
};

type DataResult = {
  field_name: string;
  field_value: string;
};

type ConversationData = {
  id: string;
  created_at: string;
  data_collection: DataResult[];
};

export default function Logs({ userId, backendUrl, agents }: { userId: string; backendUrl: string; agents: Agent[] }) {
  const [selectedAgentId, setSelectedAgentId] = useState<string>("");
  const [conversations, setConversations] = useState<ConversationData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [fieldNames, setFieldNames] = useState<string[]>([]);

  useEffect(() => {
    if (agents.length > 0 && !selectedAgentId) {
      setSelectedAgentId(agents[0].id);
    }
  }, [agents, selectedAgentId]);

  useEffect(() => {
    if (!selectedAgentId || !userId || !backendUrl) return;

    const fetchAgentLogs = async () => {
      setIsLoading(true);
      try {
        // 1. Get conversations for the agent
        const res = await fetch(`${backendUrl}/conversations?user_id=${userId}&agent_id=${selectedAgentId}`, {
          headers: createUserHeader(userId)
        });
        const convList = await res.json();
        
        if (!Array.isArray(convList)) {
          setConversations([]);
          setFieldNames([]);
          return;
        }

        if (convList.length === 0) {
          setConversations([]);
          setFieldNames([]);
          return;
        }

        // 2. Fetch details for each conversation to get data collection
        const detailsList = await Promise.all(
          convList.slice(0, 10).map(async (c: any) => {
            try {
              const detailRes = await fetch(`${backendUrl}/conversations/${c.id}?user_id=${userId}`, {
                headers: createUserHeader(userId)
              });
              return await detailRes.json();
            } catch (e) {
              return { ...c, data_collection: [] };
            }
          })
        );

        // 3. Extract unique field names for columns
        const allFields = new Set<string>();
        detailsList.forEach(c => {
          if (Array.isArray(c.data_collection)) {
            c.data_collection.forEach((f: any) => {
              if (f.field_name) allFields.add(f.field_name);
            });
          }
        });

        setFieldNames(Array.from(allFields).sort());
        setConversations(detailsList);
      } catch (error) {
        console.error("Failed to fetch logs:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchAgentLogs();
  }, [selectedAgentId, userId, backendUrl]);

  return (
    <div className="w-full px-4 md:px-6 py-5" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div className="dashboard-header-row" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h2 style={{ fontSize: 22, fontWeight: 720, margin: 0, letterSpacing: "-0.02em" }}>Data Collection Logs</h2>
      </div>

      {/* Agent Selector */}
      {agents.length > 0 ? (
        <div className="hide-scrollbar" style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
          {agents.map(agent => (
            <button
              key={agent.id}
              onClick={() => setSelectedAgentId(agent.id)}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                border: selectedAgentId === agent.id ? '1px solid var(--fg)' : '1px solid var(--border)',
                background: selectedAgentId === agent.id ? 'var(--surface-2)' : 'var(--surface)',
                color: 'var(--fg)',
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: 13,
                transition: 'all 0.2s'
              }}
            >
              {agent.name}
            </button>
          ))}
        </div>
      ) : (
        <div style={{ color: 'var(--muted)', fontSize: 13 }}>No agents found. Create an agent to see logs.</div>
      )}

      <div className="panel" style={{ padding: 14 }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", background: "var(--surface)" }}>
                {fieldNames.length > 0 ? fieldNames.map(name => (
                  <th key={name} style={{ padding: "12px 8px", color: "var(--muted)", textTransform: 'capitalize' }}>{name}</th>
                )) : (
                  <th style={{ padding: "12px 8px", color: "var(--muted)" }}>Data Collection</th>
                )}
                <th style={{ padding: "12px 8px", color: "var(--muted)", minWidth: 160, textAlign: 'right' }}>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={Math.max(1, fieldNames.length) + 1} style={{ padding: "40px 8px", textAlign: 'center', color: "var(--muted)" }}>
                    <div className="loading-spinner" style={{ marginBottom: 12 }}>◈</div>
                    Collecting conversational data...
                  </td>
                </tr>
              ) : conversations.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, fieldNames.length) + 1} style={{ padding: "40px 8px", textAlign: 'center', color: "var(--muted)" }}>
                    No conversation data available for this agent.
                  </td>
                </tr>
              ) : (
                conversations.map((conv) => (
                  <tr key={conv.id} style={{ borderBottom: "1px solid var(--border)", transition: 'background 0.2s' }}>
                    {fieldNames.length > 0 ? (
                      fieldNames.map(name => {
                        const field = conv.data_collection?.find(f => f.field_name === name);
                        return (
                          <td key={name} style={{ padding: "12px 8px", color: "var(--fg)" }}>
                            {field ? field.field_value : '-'}
                          </td>
                        );
                      })
                    ) : (
                      <td style={{ padding: "12px 8px", color: "var(--muted-2)" }}>-</td>
                    )}
                    <td style={{ padding: "12px 8px", color: "var(--muted)", whiteSpace: "nowrap", textAlign: 'right' }}>
                      {new Date(conv.created_at).toLocaleString()}
                    </td>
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
