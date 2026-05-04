import type { Metadata } from "next";
import "./globals.css";
import "./responsive/responsive.css";

export const metadata: Metadata = {
  title: "NANOSOFT — Voice Agent",
  description: "AI-powered voice agent interface",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="theme-dark">
      <body className="grid-bg min-h-screen">{children}</body>
    </html>
  );
}