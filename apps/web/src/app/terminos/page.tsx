import type { Metadata } from 'next';
import { TERMS_VERSION } from '@colectia/domain';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'Términos de uso · Colectia' };

export default function TermsPage() {
  return <LegalPage name="terminos" title="Términos de uso de Colectia" version={TERMS_VERSION} />;
}
