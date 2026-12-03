import type { Metadata } from "next";
import localFont from "next/font/local";
import "@xyflow/react/dist/style.css";
import "./globals.css";
import "@/components/ai/api-key-setup.css";
import "@/components/courses/course-study.css";
import "@/components/courses/graph/course-graph.css";
import "@/components/practice/practice.css";
const geist = localFont({ src: "./fonts/GeistVF.woff", variable: "--font-geist-sans", weight: "100 900", display: "swap" });
const geistMono = localFont({ src: "./fonts/GeistMonoVF.woff", variable: "--font-geist-mono", weight: "100 900", display: "swap" });
export const metadata: Metadata = { title: "Knowledge Grapht Studio", description: "Your courses, materials, and study workspace." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${geist.variable} ${geistMono.variable}`}><body>{children}</body></html>;
}
