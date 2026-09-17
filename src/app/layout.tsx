import type { Metadata } from "next";
import { DM_Sans, IBM_Plex_Mono, Sora } from "next/font/google";

import { Toaster } from "@/components/ui/sonner";
import Providers from "@/app/providers";
import "./globals.css";

const display = Sora({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const interfaceFont = DM_Sans({
  subsets: ["latin"],
  variable: "--font-interface",
  display: "swap",
});

const utility = IBM_Plex_Mono({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  variable: "--font-utility",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")),
  title: "Kelger | Systems Thinking",
  description: "A research prototype investigating when and how AI should support Systems Dynamics modelling.",
  robots: { index: false, follow: false },
  openGraph: {
    type: "website",
    siteName: "Kelger",
    title: "Kelger | Systems Thinking",
    description: "Build models. Explore connections. See systems change.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Kelger | Systems Thinking",
    description: "Build models. Explore connections. See systems change.",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className={`${display.variable} ${interfaceFont.variable} ${utility.variable}`}>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <Providers>{children}</Providers>
        <Toaster />
      </body>
    </html>
  );
}
