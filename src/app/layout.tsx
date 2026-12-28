import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { Toaster } from "sonner";
import { AuthHashHandler } from "@/components/auth/auth-hash-handler";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: {
    default: "BizMind AI — Your AI business advisor for Rwanda",
    template: "%s | BizMind AI",
  },
  description: "Your AI business advisor for Rwanda. Find a business idea, research the market, plan your money and grow.",
  keywords: ["business intelligence", "Rwanda", "Africa", "entrepreneur", "AI", "business plan"],
  openGraph: {
    title: "BizMind AI",
    description: "Your AI business advisor for Rwanda",
    type: "website",
    siteName: "BizMind AI",
  },
  twitter: {
    card: "summary_large_image",
    title: "BizMind AI",
    description: "Your AI business advisor for Rwanda",
  },
};

// Phones: real device width, content may use the area under the notch/home bar (see .pb-safe)
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={inter.className}>
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <Toaster position="top-right" richColors />
          <AuthHashHandler />
        </ThemeProvider>
      </body>
    </html>
  );
}
