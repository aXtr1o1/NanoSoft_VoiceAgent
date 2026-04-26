"use client";

import { useRouter } from "next/navigation";
import Login from "../../components/Login";

export default function LoginPage() {
  const router = useRouter();

  const handleLogin = async (userData: { userName: string; userId: string }) => {
    const userId = (userData.userId || "").trim();
    
    try {
      localStorage.setItem("ns_user_name", userData.userName);
      sessionStorage.setItem("nanosoft_user_id", userId);
    } catch (err) {
      console.warn("Storage failed", err);
    }

    // Fetch FM credentials from DB — non-blocking
    try {
      const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "";
      console.log("BACKEND_URL:", BACKEND_URL);
      console.log("Fetching user:", userId);

      if (BACKEND_URL && userId) {
        const res = await fetch(`${BACKEND_URL}/users/${userId}`, {
        headers: { 
          "Content-Type": "application/json",
          "ngrok-skip-browser-warning": "true"
        },
      });

        if (res.ok) {
          const user = await res.json();
          console.log("User fetched:", user);
          if (user.base_url)       sessionStorage.setItem("fm_base_url", user.base_url);
          if (user.jwt_token)      sessionStorage.setItem("fm_jwt_token", user.jwt_token);
          if (user.user_id_header) sessionStorage.setItem("fm_userid_header", user.user_id_header);
          console.log("FM credentials stored in sessionStorage");
        } else {
          console.warn("User fetch failed:", res.status);
        }
      } else {
        console.warn("BACKEND_URL or userId is empty");
      }
    } catch (err) {
      // FM credentials fetch failed — not critical, fallback to .env
      console.warn("FM credentials fetch failed:", err);
    }

    // Always redirect regardless of FM credentials fetch result
    router.replace(`/?user_id=${encodeURIComponent(userId)}`);
  };

  return <Login onLogin={handleLogin} />;
}