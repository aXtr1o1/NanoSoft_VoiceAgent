"use client";

import { useRouter } from "next/navigation";
import Login from "../../components/Login";

export default function LoginPage() {
  const router = useRouter();

  const handleLogin = async (userData: { userName: string; userId: string }) => {
    const adminId = (userData.userId || "").trim();

    try {
      localStorage.setItem("ns_admin_id", adminId);
    } catch (err) {
      console.warn("Storage failed", err);
    }

    router.replace("/");
  };

  return <Login onLogin={handleLogin} />;
}