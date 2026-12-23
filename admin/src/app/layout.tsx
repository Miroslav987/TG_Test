import "./globals.css";
import type { Metadata, Viewport } from "next";
import { isManager } from "@standup/shared";
import Shell from "../components/Shell";
import Toaster from "../components/Toaster";
import { getCurrentUser, getSession } from "../lib/auth";

export const metadata: Metadata = { title: { default: "Standup", template: "%s · Standup" } };
export const viewport: Viewport = { themeColor: "#10292d", viewportFit: "cover" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const isWebApp = (await getSession())?.isWebApp;

  return (
    <html lang="ru">
      <body>
        <Shell
          user={user && { name: user.name, access: user.isAdmin ? "admin" : isManager(user) ? "manager" : "user" }}
          canLogOut={!isWebApp}
        >
          {children}
        </Shell>
        <Toaster />
      </body>
    </html>
  );
}
