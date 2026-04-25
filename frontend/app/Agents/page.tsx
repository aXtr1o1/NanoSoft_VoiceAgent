
"use client";

import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { motion, AnimatePresence } from "framer-motion";
import { createUserHeader } from "../api/users";

const VoiceWaveform = dynamic(() => import("@/components/VoiceWaveform"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center">
      <div className="w-16 h-16 rounded-full border-2 border-cyan-400 animate-ping opacity-30" />
    </div>
  ),
});



type CallStatus = "idle" | "connecting" | "active" | "agent_speaking" | "user_speaking" | "ended" | "error";

interface AgentInfo {
  name: string;
  description?: string;
}

interface BackendAgent {
  id: string;
  user_id: string;
  elevenlabs_agent_id: string;
  name: string;
}

interface ConversationSession {
  endSession: () => Promise<void>;
}

interface SaveLogResult {
  success?: boolean;
  message?: string;
  transcriptFile?: string;
  dataFile?: string;
}

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function HomeContent() {
  const searchParams = useSearchParams();
  const agentId = searchParams.get("agent_id") || "";
  const userId =
    searchParams.get("user_id") ||
    (typeof window !== "undefined" ? sessionStorage.getItem("nanosoft_user_id") : "") ||
    "";
  const subUserId = searchParams.get("sub_user_id") || "";

  const [agentInfo, setAgentInfo] = useState<AgentInfo | null>(null);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentError, setAgentError] = useState("");

  const [status, setStatus] = useState<CallStatus>("idle");
  const [statusText, setStatusText] = useState("STANDBY");

  const [duration, setDuration] = useState(0);
  const [conversationId, setConversationId] = useState("");

  // ✅ FIX: Added conversationIdRef to avoid stale closure bug
const conversationRef = useRef<ConversationSession | null>(null);
const timerRef = useRef<NodeJS.Timeout | null>(null);
const conversationIdRef = useRef("");
const agentIdRef = useRef(agentId);

  const API_KEY = process.env.NEXT_PUBLIC_ELEVENLABS_API_KEY || "";
const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL;

  const buildClientHeaders = useCallback(() => {
    // Only include the standard user header
    return createUserHeader(userId);
  }, [userId]);

  useEffect(() => {
    agentIdRef.current = agentId;
  }, [agentId]);

  // Fetch agent info on load
  useEffect(() => {
    if (!agentId) {
      setAgentError("No agent_id in URL. Use ?agent_id=YOUR_AGENT_ID");
      return;
    }

    let mounted = true;
    setAgentLoading(true);

    (async () => {
      let dbAgentName = "";
      let remoteAgentName = "";
      let remoteDescription = "";
      const rememberedName =
        typeof window !== "undefined" ? localStorage.getItem("ns_last_agent_name") || "" : "";

      // 1) Resolve display name from database first.
      if (userId) {
        try {
          const agentsRes = await fetch(`${BACKEND_URL}/agents?user_id=${encodeURIComponent(userId)}`, {
  headers: buildClientHeaders(),
});

          if (agentsRes.ok) {
            const agents = (await agentsRes.json()) as BackendAgent[];
            const matched = Array.isArray(agents)
              ? agents.find((a) => a?.elevenlabs_agent_id === agentId)
              : null;
            dbAgentName = matched?.name || "";
          }
        } catch {
          // Non-blocking: fallback to ElevenLabs name below.
        }
      }

      // 2) Fetch ElevenLabs for description and fallback name.
      if (API_KEY) {
        try {
          const remoteRes = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${agentId}`, {
            headers: { "xi-api-key": API_KEY },
          });
          const data = await remoteRes.json();
          remoteAgentName = data?.name || "";
          remoteDescription = data?.conversation_config?.agent?.prompt?.prompt?.slice(0, 80) || "";
        } catch {
          setAgentError("Failed to load agent details from ElevenLabs.");
        }
      } else {
        setAgentError("Missing NEXT_PUBLIC_ELEVENLABS_API_KEY in .env");
      }

      if (!mounted) return;

      setAgentInfo({
        name: dbAgentName || remoteAgentName || rememberedName || "VOICE AGENT",
        description: remoteDescription,
      });
      setAgentLoading(false);
    })();

    return () => {
      mounted = false;
    };
  }, [agentId, API_KEY, BACKEND_URL, userId, buildClientHeaders]);

  // Duration timer
  useEffect(() => {
    if (status === "active" || status === "agent_speaking" || status === "user_speaking") {
      timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [status]);

  // Save by conversation id via backend route. Avoid direct frontend fetch to ElevenLabs transcript API.
  const downloadAllHistory = useCallback(async (convId: string) => {
  try {
    const currentAgentId = agentIdRef.current;
    if (!convId || !userId || !currentAgentId) return "skipped" as const;

    const saveRes = await fetch(`${BACKEND_URL}/conversations/save`, {
      method: "POST",
      headers: buildClientHeaders(),
      body: JSON.stringify({
        user_id: userId,
        agent_id: currentAgentId,
        elevenlabs_conversation_id: convId,
      }),
    });

      const errorText = saveRes.ok ? "" : await saveRes.text();

      if (!saveRes.ok) {
        let parsed: SaveLogResult = {};
        try {
          parsed = JSON.parse(errorText) as SaveLogResult;
        } catch {
          parsed = { message: errorText };
        }

        const message = parsed.message || errorText;
        const hasSavedFiles = Boolean(parsed.transcriptFile || parsed.dataFile);
        const dbOnlyFailure = message.toLowerCase().includes("failed to save conversation in db");

        if (dbOnlyFailure && hasSavedFiles) {
          console.warn("Conversation files were saved, but DB persistence failed:", message);
          return "partial" as const;
        }

        console.warn("Failed to save conversation:", message);
        return "failed" as const;
      }

      console.log(`Conversation saved - User: ${userId}, Agent: ${agentId}, Conversation: ${convId}`);
      return "saved" as const;
    } catch (e) {
      console.warn("Failed to save conversation:", e);
      return "failed" as const;
    }
  }, [agentId, userId, BACKEND_URL, buildClientHeaders]);


  const startCall = useCallback(async () => {
    if (!agentId || !API_KEY) return;

    try {
      setStatus("connecting");
      setStatusText("ESTABLISHING LINK");
      setDuration(0);

      // Dynamically import ElevenLabs SDK
      const { Conversation } = await import("@11labs/client");

      await navigator.mediaDevices.getUserMedia({ audio: true });

      // ✅ FIX: Removed connectionType: "webrtc" — caused RTC path not found error
      // Fetch location context if sub_user_id is present
          let locationContext = "";
          if (subUserId) {
            try {
              const locRes = await fetch(
  `${BACKEND_URL}/webhook/get-locations`,
  {
    method: "POST",
    headers: {
      ...buildClientHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sub_user_id: subUserId,
      fm_url: process.env.NEXT_PUBLIC_FM_URL || "",
      fm_auth_token: process.env.NEXT_PUBLIC_FM_AUTH_TOKEN || "",
      fm_userid_header: process.env.NEXT_PUBLIC_FM_USERID_HEADER || "",
    }),
  }
);
              if (locRes.ok) {
                const locData = await locRes.json();
                locationContext = locData.location_context || "";
              }
            } catch (e) {
              console.warn("Failed to fetch location context:", e);
              locationContext = "";
            }
          }

          const conversation = await Conversation.startSession({
            agentId,
            connectionType: "websocket",
            userId: userId,
            dynamicVariables: {
              user_id: userId || "",
              client_id: userId || "",
              client_name: "User",
              conversation_id: "",
              location_context: locationContext,
            },
        onConnect: ({ conversationId: cId }) => {
          // ✅ FIX: Store in ref to avoid stale closure in onDisconnect
          conversationIdRef.current = cId;
          setConversationId(cId);
          setStatus("active");
          setStatusText("CONNECTED");
        },
       onDisconnect: async (details?: unknown) => {
  alert(`DISCONNECTED:\n${JSON.stringify(details)}`);
  const convId = conversationIdRef.current;
      setStatus("ended");
      setStatusText("SESSION ENDED");
          if (timerRef.current) clearInterval(timerRef.current);
          let saveState = await downloadAllHistory(convId);

          if (saveState === "failed") {
            for (let attempt = 2; attempt <= 3 && saveState === "failed"; attempt++) {
              setStatusText(`RETRYING SAVE ${attempt}/3`);
              await wait(1200);
              saveState = await downloadAllHistory(convId);
            }
          }

          if (saveState === "saved") setStatusText("LOG SAVED");
          else if (saveState === "failed") setStatusText("SAVE FAILED");
          else if (saveState === "skipped") setStatusText("SAVE SKIPPED");
        },

        onError: (err) => {
          console.error("Conversation error:", err);
          setStatus("error");
          setStatusText("CONNECTION ERROR");
        },
        onModeChange: ({ mode }) => {
          if (mode === "speaking") {
            setStatus("agent_speaking");
            setStatusText("AGENT TRANSMITTING");
          } else if (mode === "listening") {
            setStatus("user_speaking");
            setStatusText("LISTENING...");
          }
        },
      });

      conversationRef.current = conversation;
    } catch (e: unknown) {
      const error = e instanceof Error ? e : new Error(String(e));
      console.error("Start call error:", e);
      setStatus("error");
      setStatusText(error.message.toLowerCase().includes("mic") ? "MICROPHONE DENIED" : "FAILED TO CONNECT");
    }
  }, [agentId, API_KEY, userId, subUserId, downloadAllHistory]);

  const endCall = useCallback(async () => {
    if (conversationRef.current) {
      await conversationRef.current.endSession();
      conversationRef.current = null;
    }
  }, []);

  const resetSession = useCallback(() => {
    setStatus("idle");
    setStatusText("STANDBY");
    setDuration(0);
    setConversationId("");
    conversationIdRef.current = "";
  }, []);

  const isActive = ["active", "agent_speaking", "user_speaking"].includes(status);
  const isAgentSpeaking = status === "agent_speaking";
  const isUserSpeaking = status === "user_speaking";

  const statusColors: Record<CallStatus, string> = {
    idle: "rgba(0,245,255,0.4)",
    connecting: "rgba(255,200,0,0.9)",
    active: "var(--neon-green)",
    agent_speaking: "var(--neon-purple)",
    user_speaking: "var(--neon-cyan)",
    ended: "var(--neon-green)",
    error: "var(--neon-red)",
  };

  return (
    <main className="min-h-screen flex flex-col overflow-hidden" style={{ background: "#0a0a0a", color: "#ededed" }}>
      {/* Header */}
      <header className="flex items-center justify-between px-6 py-3 border-b" style={{ borderColor: "rgba(0,245,255,0.1)" }}>
        <div className="flex items-center gap-3">
          <div className="w-2 h-6 rotate-45" style={{ background: "var(--neon-cyan)", boxShadow: "var(--glow-cyan)" }} />
          <div className="flex flex-col">
            <h1 className="font-display text-lg tracking-[0.3em] font-bold neon-cyan">NANOSOFT</h1>
            {agentLoading ? (
              <span className="text-xs font-mono tracking-widest opacity-40 animate-pulse">LOADING AGENT...</span>
            ) : agentInfo ? (
              <span className="text-xs font-mono tracking-widest" style={{ color: "var(--neon-purple)", opacity: 0.8 }}>
                {agentInfo.name.toUpperCase()}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-4">
          {/* Duration */}
          {isActive && (
            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="text-sm font-mono tracking-widest"
              style={{ color: "var(--neon-green)" }}
            >
              {formatDuration(duration)}
            </motion.span>
          )}

          {/* Status indicator */}
          <div className="flex items-center gap-2">
            <motion.div
              className="w-2 h-2 rounded-full"
              style={{ background: statusColors[status] }}
              animate={{ scale: isActive ? [1, 1.3, 1] : 1, opacity: isActive ? [1, 0.6, 1] : 0.6 }}
              transition={{ duration: 1.5, repeat: Infinity }}
            />
            <span className="text-xs font-mono tracking-widest" style={{ color: statusColors[status] }}>
              {statusText}
            </span>
          </div>

          {/* End button */}
          {isActive && (
            <motion.button
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              onClick={endCall}
              className="text-xs font-mono px-3 py-1 rounded-sm border tracking-widest transition-all hover:bg-red-900/20"
              style={{ borderColor: "var(--neon-red)", color: "var(--neon-red)" }}
            >
              ✕ END
            </motion.button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 flex flex-col items-center justify-center p-6 gap-8 relative overflow-hidden">
        {/* Background radial glow */}
        <div className="absolute inset-0 pointer-events-none" style={{
          background: "radial-gradient(ellipse at center, rgba(0,245,255,0.05) 0%, transparent 70%)"
        }} />

        {/* Agent error */}
        {agentError && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="px-4 py-3 rounded-sm border text-xs font-mono tracking-wider text-center max-w-sm"
            style={{ borderColor: "var(--neon-red)", color: "var(--neon-red)", background: "rgba(255,0,60,0.05)" }}
          >
            ⚠ {agentError}
          </motion.div>
        )}

        {/* Waveform */}
        <div className="relative w-64 h-64 flex-shrink-0">
          <div className="absolute inset-0 rounded-full border rotate-slow" style={{ borderColor: "rgba(0,245,255,0.08)" }} />
          <div className="absolute inset-4 rounded-full border counter-rotate" style={{ borderColor: "rgba(191,0,255,0.06)", borderStyle: "dashed" }} />

          <VoiceWaveform isActive={isActive} isSpeaking={isAgentSpeaking} audioLevel={0} />

          {/* Status label */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="text-center mt-32">
              <AnimatePresence mode="sync">
                {isAgentSpeaking && (
                  <motion.p key="agent" initial={{ opacity: 0 }} animate={{ opacity: [1, 0.4, 1] }} exit={{ opacity: 0 }}
                    transition={{ duration: 1.2, repeat: Infinity }} className="text-xs font-mono tracking-widest neon-purple">
                    AGENT SPEAKING
                  </motion.p>
                )}
                {isUserSpeaking && (
                  <motion.p key="user" initial={{ opacity: 0 }} animate={{ opacity: [1, 0.4, 1] }} exit={{ opacity: 0 }}
                    transition={{ duration: 0.8, repeat: Infinity }} className="text-xs font-mono tracking-widest neon-cyan">
                    LISTENING
                  </motion.p>
                )}
                {status === "connecting" && (
                  <motion.p key="conn" initial={{ opacity: 0 }} animate={{ opacity: [1, 0.4, 1] }} exit={{ opacity: 0 }}
                    transition={{ duration: 0.6, repeat: Infinity }} className="text-xs font-mono tracking-widest"
                    style={{ color: "rgba(255,200,0,0.9)" }}>
                    CONNECTING
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-col items-center gap-4 w-full max-w-xs">
          <AnimatePresence mode="sync">

            {/* IDLE — TAP TO CALL */}
            {status === "idle" && !agentError && (
              <motion.button
                key="call"
                initial={{ opacity: 0, y: 20, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.9 }}
                onClick={startCall}
                disabled={agentLoading || !agentInfo}
                className="relative w-24 h-24 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed glow-pulse"
                style={{
                  background: "radial-gradient(circle, rgba(0,255,136,0.2), rgba(0,255,136,0.05))",
                  border: "2px solid var(--neon-green)",
                  boxShadow: "0 0 30px rgba(0,255,136,0.3), inset 0 0 20px rgba(0,255,136,0.05)",
                }}
                whileHover={{ scale: 1.08, boxShadow: "0 0 50px rgba(0,255,136,0.5)" }}
                whileTap={{ scale: 0.95 }}
              >
                <span className="text-3xl">📞</span>
              </motion.button>
            )}

            {/* TAP TO CALL label */}
            {status === "idle" && !agentError && (
              <motion.p
                key="label"
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.5 }}
                exit={{ opacity: 0 }}
                className="text-xs font-mono tracking-[0.3em]"
                style={{ color: "var(--neon-green)" }}
              >
                TAP TO CALL
              </motion.p>
            )}

            {/* ENDED */}
            {status === "ended" && (
              <motion.div
                key="ended"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="flex flex-col items-center gap-3 w-full"
              >
                <div className="w-full py-3 text-center font-display text-sm tracking-[0.2em] rounded-sm border"
                  style={{ background: "rgba(0,255,136,0.08)", borderColor: "var(--neon-green)", color: "var(--neon-green)" }}>
                  ✓ SESSION COMPLETE — LOG SAVED
                </div>
                <p className="text-xs font-mono opacity-40 text-center" style={{ color: "var(--neon-cyan)" }}>
                  Conversation log saved to /logs folder
                </p>
                <button onClick={resetSession}
                  className="text-xs font-mono px-4 py-2 rounded-sm border transition-all hover:bg-cyan-900/10"
                  style={{ borderColor: "rgba(0,245,255,0.3)", color: "rgba(0,245,255,0.6)" }}>
                  ↺ NEW SESSION
                </button>
              </motion.div>
            )}

            {/* ERROR */}
            {status === "error" && (
              <motion.div
                key="error"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center gap-3"
              >
                <button onClick={resetSession}
                  className="text-xs font-mono px-4 py-2 rounded-sm border transition-all"
                  style={{ borderColor: "rgba(0,245,255,0.3)", color: "rgba(0,245,255,0.6)" }}>
                  ↺ TRY AGAIN
                </button>
              </motion.div>
            )}

          </AnimatePresence>
        </div>

        {/* Agent description */}
        {agentInfo?.description && status === "idle" && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.3 }}
            className="text-xs font-mono text-center max-w-xs"
            style={{ color: "var(--neon-cyan)" }}
          >
            {agentInfo.description}...
          </motion.p>
        )}
      </div>

      {/* Footer */}
      <footer className="flex items-center justify-between px-6 py-2 border-t"
        style={{ borderColor: "rgba(0,245,255,0.08)", background: "rgba(0,0,0,0.4)" }}>
        <span className="text-xs font-mono opacity-20" style={{ color: "var(--neon-cyan)" }}>
          NANOSOFT VOICE AGENT © 2026
        </span>
        {conversationId && (
          <span className="text-xs font-mono opacity-20" style={{ color: "var(--neon-cyan)" }}>
            SESSION: {conversationId.slice(0, 16)}...
          </span>
        )}
      </footer>
    </main>
  );
}

export default function Home() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center" style={{ background: "#0a0a0a", color: "#ededed" }}>
        <div className="text-xs font-mono tracking-widest animate-pulse neon-cyan">INITIALIZING...</div>
      </div>
    }>
      <HomeContent />
    </Suspense>
  );
}