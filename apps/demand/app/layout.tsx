import type { Metadata } from "next";
import "@/app/globals.css";
import "@/app/internal/bros-luminous.css";
import "@/app/internal/demand/dashboard.css";
import "./standalone.css";

export const metadata: Metadata = {
  title: "BROS DEMAND | Campaign overview",
  description: "Private BROS DEMAND read-only workspace.",
  robots: { index: false, follow: false },
};
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="en"><body>{children}</body></html>;
}
