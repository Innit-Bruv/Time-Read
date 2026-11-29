import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/playfair-display";
import "@fontsource-variable/lora";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/newsreader/wght-italic.css";
import ServiceWorker from "@/components/ServiceWorker";
import "./globals.css";

export const viewport: Viewport = { themeColor: "#0f0f0f" };

export const metadata: Metadata = {
  title: "TimeRead — Your Personal Reading Queue",
  manifest: "/manifest.json",
  description: "Save articles, threads, and PDFs. Read them in time-optimized sessions.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body>
        <ServiceWorker />
        {children}
      </body>
    </html>
  );
}
