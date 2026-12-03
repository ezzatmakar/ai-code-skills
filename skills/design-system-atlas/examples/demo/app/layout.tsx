import "./globals.css";
import "../styles/legacy.css";
import { Navbar } from "@/components/Navbar";

export const metadata = { title: "Acme Shop" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-paper text-ink antialiased">
        <Navbar />
        {children}
      </body>
    </html>
  );
}
