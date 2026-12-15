import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Colectia',
  description: 'Organiza, administra y comparte con transparencia.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CL" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900">
        <header className="border-b bg-white">
          <div className="mx-auto max-w-4xl px-4 py-3 font-semibold">Colectia</div>
        </header>
        <main className="mx-auto max-w-4xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
