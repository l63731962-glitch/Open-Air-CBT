import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";
import Heartbeat from "@/components/Heartbeat";
import SyncManager from "@/components/SyncManager";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: "OPEN AIR CBT | JAMB UTME & WAEC practice",
  description: "Timed JAMB and WAEC computer-based practice tests that keep working when your network drops.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "OPEN AIR CBT", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#059669" };

const themeScript = `try{var t=localStorage.getItem('theme');if(t==='dark')document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${inter.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <SyncManager />
        <Heartbeat />
        {children}
      </body>
    </html>
  );
}
