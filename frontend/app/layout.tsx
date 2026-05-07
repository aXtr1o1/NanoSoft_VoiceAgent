import type { Metadata } from "next";
import type { Viewport } from "next";
import "./globals.css";
import "./responsive/responsive.css";

export const metadata: Metadata = {
  title: "NANOSOFT — Voice Agent",
  description: "AI-powered voice agent interface",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="theme-dark">
      <body className="grid-bg">{children}</body>
    </html>
  );
}