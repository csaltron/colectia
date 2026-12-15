import Link from 'next/link';

export default function Home() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Organiza, administra y comparte con transparencia.</h1>
      <p className="text-slate-600">Finanzas, aportes y rendiciones de tu curso en un solo lugar.</p>
      <Link href="/login" className="inline-block rounded bg-slate-900 px-4 py-2 text-white">
        Ingresar
      </Link>
    </section>
  );
}
