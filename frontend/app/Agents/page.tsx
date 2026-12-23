"use client";

import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { motion, AnimatePresence } from "framer-motion";
import { createUserHeader } from "../api/users";

const VoiceWaveform = dynamic(() => import("@/components/VoiceWaveform"), {
  ssr: false,
  loading: () => <div className="orb-loading" />,
});

type CallStatus =
  | "idle"
  | "connecting"
  | "active"
  | "agent_speaking"
  | "user_speaking"
  | "ended"
  | "error";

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
// -----------------------------------------------------------------------------
// UI Changes done by mega for: Live Call Transcription (Agent Page)
// Captures and renders WebSocket messages from ElevenLabs SDK in real-time.
// -----------------------------------------------------------------------------
type TranscriptMessage = {
  id: string;
  source: "agent" | "user";
  text: string;
};
interface SaveLogResult {
  success?: boolean;
  message?: string;
  transcriptFile?: string;
  dataFile?: string;
}

function hexToRgb01(hex: string): [number, number, number] {
  const h = (hex || "").trim().replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [0.05, 0.92, 1.0];
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function normalizePalette(input: unknown, fallback: [string, string, string]): [string, string, string] {
  if (Array.isArray(input)) {
    const a = String(input[0] ?? "").trim();
    const b = String(input[1] ?? "").trim();
    const c = String(input[2] ?? "").trim();
    const ok = (s: string) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s);
    const out: [string, string, string] = [
      ok(a) ? a : fallback[0],
      ok(b) ? b : fallback[1],
      ok(c) ? c : fallback[2],
    ];
    return out;
  }
  return fallback;
}

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}
function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const AURA_VERT = `
  attribute vec2 a_position;
  void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`;

const AURA_FRAG = `
  precision highp float;
  #extension GL_OES_standard_derivatives : enable
  uniform float iTime;
  uniform vec2  iResolution;
  uniform float uSpeed;
  uniform float uIntensity;
  uniform float uMorph;
  uniform float uTalker;   // 0.0 = agent, 1.0 = user
  uniform vec3  uAgent0;
  uniform vec3  uAgent1;
  uniform vec3  uAgent2;
  uniform vec3  uUser0;
  uniform vec3  uUser1;
  uniform vec3  uUser2;

  #define TAU 6.28318530718

  float morphRadius(float angle, float t, float morph) {
    float r = 0.340;
    r += 0.028 * morph * sin(3.0 * angle + t * 0.55);
    r += 0.018 * morph * sin(5.0 * angle - t * 0.38);
    r += 0.012 * morph * sin(7.0 * angle + t * 0.70);
    r += 0.008 * morph * cos(2.0 * angle - t * 0.28);
    r += 0.022 * morph * cos(4.0 * angle + t * 0.45);
    return r;
  }

  float glow(float dist, float radius, float sharpness, float spread) {
    float d = abs(dist - radius);
    // Subtle AA to avoid shimmer on thin bright ring edges
    float aa = max(0.0005, fwidth(dist) * 1.25);
    d = max(0.0, d - aa);
    return exp(-d * sharpness) * spread;
  }

  vec3 ringColour(float angle, float t, float phase) {
    float h = fract((angle / TAU) + t * 0.018 + phase);
    vec3 white   = vec3(0.85, 0.75, 1.00);

    // Multi-stop palettes (agent + user).
    vec3 agentA = uAgent0;
    vec3 agentB = uAgent1;
    vec3 agentC = uAgent2;

    vec3 userA = uUser0;
    vec3 userB = uUser1;
    vec3 userC = uUser2;

    vec3 aCol = agentA;
    aCol = mix(aCol, agentB, smoothstep(0.20, 0.55, h));
    aCol = mix(aCol, agentC, smoothstep(0.55, 0.82, h));
    aCol = mix(aCol, agentA, smoothstep(0.82, 1.00, h));

    vec3 uCol = userA;
    uCol = mix(uCol, userB, smoothstep(0.20, 0.55, h));
    uCol = mix(uCol, userC, smoothstep(0.55, 0.82, h));
    uCol = mix(uCol, userA, smoothstep(0.82, 1.00, h));

    float talk = clamp(uTalker, 0.0, 1.0);
    vec3 c = mix(aCol, uCol, talk);
    float bright = pow(sin(angle * 2.0 + t * 0.25 + phase * TAU) * 0.5 + 0.5, 3.0);
    c = mix(c, white, bright * 0.35 * uIntensity);
    return c;
  }

  void main() {
    vec2 uv  = gl_FragCoord.xy / iResolution.xy;
    float asp = iResolution.x / iResolution.y;
    vec2 pos = uv - 0.5;
    pos.x   *= asp;

    float t     = iTime * uSpeed;
    float dist  = length(pos);
    float angle = atan(pos.y, pos.x);
    float morph = uMorph;
    float R = morphRadius(angle, t, morph);

    float core = glow(dist, R, 235.0, 1.0);
    vec3  cCol = ringColour(angle, t, 0.0);
    float mid  = glow(dist, R, 55.0, 0.65);
    vec3  mCol = ringColour(angle, t, 0.15);
    float halo = glow(dist, R * 0.98, 12.0, 0.38);
    vec3  hCol = ringColour(angle, t, 0.30);
    float R2    = morphRadius(angle + 0.4, t * 0.32 + 1.2, morph * 0.6);
    float ring2 = glow(dist, R2 * 0.96, 160.0, 0.45);
    vec3  r2Col = ringColour(angle, t, 0.55);

    vec3 col = vec3(0.0);
    col += cCol  * core  * uIntensity;
    col += mCol  * mid   * uIntensity;
    col += hCol  * halo  * uIntensity;
    col += r2Col * ring2 * uIntensity * 0.7;

    col = col / (col + 0.6);
    col = pow(col, vec3(0.85));

    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float alpha = clamp(lum * 2.2, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  return s;
}

function AuraVisualizer({
  status,
  userAudioLevel,
  agentAudioLevel,
  agentPaletteRgb,
  userPaletteRgb,
}: {
  status: CallStatus;
  userAudioLevel: number;
  agentAudioLevel: number;
  agentPaletteRgb: [[number, number, number], [number, number, number], [number, number, number]];
  userPaletteRgb: [[number, number, number], [number, number, number], [number, number, number]];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const startRef = useRef<number>(performance.now());

  const isActive = ["active", "agent_speaking", "user_speaking"].includes(status);
  const isAgentSpeaking = status === "agent_speaking";
  const isUserSpeaking = status === "user_speaking";
  const isConnecting = status === "connecting";
  const isEnded = status === "ended" || status === "error";
  const isIdle = status === "idle";

  const targetIntensity = useRef(0.75);
  const targetMorph = useRef(0.35);
  const targetSpeed = useRef(0.18);
  const targetTalker = useRef(0.0);
  const liveIntensity = useRef(0.75);
  const liveMorph = useRef(0.35);
  const liveSpeed = useRef(0.18);
  const liveTalker = useRef(0.0);
  const agentPalRef = useRef<[[number, number, number], [number, number, number], [number, number, number]]>(agentPaletteRgb);
  const userPalRef = useRef<[[number, number, number], [number, number, number], [number, number, number]]>(userPaletteRgb);

  useEffect(() => { agentPalRef.current = agentPaletteRgb; }, [agentPaletteRgb]);
  useEffect(() => { userPalRef.current = userPaletteRgb; }, [userPaletteRgb]);

  // Audio-reactive: expansion + spin comes from real amplitude (no sudden "mode jump").
  const audio = isAgentSpeaking ? agentAudioLevel : isUserSpeaking ? userAudioLevel : 0;
  const idleWiggle = isIdle ? 0.10 : isEnded ? 0.06 : isConnecting ? 0.08 : 0.0;
  const a = Math.min(1, Math.max(0, audio + idleWiggle));

  targetTalker.current = isUserSpeaking ? 1.0 : 0.0; // color switches to user when user talks
  targetIntensity.current = (isActive || isConnecting) ? (0.85 + a * 0.55) : isEnded ? (0.62 + a * 0.25) : (0.72 + a * 0.30);
  targetMorph.current = (isActive || isConnecting) ? (0.38 + a * 0.95) : isEnded ? (0.22 + a * 0.35) : (0.32 + a * 0.45);
  targetSpeed.current = (isActive || isConnecting) ? (0.16 + a * 0.85) : isEnded ? (0.10 + a * 0.22) : (0.14 + a * 0.28);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const isMobile = typeof window !== "undefined" && window.innerWidth <= 480;
    const CSS_SIZE = Math.min(
      isMobile ? 148 : 192,
      Math.floor(Math.min(window.innerWidth, window.innerHeight) * 0.32)
    );
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    canvas.style.width = `${CSS_SIZE}px`;
    canvas.style.height = `${CSS_SIZE}px`;
    const SIZE = Math.floor(CSS_SIZE * dpr);
    canvas.width = SIZE;
    canvas.height = SIZE;

    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: true });
    if (!gl) return;
    gl.getExtension("OES_standard_derivatives");
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    const vert = compileShader(gl, gl.VERTEX_SHADER, AURA_VERT);
    const frag = compileShader(gl, gl.FRAGMENT_SHADER, AURA_FRAG);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vert); gl.attachShader(prog, frag);
    gl.linkProgram(prog); gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a_position");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    startRef.current = performance.now();

    function render() {
      if (!gl || !prog) return;
      const elapsed = (performance.now() - startRef.current) * 0.001;
      const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
      liveIntensity.current = lerp(liveIntensity.current, targetIntensity.current, 0.06);
      liveMorph.current = lerp(liveMorph.current, targetMorph.current, 0.05);
      liveSpeed.current = lerp(liveSpeed.current, targetSpeed.current, 0.04);
      liveTalker.current = lerp(liveTalker.current, targetTalker.current, 0.08);

      gl.viewport(0, 0, SIZE, SIZE);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const u = (n: string) => gl.getUniformLocation(prog, n);
      gl.uniform1f(u("iTime"), elapsed);
      gl.uniform2f(u("iResolution"), SIZE, SIZE);
      gl.uniform1f(u("uSpeed"), liveSpeed.current);
      gl.uniform1f(u("uIntensity"), liveIntensity.current);
      gl.uniform1f(u("uMorph"), liveMorph.current);
      gl.uniform1f(u("uTalker"), liveTalker.current);
      gl.uniform3f(u("uAgent0"), agentPalRef.current[0][0], agentPalRef.current[0][1], agentPalRef.current[0][2]);
      gl.uniform3f(u("uAgent1"), agentPalRef.current[1][0], agentPalRef.current[1][1], agentPalRef.current[1][2]);
      gl.uniform3f(u("uAgent2"), agentPalRef.current[2][0], agentPalRef.current[2][1], agentPalRef.current[2][2]);
      gl.uniform3f(u("uUser0"), userPalRef.current[0][0], userPalRef.current[0][1], userPalRef.current[0][2]);
      gl.uniform3f(u("uUser1"), userPalRef.current[1][0], userPalRef.current[1][1], userPalRef.current[1][2]);
      gl.uniform3f(u("uUser2"), userPalRef.current[2][0], userPalRef.current[2][1], userPalRef.current[2][2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      rafRef.current = requestAnimationFrame(render);
    }

    rafRef.current = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={canvasRef} style={{ display: "block", borderRadius: "50%" }} />;
}

function GlowRing({
  status,
  onClick,
  disabled,
  userAudioLevel,
  agentAudioLevel,
  agentPaletteRgb,
  userPaletteRgb,
}: {
  status: CallStatus;
  onClick: () => void;
  disabled?: boolean;
  userAudioLevel: number;
  agentAudioLevel: number;
  agentPaletteRgb: [[number, number, number], [number, number, number], [number, number, number]];
  userPaletteRgb: [[number, number, number], [number, number, number], [number, number, number]];
}) {
  const isActive = ["active", "agent_speaking", "user_speaking"].includes(status);
  const isAgentSpeaking = status === "agent_speaking";
  const isUserSpeaking = status === "user_speaking";
  const isConnecting = status === "connecting";
  const isEnded = status === "ended" || status === "error";
  const isIdle = status === "idle";

  const label = isConnecting ? "Connecting…"
    : isActive ? (isAgentSpeaking ? "Agent Speaking" : isUserSpeaking ? "Listening…" : "Connected")
      : (status === "ended" || status === "error") ? "Tap to Start Again"
        : "Tap to Begin";

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <motion.button
        onClick={onClick}
        disabled={disabled}
        style={{
          background: "transparent", border: "none",
          cursor: disabled ? "not-allowed" : "pointer",
          padding: 0, position: "relative", borderRadius: "50%",
          display: "flex", alignItems: "center", justifyContent: "center",
          opacity: disabled ? 0.45 : 1,
        }}
        animate={
          disabled ? undefined
            : isIdle ? { y: [0, -4, 0, 3, 0], rotate: [0, 0.6, 0, -0.6, 0], scale: [1, 1.01, 1] }
              : isEnded ? { y: [0, -2, 0, 2, 0], rotate: [0, 0.35, 0, -0.35, 0], scale: [1, 1.006, 1] }
                : undefined
        }
        transition={
          disabled ? undefined
            : isIdle ? { duration: 7.5, repeat: Infinity, ease: [0.16, 1, 0.3, 1] }
              : isEnded ? { duration: 10.5, repeat: Infinity, ease: [0.16, 1, 0.3, 1] }
                : { type: "spring", stiffness: 280, damping: 22 }
        }
        whileHover={{ scale: disabled ? 1 : 1.04 }}
        whileTap={{ scale: disabled ? 1 : 0.96 }}
      >
        <AuraVisualizer
          status={status}
          userAudioLevel={userAudioLevel}
          agentAudioLevel={agentAudioLevel}
          agentPaletteRgb={agentPaletteRgb}
          userPaletteRgb={userPaletteRgb}
        />
        <div style={{
          position: "absolute", top: "50%", left: "50%",
          transform: "translate(-50%,-50%)",
          display: "flex", alignItems: "center", justifyContent: "center",
          pointerEvents: "none",
          filter: "drop-shadow(0 0 12px rgba(180,100,255,0.6))",
        }}>
          <AnimatePresence mode="wait">
            {isConnecting ? (
              <motion.svg key="spin" width="32" height="32" viewBox="0 0 32 32" fill="none"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <circle cx="16" cy="16" r="12" stroke="rgba(255,255,255,0.6)" strokeWidth="1.5" strokeDasharray="5 4" strokeLinecap="round">
                  <animateTransform attributeName="transform" type="rotate" from="0 16 16" to="360 16 16" dur="1s" repeatCount="indefinite" />
                </circle>
              </motion.svg>
            ) : isActive ? (
              <motion.svg key="wave" width="38" height="38" viewBox="0 0 38 38" fill="none"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {[2, 6, 10, 14, 18, 22, 26, 30, 34].map((x, i) => {
                  const hs = isAgentSpeaking ? [5, 12, 20, 28, 32, 28, 20, 12, 5] : [3, 8, 14, 20, 24, 20, 14, 8, 3];
                  const h = hs[i];
                  return (
                    <rect key={i} x={x} y={(38 - h) / 2} width="2.5" height={h} rx="1.25" fill="white" opacity="0.8">
                      <animate attributeName="height" values={`${h};${h * 0.35};${h}`} dur={`${0.45 + i * 0.07}s`} repeatCount="indefinite" />
                      <animate attributeName="y" values={`${(38 - h) / 2};${(38 - h * 0.35) / 2};${(38 - h) / 2}`} dur={`${0.45 + i * 0.07}s`} repeatCount="indefinite" />
                    </rect>
                  );
                })}
              </motion.svg>
            ) : (
              <motion.svg key="mic" width="30" height="30" viewBox="0 0 30 30" fill="none"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <rect x="10" y="2" width="10" height="16" rx="5" fill="rgba(255,255,255,0.88)" />
                <path d="M5 15c0 5.52 4.48 10 10 10s10-4.48 10-10" stroke="rgba(255,255,255,0.88)" strokeWidth="2" strokeLinecap="round" />
                <line x1="15" y1="25" x2="15" y2="29" stroke="rgba(255,255,255,0.88)" strokeWidth="2" strokeLinecap="round" />
                <line x1="10" y1="29" x2="20" y2="29" stroke="rgba(255,255,255,0.88)" strokeWidth="2" strokeLinecap="round" />
              </motion.svg>
            )}
          </AnimatePresence>
        </div>
      </motion.button>

      <AnimatePresence mode="wait">
        <motion.span key={label}
          initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.4 }}
          style={{
            fontFamily: "var(--font-ui)", fontSize: 11, fontWeight: 400,
            letterSpacing: "0.3em", color: "rgba(240,237,232,0.32)",
            textTransform: "uppercase", marginTop: 14,
          }}>
          {label}
        </motion.span>
      </AnimatePresence>
    </div>
  );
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
  // undefined = not resolved yet (prevents flash of default theme)
  // null      = resolved but no theme saved
  // IMPORTANT: don't read localStorage during render (causes hydration mismatch).
  // We hydrate from localStorage inside an effect after hydration.
  const [uiTheme, setUiTheme] = useState<any>(undefined);
  const [status, setStatus] = useState<CallStatus>("idle");
  const [statusText, setStatusText] = useState("IDLE");
  const [duration, setDuration] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptMessage[]>([]);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const [conversationId, setConversationId] = useState("");
  const [userAudioLevel, setUserAudioLevel] = useState(0);
  const [agentAudioLevel, setAgentAudioLevel] = useState(0);

  const conversationRef = useRef<ConversationSession | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const conversationIdRef = useRef("");
  const agentIdRef = useRef(agentId);
  const endPollRef = useRef<NodeJS.Timeout | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const agentAnalyserRef = useRef<AnalyserNode | null>(null);
  const micMeterRef = useRef<(() => number) | null>(null);
  const agentMeterRef = useRef<(() => number) | null>(null);
  const audioRafRef = useRef<number>(0);
  const audioObserverRef = useRef<MutationObserver | null>(null);

  const ensureAudioCtx = () => {
    if (audioCtxRef.current) return audioCtxRef.current;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audioCtxRef.current = new Ctx();
    return audioCtxRef.current;
  };

  const createLevelMeter = (analyser: AnalyserNode) => {
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.85;
    const buf = new Uint8Array(analyser.fftSize);
    return () => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / buf.length);
      // Map to a nice 0..1 range with a bit of compression
      const level = Math.min(1, Math.max(0, Math.pow(rms * 3.2, 0.8)));
      return level;
    };
  };

  useEffect(() => {
    const tick = () => {
      // Prefer ElevenLabs' built-in meters when available.
      const conv = conversationRef.current as unknown as {
        getInputVolume?: () => number;
        getOutputVolume?: () => number;
      } | null;

      const micLevelRaw =
        conv?.getInputVolume ? conv.getInputVolume()
          : micMeterRef.current ? micMeterRef.current()
            : 0;

      const agLevelRaw =
        conv?.getOutputVolume ? conv.getOutputVolume()
          : agentMeterRef.current ? agentMeterRef.current()
            : 0;

      // Normalize: ElevenLabs volumes are already in a usable range but can be small.
      const micLevel = Math.min(1, Math.max(0, Math.pow(micLevelRaw * 2.4, 0.9)));
      const agLevel = Math.min(1, Math.max(0, Math.pow(agLevelRaw * 2.6, 0.9)));

      // Smooth on the React side too, to avoid rapid UI jitter.
      setUserAudioLevel((p) => p + (micLevel - p) * 0.18);
      setAgentAudioLevel((p) => p + (agLevel - p) * 0.18);
      audioRafRef.current = requestAnimationFrame(tick);
    };
    audioRafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(audioRafRef.current);
      audioObserverRef.current?.disconnect();
      audioObserverRef.current = null;
    };
  }, []);

  const attachMicMeter = useCallback(async () => {
    if (micAnalyserRef.current) return;
    const ctx = ensureAudioCtx();
    if (ctx.state === "suspended") await ctx.resume().catch(() => { });
    const stream = micStreamRef.current;
    if (!stream) return;
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    src.connect(analyser);
    micAnalyserRef.current = analyser;
    micMeterRef.current = createLevelMeter(analyser);
  }, []);

  const tryAttachAgentMeterFromAudioEl = useCallback(() => {
    if (agentAnalyserRef.current) return;
    const ctx = ensureAudioCtx();
    const audios = Array.from(document.querySelectorAll("audio"));
    // Heuristic: pick the newest audible <audio> element (ElevenLabs tends to add one for TTS playback).
    const el = audios.reverse().find((a) => !a.paused || a.currentTime > 0 || a.src || a.srcObject);
    if (!el) return;
    try {
      if (ctx.state === "suspended") void ctx.resume().catch(() => { });

      // Prefer captureStream: avoids "already connected" + works when element is internally routed.
      const capture = (el as HTMLMediaElement & { captureStream?: () => MediaStream }).captureStream?.();
      if (capture) {
        const src = ctx.createMediaStreamSource(capture);
        const analyser = ctx.createAnalyser();
        src.connect(analyser);
        agentAnalyserRef.current = analyser;
        agentMeterRef.current = createLevelMeter(analyser);
        return;
      }

      // Fallback: media element source (may throw if already used).
      const src = ctx.createMediaElementSource(el);
      const analyser = ctx.createAnalyser();
      src.connect(analyser);
      // Keep audio flowing to output (doesn't change the sound, just ensures the graph stays alive)
      analyser.connect(ctx.destination);
      agentAnalyserRef.current = analyser;
      agentMeterRef.current = createLevelMeter(analyser);
    } catch {
      // If we can't attach (CORS / already connected), just skip gracefully.
    }
  }, []);

  const observeForAgentAudio = useCallback(() => {
    audioObserverRef.current?.disconnect();
    const obs = new MutationObserver(() => tryAttachAgentMeterFromAudioEl());
    obs.observe(document.body, { childList: true, subtree: true });
    audioObserverRef.current = obs;
    // Also attempt immediately
    tryAttachAgentMeterFromAudioEl();
  }, [tryAttachAgentMeterFromAudioEl]);

  const API_KEY = process.env.NEXT_PUBLIC_ELEVENLABS_API_KEY || "";
  const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL;

  const buildClientHeaders = useCallback(() => createUserHeader(userId), [userId]);

  // ── Fetch FM credentials from backend using user_id from URL ── 
  useEffect(() => { agentIdRef.current = agentId; }, [agentId]);

  useEffect(() => {
    if (!agentId) { setAgentError("No agent_id in URL."); return; }
    let mounted = true;
    setAgentLoading(true);

    (async () => {
      let dbAgentName = "";
      let remoteAgentName = "";
      let remoteDescription = "";
      const rememberedName = typeof window !== "undefined" ? localStorage.getItem("ns_last_agent_name") || "" : "";

      // Theme is stored in OUR backend DB (not ElevenLabs). DB-only mode (no local fallback).
      let resolvedTheme: any = null;
      if (BACKEND_URL) {
        try {
          const themeUrl = `${BACKEND_URL}/agent-themes/public/${encodeURIComponent(agentId)}`;
          console.log("[theme] fetching public theme", { themeUrl, agentId });
          const res = await fetch(themeUrl, {
            headers: {
              // ngrok free domains often show a browser interstitial unless this header is present
              "ngrok-skip-browser-warning": "true",
            },
          });
          const text = await res.text().catch(() => "");
          console.log("[theme] public theme response", { ok: res.ok, status: res.status, body: text });
          if (res.ok) {
            const data = (text ? JSON.parse(text) : {}) as { theme?: any };
            resolvedTheme = data?.theme ?? null;
          }
        } catch (e) {
          console.error("[theme] public theme fetch failed", e);
        }
      } else {
        console.log("[theme] BACKEND_URL is empty; cannot fetch theme");
      }

      if (API_KEY) {
        try {
          const remoteRes = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${agentId}`, { headers: { "xi-api-key": API_KEY } });
          const data = await remoteRes.json();
          remoteAgentName = data?.name || "";
          remoteDescription = data?.conversation_config?.agent?.prompt?.prompt?.slice(0, 80) || "";
        } catch {
          setAgentError("Failed to load agent details.");
        }
      } else {
        setAgentError("Missing NEXT_PUBLIC_ELEVENLABS_API_KEY.");
      }

      if (!mounted) return;
      setAgentInfo({ name: dbAgentName || remoteAgentName || rememberedName || "VOICE AGENT", description: remoteDescription });
      setUiTheme(resolvedTheme);
      setAgentLoading(false);
    })();

    return () => { mounted = false; };
  }, [agentId, API_KEY, BACKEND_URL, userId, buildClientHeaders]);

  const isThemeResolved = uiTheme !== undefined;
  const effectiveTheme = isThemeResolved ? uiTheme : null;

  const themeUseDefault = effectiveTheme?.use_default !== false;
  const bg = !themeUseDefault && effectiveTheme?.background?.type === "linear-gradient"
    ? `linear-gradient(${effectiveTheme.background.angle ?? 135}deg, ${effectiveTheme.background.from ?? "#0b0d1a"}, ${effectiveTheme.background.to ?? "#2a0c3d"})`
    : "";
  const logoDataUrl = !themeUseDefault ? (effectiveTheme?.logo_data_url || "") : "";

  // Multi-color palettes (3 stops) for agent + user.
  // Backwards compatible: if only agent_color/user_color are stored, we build a palette from them.
  const fallbackAgent: [string, string, string] = ["#0df0ff", "#9933ff", "#ff1aa0"];
  const fallbackUser: [string, string, string] = ["#ffbe2e", "#ff5733", "#ff2b93"];
  const legacyAgent = !themeUseDefault ? (effectiveTheme?.orb?.agent_color || "") : "";
  const legacyUser = !themeUseDefault ? (effectiveTheme?.orb?.user_color || "") : "";
  const agentPaletteHex = !themeUseDefault
    ? normalizePalette(effectiveTheme?.orb?.agent_colors, (legacyAgent ? [legacyAgent, legacyAgent, legacyAgent] as [string, string, string] : fallbackAgent))
    : fallbackAgent;
  const userPaletteHex = !themeUseDefault
    ? normalizePalette(effectiveTheme?.orb?.user_colors, (legacyUser ? [legacyUser, legacyUser, legacyUser] as [string, string, string] : fallbackUser))
    : fallbackUser;
  const agentPaletteRgb = agentPaletteHex.map(hexToRgb01) as [[number, number, number], [number, number, number], [number, number, number]];
  const userPaletteRgb = userPaletteHex.map(hexToRgb01) as [[number, number, number], [number, number, number], [number, number, number]];

  useEffect(() => {
    const isActive = ["active", "agent_speaking", "user_speaking"].includes(status);
    if (isActive) {
      timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [status]);

  const downloadAllHistory = useCallback(async (convId: string) => {
    try {
      const currentAgentId = agentIdRef.current;
      if (!convId || !userId || !currentAgentId) return "skipped" as const;
      const saveRes = await fetch(`${BACKEND_URL}/conversations/save`, {
        method: "POST",
        headers: buildClientHeaders(),
        body: JSON.stringify({
          organization_id: userId,
          agent_id: currentAgentId,
          elevenlabs_conversation_id: convId,
          sub_user_id: subUserId
        }),
      });
      if (!saveRes.ok) {
        const errorText = await saveRes.text();
        let parsed: SaveLogResult = {};
        try { parsed = JSON.parse(errorText) as SaveLogResult; } catch { parsed = { message: errorText }; }
        const message = parsed.message || errorText;
        const hasSavedFiles = Boolean(parsed.transcriptFile || parsed.dataFile);
        if (message.toLowerCase().includes("failed to save conversation in db") && hasSavedFiles) return "partial" as const;
        return "failed" as const;
      }
      return "saved" as const;
    } catch {
      return "failed" as const;
    }
  }, [agentId, userId, BACKEND_URL, buildClientHeaders]);

  const startCall = useCallback(async () => {
    if (!agentId || !API_KEY) return;
    try {
      setStatus("connecting");
      setStatusText("ESTABLISHING LINK");
      setDuration(0);
      setTranscript([]);

      // Enforce agent active status and credit balance before opening a session
      if (BACKEND_URL) {
        const creditRes = await fetch(`${BACKEND_URL}/credits/agents/${encodeURIComponent(agentId)}/check`, {
          headers: { "ngrok-skip-browser-warning": "true" },
        });
        if (creditRes.ok) {
          const creditCheck = await creditRes.json();
          if (creditCheck && creditCheck.allowed === false) {
            setStatus("error");
            setStatusText(creditCheck.reason || "Credits exhausted. Please top up to start a call.");
            return;
          }
        }
      }

      const { Conversation } = await import("@11labs/client");
      micStreamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      void attachMicMeter();
      // removed duplicate getUserMedia call

      // ✅ FIX: Removed connectionType: "webrtc" — caused RTC path not found error
      // Fetch location context if sub_user_id is present
      let locationContext = "";
      let userName = "User";
      let userEmail = "";
      let lastIssue = "";

      // ── Ensure FM creds are available (handles direct URL access without login) ──
      // Always fetch fresh FM creds from DB — never rely on sessionStorage timing
      let fmBaseUrl = "";
      let fmJwtToken = "";
      let fmUseridHeader = "";

      if (userId && BACKEND_URL) {
        try {
          const userRes = await fetch(`${BACKEND_URL}/organizations/${userId}`, {
            headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
          });
          if (userRes.ok) {
            const user = await userRes.json();
            fmBaseUrl = user.base_url || "";
            fmJwtToken = user.jwt_token || "";
            fmUseridHeader = user.user_id_header || "";
          } else {
            console.warn("FM creds fetch failed with status:", userRes.status);
          }
        } catch (e) {
          console.warn("Failed to fetch FM creds in startCall:", e);
        }
      }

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
                fm_url: fmBaseUrl,
                fm_auth_token: fmJwtToken,
                fm_userid_header: fmUseridHeader,
              }),
            }
          );
          if (locRes.ok) {
            const locData = await locRes.json();
            locationContext = locData.location_context || "";
            userName = locData.user_name || "User";
            userEmail = locData.user_email || "";
            lastIssue = locData.last_issue || "";
          }
        } catch (e) {
          console.warn("Failed to fetch location context:", e);
          locationContext = "";
        }
      }



      const conversation = await Conversation.startSession({
        agentId,
        connectionType: "webrtc",
        userId: userId,
        dynamicVariables: {
          user_id: userId || "",
          sub_user_id: subUserId || "",
          client_id: userId || "",
          client_name: userName,
          caller_email: userEmail,

          conversation_id: "",
          location_context: locationContext,
          agent_name: agentInfo?.name || "Nano AI",

          // Today's date injected at call-time so the model resolves
          // "tomorrow", "next Friday", etc. accurately every day.
          today_date: new Date().toISOString().slice(0, 10),                    // e.g. "2026-06-12"
          today_day: new Date().toLocaleDateString("en-US", { weekday: "long" }), // e.g. "Friday"
        },
        onConnect: ({ conversationId: cId }) => {
          const cleanMatch = String(cId || "").match(/(conv_[A-Za-z0-9]+)$/);
          const cleanId = cleanMatch ? cleanMatch[1] : cId;
          conversationIdRef.current = cleanId;
          setConversationId(cleanId);
          setStatus("active");
          setStatusText("CONNECTED");
          observeForAgentAudio();
          // ✅ Register session in backend so end_conversation can find conversation_id
          if (userId && cId && BACKEND_URL) {
            fetch(`${BACKEND_URL}/webhook/register-session`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
              body: JSON.stringify({ user_id: userId, conversation_id: cId }),
            }).catch(() => { });
          }
          // Start polling for agent-triggered end signal
          startEndPoll(cId);
        },
        onDisconnect: async (details?: unknown) => {
          stopEndPoll();
          void details;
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
          void err;
          setStatus("error");
          setStatusText("CONNECTION ERROR");
        },
        onModeChange: ({ mode }) => {
          if (mode === "speaking") {
            setStatus("agent_speaking");
            setStatusText("AGENT TRANSMITTING");
            observeForAgentAudio();
          }
          else if (mode === "listening") { setStatus("user_speaking"); setStatusText("LISTENING..."); }
        },
        onMessage: (msg: any) => {
          if (msg && msg.message && typeof msg.message === "string") {
            const source = msg.source === "ai" ? "agent" : "user";
            setTranscript(prev => [...prev, { id: Date.now().toString() + Math.random(), source, text: msg.message }]);
          }
        },
      });

      conversationRef.current = conversation;

      // ✅ Patch conversation_id — onConnect may have fired before ref was set
      const cId = conversationIdRef.current;
      if (cId) {
        try {
          (conversationRef.current as any)?.setVariables?.({ conversation_id: cId });
        } catch (e) {
          console.warn("setVariables patch failed:", e);
        }
      }
    } catch (e: unknown) {
      const error = e instanceof Error ? e : new Error(String(e));
      setStatus("error");
      setStatusText(error.message.toLowerCase().includes("mic") ? "MICROPHONE DENIED" : "FAILED TO CONNECT");
    }
  }, [agentId, API_KEY, userId, subUserId, downloadAllHistory, attachMicMeter, observeForAgentAudio]);

  const stopEndPoll = useCallback(() => {
    if (endPollRef.current) {
      clearInterval(endPollRef.current);
      endPollRef.current = null;
    }
  }, []);

  const endCall = useCallback(async () => {
    stopEndPoll();
    if (conversationRef.current) {
      await conversationRef.current.endSession();
      conversationRef.current = null;
    }
  }, [stopEndPoll]);

  const startEndPoll = useCallback((convId: string) => {
    if (endPollRef.current) clearInterval(endPollRef.current);
    endPollRef.current = setInterval(async () => {
      if (!convId) return;
      try {
        const res = await fetch(
          `${BACKEND_URL}/webhook/end-signal/${convId}`,
          { headers: { "ngrok-skip-browser-warning": "true" } }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (data.should_end === true) {
          stopEndPoll();
          // ✅ Wait 10 seconds so agent finishes speaking closing line before disconnect
          await new Promise((resolve) => setTimeout(resolve, 10000));
          await endCall();
        }
      } catch {
        // silent — polling failure should not crash the call
      }
    }, 1000);
  }, [BACKEND_URL, endCall, stopEndPoll]);

  const resetSession = useCallback(() => {
    setStatus("idle");
    setStatusText("STANDBY");
    setDuration(0);
    setConversationId("");
    conversationIdRef.current = "";
  }, []);

  // Auto-scroll transcript to bottom whenever a new message arrives
  useEffect(() => {
    const el = transcriptRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [transcript]);

  const isActive = ["active", "agent_speaking", "user_speaking"].includes(status);

  const handleOrbClick = () => {
    if (status === "idle" && !agentError && !agentLoading && agentInfo) startCall();
    else if (isActive) endCall();
    else if (status === "ended" || status === "error") resetSession();
  };

  return (
    <>
      <style>{`
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        :root {
          --bg:      #070810;
          --fg:      #f0ede8;
          --muted:   rgba(240,237,232,0.38);
          --border:  rgba(255,255,255,0.07);
          --surface: rgba(255,255,255,0.04);
          --accent1: #c8a96e;
          --accent2: #7eb8d4;
          --font-ui: var(--font-jakarta), 'Plus Jakarta Sans', system-ui, sans-serif;
        }

        html, body {
          background: #070810;
          color: var(--fg);
          font-family: var(--font-ui);
          height: 100%;
          overflow: hidden;
        }

        .grain {
          position: fixed;
          inset: 0;
          z-index: 9999;
          pointer-events: none;
          opacity: 0.55;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E");
        }

        .bg-glow {
          position: fixed;
          border-radius: 50%;
          filter: blur(130px);
          pointer-events: none;
          z-index: 0;
        }
        .bg-glow-1 { width: 700px; height: 700px; top: -250px; left: -200px; background: radial-gradient(circle, rgba(160,126,200,0.13) 0%, transparent 70%); }
        .bg-glow-2 { width: 550px; height: 550px; bottom: -150px; right: -150px; background: radial-gradient(circle, rgba(126,184,212,0.10) 0%, transparent 70%); }

        /* Single full-height grid — no separate header/footer elements */
        .page {
          position: relative;
          z-index: 1;
          height: 100vh;
          height: 100dvh;
          width: 100%;
          display: grid;
          grid-template-rows: auto 1fr auto;
          padding: clamp(12px, 3vw, 36px) clamp(12px, 4vw, 48px) clamp(10px, 2.5vw, 32px);
        }

        /* Top bar */
        .topbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 10px;
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }
        .brand-dot {
          width: 6px; height: 6px;
          border-radius: 50%;
          background: var(--accent1);
          box-shadow: 0 0 8px var(--accent1);
          flex-shrink: 0;
        }
        .brand-text {
          font-size: 12px;
          font-weight: 500;
          letter-spacing: 0.3em;
          color: var(--fg);
          white-space: nowrap;
        }
        .brand-sep {
          width: 1px; height: 14px;
          background: rgba(255,255,255,0.15);
          flex-shrink: 0;
        }
        .brand-agent {
          font-size: 11px;
          font-weight: 300;
          letter-spacing: 0.22em;
          color: var(--muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 160px;
        }
        .topbar-right {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: nowrap;
        }
        .status-pill {
          display: flex;
          align-items: center;
          gap: 7px;
          padding: 6px 14px;
          border-radius: 100px;
          background: var(--surface);
          border: 1px solid var(--border);
        }
        .status-pip {
          width: 5px; height: 5px;
          border-radius: 50%;
          background: var(--muted);
          transition: background 0.4s, box-shadow 0.4s;
          flex-shrink: 0;
        }
        .status-pip.active {
          background: var(--accent2);
          box-shadow: 0 0 6px var(--accent2);
          animation: pip-pulse 1.8s ease-in-out infinite;
        }
        @keyframes pip-pulse { 0%,100% { opacity:1; } 50% { opacity:0.35; } }
        .status-label {
          font-size: 10px;
          font-weight: 400;
          letter-spacing: 0.22em;
          color: var(--muted);
          transition: color 0.4s;
          text-transform: uppercase;
        }
        .status-label.active { color: var(--accent2); }
        .timer-badge {
          font-size: 13px;
          font-weight: 500;
          letter-spacing: 0.1em;
          color: var(--fg);
          padding: 5px 14px;
          border: 1px solid var(--border);
          border-radius: 100px;
          background: var(--surface);
        }
        .end-btn {
          font-family: var(--font-ui);
          font-size: 10px;
          font-weight: 500;
          letter-spacing: 0.2em;
          color: var(--fg);
          padding: 7px 16px;
          border: 1px solid rgba(255,255,255,0.12);
          border-radius: 100px;
          background: rgba(255,255,255,0.04);
          cursor: pointer;
          transition: background 0.2s;
          text-transform: uppercase;
          white-space: nowrap;
        }
        .end-btn:hover { background: rgba(255,255,255,0.09); }

        /* Centre */
          .center {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: clamp(8px, 2vh, 18px);
                padding: 0 16px;
                min-height: 0;
                overflow: hidden;
              }
              
        /* Transcript UI */
        /* Transcript UI - Moved to the right side */
        .transcript-container {
          position: absolute;
          right: 32px;
          top: 90px;
          bottom: 90px;
          width: 340px;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 10px;
          padding: 16px 12px;
          background: rgba(0, 0, 0, 0.15);
          border: 1px solid rgba(255, 255, 255, 0.08);
          border-radius: 16px;
          backdrop-filter: blur(12px);
          -webkit-mask-image: linear-gradient(to bottom, transparent, black 5%, black 95%, transparent);
          mask-image: linear-gradient(to bottom, transparent, black 5%, black 95%, transparent);
          box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
          z-index: 50;
          /* Hide scrollbar across all browsers — auto-scroll still works */
          scrollbar-width: none;        /* Firefox */
          -ms-overflow-style: none;     /* IE / Edge */
        }
        .transcript-container::-webkit-scrollbar {
          display: none;                /* Chrome / Safari / Webkit */
        }
        
        /* Mobile Layout for Transcript */
        @media (max-width: 1024px) {
          .transcript-container {
            right: 16px;
            left: 16px;
            bottom: 85px;
            width: auto;
            top: auto;
            height: 180px;
          }
        }
        .transcript-msg {
          font-family: system-ui, sans-serif;
          font-size: 11px;
          line-height: 1.4;
          letter-spacing: 0.05em;
          padding: 6px 10px;
          border-radius: 8px;
          max-width: 85%;
          text-transform: none;
        }
        .transcript-msg.user {
          align-self: flex-end;
          background: rgba(200, 169, 110, 0.1);
          color: rgba(255, 255, 255, 0.9);
          border: 1px solid rgba(200, 169, 110, 0.2);
        }
        .transcript-msg.agent {
          align-self: flex-start;
          background: rgba(255, 255, 255, 0.03);
          color: rgba(255, 255, 255, 0.7);
          border: 1px solid rgba(255, 255, 255, 0.05);
        }
        .transcript-speaker {
          font-weight: 700;
          font-size: 9px;
          opacity: 0.6;
          display: block;
          margin-bottom: 2px;
          text-transform: uppercase;
        }
                .agent-name {
          font-size: clamp(1.4rem, 6vw, 3.5rem);
          font-weight: 800;
          letter-spacing: -0.025em;
          color: var(--fg);
          line-height: 1.0;
          text-align: center;
        }
        .agent-desc {
          font-size: 10.5px;
          font-weight: 400;
          letter-spacing: 0.22em;
          color: var(--muted);
          text-transform: uppercase;
          text-align: center;
          max-width: 400px;
          padding: 0 8px;
        }
        .error-banner {
          padding: 12px 20px;
          border: 1px solid rgba(200,169,110,0.25);
          border-radius: 10px;
          background: rgba(200,169,110,0.04);
          font-size: 10px;
          letter-spacing: 0.18em;
          color: var(--accent1);
          text-align: center;
        }

        /* Bottom bar */
        .bottombar {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px 8px;
}
        .meta-strip {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 10px 20px;
  border: 1px solid var(--border);
  border-radius: 100px;
  background: var(--surface);
  backdrop-filter: blur(16px);
  width: 100%;
  max-width: 480px;
  justify-content: center;
}
        .meta-item {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 3px;
          flex: 1;
        }
        .meta-value {
          font-size: 15px;
          font-weight: 500;
          letter-spacing: 0.04em;
          color: var(--fg);
        }
        .meta-key {
          font-size: 9px;
          font-weight: 400;
          letter-spacing: 0.22em;
          color: var(--muted);
          text-transform: uppercase;
        }
        .meta-divider {
          width: 1px;
          height: 26px;
          background: var(--border);
          flex-shrink: 0;
        }

        .shimmer {
          background: linear-gradient(90deg, var(--muted) 0%, var(--fg) 50%, var(--muted) 100%);
          background-size: 200% 100%;
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          animation: shimmer 2s infinite;
        }
        @keyframes shimmer {
          0%   { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
        .orb-loading {
          width: 160px; height: 160px;
          border-radius: 50%;
          border: 1px solid var(--border);
          animation: pip-pulse 1.5s ease-in-out infinite;
        }

        /* ── Mobile: 480px and below ── */
        @media (max-width: 480px) {
          html, body { overflow: hidden; position: fixed; width: 100%; }

          .page {
            padding: 20px 16px 16px;
            height: 100dvh;
          }

          .brand-agent { max-width: 100px; }
          .brand-sep { display: none; }

          .status-pill { padding: 5px 10px; }
          .status-label { display: none; }

          .timer-badge {
            font-size: 11px;
            padding: 4px 10px;
          }

          .end-btn {
            font-size: 9px;
            padding: 6px 10px;
            letter-spacing: 0.12em;
          }

          .center { gap: 12px; }

          .agent-name {
            font-size: clamp(1.6rem, 9vw, 2.8rem);
          }

          .agent-desc {
            font-size: 9px;
            letter-spacing: 0.15em;
          }

          .meta-strip {
            gap: 10px;
            padding: 10px 16px;
            border-radius: 20px;
          }

          .meta-value { font-size: 12px; }
          .meta-key   { font-size: 8px; letter-spacing: 0.14em; }
          .meta-divider { height: 20px; }
        }

        /* ── Tablet: 481px – 768px ── */
        @media (min-width: 481px) and (max-width: 768px) {
          .page { padding: 24px 28px 22px; }
          .brand-agent { max-width: 130px; }
          .agent-name { font-size: clamp(2.2rem, 7vw, 3.8rem); }
          .meta-strip { gap: 24px; padding: 12px 28px; }
        }

        /* ── Large desktop: 1280px+ ── */
        @media (min-width: 1280px) {
          .page { padding: 40px 64px 36px; }
          .meta-strip { gap: 48px; padding: 16px 48px; max-width: 600px; }
        }
      `}</style>

      {/* Uniform grain overlay — covers every pixel identically */}
      <div className="grain" aria-hidden="true" />

      {!isThemeResolved ? (
        <div style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#070810",
          color: "rgba(240,237,232,0.75)",
          fontFamily: "system-ui, sans-serif",
          letterSpacing: "0.18em",
          fontSize: 12,
          textTransform: "uppercase",
        }}>
          Loading agent…
        </div>
      ) : (
        <>
          {/* Optional custom background (per-agent theme) */}
          {bg && (
            <div
              aria-hidden="true"
              style={{
                position: "fixed",
                inset: 0,
                zIndex: 0,
                background: bg,
              }}
            />
          )}

          {/* Background glows */}
          <div className="bg-glow bg-glow-1" />
          <div className="bg-glow bg-glow-2" />

          <div className="page">

            {/* ── Top bar (replaces fixed header) ── */}
            <div className="topbar">
              <div className="brand">
                {logoDataUrl ? (
                  <img
                    src={logoDataUrl}
                    alt="logo"
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 6,
                      objectFit: "cover",
                      border: "1px solid rgba(255,255,255,0.16)",
                    }}
                  />
                ) : (
                  <div className="brand-dot" />
                )}
                <span className="brand-text">NANOSOFT</span>
                <div className="brand-sep" />
                <span className="brand-agent">
                  {agentLoading
                    ? <span className="shimmer">LOADING…</span>
                    : agentInfo?.name?.toUpperCase() ?? "VOICE INTERFACE"}
                </span>
              </div>

              <div className="topbar-right">
                <AnimatePresence>
                  {isActive && (
                    <motion.span className="timer-badge"
                      initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }}>
                      {formatDuration(duration)}
                    </motion.span>
                  )}
                </AnimatePresence>

                <div className="status-pill">
                  <div className={`status-pip ${isActive ? "active" : ""}`} />
                  <span className={`status-label ${isActive ? "active" : ""}`}>{statusText}</span>
                </div>

                <AnimatePresence>
                  {isActive && (
                    <motion.button className="end-btn"
                      initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
                      onClick={endCall}>
                      End Session
                    </motion.button>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* ── Centre stage ── */}
            <div className="center">
              <AnimatePresence mode="wait">
                <motion.div key={agentInfo?.name ?? "loading"}
                  initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                  style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                  <h1 className="agent-name">
                    {agentLoading
                      ? <span className="shimmer">Initializing…</span>
                      : agentInfo?.name ?? "Voice Agent"}
                  </h1>
                </motion.div>
              </AnimatePresence>

              <AnimatePresence>
                {agentError && (
                  <motion.div className="error-banner"
                    initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                    {agentError}
                  </motion.div>
                )}
              </AnimatePresence>

              <GlowRing
                status={status}
                onClick={handleOrbClick}
                disabled={agentLoading || (status === "idle" && (!!agentError || !agentInfo))}
                userAudioLevel={userAudioLevel}
                agentAudioLevel={agentAudioLevel}
                agentPaletteRgb={agentPaletteRgb}
                userPaletteRgb={userPaletteRgb}
              />

            </div>

            {/* ── Live Transcript (Right Side Panel) ── */}
            <AnimatePresence>
              {isActive && (
                <motion.div 
                  className="transcript-container"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  transition={{ duration: 0.4 }}
                  ref={transcriptRef}
                >
                  {transcript.map((msg) => (
                    <div key={msg.id} className={`transcript-msg ${msg.source}`}>
                      <span className="transcript-speaker">{msg.source === "agent" ? "Agent" : "You"}</span>
                      <span>{msg.text}</span>
                    </div>
                  ))}
                  {transcript.length === 0 && (
                    <div style={{ textAlign: "center", color: "rgba(255,255,255,0.3)", margin: "auto", fontSize: "10px", textTransform: "uppercase" }}>
                      Call Transcript
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* ── Bottom bar (replaces fixed footer) ── */}
            <div className="bottombar">
              <motion.div className="meta-strip"
                initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25, duration: 0.55 }}>
                <div className="meta-item">
                  <span className="meta-value">{formatDuration(duration)}</span>
                  <span className="meta-key">Duration</span>
                </div>
                <div className="meta-divider" />
                <div className="meta-item">
                  <span className="meta-value" style={{ textTransform: "capitalize" }}>
                    {isActive
                      ? status === "agent_speaking" ? "Speaking"
                        : status === "user_speaking" ? "Listening"
                          : "Active"
                      : status}
                  </span>
                  <span className="meta-key">Mode</span>
                </div>
              </motion.div>
            </div>

          </div>
        </>
      )}
    </>
  );
}

export default function Home() {
  return (
    <Suspense fallback={
      <div style={{
        minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
        background: "#070810", fontFamily: "system-ui", fontSize: 10,
        letterSpacing: "0.35em", color: "rgba(240,237,232,0.3)",
      }}>
        INITIALIZING…
      </div>
    }>
      <HomeContent />
    </Suspense>
  );
}