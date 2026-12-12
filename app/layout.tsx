import type { Metadata, Viewport } from "next";
import "@fontsource/bricolage-grotesque/500.css";
import "@fontsource/bricolage-grotesque/700.css";
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "@fontsource/atkinson-hyperlegible/400-italic.css";
import "katex/dist/katex.min.css";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import Header from "@/components/Header";
import { DialogHost } from "@/lib/dialog";

export const metadata: Metadata = {
  metadataBase: new URL("https://hasa-two.vercel.app"),
  title: "Hasa — sharpen what you learn",
  description: "Weekly lessons and honest quizzes for teachers and their classes.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f5efe3" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <Header />
          <main className="page">{children}</main>
          <DialogHost />
        </AuthProvider>
      </body>
    </html>
  );
}
