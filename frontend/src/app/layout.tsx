import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "CareShield AI — The Privacy Laboratory", template: "%s · CareShield AI" },
  description:
    "Portfolio demonstration: investigate, understand and protect sensitive healthcare information. Synthetic data only.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#F8F9FC",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-AU" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
