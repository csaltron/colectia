import type { Metadata } from 'next';
import { Instrument_Sans, Plus_Jakarta_Sans, Spline_Sans_Mono } from 'next/font/google';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-jakarta' });
const instrument = Instrument_Sans({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-instrument' });
const splineMono = Spline_Sans_Mono({ subsets: ['latin'], weight: ['500'], variable: '--font-spline-mono' });

export const metadata: Metadata = {
  title: 'Colectia',
  description: 'Organiza, administra y comparte con transparencia.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CL" className={`${jakarta.variable} ${instrument.variable} ${splineMono.variable} h-full antialiased`}>
      <body className="min-h-full font-body">{children}</body>
    </html>
  );
}
