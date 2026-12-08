import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Shoes & Bags | Business Management",
  description: "Internal operations workspace for a shoes and bags business.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
