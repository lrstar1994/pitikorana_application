import type { Metadata } from "next";
import "./globals.css";
import "./access.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: "PITIK’ORANA — FJKM Falimanjaka",
  description:
    "Pilote bilingue de collecte et de vérification généalogique pour la FJKM Falimanjaka.",
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: "PITIK’ORANA — FJKM Falimanjaka",
    description: "Fanisana marina · Rohy voatahiry · Taranaka mifankatia",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "PITIK’ORANA ho an’ny FJKM Falimanjaka" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "PITIK’ORANA — FJKM Falimanjaka",
    description: "Fanisana marina · Rohy voatahiry · Taranaka mifankatia",
    images: ["/og.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="mg" translate="no">
      <body>{children}</body>
    </html>
  );
}
