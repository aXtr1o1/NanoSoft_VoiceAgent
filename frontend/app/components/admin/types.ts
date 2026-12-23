export type Organisation = {
  id: string;
  name: string;
  base_url?: string | null;
  jwt_token?: string | null;
  user_id_header?: string | null;
  agent_type?: "complaint" | "service_provider" | string;
  created_at: string;
  agent_count?: number;
  active_agent_count?: number;
};

export type AdminAgent = {
  id: string;
  user_id: string;
  elevenlabs_agent_id: string;
  name: string;
  system_prompt: string;
  voice_id: string;
  language?: string | null;
  selected_llm?: string | null;
  data_collection_fields: string[];
  knowledge_base_ids?: string[];
  is_active: boolean;
  organisation_name?: string | null;
  agent_type?: string | null;
  created_at: string;
  updated_at: string;
};

export type CreditAccount = {
  allocated: number;
  consumed: number;
  remaining: number;
  lowThresholdPct: number;
  blockOnZero: boolean;
};

export type CreditTx = {
  id: string;
  agentId: string;
  agentName: string;
  type: "allocation" | "consumption";
  amount: number;
  balanceAfter: number;
  initiatedBy: string;
  note: string;
  createdAt: string;
  costFiatUsd?: number | null;
  inrCost?: number | null;
  billedAmountInr?: number | null;
};

export function resolveBaseUrl(deployedBaseUrl: string): string {
  const fromEnv = (deployedBaseUrl || "").trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  if (typeof window !== "undefined") {
    return window.location.origin.replace(/\/+$/, "");
  }
  return "";
}

export function buildAgentShareUrl(
  deployedBaseUrl: string,
  elevenlabsAgentId: string,
  userId: string
): string {
  const safeBase = resolveBaseUrl(deployedBaseUrl);
  if (!safeBase || !elevenlabsAgentId || !userId) return "";
  const params = new URLSearchParams({
    agent_id: elevenlabsAgentId,
    user_id: userId,
  });
  return `${safeBase}/Agents?${params.toString()}`;
}

export function getCreditStatus(c: CreditAccount): "healthy" | "low" | "exhausted" {
  if (c.remaining <= 0 || c.allocated <= 0) return "exhausted";
  const pct = (c.remaining / c.allocated) * 100;
  if (pct <= c.lowThresholdPct) return "low";
  return "healthy";
}
