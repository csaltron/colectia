import Link from 'next/link';
import { AuthFrame } from '@/components/auth-frame';
import { buttonPrimary } from '@/components/ui';

export default function Home() {
  return (
    <AuthFrame>
      <p className="text-body-lg text-on-surface">Finanzas, aportes y rendiciones de tu curso en un solo lugar.</p>
      <Link href="/login" className={`${buttonPrimary} w-full`}>
        Entrar a mi curso
      </Link>
    </AuthFrame>
  );
}
