import type { Metadata } from 'next';
import { PRIVACY_POLICY_VERSION } from '@colectia/domain';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'Política de privacidad · Colectia' };

export default function PrivacyPage() {
  return <LegalPage name="privacidad" title="Política de privacidad de Colectia" version={PRIVACY_POLICY_VERSION} />;
}
