import type { Metadata, Viewport } from "next";
import { Geist, Inter, Roboto_Mono, Shantell_Sans } from "next/font/google";
import { THEME_SCRIPT } from "@/lib/themeScript";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });
const display = Shantell_Sans({ variable: "--font-display", subsets: ["latin"], display: "swap" });
// Two of the fonts for text on a board
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const robotoMono = Roboto_Mono({ variable: "--font-roboto-mono", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "DrawSync - Collaborative Whiteboard",
  description: "A shared whiteboard where everyone draws together and sees each change instantly",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "DrawSync" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8fd" },
    { media: "(prefers-color-scheme: dark)", color: "#141726" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // The script below adds the theme before React looks at the page
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body
        className={`${geistSans.variable} ${display.variable} ${inter.variable} ${robotoMono.variable} touch-manipulation`}
        style={{ overscrollBehavior: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
      >
        {children}
      </body>
    </html>
  );
}