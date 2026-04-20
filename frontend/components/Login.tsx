"use client";

import { useState } from "react";
import { motion } from "framer-motion";

interface LoginProps {
  onLogin: (userData: { userName: string; userId: string }) => void;
}

function normalizeBaseUrl(raw: string): string {
  const s = (raw || "").trim();
  if (!s) return "";
  const noTrailing = s.replace(/\/+$/, "");
  // If someone sets BACKEND_URL as "13.127.0.1" or "dev.axtr.in/voiceagent",
  // `fetch()` treats it as a relative path. Force absolute URL.
  if (/^https?:\/\//i.test(noTrailing)) return noTrailing;
  return `https://${noTrailing.replace(/^\/+/, "")}`;
}

export default function Login({ onLogin }: LoginProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const VALID_PASSWORD = "password";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;

    if (password.trim() !== VALID_PASSWORD) {
      setError("Incorrect password. Please try again.");
      return;
    }

    setIsLoading(true);
    (async () => {
      let effectiveUserId = "";
      let usedBackend = "";

      const primary = normalizeBaseUrl(process.env.NEXT_PUBLIC_BACKEND_URL || "");
      const fallback = normalizeBaseUrl(process.env.NEXT_PUBLIC_FALLBACK_BACKEND_URL || "");
      const candidates = [] as string[];
      if (primary) candidates.push(primary);
      if (fallback && !candidates.includes(fallback)) candidates.push(fallback);

      for (const base of candidates) {
        try {
          const resp = await fetch(`${base}/users/login_verification?username=${encodeURIComponent(username)}`, {
            method: "GET",
            headers: {
              "Content-Type": "application/json",
              "ngrok-skip-browser-warning": "true",
            },
          });
          if (!resp.ok) continue;
          const j = await resp.json();
          if (j && j.id) {
            effectiveUserId = j.id;
            usedBackend = base;
            break;
          }
        } catch {
          continue;
        }
      }

      if (!effectiveUserId) {
        setError("Login failed. Check your connection or username.");
        setIsLoading(false);
        return;
      }

      onLogin({ userName: username, userId: effectiveUserId });

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("ns_user_name", username);
          localStorage.setItem("ns_user_id", effectiveUserId);
          sessionStorage.setItem("nanosoft_user_id", effectiveUserId);

          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            "user-id": effectiveUserId,
            "ngrok-skip-browser-warning": "true",
          };

          (async () => {
            try {
              const base = usedBackend || normalizeBaseUrl(process.env.NEXT_PUBLIC_BACKEND_URL || "");
              if (base && effectiveUserId) {
                await fetch(`${base}/users/${encodeURIComponent(effectiveUserId)}`, {
                  method: "GET",
                  headers,
                });
              }
            } catch {
              // ignore
            }
          })();
        } catch {
          // ignore storage errors
        }
      }

      setIsLoading(false);
    })();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center min-h-screen p-4"
      style={{ background: "#0a0a0a", fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
    >
      {/* Subtle grid background */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: `
            linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px)
          `,
          backgroundSize: "40px 40px",
        }}
      />

      {/* Glow accent */}
      <div
        className="absolute pointer-events-none"
        style={{
          width: 480,
          height: 480,
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(255,255,255,0.04) 0%, transparent 70%)",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-[420px] z-10"
      >
        {/* Logo / Brand */}
        <div className="text-center mb-10">
          <div
            className="inline-flex items-center justify-center w-12 h-12 rounded-xl mb-5"
            style={{ background: "#fff", boxShadow: "0 0 0 1px rgba(255,255,255,0.1)" }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14H9V8h2v8zm4 0h-2V8h2v8z"
                fill="#0a0a0a"
              />
            </svg>
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 700, color: "#fff", letterSpacing: "-0.5px", margin: 0 }}>
            NanoSoft AI
          </h1>
          <p style={{ fontSize: 14, color: "#555", marginTop: 6 }}>
            Sign in to your workspace
          </p>
        </div>

        {/* Card */}
        <div
          style={{
            background: "#111",
            border: "1px solid #222",
            borderRadius: 16,
            overflow: "hidden",
            boxShadow: "0 24px 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.04)",
          }}
        >
          <div style={{ padding: "36px 36px 28px" }}>
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>

              {/* Username */}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: "#888", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  style={{
                    width: "100%",
                    padding: "12px 14px",
                    background: "#0d0d0d",
                    border: "1px solid #2a2a2a",
                    borderRadius: 10,
                    fontSize: 14,
                    color: "#fff",
                    outline: "none",
                    transition: "border-color 0.2s",
                    boxSizing: "border-box",
                  }}
                  onFocus={(e) => (e.target.style.borderColor = "#555")}
                  onBlur={(e) => (e.target.style.borderColor = "#2a2a2a")}
                />
              </div>

              {/* Password */}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: "#888", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                  Password
                </label>
                <div style={{ position: "relative" }}>
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(""); }}
                    placeholder="••••••••"
                    style={{
                      width: "100%",
                      padding: "12px 44px 12px 14px",
                      background: "#0d0d0d",
                      border: "1px solid #2a2a2a",
                      borderRadius: 10,
                      fontSize: 14,
                      color: "#fff",
                      outline: "none",
                      transition: "border-color 0.2s",
                      boxSizing: "border-box",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = "#555")}
                    onBlur={(e) => (e.target.style.borderColor = error ? "#e53e3e" : "#2a2a2a")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: "absolute",
                      right: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      color: "#555",
                      padding: 4,
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    {showPassword ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                        <line x1="1" y1="1" x2="23" y2="23"/>
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                        <circle cx="12" cy="12" r="3"/>
                      </svg>
                    )}
                  </button>
                </div>

                {error && (
                  <motion.p
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    style={{ fontSize: 13, color: "#ff4d4d", margin: 0 }}
                  >
                    {error}
                  </motion.p>
                )}
              </div>

              {/* Remember me / Forgot */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13, color: "#666" }}>
                  <input
                    type="checkbox"
                    style={{ accentColor: "#fff", width: 14, height: 14 }}
                  />
                  Remember me
                </label>
                <a href="#" style={{ fontSize: 13, color: "#888", textDecoration: "none", fontWeight: 500 }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = "#fff")}
                  onMouseLeave={(e) => (e.currentTarget.style.color = "#888")}
                >
                  Forgot password?
                </a>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={isLoading}
                style={{
                  width: "100%",
                  padding: "13px",
                  marginTop: 4,
                  background: isLoading ? "#1a1a1a" : "#fff",
                  color: isLoading ? "#555" : "#0a0a0a",
                  border: "1px solid",
                  borderColor: isLoading ? "#2a2a2a" : "#fff",
                  borderRadius: 10,
                  fontSize: 14,
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  cursor: isLoading ? "not-allowed" : "pointer",
                  transition: "all 0.2s",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
                onMouseEnter={(e) => {
                  if (!isLoading) {
                    e.currentTarget.style.background = "#e8e8e8";
                    e.currentTarget.style.borderColor = "#e8e8e8";
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isLoading) {
                    e.currentTarget.style.background = "#fff";
                    e.currentTarget.style.borderColor = "#fff";
                  }
                }}
              >
                {isLoading ? (
                  <>
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      style={{ animation: "spin 0.8s linear infinite" }}
                    >
                      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                    </svg>
                    Connecting...
                  </>
                ) : (
                  "Sign In"
                )}
              </button>
            </form>
          </div>

          {/* Footer */}
          <div
            style={{
              padding: "14px 36px",
              borderTop: "1px solid #1a1a1a",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#444" strokeWidth="2">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
            <span style={{ fontSize: 11, color: "#444", letterSpacing: "0.12em", textTransform: "uppercase", fontWeight: 600 }}>
              Secure · Encrypted · Private
            </span>
          </div>
        </div>

        {/* Bottom text */}
        <p style={{ textAlign: "center", marginTop: 24, fontSize: 12, color: "#333" }}>
          © 2026 NanoSoft Technologies
        </p>
      </motion.div>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        input::placeholder { color: #333; }
      `}</style>
    </div>
  );
}
