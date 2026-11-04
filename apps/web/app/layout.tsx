import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { ProxyDevtools } from "./devtools";
import { Navbar } from "./navbar";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "useProxy — mock any React state, live",
  description: "A React hook and MCP server that let an LLM mock any state in a running page when the backend isn't ready.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="flex min-h-screen flex-col bg-neutral-950 font-sans text-neutral-200 antialiased">
        {/* Reads the session cookie, so it renders per request. */}
        <Suspense fallback={<div className="h-[49px] border-b border-neutral-800" />}>
          <Navbar />
        </Suspense>
        {children}
        <ProxyDevtools />
      </body>
    </html>
  );
}
