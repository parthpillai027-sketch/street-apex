import type { Metadata, Viewport } from "next";
import "@fontsource-variable/saira/wdth.css";
import "@fontsource/yatra-one";
import "./globals.css";

export const metadata: Metadata = {
  title: "Aamchi Mumbai: Street Apex",
  description: "Open-wheel street racing on Marine Drive. Solo races and four-player online races in your browser.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, themeColor: "#140d1c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
