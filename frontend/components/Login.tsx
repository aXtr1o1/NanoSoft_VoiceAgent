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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;

    setError("");
    setIsLoading(true);
    (async () => {
      const base = normalizeBaseUrl(process.env.NEXT_PUBLIC_BACKEND_URL || "");
      if (!base) {
        setError("Backend URL is not configured.");
        setIsLoading(false);
        return;
      }

      try {
        const resp = await fetch(`${base}/admin/login`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "ngrok-skip-browser-warning": "true",
          },
          body: JSON.stringify({
            admin_name: username.trim(),
            password,
          }),
        });

        const data = await resp.json().catch(() => ({}));

        if (!resp.ok || !data?.authenticated || !data?.admin?.id) {
          setError(data?.detail || "Invalid admin username or password.");
          setIsLoading(false);
          return;
        }

        const adminId = String(data.admin.id);
        const adminName = String(data.admin.admin_name || username.trim());

        if (typeof window !== "undefined") {
          try {
            localStorage.setItem("ns_admin_id", adminId);
          } catch {
            // ignore storage errors
          }
        }

        onLogin({ userName: adminName, userId: adminId });
      } catch {
        setError("Login failed. Check your connection and try again.");
      } finally {
        setIsLoading(false);
      }
    })();
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        padding: 20,
        background: "#09090b",
        fontFamily: "var(--font-geist), 'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
      }}
    >
      {/* Figma Page 2 radial violet ambient glow */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          background: "radial-gradient(circle at 50% 45%, rgba(124, 58, 237, 0.14) 0%, rgba(9, 9, 11, 0) 62%)",
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        style={{ position: "relative", width: "100%", maxWidth: 400, margin: "0 auto", zIndex: 10 }}
      >
        {/* Logo / Brand */}
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 42,
              height: 42,
              borderRadius: 12,
              marginBottom: 16,
              background: "#ffffff",
              color: "#09090b",
              boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <rect x="6" y="6" width="12" height="12" rx="2" transform="rotate(45 12 12)" />
            </svg>
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: "#ffffff", letterSpacing: "-0.02em", margin: 0 }}>
            NanoSoft AI
          </h1>
          <p style={{ fontSize: 13, color: "#71717a", marginTop: 6 }}>
            Sign in to the Admin Console
          </p>
        </div>

        {/* Card */}
        <div
          style={{
            background: "#111114",
            border: "1px solid rgba(255, 255, 255, 0.09)",
            borderRadius: 16,
            overflow: "hidden",
            boxShadow: "0 24px 64px rgba(0, 0, 0, 0.65)",
          }}
        >
          <div style={{ padding: "28px 28px 24px" }}>
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 18 }}>

              {/* Username */}
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                <label style={{ fontSize: 11, fontWeight: 500, color: "#8b8b96", letterSpacing: "0.06em", textTransform: "uppercase" }}>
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
                    padding: "11px 13px",
                    background: "#09090b",
                    border: "1px solid rgba(255, 255, 255, 0.1)",
                    borderRadius: 10,
                    fontSize: 13.5,
                    color: "#ffffff",
                    outline: "none",
                    transition: "border-color 0.2s",
                    boxSizing: "border-box",
                  }}
                  onFocus={(e) => (e.target.style.borderColor = "rgba(255, 255, 255, 0.28)")}
                  onBlur={(e) => (e.target.style.borderColor = "rgba(255, 255, 255, 0.1)")}
                />
              </div>

              {/* Password */}
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                <label style={{ fontSize: 11, fontWeight: 500, color: "#8b8b96", letterSpacing: "0.06em", textTransform: "uppercase" }}>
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
                      padding: "11px 42px 11px 13px",
                      background: "#09090b",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      borderRadius: 10,
                      fontSize: 13.5,
                      color: "#ffffff",
                      outline: "none",
                      transition: "border-color 0.2s",
                      boxSizing: "border-box",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = "rgba(255, 255, 255, 0.28)")}
                    onBlur={(e) => (e.target.style.borderColor = error ? "#ef4444" : "rgba(255, 255, 255, 0.1)")}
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
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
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
              padding: "13px 20px",
              borderTop: "1px solid rgba(255, 255, 255, 0.07)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#71717a" strokeWidth="2">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            <span style={{ fontSize: 11, color: "#71717a", fontWeight: 400 }}>
              Secure · Encrypted · Private · Restricted to NanoSoft administrators
            </span>
          </div>
        </div>

        {/* Bottom text */}
        <p style={{ textAlign: "center", marginTop: 20, fontSize: 11.5, color: "#52525b" }}>
          ©  NanoSoft Technologies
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
