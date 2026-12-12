import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppShell } from "../components/AppShell";
import {
  cormorant,
  geist,
  jetbrainsMono,
  urbanist,
} from "../components/landing/fonts";
import { PrivyAppProvider } from "../components/PrivyAppProvider";
import { SessionProvider } from "../components/SessionProvider";
import { Toaster } from "../components/ui/sonner";
import { ServiceWorkerRegistration } from "../features/pwa/ServiceWorkerRegistration";
import { PAPER } from "../lib/brand";
import { TRPCReactProvider } from "../trpc/react";

export const metadata: Metadata = {
  title: "Claus",
  applicationName: "Claus",
  description: "Get paid with a link or an invoice.",
  appleWebApp: { capable: true, title: "Claus", statusBarStyle: "default" },
  // A money app is full of numbers; iOS would otherwise underline an amount
  // or an invoice number as a phone number and dial it on a tap.
  formatDetection: { telephone: false, address: false, email: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // The dashboard repaints this with its own mode (DashboardBackground).
  themeColor: PAPER.light,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`min-h-full font-sans ${urbanist.variable} ${jetbrainsMono.variable} ${cormorant.variable} ${geist.variable}`}
      // The dashboard sets data-dash-mode before hydration to avoid a flash.
      suppressHydrationWarning
    >
      <body className="min-h-full bg-background text-foreground antialiased font-sans">
        <ServiceWorkerRegistration />
        <a
          href="#main-content"
          className="sr-only z-[100] rounded-lg bg-panel px-4 py-2 text-sm font-semibold text-ink shadow-lg focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Skip to main content
        </a>
        <PrivyAppProvider>
          <TRPCReactProvider>
            <SessionProvider>
              <AppShell>{children}</AppShell>
            </SessionProvider>
          </TRPCReactProvider>
        </PrivyAppProvider>
        <Toaster />
      </body>
    </html>
  );
}
