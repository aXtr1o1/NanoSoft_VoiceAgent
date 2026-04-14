"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

interface LoginProps {
  onLogin: (userData: { userName: string; userId: string }) => void;
}

export default function Login({ onLogin }: LoginProps) {
  const [username, setUsername] = useState("");
  const [userId, setUserId] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !userId.trim()) return;

    setIsLoading(true);
    setTimeout(() => {
      onLogin({ userName: username, userId: userId });
      setIsLoading(false);
    }, 800);
  };

  const fontStack = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#fafafa] scanlines grid-bg min-h-screen p-4" style={{ fontFamily: fontStack }}>
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4 }}
        className="relative w-full max-w-[400px] z-10"
      >
        {/* Welcome Header */}
        <div className="text-center mb-8">
          <h1 className="text-[28px] font-bold text-[#1a1a1a] mb-2 tracking-tight">Welcome Back</h1>
          <p className="text-[14px] text-[#8e8e8e]">
            Please enter your credentials to log in.
          </p>
        </div>

        {/* Professional White Card */}
        <div className="bg-white border border-[#eef2f5] rounded-xl shadow-[0_2px_10px_rgba(0,0,0,0.02)] overflow-hidden">
          <div className="p-8 sm:p-10">
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-2">
                <label className="text-[13px] font-bold text-[#374151] uppercase tracking-wide ml-0.5">Username</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white border border-[#e6eef5] rounded-md text-[14px] text-[#111] outline-none transition-all placeholder:text-[#bdbdbd] focus:border-[#0b5cff] focus:ring-4 focus:ring-[#0b5cff]/5"
                  placeholder="Enter your username"
                />
              </div>

              <div className="space-y-2">
                <label className="text-[13px] font-bold text-[#374151] uppercase tracking-wide ml-0.5">Password</label>
                <div className="relative">
                  <input
                    type="password"
                    required
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    className="w-full px-4 py-2.5 bg-white border border-[#e6eef5] rounded-md text-[14px] text-[#111] outline-none transition-all placeholder:text-[#bdbdbd] focus:border-[#0b5cff] focus:ring-4 focus:ring-[#0b5cff]/5"
                    placeholder="••••••••"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-[13px]">
                <label className="flex items-center gap-2 text-[#666] cursor-pointer">
                  <input type="checkbox" className="w-3.5 h-3.5 rounded border-[#d0d5dd] text-[#0b5cff] focus:ring-[#0b5cff]/20" />
                  <span>Remember Me</span>
                </label>
                <a href="#" className="text-[#0b5cff] font-bold hover:underline">
                  Forgot?
                </a>
              </div>

              <button
                disabled={isLoading}
                type="submit"
                className={`w-full mt-2 flex items-center justify-center gap-2 px-6 py-3.5 rounded-md font-bold text-[14px] transition-all
                  ${isLoading
                    ? 'bg-[#f3f4f6] text-[#9ca3af] cursor-not-allowed'
                    : 'bg-[#0b5cff] text-white hover:bg-[#0848cc] active:scale-[0.98]'
                  } shadow-md shadow-[#0b5cff]/10`}
              >
                {isLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-[#9ca3af]/30 border-t-[#9ca3af] rounded-full animate-spin" />
                    Connecting...
                  </>
                ) : (
                  "LOG IN"
                )}
              </button>
            </form>
          </div>

          <div className="px-8 py-4 bg-[#fafbfc] border-t border-[#eef2f5] text-center">
            <p className="text-[10px] text-[#9ca3af] uppercase tracking-[0.2em] font-bold">
              Secure Gateway Service
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
