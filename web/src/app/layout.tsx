import type { Metadata, Viewport } from "next";
import { SOLO_SITE } from "@/lib/site";
import "@fontsource-variable/saira/wdth.css";
import "@fontsource/yatra-one";
import "./globals.css";

export const metadata: Metadata = {
  title: "Street Apex",
  description: `Open-wheel street racing on Marine Drive. ${SOLO_SITE ? "Three-lap races against three rivals" : "Solo races and four-player online races"} in your browser.`,
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, themeColor: "#140d1c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
