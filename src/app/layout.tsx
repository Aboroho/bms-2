import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Marché · Business Manager", description: "The operating system for your shoes and bags business." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
