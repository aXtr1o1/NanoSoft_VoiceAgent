"use client";

import { useRouter } from "next/navigation";
import Login from "../../components/Login";

export default function LoginPage() {
  const router = useRouter();

  const handleLogin = (userData: { userName: string; userId: string }) => {
    const userId = (userData.userId || "").trim();
    try {
      localStorage.setItem("ns_user_name", userData.userName);
      localStorage.setItem("ns_user_id", userId);
      sessionStorage.setItem("nanosoft_user_id", userId);
      router.replace(`/?user_id=${encodeURIComponent(userId)}`);
    } catch (err) {
      console.warn("handleLogin failed", err);
    }
  };

  return <Login onLogin={handleLogin} />;
}
