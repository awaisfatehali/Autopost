import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { headers } from "next/headers";
import Script from "next/script";

import { FeedbackProvider } from "./components/feedback";
import { APP_NAME } from "./config";
import "./globals.css";

const sans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-sans",
  adjustFontFallback: true,
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Private SEO workspace for one client site.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={sans.variable}>
        <Script id="theme-init" nonce={nonce} strategy="beforeInteractive">{`try{var k="client-seo-theme";var s=localStorage.getItem(k);var t=s==="light"||s==="dark"?s:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=t;}catch(e){}`}</Script>
        <FeedbackProvider>{children}</FeedbackProvider>
      </body>
    </html>
  );
}
