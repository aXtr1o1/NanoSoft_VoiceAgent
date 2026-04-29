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

    // Fetch FM credentials from DB
    try {
      const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "";

      if (BACKEND_URL && userId) {
        const res = await fetch(`${BACKEND_URL}/users/${userId}`, {
          headers: { 
            "Content-Type": "application/json",
            "ngrok-skip-browser-warning": "true"
          },
        });

        if (res.ok) {
          const user = await res.json();

          // ✅ ALERT: Show exactly what was fetched
          // alert(
          //   `✅ FM Credentials Fetched Successfully!\n\n` +
          //   `User ID     : ${userId}\n` +
          //   `base_url    : ${user.base_url || "❌ MISSING"}\n` +
          //   `jwt_token   : ${user.jwt_token ? user.jwt_token.slice(0, 40) + "..." : "❌ MISSING"}\n` +
          //   `userid_hdr  : ${user.user_id_header || "❌ MISSING"}`
          // );

          if (user.base_url)       sessionStorage.setItem("fm_base_url", user.base_url);
          if (user.jwt_token)      sessionStorage.setItem("fm_jwt_token", user.jwt_token);
          if (user.user_id_header) sessionStorage.setItem("fm_userid_header", user.user_id_header);

        } else {
          alert(`❌ User fetch failed!\nStatus: ${res.status}\nUser ID: ${userId}\nBackend: ${BACKEND_URL}`);
        }
      } else {
        alert(`❌ Missing config!\nBACKEND_URL: ${BACKEND_URL || "EMPTY"}\nUser ID: ${userId || "EMPTY"}`);
      }
    } catch (err) {
      alert(`❌ Exception during FM credentials fetch!\nError: ${String(err)}`);
    }

    router.replace(`/?user_id=${encodeURIComponent(userId)}`);
  };

  return <Login onLogin={handleLogin} />;
}