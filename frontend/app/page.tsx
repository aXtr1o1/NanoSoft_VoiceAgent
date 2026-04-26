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
  created_at: string;
  updated_at: string;
};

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
        <h3 style={{ margin: "0 0 12px 0", fontSize: 18, fontWeight: 700, color: "var(--fg)" }}>{title}</h3>
        <p style={{ margin: "0 0 24px 0", fontSize: 13, color: "var(--muted-2)", lineHeight: 1.6 }}>{message}</p>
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

  const [language, setLanguage] = useState("en");
  const [agentName, setAgentName] = useState("NanoSoft Agent");
  const [greetingMode, setGreetingMode] = useState("Standard Greeting Message");
  const [greetingMessage, setGreetingMessage] = useState(
    "Hello this is Agent, How can I assist you today?"
  );
  const [rulesAndTone, setRulesAndTone] = useState(
    "You are Agent, the virtual NanoSoft assistant. Maintain a warm, respectful, concise, and natural tone with human-like fillers."
  );
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBaseOption[]>([]);
  const [selectedKnowledgeBaseIds, setSelectedKnowledgeBaseIds] = useState<string[]>([]);
  const [isKnowledgeBasesLoading, setIsKnowledgeBasesLoading] = useState(false);
  const [isCallingAgent, setIsCallingAgent] = useState(false);
  const [dbAgents, setDbAgents] = useState<DbAgent[]>([]);
  const [isDbAgentsLoading, setIsDbAgentsLoading] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);

  const [missingFields, setMissingFields] = useState<string[]>([]);
  const [showValidationGlow, setShowValidationGlow] = useState(false);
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

  const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL;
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
          setKnowledgeBases(list);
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

    if (!userId) missing.push("user_id");
    if (!agentName.trim()) missing.push("name");
    if (!rulesAndTone.trim()) missing.push("system_prompt");
    if (!selectedVoiceId) missing.push("voice_id");

    return missing;
  };

  const showRequiredFieldsWarning = (missing: string[]) => {
    setMissingFields(missing);
    setShowValidationGlow(true);
    setTimeout(() => {
      setShowValidationGlow(false);
      setMissingFields([]);
    }, 1500);
    setView("config");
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

  const handleSaveAgent = async () => {
    const missing = getMissingRequiredFields();

    if (missing.length > 0) {
      showRequiredFieldsWarning(missing);
      return;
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
      voice_id: selectedVoiceId,
      language,
      selected_llm: selectedLLMId,
      knowledge_base_ids: selectedKbIds,
      knowledge_base_id: selectedKbIds[0] || ""
    };

    setIsCallingAgent(true);
    try {
      const response = await fetch(`${BACKEND_URL}/agents`, {
        method: "POST",
        headers: {
          ...createUserHeader(userId),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || "Failed to save agent");
      }

      const data = await response.json();
      const createdAgentId = data?.elevenlabs_agent_id || "";
      if (createdAgentId) {
        localStorage.setItem("ns_last_agent_id", createdAgentId);
      }
      setDbAgents((prev) => {
        const next = [data as DbAgent, ...prev.filter((a) => a.id !== data.id)];
        return next;
      });
      console.log("Agent saved successfully:", data);
      showPopupMessage("Agent saved successfully.");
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
    if (!userId) {
      return;
    }

    let mounted = true;

    fetch(`${BACKEND_URL}/agents?user_id=${encodeURIComponent(userId)}`, {
      headers: createUserHeader(userId),
    })
      .then((response) => {
        if (!mounted) return;
        if (response.ok) {
          console.log(`Backend connected: ${BACKEND_URL}`);
        } else {
          console.warn(`Backend returned an error: ${BACKEND_URL}`);
        }
      })
      .catch(() => {
        if (mounted) {
          console.warn(`Backend connection failed: ${BACKEND_URL}`);
        }
      });

    return () => {
      mounted = false;
    };
  }, [BACKEND_URL, userId]);

  useEffect(() => {
    if (!userId) {
      console.warn('user_id is missing from the URL');
      return;
    }

    let mounted = true;

    fetch(`${BACKEND_URL}/users/${userId}`, {
      headers: createUserHeader(userId),
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error('Failed to load user');
        }
        return response.json();
      })
      .then((data) => {
        if (!mounted) return;
        console.log(`User connected from backend: ${data.name || 'Unknown'} (${userId})`);
      })
      .catch(() => {
        if (!mounted) return;
        console.warn(`User not found in backend for user_id: ${userId}`);
      });

    return () => {
      mounted = false;
    };
  }, [BACKEND_URL, userId]);

  useEffect(() => {
    if (isLLMModalOpen && showModelList && searchRef.current) {
      searchRef.current.focus();
    }
  }, [isLLMModalOpen, showModelList]);



  useEffect(() => {
    if (!userId) {
      setDbAgents([]);
      return;
    }

    let mounted = true;
    setIsDbAgentsLoading(true);

    fetch(`${BACKEND_URL}/agents?user_id=${encodeURIComponent(userId)}`, {
      headers: createUserHeader(userId),
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error("Failed to load agents");
        }
        return response.json();
      })
      .then((data) => {
        if (!mounted) return;
        const list = Array.isArray(data) ? (data as DbAgent[]) : [];
        setDbAgents(list);
      })
      .catch(() => {
        if (!mounted) return;
        setDbAgents([]);
        console.warn("Failed to fetch created agents from backend");
      })
      .finally(() => {
        if (!mounted) return;
        setIsDbAgentsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [BACKEND_URL, userId]);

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
      <main className={`NanoSoft-root ${isLLMModalOpen ? 'modal-open' : ''} ${theme === 'dark' ? 'theme-dark' : 'theme-light'}`}>
        <aside className="NanoSoft-sidebar" style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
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
            <div className="logo">◈</div>
            <div className="brand">NanoSoft VoiceAgent</div>
            <div className="subtitle">Automate customer conversations with AI</div>
          </div>

          <nav className="sidebar-nav">
            <button className={`nav-item ${view === 'dashboard' ? 'active' : ''}`} onClick={() => setView('dashboard')}>Dashboard</button>
            <button
              className={`nav-item ${view === 'config' ? 'active' : ''}`}
              onClick={() => {
                setView('config');
                refreshAgentData();
              }}
            >
              Agent
            </button>
            <button className={`nav-item ${view === 'knowledge' ? 'active' : ''}`} onClick={() => setView('knowledge')}>Knowledge Base</button>
            <button className={`nav-item ${view === 'history' ? 'active' : ''}`} onClick={() => setView('history')}>History</button>
            <button className={`nav-item ${view === 'logs' ? 'active' : ''}`} onClick={() => setView('logs')}>Logs</button>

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
          <header className="main-header">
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
            <DashboardView showOnlyTable agents={dbAgents} isLoading={isDbAgentsLoading} deployedBaseUrl={DEPLOYED_URL} userId={userId} backendUrl={BACKEND_URL || ""} onDeleteAgent={handleDeleteAgent} />
          ) : view === 'knowledge' ? (
            <KnowledgeBase userId={userId} backendUrl={BACKEND_URL || ""} />
          ) : view === 'history' ? (
            <div className="w-full">
              <AgentHistory />
            </div>
          ) : view === 'logs' ? (
            <Logs userId={userId} backendUrl={BACKEND_URL || ""} agents={dbAgents} />
          ) : (
            <DashboardView agents={dbAgents} isLoading={isDbAgentsLoading} deployedBaseUrl={DEPLOYED_URL} userId={userId} backendUrl={BACKEND_URL || ""} onDeleteAgent={handleDeleteAgent} />
          )}
        </section>
      </main>

      {/* LLM Configuration Modal (rendered outside of main so blur doesn't affect it) */}
      {isLLMModalOpen && (
        <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)', zIndex: 200 }}>
          <div className="panel" style={{ width: 720, borderRadius: 10, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>LLM</h3>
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
              <div>
                <h4 style={{ margin: 0, fontSize: 16 }}>Select Voice</h4>
                {playingPreviewId && (() => { const pv = voices.find(v => v.voice_id === playingPreviewId); return pv ? <div style={{ fontSize: 11, color: 'var(--muted-2)', marginTop: 2 }}>▶ Previewing: {pv.name}</div> : null; })()}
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
        <div style={{
          position: 'fixed',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg)',
          zIndex: 150
        }}>
          <div className="hide-scrollbar" style={{
            width: '100%',
            height: '100%',
            overflowY: 'auto',
            padding: '40px 60px',
            position: 'relative',
            background: 'var(--bg)'
          }}>
            <button
              onClick={() => setIsConfigModalOpen(false)}
              style={{
                position: 'fixed', top: 32, right: 32,
                border: '1px solid var(--border)', background: 'var(--surface)',
                width: 40, height: 40, borderRadius: '50%',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 22, fontWeight: 800, color: 'var(--fg)', zIndex: 160,
                boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
              }}
            >✕</button>

            <div style={{ maxWidth: 1200, margin: '0 auto' }}>
              <h2 style={{ margin: '0 0 40px', fontSize: 32, fontWeight: 750, letterSpacing: '-0.03em' }}>Agent Configuration</h2>

              <div className="content-grid" style={getFieldGlowStyle(["user_id"])}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                  <div className="panel">
                    <h3>Model & Behaviour</h3>
                    <div className="form-row" style={getFieldGlowStyle(["name"])}>
                      <label>Agent Name</label>
                      <input
                        type="text"
                        value={agentName}
                        onChange={(e) => setAgentName(e.target.value)}
                        placeholder="Enter agent name"
                      />
                    </div>
                    <div className="form-row">
                      {/* Custom models group */}
                      {customModels.length > 0 && (
                        <div style={{ marginBottom: 16 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: '#111827' }}>Custom</div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {customModels.filter(m => m.name.toLowerCase().includes(modelSearch.toLowerCase())).map(m => (
                              <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px', borderRadius: 8, border: '1px solid var(--border)' }}>
                                <div>
                                  <div style={{ fontWeight: 600 }}>{m.name}</div>
                                  <div style={{ fontSize: 12, color: 'var(--muted-2)' }}>{m.desc || 'Custom model'}</div>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                  <button onClick={() => { setSelectedLLM(m.name); setSelectedLLMId(m.id); handleSelectLLM(m.name); setIsLLMModalOpen(false); }} className="contact-sales">Choose</button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      <label style={{ display: "block", marginBottom: 6, fontWeight: 500, color: 'var(--muted-2)' }}>Language</label>
                      <div style={{ position: 'relative' }}>
                        <button
                          type="button"
                          onClick={() => { setIsLanguageMenuOpen(!isLanguageMenuOpen); setIsGreetingModeMenuOpen(false); }}
                          style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)", background: 'var(--surface)', color: 'var(--fg)', textAlign: 'left', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        >
                          {languages.find(l => l.language === language)?.name || (isLanguagesLoading ? "Loading..." : language || "Select Language")}
                          <span style={{ fontSize: 10, opacity: 0.5 }}>{isLanguageMenuOpen ? "▲" : "▼"}</span>
                        </button>
                        {isLanguageMenuOpen && (
                          <div className="hide-scrollbar" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200, marginTop: 4, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, boxShadow: 'var(--shadow)', maxHeight: 240, overflowY: 'auto', padding: 6, backdropFilter: 'blur(10px)' }}>
                            {languages.map((lang) => (
                              <div
                                key={lang.language}
                                onClick={() => { setLanguage(lang.language); setIsLanguageMenuOpen(false); }}
                                style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 13, background: language === lang.language ? 'var(--surface-2)' : 'transparent', color: 'var(--fg)' }}
                                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--surface-2)'}
                                onMouseLeave={(e) => { if (language !== lang.language) e.currentTarget.style.background = 'transparent'; }}
                              >
                                {lang.name}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="form-row">
                      <label style={{ display: "block", marginBottom: 6, fontWeight: 500, color: 'var(--muted-2)' }}>Greeting Mode</label>
                      <div style={{ position: 'relative' }}>
                        <button
                          type="button"
                          onClick={() => { setIsGreetingModeMenuOpen(!isGreetingModeMenuOpen); setIsLanguageMenuOpen(false); }}
                          style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)", background: 'var(--surface)', color: 'var(--fg)', textAlign: 'left', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                        >
                          {greetingMode}
                          <span style={{ fontSize: 10, opacity: 0.5 }}>{isGreetingModeMenuOpen ? "▲" : "▼"}</span>
                        </button>
                        {isGreetingModeMenuOpen && (
                          <div className="hide-scrollbar" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200, marginTop: 4, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10, boxShadow: 'var(--shadow)', padding: 6, backdropFilter: 'blur(10px)' }}>
                            {["Standard Greeting Message", "Custom Message", "Contextual Greeting"].map((m) => (
                              <div
                                key={m}
                                onClick={() => { setGreetingMode(m); setIsGreetingModeMenuOpen(false); }}
                                style={{ padding: '8px 12px', borderRadius: 6, cursor: 'pointer', fontSize: 13, background: greetingMode === m ? 'var(--surface-2)' : 'transparent', color: 'var(--fg)' }}
                                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--surface-2)'}
                                onMouseLeave={(e) => { if (greetingMode !== m) e.currentTarget.style.background = 'transparent'; }}
                              >
                                {m}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="form-row">
                      <label>Greeting Message</label>
                      <textarea
                        value={greetingMessage}
                        onChange={(e) => setGreetingMessage(e.target.value)}
                      />
                      <div className="char-count">{greetingMessage.length}/255 characters</div>
                    </div>
                  </div>

                  <div className="panel" style={getFieldGlowStyle(["voice_id"])}>
                    <h3>Voices</h3>
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <div style={{ fontWeight: 600 }}>
                            {selectedVoice?.name || (isVoicesLoading ? "Loading voices..." : "No voices found")}
                          </div>
                          <div style={{ fontSize: 12, color: "var(--muted-2)" }}>
                            {selectedVoice?.category || "Primary"}
                          </div>
                        </div>
                        <button className="contact-sales" onClick={() => {
                          setIsVoiceModalOpen(true);
                          setVoiceLanguageFilter(language);
                        }}>Select</button>
                      </div>

                      <div className="panel" style={{ border: "1px solid var(--border)", padding: 12, borderRadius: 8, background: 'var(--surface)' }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <div style={{ fontWeight: 600 }}>Expressive Mode <span style={{ fontSize: 12, marginLeft: 8, opacity: 0.6 }}>New</span></div>
                        </div>
                        <p style={{ marginTop: 8, fontSize: 12, lineHeight: 1.4, color: 'var(--muted)' }}>Enhance your agent with emotionally intelligent speech, natural intonation, and expressive audio tags.</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                  <div className="panel large">
                    <h3>System Prompt</h3>
                    <div className="behaviour-box" style={getFieldGlowStyle(["system_prompt"])}>
                      <p><strong>Rules and Tone</strong></p>
                      <textarea
                        className="behaviour-textarea"
                        value={rulesAndTone}
                        onChange={(e) => setRulesAndTone(e.target.value)}
                        style={{ minHeight: 180 }}
                      />
                      <div className="char-count">{rulesAndTone.length}/2000 characters</div>
                    </div>

                    <div className="panel" style={{ marginTop: 16, padding: 14, borderRadius: 8, ...(getFieldGlowStyle(["knowledge_base_id"]) || {}), background: 'var(--surface)' }}>
                      <h3 style={{ marginBottom: 12 }}>Knowledge Base</h3>
                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {isKnowledgeBasesLoading ? (
                          <div style={{ color: "var(--muted-2)", fontSize: 13 }}>Loading...</div>
                        ) : (
                          <>
                            {selectedKnowledgeBaseIds.length > 0 && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                                {selectedKnowledgeBaseIds.map((selectedId) => {
                                  const selectedKb = knowledgeBases.find((kb) => kb.elevenlabs_kb_id === selectedId);
                                  if (!selectedKb) return null;
                                  return (
                                    <div key={selectedId} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 999, border: "1px solid var(--border)", background: "var(--surface-2)", fontSize: 12 }}>
                                      <span>{selectedKb.name}</span>
                                      <button onClick={() => setSelectedKnowledgeBaseIds(prev => prev.filter(id => id !== selectedId))} style={{ border: "none", background: "transparent", color: "var(--muted-2)", cursor: "pointer", fontSize: 14, padding: 0 }}>x</button>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 160, overflowY: "auto" }}>
                              {knowledgeBases.map((kb) => {
                                const isSelected = selectedKnowledgeBaseIds.includes(kb.elevenlabs_kb_id);
                                return (
                                  <button
                                    key={kb.id}
                                    onClick={() => setSelectedKnowledgeBaseIds(prev => prev.includes(kb.elevenlabs_kb_id) ? prev : [...prev, kb.elevenlabs_kb_id])}
                                    style={{
                                      width: "100%", textAlign: "left", padding: "10px 12px", borderRadius: 10,
                                      border: isSelected ? "1px solid var(--fg)" : "1px solid var(--border)",
                                      background: isSelected ? "var(--surface-2)" : "var(--bg)",
                                      fontSize: 14, cursor: "pointer", display: "flex", justifyContent: "space-between"
                                    }}
                                  >
                                    <span>{kb.name}</span>
                                    <span style={{ fontSize: 12, opacity: 0.6 }}>{isSelected ? "Selected" : "Select"}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="panel" style={{ padding: '16px 22px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                      <h3 style={{ margin: 0, fontSize: 12 }}>LLM</h3>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{selectedLLM}</div>
                    </div>
                    <button className="contact-sales" onClick={() => setIsLLMModalOpen(true)}>Change</button>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 12 }}>
                    <button onClick={() => setIsConfigModalOpen(false)} style={{ padding: '10px 24px', borderRadius: 999, border: '1px solid var(--border)', background: 'transparent', color: 'var(--muted)', cursor: 'pointer' }}>Cancel</button>
                    <button
                      className="call-Agent"
                      onClick={async () => {
                        await handleSaveAgent();
                        setIsConfigModalOpen(false);
                      }}
                      disabled={isCallingAgent}
                      style={{ width: 'auto', minWidth: 140, height: 44, opacity: isCallingAgent ? 0.5 : 1, cursor: isCallingAgent ? 'not-allowed' : 'pointer' }}
                    >
                      {isCallingAgent ? "Saving..." : "Save Agent"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isPopupOpen && (
        <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.34)', zIndex: 95, padding: 20 }}>
          <div
            style={{
              width: 'min(520px, 92vw)',
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: 16,
              padding: '18px 20px',
              color: 'var(--fg)',
              boxShadow: 'var(--shadow)',
              fontFamily: "'Segoe UI', 'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
            }}
          >
            <div style={{ fontSize: 22, fontWeight: 600, marginBottom: 8 }}>Message</div>
            <div style={{ fontSize: 15, color: 'var(--muted)', lineHeight: 1.5 }}>{popupMessage}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <button
                type="button"
                onClick={() => setIsPopupOpen(false)}
                style={{
                  border: '1px solid var(--border)',
                  background: 'var(--surface-2)',
                  color: 'var(--fg)',
                  borderRadius: 999,
                  padding: '8px 18px',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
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

