import Link from "next/link";
import "./globals.css";

export const metadata = {
  title: "Globeia Orders",
  description: "Internal order tracking",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <nav>
            <Link href="/">Orders</Link>
            <Link href="/today">Today&apos;s top 10</Link>
            <Link href="/status">Check order status</Link>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
