import type { Metadata, Viewport } from "next";
import { appDescription } from "@/lib/app-metadata";
import "@fontsource-variable/manrope";
import "@fontsource-variable/space-grotesk";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "VibeBoard | A workspace for your team", template: "%s | VibeBoard" },
  description: appDescription,
  appleWebApp: { capable: true, title: "VibeBoard", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#211e37" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
