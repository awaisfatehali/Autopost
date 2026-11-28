import type { Metadata } from "next";
import { Poppins } from "next/font/google";

import { FeedbackProvider } from "./components/feedback";
import { APP_NAME } from "./config";
import "./globals.css";

const sans = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
});

export const metadata: Metadata = {
  title: APP_NAME,
  description: "Private SEO workspace for one client site.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={sans.variable}><FeedbackProvider>{children}</FeedbackProvider></body>
    </html>
  );
}
