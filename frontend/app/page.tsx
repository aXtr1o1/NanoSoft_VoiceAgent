"use client";

import { Suspense, useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AgentHistory from "./components/Histroy";
import DashboardView from "./components/Dashboard";
import KnowledgeBase from "./components/KnowledgeBase";
import Logs from "./components/Logs";
import Login from "../components/Login";
import { getUserIdFromUrl, createUserHeader } from "./api/users";

type VoiceOption = {
  voice_id: string;
  name: string;
  category?: string;
  language?: string;
  preview_url?: string;
  labels?: Record<string, string>;
};

type KnowledgeBaseOption = {
  id: string;
  name: string;
  elevenlabs_kb_id: string;
  type: string;
  created_at: string;
};

type ModelOption = {
  id: string;
  name: string;
  description?: string;
  desc?: string;
  type?: string;
  latency?: string;
  price?: string;
};

type LanguageOption = {
  language: string;
  name: string;
};

type DbAgent = {
  id: string;
  user_id: string;
  elevenlabs_agent_id: string;
  name: string;
  ui_theme?: any;
  created_at: string;
  updated_at: string;
};

function hexToRgb01(hex: string): [number, number, number] {
  const h = (hex || "").trim().replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [0.05, 0.92, 1.0];
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return [r, g, b];
}

const MINI_AURA_VERT = `
  attribute vec2 a_position;
  void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`;

const MINI_AURA_FRAG = `
  precision highp float;
  #extension GL_OES_standard_derivatives : enable
  uniform float iTime;
  uniform vec2  iResolution;
  uniform vec3  uAgent0;
  uniform vec3  uAgent1;
  uniform vec3  uAgent2;
  uniform vec3  uUser0;
  uniform vec3  uUser1;
  uniform vec3  uUser2;
  uniform float uTalker;   // 0.0 = agent, 1.0 = user

  #define TAU 6.28318530718

  float morphRadius(float angle, float t) {
    float r = 0.340;
    r += 0.030 * sin(3.0 * angle + t * 0.55);
    r += 0.018 * sin(5.0 * angle - t * 0.38);
    r += 0.012 * sin(7.0 * angle + t * 0.70);
    r += 0.010 * cos(2.0 * angle - t * 0.28);
    r += 0.020 * cos(4.0 * angle + t * 0.45);
    return r;
  }

  float glow(float dist, float radius, float sharpness, float spread) {
    float d = abs(dist - radius);
    float aa = max(0.0005, fwidth(dist) * 1.25);
    d = max(0.0, d - aa);
    return exp(-d * sharpness) * spread;
  }

  vec3 ringColour(float angle, float t, float phase) {
    float h = fract((angle / TAU) + t * 0.020 + phase);
    vec3 white = vec3(0.85, 0.75, 1.00);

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
    float bright = pow(sin(angle * 2.0 + t * 0.26 + phase * TAU) * 0.5 + 0.5, 3.0);
    c = mix(c, white, bright * 0.32);
    return c;
  }

  void main() {
    vec2 uv  = gl_FragCoord.xy / iResolution.xy;
    float asp = iResolution.x / iResolution.y;
    vec2 pos = uv - 0.5;
    pos.x *= asp;

    float t = iTime;
    float dist = length(pos);
    float angle = atan(pos.y, pos.x);
    float R = morphRadius(angle, t * 0.22);

    float core = glow(dist, R, 210.0, 1.0);
    vec3  cCol = ringColour(angle, t, 0.0);
    float mid  = glow(dist, R, 48.0, 0.68);
    vec3  mCol = ringColour(angle, t, 0.15);
    float halo = glow(dist, R * 0.98, 11.0, 0.40);
    vec3  hCol = ringColour(angle, t, 0.30);

    vec3 col = vec3(0.0);
    col += cCol * core;
    col += mCol * mid;
    col += hCol * halo;

    col = col / (col + 0.6);
    col = pow(col, vec3(0.85));

    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float alpha = clamp(lum * 2.2, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

function MiniAuraOrb({
  size,
  agentColors,
  userColors,
  talker,
}: {
  size: number;
  agentColors: [string, string, string];
  userColors: [string, string, string];
  talker: "agent" | "user";
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number>(0);
  const startRef = useRef<number>(performance.now());
  const agentRef = useRef<[string, string, string]>(agentColors);
  const userRef = useRef<[string, string, string]>(userColors);
  const talkerRef = useRef<"agent" | "user">(talker);
  const glRef = useRef<WebGLRenderingContext | null>(null);
  const progRef = useRef<WebGLProgram | null>(null);
  const sizeRef = useRef(0);
  const dprRef = useRef(1);
  const uniRef = useRef<Record<string, WebGLUniformLocation | null>>({});

  useEffect(() => { agentRef.current = agentColors; }, [agentColors]);
  useEffect(() => { userRef.current = userColors; }, [userColors]);
  useEffect(() => { talkerRef.current = talker; }, [talker]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    dprRef.current = dpr;
    sizeRef.current = size;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    const SIZE = Math.floor(size * dpr);
    canvas.width = SIZE;
    canvas.height = SIZE;

    if (!glRef.current) {
      const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: true });
      if (!gl) return;
      glRef.current = gl;
      gl.getExtension("OES_standard_derivatives");
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);

      const compile = (type: number, src: string) => {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };

      const vert = compile(gl.VERTEX_SHADER, MINI_AURA_VERT);
      const frag = compile(gl.FRAGMENT_SHADER, MINI_AURA_FRAG);
      const prog = gl.createProgram()!;
      gl.attachShader(prog, vert);
      gl.attachShader(prog, frag);
      gl.linkProgram(prog);
      gl.useProgram(prog);
      progRef.current = prog;

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "a_position");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      const names = ["iTime", "iResolution", "uAgent0", "uAgent1", "uAgent2", "uUser0", "uUser1", "uUser2", "uTalker"];
      uniRef.current = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(prog, n)]));

      startRef.current = performance.now();
    }

    const gl = glRef.current!;
    const prog = progRef.current!;
    gl.useProgram(prog);

    const render = () => {
      const elapsed = (performance.now() - startRef.current) * 0.001;
      const CSS = sizeRef.current;
      const d = dprRef.current;
      const PX = Math.floor(CSS * d);
      if (canvas.width !== PX || canvas.height !== PX) {
        canvas.width = PX;
        canvas.height = PX;
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const u = uniRef.current as any;
      gl.uniform1f(u.iTime, elapsed);
      gl.uniform2f(u.iResolution, canvas.width, canvas.height);

      const a = agentRef.current;
      const us = userRef.current;
      const a0 = hexToRgb01(a[0]); const a1 = hexToRgb01(a[1]); const a2 = hexToRgb01(a[2]);
      const u0 = hexToRgb01(us[0]); const u1 = hexToRgb01(us[1]); const u2 = hexToRgb01(us[2]);

      gl.uniform3f(u.uAgent0, a0[0], a0[1], a0[2]);
      gl.uniform3f(u.uAgent1, a1[0], a1[1], a1[2]);
      gl.uniform3f(u.uAgent2, a2[0], a2[1], a2[2]);
      gl.uniform3f(u.uUser0, u0[0], u0[1], u0[2]);
      gl.uniform3f(u.uUser1, u1[0], u1[1], u1[2]);
      gl.uniform3f(u.uUser2, u2[0], u2[1], u2[2]);
      gl.uniform1f(u.uTalker, talkerRef.current === "user" ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      rafRef.current = requestAnimationFrame(render);
    };

    rafRef.current = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafRef.current);
  }, [size]);

  return <canvas ref={canvasRef} style={{ display: "block", borderRadius: "50%" }} />;
}

function ColorChip({
  label,
  value,
  onChange,
  onPickStart,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  onPickStart?: () => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: 15, color: "var(--muted-2)" }}>{label}</div>
      <div style={{ position: "relative", height: 40, borderRadius: 12, border: "1px solid var(--border)", background: "rgba(255,255,255,0.04)", overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", width: 18, height: 18, borderRadius: 6, background: value, border: "1px solid rgba(255,255,255,0.22)" }} />
        <div style={{ position: "absolute", left: 38, right: 10, top: "50%", transform: "translateY(-50%)", fontSize: 16, color: "var(--fg)", fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace", opacity: 0.9 }}>
          {value.toUpperCase()}
        </div>
        <input
          aria-label={label}
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPointerDown={() => onPickStart?.()}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            opacity: 0,
            cursor: "pointer",
          }}
        />
      </div>
    </div>
  );
}

function ConfirmationModal({
  title,
  message,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      onClick={onCancel}
      style={{
        position: "fixed", inset: 0,
        background: "rgba(0,0,0,0.72)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 2000, padding: 20,
        backdropFilter: "blur(4px)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg)",
          borderRadius: 14,
          border: "1px solid var(--border)",
          width: "100%", maxWidth: 360,
          padding: 24,
          textAlign: "center",
          boxShadow: "0 10px 40px rgba(0,0,0,0.4)",
        }}
      >
        <h3 style={{ margin: "0 0 12px 0", fontSize: 22, fontWeight: 700, color: "var(--fg)" }}>{title}</h3>
        <p style={{ margin: "0 0 24px 0", fontSize: 16, color: "var(--muted-2)", lineHeight: 1.6 }}>{message}</p>
        <div style={{ display: "flex", gap: 10 }}>
          <button
            onClick={onCancel}
            style={{
              flex: 1, padding: "10px", borderRadius: 8,
              border: "1px solid var(--border)", background: "var(--surface)",
              color: "var(--fg)", cursor: "pointer", fontWeight: 600, fontSize: 13
            }}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            style={{
              flex: 1, padding: "10px", borderRadius: 8,
              border: "none", background: "#ff4d4d",
              color: "white", cursor: "pointer", fontWeight: 600, fontSize: 13
            }}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlUserHeader = typeof window !== 'undefined' ? getUserIdFromUrl(new URL(window.location.href)) : null;
  const userId = urlUserHeader?.["user-id"] || searchParams.get("user_id") || "";

  const DEFAULT_LANGUAGE = "en";
  const DEFAULT_AGENT_NAME = "NanoSoft Agent";
  const DEFAULT_GREETING_MODE = "Standard Greeting Message";
  const DEFAULT_GREETING_MESSAGE = "Hello this is Agent, How can I assist you today?";
  const DEFAULT_RULES_AND_TONE =
    "You are Agent, the virtual NanoSoft assistant. Maintain a warm, respectful, concise, and natural tone with human-like fillers.";

  const DEFAULT_BG_FROM = "#0b0d1a";
  const DEFAULT_BG_TO = "#2a0c3d";
  const DEFAULT_BG_ANGLE = 135;
  const DEFAULT_AGENT_AURA: [string, string, string] = ["#0df0ff", "#9933ff", "#ff1aa0"];
  const DEFAULT_USER_AURA: [string, string, string] = ["#ffbe2e", "#ff5733", "#ff2b93"];

  const [language, setLanguage] = useState(DEFAULT_LANGUAGE);
  const [agentName, setAgentName] = useState(DEFAULT_AGENT_NAME);
  const [greetingMode, setGreetingMode] = useState(DEFAULT_GREETING_MODE);
  const [greetingMessage, setGreetingMessage] = useState(DEFAULT_GREETING_MESSAGE);
  const [rulesAndTone, setRulesAndTone] = useState(DEFAULT_RULES_AND_TONE);

  // UI customization (optional, stored with the agent and applied on the public URL)
  // UI Customization is always expanded; we default to the app's baseline colours.
  const [useDefaultAgentTheme, setUseDefaultAgentTheme] = useState(false);
  const [agentBgFrom, setAgentBgFrom] = useState(DEFAULT_BG_FROM);
  const [agentBgTo, setAgentBgTo] = useState(DEFAULT_BG_TO);
  const [agentBgAngle, setAgentBgAngle] = useState(DEFAULT_BG_ANGLE);
  // Aura palettes (3 stops each) — matches the original multi-color orb.
  const [agentOrbColors, setAgentOrbColors] = useState<[string, string, string]>(DEFAULT_AGENT_AURA);
  const [userOrbColors, setUserOrbColors] = useState<[string, string, string]>(DEFAULT_USER_AURA);
  const [agentLogoDataUrl, setAgentLogoDataUrl] = useState<string>("");
  const [previewTalker, setPreviewTalker] = useState<"agent" | "user">("agent");
  // MiniAuraOrb moved to top-level (keeps swirl continuous)
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBaseOption[]>([]);
  const [selectedKnowledgeBaseIds, setSelectedKnowledgeBaseIds] = useState<string[]>([]);
  const [isKnowledgeBasesLoading, setIsKnowledgeBasesLoading] = useState(false);
  const [isCallingAgent, setIsCallingAgent] = useState(false);
  const [dbAgents, setDbAgents] = useState<DbAgent[]>([]);
  const [isDbAgentsLoading, setIsDbAgentsLoading] = useState(false);
  const [isCallDropdownOpen, setIsCallDropdownOpen] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);



  // Reset Agent Configuration form every time the modal opens, UNLESS we are editing.
  useEffect(() => {
    // If modal is closed, or if we have an ID (EDIT MODE), do NOT reset.
    if (!isConfigModalOpen || (editingAgentId && editingAgentId !== "")) {
      return;
    }
    setLanguage(DEFAULT_LANGUAGE);
    setAgentName(DEFAULT_AGENT_NAME);
    setGreetingMode(DEFAULT_GREETING_MODE);
    setGreetingMessage(DEFAULT_GREETING_MESSAGE);
    setRulesAndTone(DEFAULT_RULES_AND_TONE);

    setUseDefaultAgentTheme(false);
    setAgentBgFrom(DEFAULT_BG_FROM);
    setAgentBgTo(DEFAULT_BG_TO);
    setAgentBgAngle(DEFAULT_BG_ANGLE);
    setAgentOrbColors(DEFAULT_AGENT_AURA);
    setUserOrbColors(DEFAULT_USER_AURA);
    setAgentLogoDataUrl("");
    setPreviewTalker("agent");

    // Don't carry over KB selections between opens
    setSelectedKnowledgeBaseIds([]);
  }, [isConfigModalOpen, editingAgentId]);

  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [showValidationGlow, setShowValidationGlow] = useState(false);

  const closeConfigModal = () => {
    setIsConfigModalOpen(false);
    setEditingAgentId(null);
    setMissingFields([]);
    setShowValidationGlow(false);
  };


  const handleSelectLLM = (name: string) => {
    console.log("Selected LLM", name);
  };




  // LLM modal state
  const [isLLMModalOpen, setIsLLMModalOpen] = useState(false);
  const [backupMode, setBackupMode] = useState<"Models" | "Custom" | "Disabled">("Models");
  const [selectedLLM, setSelectedLLM] = useState("");
  const [selectedLLMId, setSelectedLLMId] = useState("");
  const [temperature, setTemperature] = useState(0.2);
  const [thinkingBudget, setThinkingBudget] = useState(false);
  const [tokenLimit, setTokenLimit] = useState(-1);
  const [modelSearch, setModelSearch] = useState('');
  const [customModels, setCustomModels] = useState<Array<{ id: string, name: string, desc?: string, latency?: string, price?: string }>>([]);
  const [newModelName, setNewModelName] = useState('');
  const [showModelList, setShowModelList] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingPreviewIdRef = useRef<string | null>(null);
  const [playingPreviewId, setPlayingPreviewId] = useState<string | null>(null);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.src = '';
      audioRef.current = null;
    }
    playingPreviewIdRef.current = null;
    setPlayingPreviewId(null);
  }, []);

  const playPreview = useCallback((voice: VoiceOption) => {
    if (!voice.preview_url) return;

    // If this voice is already playing — stop it
    if (playingPreviewIdRef.current === voice.voice_id) {
      stopPreview();
      return;
    }

    // Stop whatever is currently playing
    stopPreview();

    const audio = new Audio(voice.preview_url);
    audioRef.current = audio;
    playingPreviewIdRef.current = voice.voice_id;
    setPlayingPreviewId(voice.voice_id);

    audio.play().catch(() => {
      playingPreviewIdRef.current = null;
      setPlayingPreviewId(null);
    });
    audio.onended = () => {
      playingPreviewIdRef.current = null;
      setPlayingPreviewId(null);
    };
    audio.onerror = () => {
      playingPreviewIdRef.current = null;
      setPlayingPreviewId(null);
    };
  }, [stopPreview]);

  // Cleanup audio on unmount
  useEffect(() => () => stopPreview(), [stopPreview]);

  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);

  // Lock background scroll when mobile menu or any modal is open
  useEffect(() => {
    const isAnyModalOpen = isMobileMenuOpen || isConfigModalOpen || isVoiceModalOpen || isLLMModalOpen;

    if (isAnyModalOpen) {
      // Only set if not already fixed (to prevent resetting scroll position when switching modals)
      if (document.body.style.position !== 'fixed') {
        const scrollY = window.scrollY;
        document.body.style.position = 'fixed';
        document.body.style.top = `-${scrollY}px`;
        document.body.style.width = '100%';
        document.body.style.overflow = 'hidden';
      }
    } else {
      const scrollY = document.body.style.top;
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
      document.body.style.overflow = '';
      if (scrollY) {
        window.scrollTo(0, parseInt(scrollY, 10) * -1);
      }
    }
  }, [isMobileMenuOpen, isConfigModalOpen, isVoiceModalOpen, isLLMModalOpen]);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [isVoicesLoading, setIsVoicesLoading] = useState(true);
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [voiceTTSFamily, setVoiceTTSFamily] = useState('Flash');
  const [stability, setStability] = useState(0.5);
  const [speed, setSpeed] = useState(0.5);
  const [similarity, setSimilarity] = useState(0.8);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [isModelsLoading, setIsModelsLoading] = useState(true);
  const [isLanguagesLoading, setIsLanguagesLoading] = useState(true);
  const [voiceSearch, setVoiceSearch] = useState("");
  const [voiceCategoryFilter, setVoiceCategoryFilter] = useState("All");
  const [voiceLanguageFilter, setVoiceLanguageFilter] = useState("All");
  const [voiceAccentFilter, setVoiceAccentFilter] = useState("All");
  const [voiceGenderFilter, setVoiceGenderFilter] = useState("All");
  const [voiceAgeFilter, setVoiceAgeFilter] = useState("All");
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const [isLanguageDropdownOpen, setIsLanguageDropdownOpen] = useState(false);
  const [isAccentDropdownOpen, setIsAccentDropdownOpen] = useState(false);
  const [isGenderDropdownOpen, setIsGenderDropdownOpen] = useState(false);
  const [isAgeDropdownOpen, setIsAgeDropdownOpen] = useState(false);


  // Theme (light/dark)
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [popupMessage, setPopupMessage] = useState("");
  const [isPopupOpen, setIsPopupOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isLanguageMenuOpen, setIsLanguageMenuOpen] = useState(false);
  const [isGreetingModeMenuOpen, setIsGreetingModeMenuOpen] = useState(false);

  const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000/voiceagent-backend";
  const DEPLOYED_URL = process.env.NEXT_PUBLIC_DEPLOYED_URL || "";

  const refreshAgentData = useCallback(() => {
    if (!BACKEND_URL) return;

    // Voices
    setIsVoicesLoading(true);
    fetch(`${BACKEND_URL}/voices`, {
      headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" },
    })
      .then(res => res.json())
      .then(data => {
        const list = Array.isArray(data?.voices) ? data.voices : [];
        setVoices(list);
        if (list.length > 0) setSelectedVoiceId(prev => prev || list[0].voice_id);
      })
      .catch(() => setVoices([]))
      .finally(() => setIsVoicesLoading(false));

    // Models
    setIsModelsLoading(true);
    fetch(`${BACKEND_URL}/voices/models`, {
      headers: { "ngrok-skip-browser-warning": "true" }
    })
      .then(res => res.json())
      .then(data => {
        const list = Array.isArray(data?.models) ? data.models : [];
        setModels(list);
      })
      .catch(() => setModels([]))
      .finally(() => setIsModelsLoading(false));

    // Languages
    setIsLanguagesLoading(true);
    fetch(`${BACKEND_URL}/voices/languages`, {
      headers: { "ngrok-skip-browser-warning": "true" }
    })
      .then(res => res.json())
      .then(data => {
        const list = Array.isArray(data?.languages) ? data.languages : [];
        setLanguages(list);
      })
      .catch(() => setLanguages([]))
      .finally(() => setIsLanguagesLoading(false));

    if (userId) {
      // Knowledge Bases
      setIsKnowledgeBasesLoading(true);
      fetch(`${BACKEND_URL}/knowledge-bases?user_id=${encodeURIComponent(userId)}`, {
        headers: createUserHeader(userId),
      })
        .then(res => res.json())
        .then(data => {
          const list = Array.isArray(data) ? (data as KnowledgeBaseOption[]) : [];
          const sorted = list.sort((a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
          setKnowledgeBases(sorted);
        })
        .catch(() => setKnowledgeBases([]))
        .finally(() => setIsKnowledgeBasesLoading(false));

      // Agents
      setIsDbAgentsLoading(true);
      fetch(`${BACKEND_URL}/agents?user_id=${encodeURIComponent(userId)}`, {
        headers: createUserHeader(userId),
      })
        .then(res => res.json())
        .then(data => setDbAgents(Array.isArray(data) ? data : []))
        .catch(() => setDbAgents([]))
        .finally(() => setIsDbAgentsLoading(false));
    }
  }, [BACKEND_URL, userId]);


  const getMissingRequiredFields = () => {
    const missing: string[] = [];

    if (!userId) missing.push("User ID");
    if (!agentName.trim()) missing.push("Agent Name");
    if (!rulesAndTone.trim()) missing.push("System Prompt");
    if (!selectedVoiceId) missing.push("Voice");
    if (!selectedLLMId) missing.push("Model");

    return missing;
  };

  const showRequiredFieldsWarning = (missing: string[]) => {
    // Map internal keys to user-friendly names for the glow
    const glowKeys = missing.map(m => {
      if (m === "Agent Name") return "name";
      if (m === "System Prompt") return "system_prompt";
      if (m === "Voice") return "voice_id";
      if (m === "Model") return "selected_llm";
      return m.toLowerCase();
    });

    setMissingFields(glowKeys);
    setShowValidationGlow(true);
    showPopupMessage(`Missing required fields: ${missing.join(", ")}`);

    setTimeout(() => {
      setShowValidationGlow(false);
      setMissingFields([]);
    }, 2500);
  };

  const requiredGlowStyle = showValidationGlow
    ? {
      border: "1px solid rgba(255, 0, 60, 0.85)",
      boxShadow: "0 0 0 1px rgba(255,0,60,0.35), 0 0 20px rgba(255,0,60,0.35)",
      borderRadius: 10,
    }
    : undefined;

  const getFieldGlowStyle = (keys: string[]) => {
    if (!showValidationGlow) return undefined;
    const isMissing = keys.some((key) => missingFields.includes(key));
    return isMissing ? requiredGlowStyle : undefined;
  };

  const onEditAgentTriggered = async (agent: any) => {
    console.log("[Edit] Triggered for agent:", agent);

    // 1. Set the database ID for the PATCH request later
    setEditingAgentId(agent.id);
    setAgentName(agent.name);

    // 2. Open modal immediately
    setIsConfigModalOpen(true);

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // 3. Fetch full details and fill the rest of the form
    try {
      const targetId = agent.id;
      if (!targetId) {
        console.warn("[Edit] No agent.id found");
        return;
      }

      const fetchUrl = `${BACKEND_URL}/agents/${targetId}?user_id=${encodeURIComponent(userId || "")}`;
      console.log(`[Edit] Fetching from: ${fetchUrl}`);

      const resp = await fetch(fetchUrl, {
        headers: createUserHeader(userId || ""),
      });

      console.log(`[Edit] Response status: ${resp.status}`);

      if (resp.ok) {
        const details = await resp.json();
        console.log("[Edit] Received details:", details);

        // Update states with fetched details
        setLanguage(details.language || DEFAULT_LANGUAGE);

        // Map backend fields to frontend state
        // Note: Backend might use different names, we handle common fallbacks
        const promptValue = details.system_prompt || details.admin_custom_prompt || DEFAULT_RULES_AND_TONE;
        setRulesAndTone(promptValue);

        const greetingValue = details.greeting_message || details.first_message || details.greeting || DEFAULT_GREETING_MESSAGE;
        setGreetingMessage(greetingValue);

        setGreetingMode(details.greeting_mode || DEFAULT_GREETING_MODE);

        // Knowledge Bases
        if (Array.isArray(details.knowledge_base_ids)) {
          setSelectedKnowledgeBaseIds(details.knowledge_base_ids);
        } else if (details.knowledge_base_id) {
          setSelectedKnowledgeBaseIds([details.knowledge_base_id]);
        }

        // Voice & Model
        setSelectedVoiceId(details.voice_id || "");
        setSelectedLLMId(details.selected_llm || details.model || "");

        // LLM settings
        setTemperature(details.temperature ?? 0.2);
        setThinkingBudget(!!details.thinking_budget);
        setTokenLimit(details.token_limit ?? -1);

        // UI Theme
        if (details.ui_theme) {
          try {
            const theme = typeof details.ui_theme === 'string' ? JSON.parse(details.ui_theme) : details.ui_theme;
            setAgentBgFrom(theme.bg_from || DEFAULT_BG_FROM);
            setAgentBgTo(theme.bg_to || DEFAULT_BG_TO);
            setAgentBgAngle(theme.bg_angle || DEFAULT_BG_ANGLE);
            setAgentOrbColors(theme.agent_aura || DEFAULT_AGENT_AURA);
            setUserOrbColors(theme.user_aura || DEFAULT_USER_AURA);
            setAgentLogoDataUrl(theme.logo_url || "");
          } catch (e) {
            console.error("[Edit] Failed to parse ui_theme:", e);
          }
        }
      } else {
        const errorText = await resp.text();
        console.error(`[Edit] Fetch failed: ${resp.status} - ${errorText}`);
      }
    } catch (err) {
      console.error("[Edit] Runtime error during fetch:", err);
    }
  };

  const handleSaveAgent = async () => {
    const missing = getMissingRequiredFields();

    if (missing.length > 0) {
      showRequiredFieldsWarning(missing);
      return false;
    }

    setMissingFields([]);

    const selectedKbIds = Array.from(
      new Set(
        knowledgeBases
          .filter((kb) => selectedKnowledgeBaseIds.includes(kb.elevenlabs_kb_id))
          .map((kb) => kb.elevenlabs_kb_id)
      )
    );

    const payload = {
      user_id: userId,
      name: agentName.trim(),
      admin_custom_prompt: rulesAndTone.trim(),
      first_message: greetingMessage.trim(), // Ensure greeting is saved
      voice_id: selectedVoiceId,
      language,
      selected_llm: selectedLLMId || selectedLLM,
      knowledge_base_ids: selectedKbIds,
      knowledge_base_id: selectedKbIds[0] || "",
    };

    setIsCallingAgent(true);
    try {
      // For PATCH, the backend expects /agents/{db_uuid}?user_id={uuid}
      const url = editingAgentId
        ? `${BACKEND_URL}/agents/${editingAgentId}?user_id=${encodeURIComponent(userId)}`
        : `${BACKEND_URL}/agents`;

      const method = editingAgentId ? "PATCH" : "POST";

      const response = await fetch(url, {
        method: method,
        headers: {
          ...createUserHeader(userId),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || `Failed to ${editingAgentId ? 'update' : 'save'} agent`);
      }

      const data = await response.json();
      const createdAgentId = data?.elevenlabs_agent_id || editingAgentId || "";
      if (createdAgentId) {
        localStorage.setItem("ns_last_agent_id", createdAgentId);
        const theme = useDefaultAgentTheme
          ? { use_default: true }
          : {
            use_default: false,
            background: { type: "linear-gradient", angle: agentBgAngle, from: agentBgFrom, to: agentBgTo },
            logo_data_url: agentLogoDataUrl || undefined,
            orb: { agent_colors: agentOrbColors, user_colors: userOrbColors },
          };

        // Store theme in backend DB (so shared URLs stay short).
        if (BACKEND_URL) {
          try {
            const themeUrl = `${BACKEND_URL}/agent-themes`;
            console.log("[theme] saving theme to backend", { themeUrl, createdAgentId, userId, theme });
            const themeRes = await fetch(themeUrl, {
              method: "POST",
              headers: {
                ...createUserHeader(userId),
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                user_id: userId,
                elevenlabs_agent_id: createdAgentId,
                theme,
              }),
            });
            const themeText = await themeRes.text().catch(() => "");
            console.log("[theme] save response", { ok: themeRes.ok, status: themeRes.status, body: themeText });
          } catch { }
        }
      }
      setDbAgents((prev) => {
        const next = [data as DbAgent, ...prev.filter((a) => a.id !== data.id)];
        return next;
      });
      console.log("Agent saved successfully:", data);
      showPopupMessage(editingAgentId ? "Agent updated successfully." : "Agent saved successfully.");
      closeConfigModal();
      return true;
    } catch (error: any) {
      console.error("Save failed:", error);
      let errorMessage = "Failed to save agent. Please try again.";

      try {
        const errorData = JSON.parse(error.message);
        const detail = errorData.detail;

        if (detail) {
          if (typeof detail === 'string') {
            if (detail.includes("rag_documents_size_too_large")) {
              errorMessage = "Knowledge Base is too large for the selected model. Please remove some documents or shorten your prompt.";
            } else if (detail.includes("ElevenLabs error:")) {
              const innerMatch = detail.match(/ElevenLabs error: (\{.*\})/);
              if (innerMatch && innerMatch[1]) {
                const inner = JSON.parse(innerMatch[1]);
                if (inner.detail?.status === "rag_documents_size_too_large" || inner.detail?.message?.includes("too large")) {
                  errorMessage = "Knowledge Base exceeds character limits (~41k). Please reduce document size or prompt length.";
                } else {
                  errorMessage = inner.detail?.message || inner.message || inner.detail || detail;
                }
              } else {
                errorMessage = detail;
              }
            } else {
              errorMessage = detail;
            }
          } else if (detail.message) {
            errorMessage = detail.message;
          } else {
            errorMessage = JSON.stringify(detail);
          }
        }
      } catch (e) {
        if (error.message && error.message.length < 300) errorMessage = error.message;
      }

      showPopupMessage(errorMessage);
      return false;
    } finally {
      setIsCallingAgent(false);
    }
  };





  // Central theme applier: updates localStorage, DOM classes and state immediately
  const applyTheme = (t: 'light' | 'dark') => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('ns_theme', t);
      // add class on html and body for broad selector coverage
      document.documentElement.classList.remove('theme-light', 'theme-dark');
      document.documentElement.classList.add(t === 'dark' ? 'theme-dark' : 'theme-light');
      document.body.classList.remove('theme-light', 'theme-dark');
      document.body.classList.add(t === 'dark' ? 'theme-dark' : 'theme-light');
      setTheme(t);
      console.log('applyTheme -> applied', t);
    } catch {
      console.warn("applyTheme failed");
    }
  };

  const showPopupMessage = (message: string) => {
    setPopupMessage(message);
    setIsPopupOpen(true);
  };

  // Initialize theme on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const t = localStorage.getItem('ns_theme');
    if (t === 'dark' || t === 'light') applyTheme(t as 'light' | 'dark');
    else applyTheme('dark');
  }, []);
  useEffect(() => {
    if (isLLMModalOpen && showModelList && searchRef.current) {
      searchRef.current.focus();
    }
  }, [isLLMModalOpen, showModelList]);
  useEffect(() => {
    if (!userId || !BACKEND_URL) {
      setDbAgents([]);
      return;
    }
    refreshAgentData();
  }, [userId, BACKEND_URL, refreshAgentData]);

  const handleDeleteAgent = (agentId: string) => {
    setConfirmDeleteId(agentId);
  };

  const executeDeleteAgent = async (agentId: string) => {
    if (!userId || !BACKEND_URL) return;

    try {
      const response = await fetch(`${BACKEND_URL}/agents/${agentId}?user_id=${userId}`, {
        method: "DELETE",
        headers: createUserHeader(userId),
      });

      if (!response.ok) {
        throw new Error("Failed to delete agent");
      }

      setDbAgents((prev) => prev.filter((a) => a.id !== agentId));
      showPopupMessage("Agent deleted successfully.");
    } catch (error) {
      console.error("Delete failed:", error);
      showPopupMessage("Failed to delete agent.");
    } finally {
      setConfirmDeleteId(null);
    }
  };

  useEffect(() => {
    if (!BACKEND_URL || !userId) {
      setKnowledgeBases([]);
      return;
    }

    let mounted = true;
    setIsKnowledgeBasesLoading(true);

    fetch(`${BACKEND_URL}/knowledge-bases?user_id=${encodeURIComponent(userId)}`, {
      headers: createUserHeader(userId),
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("Failed to load knowledge bases");
        }
        return response.json();
      })
      .then((data) => {
        if (!mounted) return;
        const list = Array.isArray(data) ? (data as KnowledgeBaseOption[]) : [];
        setKnowledgeBases(list);
        setSelectedKnowledgeBaseIds((prev) => {
          const validSelected = prev.filter((kbId) => list.some((kb) => kb.elevenlabs_kb_id === kbId));
          if (validSelected.length > 0) {
            return validSelected;
          }
          return list[0]?.elevenlabs_kb_id ? [list[0].elevenlabs_kb_id] : [];
        });
      })
      .catch(() => {
        if (!mounted) return;
        setKnowledgeBases([]);
      })
      .finally(() => {
        if (!mounted) return;
        setIsKnowledgeBasesLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [BACKEND_URL, userId]);

  useEffect(() => {
    if (!BACKEND_URL) return;
    let mounted = true;
    setIsModelsLoading(true);
    fetch(`${BACKEND_URL}/voices/models`, {
      headers: { "ngrok-skip-browser-warning": "true" }
    })
      .then((response) => {
        if (!response.ok) throw new Error("Failed to load models");
        return response.json();
      })
      .then((data) => {
        if (!mounted) return;
        const list = Array.isArray(data?.models) ? data.models : [];
        setModels(list);
        if (list.length > 0 && !selectedLLM) {
          const geminiDefault = list.find((m: ModelOption) =>
            m.name.toLowerCase().includes("gemini") &&
            m.name.toLowerCase().includes("flash") &&
            m.name.toLowerCase().includes("lite")
          ) || list[0];
          setSelectedLLM(geminiDefault.name);
          setSelectedLLMId(geminiDefault.id);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setModels([]);
      })
      .finally(() => {
        if (!mounted) return;
        setIsModelsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [BACKEND_URL]);

  useEffect(() => {
    if (!BACKEND_URL) return;
    let mounted = true;
    setIsLanguagesLoading(true);
    fetch(`${BACKEND_URL}/voices/languages`, {
      headers: { "ngrok-skip-browser-warning": "true" }
    })
      .then((response) => {
        if (!response.ok) throw new Error("Failed to load languages");
        return response.json();
      })
      .then((data) => {
        if (!mounted) return;
        const list = Array.isArray(data?.languages) ? data.languages : [];
        setLanguages(list);
        if (list.length > 0) {
          const hasEnglish = list.find((l: LanguageOption) => l.language === "en");
          if (hasEnglish) {
            setLanguage("en");
          } else if (!language) {
            setLanguage(list[0].language);
          }
        }
      })
      .catch(() => {
        if (!mounted) return;
        setLanguages([]);
      })
      .finally(() => {
        if (!mounted) return;
        setIsLanguagesLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [BACKEND_URL]);

  const modelGroups = models.length > 0
    ? Object.entries(models.reduce<Record<string, ModelOption[]>>((acc, model) => {
      const group = model.type || "LLMs";
      if (!acc[group]) acc[group] = [];
      acc[group].push(model);
      return acc;
    }, {})).map(([group, models]) => ({ group, models }))
    : [];
  const selectedVoice = voices.find((v) => v.voice_id === selectedVoiceId) || null;
  const canCreateAgent = getMissingRequiredFields().length === 0;

  const [view, setView] = useState<'dashboard' | 'config' | 'knowledge' | 'history' | 'logs'>('dashboard');

  // Consolidated effect for handling mobile back button / view history
  useEffect(() => {
    // Push initial state
    if (typeof window !== 'undefined' && window.history.state === null) {
      window.history.replaceState({ view: 'dashboard' }, '', '');
    }

    const handlePopState = (event: PopStateEvent) => {
      // Priority 1: Close any open app-level modals
      if (isConfigModalOpen) {
        setIsConfigModalOpen(false);
        setEditingAgentId(null);
        return;
      }
      if (isVoiceModalOpen) {
        setIsVoiceModalOpen(false);
        stopPreview();
        return;
      }
      if (isLLMModalOpen) {
        setIsLLMModalOpen(false);
        return;
      }

      // Priority 2: Navigate between sections (Dashboard, History, etc.)
      if (event.state && event.state.view) {
        setView(event.state.view);
      } else if (event.state && event.state.modal) {
        // Ignore modal pops here, handled by the component
      } else {
        setView('dashboard');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isConfigModalOpen, isVoiceModalOpen, isLLMModalOpen, stopPreview]);




  const navigateToView = (newView: typeof view) => {
    if (newView === view) return;
    window.history.pushState({ view: newView }, '', '');
    setView(newView);
    setIsMobileMenuOpen(false);
  };

  // Push history state when opening modals so back button works to close them
  useEffect(() => {
    if (isConfigModalOpen || isVoiceModalOpen || isLLMModalOpen) {
      window.history.pushState({ modal: 'config', view }, '', '');
    }
  }, [isConfigModalOpen, isVoiceModalOpen, isLLMModalOpen, view]);


  const [dashboardRefreshTrigger, setDashboardRefreshTrigger] = useState(0);
  const [showLogin, setShowLogin] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlUserHeader = getUserIdFromUrl(new URL(window.location.href)) || null;
    const urlUserId = urlUserHeader?.["user-id"] || searchParams.get("user_id") || "";
    const storedUserId = sessionStorage.getItem("nanosoft_user_id") || localStorage.getItem("ns_user_id") || "";
    const effectiveUserId = urlUserId || storedUserId || "";
    setShowLogin(!effectiveUserId);
  }, [searchParams]);


  const handleLogin = (userData: { userName: string; userId: string }) => {
    const u = (userData.userId || "").trim();
    try {
      localStorage.setItem("ns_user_name", userData.userName);
      localStorage.setItem("ns_user_id", u);
      sessionStorage.setItem("nanosoft_user_id", u);
      setShowLogin(false);

      // Redirect to Dashboard and include user identity so Dashboard can load agents
      router.replace(`/?user_id=${encodeURIComponent(u)}`);
    } catch {
      console.warn("handleLogin failed");
    }
  };

  useEffect(() => {
    if (showLogin) return;
    if (!BACKEND_URL) return;
    let mounted = true;

    fetch(`${BACKEND_URL}/voices`, {
      headers: {
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "true",
      },
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("Failed to load voices");
        }
        return response.json();
      })
      .then((data) => {
        if (!mounted) return;
        const list = Array.isArray(data?.voices) ? data.voices : [];
        setVoices(list);
        if (list.length > 0) {
          setSelectedVoiceId((prev) => prev || list[0].voice_id);
        }
        console.log(`Voices loaded: ${list.length}`);
      })
      .catch(() => {
        if (!mounted) return;
        setVoices([]);
        console.warn("Failed to fetch voices from backend");
      })
      .finally(() => {
        if (!mounted) return;
        setIsVoicesLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [BACKEND_URL]);

  return (
    <>
      {showLogin && <Login onLogin={handleLogin} />}
      {confirmDeleteId && (
        <ConfirmationModal
          title="Delete Agent"
          message="Are you sure you want to delete this agent and all its history? This action cannot be undone."
          onConfirm={() => executeDeleteAgent(confirmDeleteId)}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}
      <main className={`NanoSoft-root user-responsive ${isMobileMenuOpen ? 'mobile-menu-open' : ''} ${isLLMModalOpen ? 'modal-open' : ''} ${theme === 'dark' ? 'theme-dark' : 'theme-light'}`}>
        {/* Mobile Header with Hamburger */}
        <div className="mobile-top-bar" style={{ display: 'none' }}>
          <div className="logo">◈</div>
          <button
            className="hamburger-btn"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label="Toggle menu"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {isMobileMenuOpen ? (
                <path d="M18 6L6 18M6 6l12 12" />
              ) : (
                <path d="M4 12h16M4 6h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>

        {/* Overlay for mobile menu */}
        {isMobileMenuOpen && (
          <div
            className="mobile-overlay"
            onClick={() => setIsMobileMenuOpen(false)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', zIndex: 140, backdropFilter: 'blur(4px)' }}
          />
        )}

        <aside className={`NanoSoft-sidebar ${isMobileMenuOpen ? 'open' : ''}`} style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
          <div className="sidebar-top" style={{ position: 'relative' }}>
            <div style={{ position: 'absolute', top: 8, right: 8 }}>
              <button
                onClick={() => { console.log('theme toggle clicked - current:', theme); applyTheme(theme === 'dark' ? 'light' : 'dark'); }}
                aria-label="Toggle theme"
                title="Toggle theme"
                className="theme-toggle"
              >
                {theme === 'dark' ? (
                  // Moon icon
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ color: 'currentColor' }}>
                    <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" fill="currentColor" />
                  </svg>
                ) : (
                  // Sun icon
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ color: 'currentColor' }}>
                    <path d="M12 4v2M12 18v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41M12 8a4 4 0 100 8 4 4 0 000-8z" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            </div>
            <div className="logo hide-on-mobile">◈</div>
            <div className="logo-mobile" style={{ display: 'none' }}>◈</div>
            <div className="brand hide-on-mobile">NanoSoft VoiceAgent</div>
            <div className="subtitle hide-on-mobile">Automate customer conversations with AI</div>
          </div>

          <nav className="sidebar-nav">
            <button className={`nav-item ${view === 'dashboard' ? 'active' : ''}`} onClick={() => { navigateToView('dashboard'); setDashboardRefreshTrigger(prev => prev + 1); refreshAgentData(); setIsMobileMenuOpen(false); }}>Dashboard</button>
            <button
              className={`nav-item ${view === 'config' ? 'active' : ''}`}
              onClick={() => {
                navigateToView('config');
                refreshAgentData();
                setIsMobileMenuOpen(false);
              }}
            >
              Agent
            </button>
            <button className={`nav-item ${view === 'knowledge' ? 'active' : ''}`} onClick={() => { navigateToView('knowledge'); setIsMobileMenuOpen(false); }}>Knowledge Base</button>
            <button className={`nav-item ${view === 'history' ? 'active' : ''}`} onClick={() => { navigateToView('history'); setIsMobileMenuOpen(false); }}>History</button>
            <button className={`nav-item ${view === 'logs' ? 'active' : ''}`} onClick={() => { navigateToView('logs'); setIsMobileMenuOpen(false); }}>Logs</button>

          </nav>

          {/* Profile container placed at the bottom of the sidebar (labels removed) */}
          <div style={{ marginTop: 'auto', position: 'relative' }}>
            <div
              className="sidebar-profile"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '12px 14px',
                borderTop: '1px solid var(--border)',
                position: 'sticky',
                bottom: 12,
                background: 'transparent',
              }}
            >
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  background: 'var(--surface-2)',
                  color: 'var(--fg)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                N
              </div>

              <button
                aria-label="Open profile"
                title="Open profile"
                className="settings"
                onClick={() => setProfileMenuOpen((s) => !s)}
                style={{
                  marginLeft: 'auto',
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  color: 'var(--muted-2)',
                  padding: 6,
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="18" height="14" viewBox="0 0 18 14" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ color: 'currentColor' }}>
                  <rect x="0" y="1" width="18" height="2" rx="1" fill="currentColor" />
                  <rect x="0" y="6" width="18" height="2" rx="1" fill="currentColor" />
                  <rect x="0" y="11" width="18" height="2" rx="1" fill="currentColor" />
                </svg>
              </button>
            </div>

            {profileMenuOpen && (
              <>
                <div onClick={() => setProfileMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 90 }} />
                <div style={{ position: 'absolute', right: 12, bottom: 62, zIndex: 100 }}>
                  <div
                    className="panel hide-scrollbar"
                    style={{
                      minWidth: 200,
                      padding: 8,
                      borderRadius: 14,
                      boxShadow: 'var(--shadow)',
                      overflow: 'hidden',
                      fontFamily: 'system-ui, -apple-system, sans-serif',
                    }}
                  >
                    <button onClick={() => { setProfileMenuOpen(false); }} style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}>profile</button>
                    <button onClick={() => { setProfileMenuOpen(false); }} style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}>settings</button>
                    <button onClick={() => { setProfileMenuOpen(false); }} style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}>Manage Account</button>
                    <button onClick={() => { setProfileMenuOpen(false); }} style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}>Upgrade Plan</button>
                    <button onClick={() => {
                      try {
                        sessionStorage.removeItem('nanosoft_user_id');
                        localStorage.removeItem('ns_user_id');
                        localStorage.removeItem('ns_user_name');
                      } catch { }
                      setProfileMenuOpen(false);
                      router.push('/login');
                    }}
                      style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}
                    >Logout</button>
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>

        <section className="NanoSoft-main">
          <header className="main-header" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="agent-name"><h1>{view === 'dashboard' ? 'Overview' : view === 'config' ? 'Agent' : view.charAt(0).toUpperCase() + view.slice(1)}</h1></div>
            <div className="header-right" style={{ position: 'relative' }}>
              {view === 'config' && (
                <button
                  className="call-Agent"
                  onClick={() => {
                    refreshAgentData();
                    setIsConfigModalOpen(true);
                  }}
                  style={{
                    width: 'auto',
                    minWidth: 110,
                    height: 38,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 1,
                    verticalAlign: 'middle',
                  }}
                >
                  Create Agent
                </button>
              )}
            </div>
          </header>

          {view === 'config' ? (
            <DashboardView
              showOnlyTable
              agents={dbAgents}
              isLoading={isDbAgentsLoading}
              deployedBaseUrl={DEPLOYED_URL}
              userId={userId}
              backendUrl={BACKEND_URL || ""}
              onDeleteAgent={handleDeleteAgent}
              onEditAgent={onEditAgentTriggered}
              onAddAgent={() => {
                setEditingAgentId(null);
                setAgentName("");
                setIsConfigModalOpen(true);
              }}
              refreshTrigger={dashboardRefreshTrigger}
            />
          ) : view === 'knowledge' ? (
            <KnowledgeBase userId={userId} backendUrl={BACKEND_URL || ""} />
          ) : view === 'history' ? (
            <div className="w-full">
              <AgentHistory />
            </div>
          ) : view === 'logs' ? (
            <Logs userId={userId} backendUrl={BACKEND_URL || ""} agents={dbAgents} />
          ) : (
            <DashboardView
              agents={dbAgents}
              isLoading={isDbAgentsLoading}
              deployedBaseUrl={DEPLOYED_URL}
              userId={userId}
              backendUrl={BACKEND_URL || ""}
              onDeleteAgent={handleDeleteAgent}
              onAddAgent={() => setIsConfigModalOpen(true)}
              onEditAgent={onEditAgentTriggered}
              refreshTrigger={dashboardRefreshTrigger}
            />
          )}
        </section>
      </main>

      {/* LLM Configuration Modal (rendered outside of main so blur doesn't affect it) */}
      {isLLMModalOpen && (
        <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)', zIndex: 200 }}>
          <div className="panel" style={{ width: 720, borderRadius: 10, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <h3 style={{ margin: 0 }}>LLM</h3>
              </div>
              <button onClick={() => setIsLLMModalOpen(false)} style={{ border: 'none', background: 'transparent', fontSize: 20, fontWeight: 800, cursor: 'pointer', opacity: 0.8, color: 'var(--fg)' }}>✕</button>
            </div>

            {/* Backup mode tabs (only Default shown) */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              {(['Models'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => { setBackupMode(m); setShowModelList(false); setModelSearch(''); }}
                  style={{ padding: '8px 12px', borderRadius: 8, border: backupMode === m ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(255,255,255,0.06)', background: backupMode === m ? 'rgba(255,255,255,0.02)' : 'transparent' }}
                >
                  {m}
                </button>
              ))}
            </div>

            {showModelList ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <input ref={searchRef} aria-label="Search LLM" value={modelSearch} onChange={(e) => setModelSearch(e.target.value)} placeholder="Search LLM" style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid var(--border)' }} />
                <div className="hide-scrollbar" style={{ overflowY: 'auto', maxHeight: 340 }}>
                  {modelGroups.map(g => {
                    const filtered = g.models.filter(m => m.name.toLowerCase().includes(modelSearch.toLowerCase()) || ((m.description || m.desc) || '').toLowerCase().includes(modelSearch.toLowerCase()));
                    if (!filtered.length) return null;
                    return (
                      <div key={g.group} style={{ marginBottom: 12 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>{g.group}</div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          {filtered.map(m => (
                            <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 8, border: '1px solid var(--border)' }}>
                              <div>
                                <div style={{ fontWeight: 600 }}>{m.name}</div>
                                <div style={{ fontSize: 12, color: 'var(--muted-2)' }}>{m.description || 'No description available'}</div>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--muted-2)' }}>
                                  <div>{m.latency}</div>
                                  <div>{m.price}</div>
                                </div>
                                <button className="contact-sales" onClick={() => { setSelectedLLM(m.name); setSelectedLLMId(m.id); handleSelectLLM(m.name); setShowModelList(false); }}>Choose</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {customModels.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Custom</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {customModels.filter(m => m.name.toLowerCase().includes(modelSearch.toLowerCase())).map(m => (
                          <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 8, border: '1px solid var(--border)' }}>
                            <div>
                              <div style={{ fontWeight: 600 }}>{m.name}</div>
                              <div style={{ fontSize: 12, color: 'var(--muted-2)' }}>{m.desc || 'Custom model'}</div>
                            </div>
                            <button className="contact-sales" onClick={() => { setSelectedLLM(m.name); setSelectedLLMId(m.id); handleSelectLLM(m.name); setShowModelList(false); }}>Choose</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input value={newModelName} onChange={(e) => setNewModelName(e.target.value)} placeholder="Add custom model name" style={{ flex: 1, padding: 8, borderRadius: 8, border: '1px solid var(--border)' }} />
                  <button className="contact-sales" onClick={() => {
                    const name = newModelName.trim(); if (!name) return; const id = `custom-${Date.now()}`;
                    setCustomModels(prev => [{ id, name, desc: 'User added', latency: '-', price: '-' }, ...prev]); setNewModelName('');
                  }}>Add</button>
                </div>
              </div>
            ) : (
              <div style={{ borderTop: '1px solid #eef2f5', paddingTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{selectedLLM} <span style={{ fontSize: 12, color: 'var(--muted-2)', marginLeft: 8 }}>Primary</span></div>
                    <div style={{ fontSize: 12, color: 'var(--muted-2)' }}>Configure how backup LLMs are used when the primary LLM fails.</div>
                  </div>
                  <div>
                    <button className="contact-sales" onClick={() => { setShowModelList(true); setModelSearch(''); }}>Change</button>
                  </div>
                </div>

                <div style={{ marginTop: 12 }}>
                  <label style={{ display: 'block', marginBottom: 6, color: 'var(--muted-2)' }}>Temperature</label>
                  <input type="range" min={0} max={1} step={0.01} value={temperature} onChange={(e) => setTemperature(parseFloat(e.target.value))} style={{ width: '100%' }} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--muted-2)' }}><span>More deterministic</span><span>More expressive</span></div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
                  <label style={{ fontSize: 13 }}>Thinking Budget</label>
                  <input type="checkbox" checked={thinkingBudget} onChange={(e) => setThinkingBudget(e.target.checked)} />
                  <div style={{ fontSize: 12, color: 'var(--muted-2)' }}>Control internal reasoning tokens</div>
                </div>

                <div style={{ marginTop: 12 }}>
                  <label style={{ display: 'block', fontSize: 13, color: 'var(--muted-2)' }}>Limit token usage</label>
                  <input type="number" value={tokenLimit} onChange={(e) => setTokenLimit(Number(e.target.value))} style={{ width: 120, padding: 8, borderRadius: 6, border: '1px solid var(--border)' }} />
                  <div style={{ fontSize: 12, color: 'var(--muted-2)', marginTop: 6 }}>The maximum number of tokens the LLM can predict. -1 means no limit.</div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
                  <button className="settings" onClick={() => setIsLLMModalOpen(false)}>Cancel</button>
                  <button className="contact-sales" onClick={() => { setIsLLMModalOpen(false); console.log('LLM settings saved'); }}>Save</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Voice Configuration Modal */}
      {isVoiceModalOpen && (
        <div
          onClick={() => setIsVoiceModalOpen(false)}
          style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)', zIndex: 200, backdropFilter: 'blur(4px)' }}
        >
          <div className="panel" onClick={(e) => e.stopPropagation()} style={{ width: 540, maxHeight: '88vh', display: 'flex', flexDirection: 'column', borderRadius: 14, padding: 0, overflow: 'hidden' }}>

            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: 16 }}>Select Voice</h4>
                  {playingPreviewId && (() => { const pv = voices.find(v => v.voice_id === playingPreviewId); return pv ? <div style={{ fontSize: 11, color: 'var(--muted-2)', marginTop: 2 }}>▶ Previewing: {pv.name}</div> : null; })()}
                </div>
              </div>
              <button onClick={() => { setIsVoiceModalOpen(false); stopPreview(); }} style={{ border: 'none', background: 'transparent', fontSize: 20, fontWeight: 800, cursor: 'pointer', color: 'var(--fg)', lineHeight: 1 }}>✕</button>
            </div>

            {/* Search & Filters */}
            <div style={{ padding: '4px 20px 16px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
              <div style={{ position: 'relative', marginBottom: 12 }}>
                <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted-2)' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
                </span>
                <input
                  type="text"
                  placeholder="Start typing to search..."
                  value={voiceSearch}
                  onChange={(e) => setVoiceSearch(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px 8px 32px', borderRadius: 999, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', fontSize: 13 }}
                />
              </div>

              <div style={{ display: 'flex', gap: 8, paddingBottom: 4, flexWrap: 'wrap' }} className="hide-scrollbar">
                {/* Custom Category Filter */}
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => {
                      setIsCategoryDropdownOpen(!isCategoryDropdownOpen);
                      setIsLanguageDropdownOpen(false);
                      setIsAccentDropdownOpen(false);
                      setIsGenderDropdownOpen(false);
                      setIsAgeDropdownOpen(false);
                    }}
                    style={{
                      padding: '4px 12px',
                      borderRadius: 999,
                      border: voiceCategoryFilter !== 'All' ? '1.5px solid var(--fg)' : '1px solid var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--fg)',
                      fontSize: 11,
                      cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: 6,
                      whiteSpace: 'nowrap',
                      fontWeight: voiceCategoryFilter !== 'All' ? 700 : 400
                    }}
                  >
                    {voiceCategoryFilter === 'All' ? '+ Category' : "Category | " + (['Conversational', 'Narration', 'Characters', 'Social Media', 'Educational', 'Advertisement', 'Entertainment'][['conversational', 'narrative_story', 'characters_animation', 'social_media', 'informative_educational', 'advertisement', 'entertainment_tv'].indexOf(voiceCategoryFilter)] || voiceCategoryFilter)}
                    <span style={{ fontSize: 8 }}>{isCategoryDropdownOpen ? '▲' : '▼'}</span>
                  </button>

                  {isCategoryDropdownOpen && (
                    <div style={{ position: 'absolute', top: 'calc(100% + 4px)', bottom: 'auto', left: 0, zIndex: 110, background: 'color-mix(in srgb, var(--bg) 90%, transparent)', border: '1px solid var(--border)', borderRadius: 12, minWidth: 160, boxShadow: '0 10px 40px rgba(0,0,0,0.2)', padding: 4, backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', maxHeight: 250, overflowY: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none' }} className="hide-scrollbar">
                      <div onClick={() => { setVoiceCategoryFilter('All'); setIsCategoryDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceCategoryFilter === 'All' ? 'var(--surface-2)' : 'transparent' }}>All Categories</div>
                      {[
                        { id: 'conversational', name: 'Conversational' },
                        { id: 'narrative_story', name: 'Narration' },
                        { id: 'characters_animation', name: 'Characters' },
                        { id: 'social_media', name: 'Social Media' },
                        { id: 'informative_educational', name: 'Educational' },
                        { id: 'advertisement', name: 'Advertisement' },
                        { id: 'entertainment_tv', name: 'Entertainment' },
                      ].map(cat => (
                        <div key={cat.id} onClick={() => { setVoiceCategoryFilter(cat.id); setIsCategoryDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceCategoryFilter === cat.id ? 'var(--surface-2)' : 'transparent' }}>{cat.name}</div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Custom Language Filter */}
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => {
                      setIsLanguageDropdownOpen(!isLanguageDropdownOpen);
                      setIsCategoryDropdownOpen(false);
                      setIsAccentDropdownOpen(false);
                      setIsGenderDropdownOpen(false);
                      setIsAgeDropdownOpen(false);
                    }}
                    style={{
                      padding: '4px 12px',
                      borderRadius: 999,
                      border: voiceLanguageFilter !== 'All' ? '1.5px solid var(--fg)' : '1px solid var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--fg)',
                      fontSize: 11,
                      cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: 6,
                      whiteSpace: 'nowrap',
                      fontWeight: voiceLanguageFilter !== 'All' ? 700 : 400
                    }}
                  >
                    {voiceLanguageFilter === 'All' ? '+ Language' : "Language | " + (languages.find(l => l.language === voiceLanguageFilter)?.name || voiceLanguageFilter)}
                    <span style={{ fontSize: 8 }}>{isLanguageDropdownOpen ? '▲' : '▼'}</span>
                  </button>

                  {isLanguageDropdownOpen && (
                    <div style={{ position: 'absolute', top: 'calc(100% + 4px)', bottom: 'auto', left: 0, zIndex: 110, background: 'color-mix(in srgb, var(--bg) 90%, transparent)', border: '1px solid var(--border)', borderRadius: 12, minWidth: 180, maxHeight: 300, overflowY: 'auto', boxShadow: '0 10px 40px rgba(0,0,0,0.2)', padding: 4, backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', scrollbarWidth: 'none', msOverflowStyle: 'none' }} className="hide-scrollbar">
                      <div onClick={() => { setVoiceLanguageFilter('All'); setIsLanguageDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceLanguageFilter === 'All' ? 'var(--surface-2)' : 'transparent' }}>All Languages</div>
                      {languages.map(lang => (
                        <div key={lang.language} onClick={() => { setVoiceLanguageFilter(lang.language); setIsLanguageDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceLanguageFilter === lang.language ? 'var(--surface-2)' : 'transparent' }}>{lang.name}</div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Custom Accent Filter */}
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => {
                      setIsAccentDropdownOpen(!isAccentDropdownOpen);
                      setIsCategoryDropdownOpen(false);
                      setIsLanguageDropdownOpen(false);
                      setIsGenderDropdownOpen(false);
                      setIsAgeDropdownOpen(false);
                    }}
                    style={{
                      padding: '4px 12px',
                      borderRadius: 999,
                      border: voiceAccentFilter !== 'All' ? '1.5px solid var(--fg)' : '1px solid var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--fg)',
                      fontSize: 11,
                      cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: 6,
                      whiteSpace: 'nowrap',
                      fontWeight: voiceAccentFilter !== 'All' ? 700 : 400
                    }}
                  >
                    {voiceAccentFilter === 'All' ? '+ Accent' : "Accent | " + voiceAccentFilter}
                    <span style={{ fontSize: 8 }}>{isAccentDropdownOpen ? '▲' : '▼'}</span>
                  </button>

                  {isAccentDropdownOpen && (
                    <div style={{ position: 'absolute', top: 'calc(100% + 4px)', bottom: 'auto', left: 0, zIndex: 110, background: 'color-mix(in srgb, var(--bg) 90%, transparent)', border: '1px solid var(--border)', borderRadius: 12, minWidth: 160, maxHeight: 250, overflowY: 'auto', boxShadow: '0 10px 40px rgba(0,0,0,0.2)', padding: 4, backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', scrollbarWidth: 'none', msOverflowStyle: 'none' }} className="hide-scrollbar">
                      <div onClick={() => { setVoiceAccentFilter('All'); setIsAccentDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceAccentFilter === 'All' ? 'var(--surface-2)' : 'transparent' }}>All Accents</div>
                      {Array.from(new Set(voices.map(v => v.labels?.accent).filter((a): a is string => !!a))).map(accent => (
                        <div key={accent} onClick={() => { setVoiceAccentFilter(accent); setIsAccentDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceAccentFilter === accent ? 'var(--surface-2)' : 'transparent' }}>{accent}</div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Custom Gender Filter */}
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => {
                      setIsGenderDropdownOpen(!isGenderDropdownOpen);
                      setIsCategoryDropdownOpen(false);
                      setIsLanguageDropdownOpen(false);
                      setIsAccentDropdownOpen(false);
                      setIsAgeDropdownOpen(false);
                    }}
                    style={{
                      padding: '4px 12px',
                      borderRadius: 999,
                      border: voiceGenderFilter !== 'All' ? '1.5px solid var(--fg)' : '1px solid var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--fg)',
                      fontSize: 11,
                      cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: 6,
                      whiteSpace: 'nowrap',
                      fontWeight: voiceGenderFilter !== 'All' ? 700 : 400
                    }}
                  >
                    {voiceGenderFilter === 'All' ? '+ Gender' : "Gender | " + voiceGenderFilter}
                    <span style={{ fontSize: 8 }}>{isGenderDropdownOpen ? '▲' : '▼'}</span>
                  </button>

                  {isGenderDropdownOpen && (
                    <div style={{ position: 'absolute', top: 'calc(100% + 4px)', bottom: 'auto', left: 0, zIndex: 110, background: 'color-mix(in srgb, var(--bg) 90%, transparent)', border: '1px solid var(--border)', borderRadius: 12, minWidth: 140, boxShadow: '0 10px 40px rgba(0,0,0,0.2)', padding: 4, backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', maxHeight: 250, overflowY: 'auto' }} className="hide-scrollbar">
                      <div onClick={() => { setVoiceGenderFilter('All'); setIsGenderDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceGenderFilter === 'All' ? 'var(--surface-2)' : 'transparent' }}>All Genders</div>
                      {Array.from(new Set(voices.map(v => v.labels?.gender || v.labels?.Gender).filter((g): g is string => !!g))).map(gender => (
                        <div key={gender} onClick={() => { setVoiceGenderFilter(gender); setIsGenderDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceGenderFilter === gender ? 'var(--surface-2)' : 'transparent' }}>{gender}</div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Custom Age Filter */}
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => {
                      setIsAgeDropdownOpen(!isAgeDropdownOpen);
                      setIsCategoryDropdownOpen(false);
                      setIsLanguageDropdownOpen(false);
                      setIsAccentDropdownOpen(false);
                      setIsGenderDropdownOpen(false);
                    }}
                    style={{
                      padding: '4px 12px',
                      borderRadius: 999,
                      border: voiceAgeFilter !== 'All' ? '1.5px solid var(--fg)' : '1px solid var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--fg)',
                      fontSize: 11,
                      cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: 6,
                      whiteSpace: 'nowrap',
                      fontWeight: voiceAgeFilter !== 'All' ? 700 : 400
                    }}
                  >
                    {voiceAgeFilter === 'All' ? '+ Age' : "Age | " + voiceAgeFilter}
                    <span style={{ fontSize: 8 }}>{isAgeDropdownOpen ? '▲' : '▼'}</span>
                  </button>

                  {isAgeDropdownOpen && (
                    <div style={{ position: 'absolute', top: 'calc(100% + 4px)', bottom: 'auto', left: 0, zIndex: 110, background: 'color-mix(in srgb, var(--bg) 90%, transparent)', border: '1px solid var(--border)', borderRadius: 12, minWidth: 140, boxShadow: '0 10px 40px rgba(0,0,0,0.2)', padding: 4, backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)', maxHeight: 250, overflowY: 'auto' }} className="hide-scrollbar">
                      <div onClick={() => { setVoiceAgeFilter('All'); setIsAgeDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceAgeFilter === 'All' ? 'var(--surface-2)' : 'transparent' }}>All Ages</div>
                      {Array.from(new Set(voices.map(v => v.labels?.age || v.labels?.Age).filter((a): a is string => !!a))).map(age => (
                        <div key={age} onClick={() => { setVoiceAgeFilter(age); setIsAgeDropdownOpen(false); }} style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 12, background: voiceAgeFilter === age ? 'var(--surface-2)' : 'transparent' }}>{age}</div>
                      ))}
                    </div>
                  )}
                </div>
              </div>


            </div>

            {/* Voice list */}
            <div className="hide-scrollbar" style={{ overflowY: 'auto', flex: 1, padding: '10px 12px', scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
              {(() => {
                const filtered = voices.filter(v => {
                  const matchesSearch = !voiceSearch || v.name.toLowerCase().includes(voiceSearch.toLowerCase());
                  const matchesCategory = voiceCategoryFilter === 'All' || v.labels?.use_case === voiceCategoryFilter || v.category === voiceCategoryFilter;
                  const matchesLanguage = voiceLanguageFilter === 'All' || v.language === voiceLanguageFilter || v.labels?.language === voiceLanguageFilter;
                  const matchesAccent = voiceAccentFilter === 'All' || v.labels?.accent === voiceAccentFilter;
                  const matchesGender = voiceGenderFilter === 'All' || (v.labels?.gender || v.labels?.Gender) === voiceGenderFilter;
                  const matchesAge = voiceAgeFilter === 'All' || (v.labels?.age || v.labels?.Age) === voiceAgeFilter;
                  return matchesSearch && matchesCategory && matchesLanguage && matchesAccent && matchesGender && matchesAge;
                });

                if (isVoicesLoading) return <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted-2)', fontSize: 13 }}>Loading voices...</div>;
                if (filtered.length === 0) return <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted-2)', fontSize: 13 }}>No voices match your filters</div>;

                return filtered.map((v) => {
                  const isSelected = v.voice_id === selectedVoiceId;
                  const isPlaying = v.voice_id === playingPreviewId;
                  const hasPreview = !!v.preview_url;
                  return (
                    <div
                      key={v.voice_id}
                      onClick={() => setSelectedVoiceId(v.voice_id)}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '10px 12px', borderRadius: 10, marginBottom: 4, cursor: 'pointer',
                        border: isSelected ? '1px solid var(--fg)' : '1px solid transparent',
                        background: isSelected ? 'var(--surface-2)' : 'transparent',
                        transition: 'background 0.15s, border-color 0.15s',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        {/* Selection indicator */}
                        <div style={{
                          width: 16, height: 16, borderRadius: '50%', flexShrink: 0,
                          border: `2px solid ${isSelected ? 'var(--fg)' : 'var(--border)'}`,
                          background: isSelected ? 'var(--fg)' : 'transparent',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                          {isSelected && <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--bg)' }} />}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.name}</div>
                          <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                            {v.category && <span style={{ fontSize: 10, color: 'var(--muted-2)', background: 'var(--surface)', padding: '1px 6px', borderRadius: 4, textTransform: 'capitalize' }}>{v.category}</span>}
                            {v.labels?.accent && <span style={{ fontSize: 10, color: 'var(--muted-2)', background: 'var(--surface)', padding: '1px 6px', borderRadius: 4, textTransform: 'capitalize' }}>{v.labels.accent}</span>}
                            {v.labels?.language && <span style={{ fontSize: 10, color: 'var(--muted-2)', background: 'var(--surface)', padding: '2px 6px', borderRadius: 4, textTransform: 'uppercase', fontWeight: 700 }}>{v.labels.language}</span>}
                          </div>
                        </div>
                      </div>

                      {/* Preview play button */}
                      <button
                        onClick={(e) => { e.stopPropagation(); playPreview(v); }}
                        disabled={!hasPreview}
                        title={hasPreview ? (isPlaying ? 'Stop preview' : 'Play preview') : 'No preview available'}
                        style={{
                          flexShrink: 0, width: 30, height: 30, borderRadius: '50%',
                          border: isPlaying ? 'none' : '1px solid var(--border)',
                          background: isPlaying ? 'var(--fg)' : 'var(--surface)',
                          color: isPlaying ? 'var(--bg)' : 'var(--muted-2)',
                          cursor: hasPreview ? 'pointer' : 'not-allowed',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 10, opacity: hasPreview ? 1 : 0.3,
                          transition: 'background 0.15s, color 0.15s',
                        }}
                      >
                        {isPlaying ? (
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><rect width="10" height="10" rx="1" /></svg>
                        ) : (
                          <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><polygon points="2,1 9,5 2,9" /></svg>
                        )}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Settings + actions */}
            <div style={{ borderTop: '1px solid var(--border)', padding: '14px 20px', flexShrink: 0 }}>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--muted-2)', marginBottom: 4 }}>TTS model family</label>
              <select value={voiceTTSFamily} onChange={(e) => setVoiceTTSFamily(e.target.value)} style={{ width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--fg)', marginBottom: 12 }}>
                <option>Flash</option>
                <option>Standard</option>
                <option>Neural</option>
              </select>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--muted-2)', marginBottom: 4 }}>Stability <span style={{ float: 'right' }}>{stability.toFixed(2)}</span></label>
                  <input type="range" min={0} max={1} step={0.01} value={stability} onChange={(e) => setStability(parseFloat(e.target.value))} style={{ width: '100%' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--muted-2)', marginBottom: 4 }}>Speed <span style={{ float: 'right' }}>{speed.toFixed(2)}</span></label>
                  <input type="range" min={0} max={1} step={0.01} value={speed} onChange={(e) => setSpeed(parseFloat(e.target.value))} style={{ width: '100%' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--muted-2)', marginBottom: 4 }}>Similarity <span style={{ float: 'right' }}>{similarity.toFixed(2)}</span></label>
                  <input type="range" min={0} max={1} step={0.01} value={similarity} onChange={(e) => setSimilarity(parseFloat(e.target.value))} style={{ width: '100%' }} />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="settings" onClick={() => { setIsVoiceModalOpen(false); stopPreview(); }}>Cancel</button>
                <button className="contact-sales" onClick={() => { setIsVoiceModalOpen(false); stopPreview(); console.log('Voice settings saved', { selectedVoiceId, selectedVoiceName: selectedVoice?.name, voiceTTSFamily, stability, speed, similarity }); }}>Save</button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Agent Configuration Modal */}
      {isConfigModalOpen && (
        <div
          className="hide-scrollbar"
          style={{
            position: "fixed",
            inset: 0,
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            background: "var(--bg)",
            zIndex: 150,
            overflowY: "auto",
            padding: "20px 0",
          }}
        >
          <div
            className="agent-config-wrapper"
            style={{
              width: "1850px",
              height: "fit-content",
              display: "flex",
              flexDirection: "column",
              gap: 8,
              transform: "scale(0.85)",
              transformOrigin: "top center",
              margin: "0 auto",
              marginBottom: "-160px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
              <h2 style={{ margin: 0, fontSize: 32, fontWeight: 750, letterSpacing: "-0.03em" }}>Agent Configuration</h2>
            </div>

            <div
              className="panel agent-config-container"
              style={{
                padding: "8px 12px",
                display: "grid",
                gridTemplateColumns: "340px 1fr 440px",
                gap: 8,
                ...(getFieldGlowStyle(["user_id"]) || {}),
              }}
            >
              {/* Left column */}
              <div style={{ display: "flex", flexDirection: "column", gap: 12, minHeight: 0 }}>
                <div className="panel" style={{ padding: 14, flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 14 }}>
                  <h3 style={{ fontSize: 18, marginBottom: 8 }}>Model & Behaviour</h3>
                  <div className="form-row" style={{ ...getFieldGlowStyle(["name"]), marginBottom: 8 }}>
                    <label style={{ fontSize: 15 }}>Agent Name</label>
                    <input type="text" value={agentName} onChange={(e) => setAgentName(e.target.value)} style={{ padding: "10px 14px", fontSize: 16 }} placeholder="Enter agent name" />
                  </div>

                  <div className="form-row" style={{ marginBottom: 8 }}>
                    <label style={{ display: "block", marginBottom: 4, fontWeight: 500, color: "var(--muted-2)", fontSize: 15 }}>Language</label>
                    <div style={{ position: "relative" }}>
                      <button
                        type="button"
                        onClick={() => { setIsLanguageMenuOpen(!isLanguageMenuOpen); setIsGreetingModeMenuOpen(false); }}
                        style={{
                          width: "100%",
                          padding: "10px 14px",
                          borderRadius: 8,
                          border: "1px solid var(--border)",
                          background: "var(--surface)",
                          color: "var(--fg)",
                          textAlign: "left",
                          cursor: "pointer",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 16,
                        }}
                      >
                        {languages.find(l => l.language === language)?.name || (isLanguagesLoading ? "Loading..." : language || "Select Language")}
                        <span style={{ fontSize: 9, opacity: 0.5 }}>{isLanguageMenuOpen ? "▲" : "▼"}</span>
                      </button>
                      {isLanguageMenuOpen && (
                        <div className="hide-scrollbar" style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 200, marginTop: 4, background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "var(--shadow)", maxHeight: 240, overflowY: "auto", padding: 6, backdropFilter: "blur(10px)" }}>
                          {languages.map((lang) => (
                            <div
                              key={lang.language}
                              onClick={() => { setLanguage(lang.language); setIsLanguageMenuOpen(false); }}
                              style={{ padding: "8px 12px", borderRadius: 6, cursor: "pointer", fontSize: 13, background: language === lang.language ? "var(--surface-2)" : "transparent", color: "var(--fg)" }}
                            >
                              {lang.name}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="form-row" style={{ marginBottom: 8 }}>
                    <label style={{ display: "block", marginBottom: 4, fontWeight: 500, color: "var(--muted-2)", fontSize: 15 }}>Greeting Mode</label>
                    <div style={{ position: "relative" }}>
                      <button
                        type="button"
                        onClick={() => { setIsGreetingModeMenuOpen(!isGreetingModeMenuOpen); setIsLanguageMenuOpen(false); }}
                        style={{
                          width: "100%",
                          padding: "10px 14px",
                          borderRadius: 8,
                          border: "1px solid var(--border)",
                          background: "var(--surface)",
                          color: "var(--fg)",
                          textAlign: "left",
                          cursor: "pointer",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 16,
                        }}
                      >
                        {greetingMode}
                        <span style={{ fontSize: 9, opacity: 0.5 }}>{isGreetingModeMenuOpen ? "▲" : "▼"}</span>
                      </button>
                      {isGreetingModeMenuOpen && (
                        <div className="hide-scrollbar" style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 200, marginTop: 4, background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "var(--shadow)", padding: 6, backdropFilter: "blur(10px)" }}>
                          {["Standard Greeting Message", "Custom Message", "Contextual Greeting"].map((m) => (
                            <div
                              key={m}
                              onClick={() => { setGreetingMode(m); setIsGreetingModeMenuOpen(false); }}
                              style={{ padding: "8px 12px", borderRadius: 6, cursor: "pointer", fontSize: 13, background: greetingMode === m ? "var(--surface-2)" : "transparent", color: "var(--fg)" }}
                            >
                              {m}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="form-row" style={{ marginBottom: 8 }}>
                    <label style={{ fontSize: 15 }}>Greeting Message</label>
                    <textarea value={greetingMessage} onChange={(e) => setGreetingMessage(e.target.value)} style={{ resize: "none", height: 86, fontSize: 16, padding: 12 }} />
                    <div className="char-count" style={{ fontSize: 12 }}>{greetingMessage.length}/255 characters</div>
                  </div>

                  <div style={{ height: 1, background: "var(--border)", opacity: 0.9, marginTop: 14 }} />

                  <div style={{ padding: 8, borderRadius: 10, ...getFieldGlowStyle(["voice_id"]) }}>
                    <div style={{ fontSize: 12, letterSpacing: "0.02em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 8 }}>Voices</div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {selectedVoice?.name || (isVoicesLoading ? "Loading voices..." : "No voices found")}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--muted-2)" }}>
                          {selectedVoice?.category || "Primary"}
                        </div>
                      </div>
                      <button className="contact-sales" onClick={() => { setIsVoiceModalOpen(true); setVoiceLanguageFilter(language); }}>Select</button>
                    </div>
                  </div>

                  <div style={{ height: 1, background: "var(--border)", opacity: 0.9, marginTop: 14 }} />

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: 8, borderRadius: 10, ...getFieldGlowStyle(["selected_llm"]) }}>
                    <div>
                      <div style={{ fontSize: 12, letterSpacing: "0.02em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 4 }}>Model</div>
                      <div style={{ fontWeight: 800, fontSize: 14 }}>{selectedLLM || "Select a model"}</div>
                      <div style={{ fontSize: 12, color: "var(--muted-2)", marginTop: 2 }}>Primary LLM used by your agent.</div>
                    </div>
                    <button className="contact-sales" onClick={() => setIsLLMModalOpen(true)}>Change</button>
                  </div>
                </div>
              </div>

              {/* Middle column */}
              <div style={{ display: "flex", flexDirection: "column", gap: 12, minHeight: 0 }}>
                <div className="panel" style={{ flex: 1, minHeight: 0, padding: 14, display: "flex", flexDirection: "column" }}>
                  <h3>System Prompt</h3>
                  <div className="behaviour-box" style={{ ...(getFieldGlowStyle(["system_prompt"]) || {}), display: "flex", flexDirection: "column", marginBottom: 4 }}>
                    <p style={{ fontSize: 15, marginBottom: 8 }}><strong>Rules and Tone</strong></p>
                    <textarea
                      className="behaviour-textarea"
                      value={rulesAndTone}
                      onChange={(e) => setRulesAndTone(e.target.value)}
                      style={{ height: 260, resize: "none", fontSize: 16, padding: 14 }}
                    />
                    <div className="char-count" style={{ fontSize: 12, marginTop: 4 }}>{rulesAndTone.length}/2000 characters</div>
                  </div>

                  <div className="panel" style={{ marginTop: 12, padding: 14, borderRadius: 12, ...(getFieldGlowStyle(["knowledge_base_id"]) || {}), background: "var(--surface)", border: "1px solid var(--border)" }}>
                    <h3 style={{ marginBottom: 10 }}>Knowledge Base</h3>
                    <div className="hide-scrollbar" style={{ maxHeight: 280, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
                      {knowledgeBases.map((kb) => {
                        const isSelected = selectedKnowledgeBaseIds.includes(kb.elevenlabs_kb_id);
                        return (
                          <button
                            key={kb.id}
                            onClick={() => setSelectedKnowledgeBaseIds((prev) => prev.includes(kb.elevenlabs_kb_id) ? prev.filter((id) => id !== kb.elevenlabs_kb_id) : [...prev, kb.elevenlabs_kb_id])}
                            style={{
                              width: "100%",
                              textAlign: "left",
                              padding: "12px 14px",
                              borderRadius: 10,
                              border: isSelected ? "1px solid var(--fg)" : "1px solid var(--border)",
                              background: isSelected ? "var(--surface-2)" : "var(--bg)",
                              fontSize: 16,
                              cursor: "pointer",
                              display: "flex",
                              justifyContent: "space-between",
                            }}
                          >
                            <span>{kb.name}</span>
                            <span style={{ fontSize: 12, opacity: 0.6 }}>{isSelected ? "Selected" : "Select"}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

              </div>

              {/* Right column (third section) */}
              <div style={{ display: "flex", flexDirection: "column", gap: 12, minHeight: 0 }}>
                <div className="panel" style={{ flex: 1, minHeight: 0, padding: 14, display: "flex", flexDirection: "column" }}>
                  <h3>UI Customization</h3>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <ColorChip label="Background From" value={agentBgFrom} onChange={setAgentBgFrom} />
                    <ColorChip label="Background To" value={agentBgTo} onChange={setAgentBgTo} />
                    <div className="form-row" style={{ gridColumn: "1 / -1", marginTop: 0 }}>
                      <label style={{ fontSize: 15 }}>Gradient Angle</label>
                      <input type="range" min={0} max={360} step={1} value={agentBgAngle} onChange={(e) => setAgentBgAngle(parseInt(e.target.value, 10))} />
                      <div className="char-count" style={{ fontSize: 12 }}>{agentBgAngle}°</div>
                    </div>
                    <div style={{ gridColumn: "1 / -1", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                      <ColorChip
                        label="Agent Aura 1"
                        value={agentOrbColors[0]}
                        onPickStart={() => setPreviewTalker("agent")}
                        onChange={(v) => setAgentOrbColors((p) => [v, p[1], p[2]])}
                      />
                      <ColorChip
                        label="Agent Aura 2"
                        value={agentOrbColors[1]}
                        onPickStart={() => setPreviewTalker("agent")}
                        onChange={(v) => setAgentOrbColors((p) => [p[0], v, p[2]])}
                      />
                      <ColorChip
                        label="Agent Aura 3"
                        value={agentOrbColors[2]}
                        onPickStart={() => setPreviewTalker("agent")}
                        onChange={(v) => setAgentOrbColors((p) => [p[0], p[1], v])}
                      />
                    </div>
                    <div style={{ gridColumn: "1 / -1", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
                      <ColorChip
                        label="User Aura 1"
                        value={userOrbColors[0]}
                        onPickStart={() => setPreviewTalker("user")}
                        onChange={(v) => setUserOrbColors((p) => [v, p[1], p[2]])}
                      />
                      <ColorChip
                        label="User Aura 2"
                        value={userOrbColors[1]}
                        onPickStart={() => setPreviewTalker("user")}
                        onChange={(v) => setUserOrbColors((p) => [p[0], v, p[2]])}
                      />
                      <ColorChip
                        label="User Aura 3"
                        value={userOrbColors[2]}
                        onPickStart={() => setPreviewTalker("user")}
                        onChange={(v) => setUserOrbColors((p) => [p[0], p[1], v])}
                      />
                    </div>
                    <div className="form-row" style={{ gridColumn: "1 / -1", marginTop: 0 }}>
                      <label style={{ fontSize: 15 }}>Logo (optional)</label>
                      <input
                        type="file"
                        accept="image/*"
                        style={{ fontSize: 15 }}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          if (f.size > 250_000) {
                            showPopupMessage("Logo too large. Please use an image under 250KB.");
                            e.currentTarget.value = "";
                            return;
                          }
                          const r = new FileReader();
                          r.onload = () => setAgentLogoDataUrl(typeof r.result === "string" ? r.result : "");
                          r.readAsDataURL(f);
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ marginTop: 12, flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="settings"
                        onClick={() => setPreviewTalker("agent")}
                        style={{ padding: "8px 12px", fontSize: 14, opacity: previewTalker === "agent" ? 1 : 0.65, borderColor: previewTalker === "agent" ? "var(--border-2)" : "var(--border)" }}
                      >
                        Agent
                      </button>
                      <button
                        type="button"
                        className="settings"
                        onClick={() => setPreviewTalker("user")}
                        style={{ padding: "8px 12px", fontSize: 14, opacity: previewTalker === "user" ? 1 : 0.65, borderColor: previewTalker === "user" ? "var(--border-2)" : "var(--border)" }}
                      >
                        User
                      </button>
                    </div>

                    <div
                      style={{
                        flex: 1,
                        minHeight: 320,
                        borderRadius: 16,
                        border: "1px solid var(--border)",
                        overflow: "hidden",
                        background: `linear-gradient(${agentBgAngle}deg, ${agentBgFrom}, ${agentBgTo})`,
                        position: "relative",
                      }}
                    >
                      <style>{`@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;700;800&display=swap');`}</style>
                      <div
                        aria-hidden
                        style={{
                          position: "absolute",
                          inset: 0,
                          pointerEvents: "none",
                          opacity: 0.45,
                          backgroundImage:
                            "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E\")",
                        }}
                      />
                      <div
                        aria-hidden
                        style={{
                          position: "absolute",
                          width: 180,
                          height: 180,
                          top: -60,
                          left: -50,
                          borderRadius: "50%",
                          filter: "blur(48px)",
                          background: "radial-gradient(circle, rgba(160,126,200,0.14) 0%, transparent 70%)",
                          pointerEvents: "none",
                        }}
                      />
                      <div
                        aria-hidden
                        style={{
                          position: "absolute",
                          width: 160,
                          height: 160,
                          bottom: -40,
                          right: -40,
                          borderRadius: "50%",
                          filter: "blur(44px)",
                          background: "radial-gradient(circle, rgba(126,184,212,0.11) 0%, transparent 70%)",
                          pointerEvents: "none",
                        }}
                      />

                      <div
                        style={{
                          position: "relative",
                          zIndex: 1,
                          height: "100%",
                          minHeight: 300,
                          display: "grid",
                          gridTemplateRows: "auto 1fr auto",
                          padding: "14px 14px 12px",
                          fontFamily: "'DM Sans', system-ui, sans-serif",
                          color: "#f0ede8",
                          boxSizing: "border-box",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                            {agentLogoDataUrl ? (
                              <img
                                src={agentLogoDataUrl}
                                alt=""
                                style={{
                                  width: 16,
                                  height: 16,
                                  borderRadius: 5,
                                  objectFit: "cover",
                                  border: "1px solid rgba(255,255,255,0.16)",
                                  flexShrink: 0,
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  width: 8,
                                  height: 8,
                                  borderRadius: "50%",
                                  background: "#c8a96e",
                                  boxShadow: "0 0 6px #c8a96e",
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <span style={{ fontSize: 12, fontWeight: 500, letterSpacing: "0.28em", whiteSpace: "nowrap" }}>NANOSOFT</span>
                            <div style={{ width: 1, height: 11, background: "rgba(255,255,255,0.15)", flexShrink: 0 }} />
                            <span
                              style={{
                                fontSize: 8,
                                fontWeight: 300,
                                letterSpacing: "0.16em",
                                color: "rgba(240,237,232,0.42)",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                maxWidth: 120,
                              }}
                            >
                              {(agentName || "Voice Agent").toUpperCase()}
                            </span>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 500,
                                letterSpacing: "0.08em",
                                padding: "3px 9px",
                                border: "1px solid rgba(255,255,255,0.09)",
                                borderRadius: 100,
                                background: "rgba(255,255,255,0.05)",
                              }}
                            >
                              0:12
                            </span>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 5,
                                padding: "4px 10px",
                                borderRadius: 100,
                                background: "rgba(255,255,255,0.04)",
                                border: "1px solid rgba(255,255,255,0.07)",
                              }}
                            >
                              <div
                                style={{
                                  width: 4,
                                  height: 4,
                                  borderRadius: "50%",
                                  background: "#7eb8d4",
                                  boxShadow: "0 0 5px #7eb8d4",
                                }}
                              />
                              <span
                                style={{
                                  fontSize: 8,
                                  letterSpacing: "0.18em",
                                  color: "#7eb8d4",
                                  textTransform: "uppercase",
                                }}
                              >
                                CONNECTED
                              </span>
                            </div>
                          </div>
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 0, padding: "4px 0" }}>
                          <h2
                            style={{
                              margin: 0,
                              fontSize: "clamp(1.15rem, 3.2vw, 1.65rem)",
                              fontWeight: 800,
                              letterSpacing: "-0.02em",
                              lineHeight: 1.05,
                              textAlign: "center",
                              textShadow: "0 1px 18px rgba(0,0,0,0.35)",
                            }}
                          >
                            {agentName || "Voice Agent"}
                          </h2>
                          <p
                            style={{
                              margin: 0,
                              fontSize: 8,
                              fontWeight: 400,
                              letterSpacing: "0.2em",
                              color: "rgba(240,237,232,0.42)",
                              textTransform: "uppercase",
                              textAlign: "center",
                              maxWidth: 220,
                              lineHeight: 1.35,
                            }}
                          >
                            {greetingMessage.length > 90 ? `${greetingMessage.slice(0, 90).trim()}…` : greetingMessage || "Tap the orb to begin your session."}
                          </p>
                          <div style={{ marginTop: 4, flexShrink: 0 }}>
                            <div style={{ width: 112, height: 112, position: "relative" }}>
                              <div
                                style={{
                                  position: "absolute",
                                  inset: 0,
                                  borderRadius: "50%",
                                  border: "1px solid rgba(255,255,255,0.14)",
                                  overflow: "hidden",
                                  boxShadow: `0 0 22px ${previewTalker === "user" ? userOrbColors[0] : agentOrbColors[0]}66, 0 0 64px ${previewTalker === "user" ? userOrbColors[0] : agentOrbColors[0]}26`,
                                }}
                              >
                                <MiniAuraOrb size={112} agentColors={agentOrbColors} userColors={userOrbColors} talker={previewTalker} />
                              </div>
                            </div>
                          </div>
                        </div>

                        <div style={{ display: "flex", justifyContent: "center", paddingTop: 4 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 14,
                              padding: "7px 16px",
                              border: "1px solid rgba(255,255,255,0.08)",
                              borderRadius: 100,
                              background: "rgba(255,255,255,0.05)",
                            }}
                          >
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                              <span style={{ fontSize: 14, fontWeight: 500, letterSpacing: "0.04em" }}>0:12</span>
                              <span style={{ fontSize: 9, letterSpacing: "0.22em", color: "rgba(240,237,232,0.42)", textTransform: "uppercase" }}>Duration</span>
                            </div>
                            <div style={{ width: 1, height: 22, background: "rgba(255,255,255,0.08)" }} />
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                              <span style={{ fontSize: 12, letterSpacing: "0.06em", fontWeight: 500 }}>a1b2c3d4…</span>
                              <span style={{ fontSize: 9, letterSpacing: "0.22em", color: "rgba(240,237,232,0.42)", textTransform: "uppercase" }}>Session ID</span>
                            </div>
                            <div style={{ width: 1, height: 22, background: "rgba(255,255,255,0.08)" }} />
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                              <span style={{ fontSize: 13, fontWeight: 500, textTransform: "capitalize" }}>
                                {previewTalker === "user" ? "Listening" : "Speaking"}
                              </span>
                              <span style={{ fontSize: 9, letterSpacing: "0.22em", color: "rgba(240,237,232,0.42)", textTransform: "uppercase" }}>Mode</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
                  <button onClick={closeConfigModal} className="settings">Cancel</button>
                  <button
                    className="call-Agent"
                    onClick={async () => {
                      const success = await handleSaveAgent();
                      if (success) setIsConfigModalOpen(false);
                    }}
                    disabled={isCallingAgent}
                    style={{ opacity: isCallingAgent ? 0.5 : 1, cursor: isCallingAgent ? "not-allowed" : "pointer" }}
                  >
                    {isCallingAgent ? "Saving..." : "Save Agent"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isPopupOpen && (
        <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)', zIndex: 999, padding: 20, backdropFilter: 'blur(8px)' }}>
          <div
            style={{
              width: 'min(420px, 92vw)',
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: 20,
              padding: '30px',
              color: 'var(--fg)',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
              textAlign: 'center',
              fontFamily: "'Segoe UI', 'Inter', system-ui, sans-serif",
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 24, lineHeight: 1.5, textAlign: 'left' }}>{popupMessage}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setIsPopupOpen(false)}
                className="call-Agent"
                style={{
                  padding: '8px 24px',
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default function Dashboard() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <DashboardContent />
    </Suspense>
  );
}
