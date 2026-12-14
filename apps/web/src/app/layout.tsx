import type { Metadata } from "next";
import { Providers } from "../components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "MediCore — Hospital, Appointment & Patient Care Platform",
  description:
    "Clinical operations, scheduling, encounters, diagnostics, billing, consent, and guardrailed AI assistance."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
