import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'aaa-test',
  description: 'Next.js web application starter for aaa-test.',
  openGraph: {
    title: 'aaa-test',
    description: 'Next.js web application starter for aaa-test.',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-stone-50 font-sans text-stone-950 antialiased selection:bg-stone-900 selection:text-stone-50">
        {children}
      </body>
    </html>
  );
}
