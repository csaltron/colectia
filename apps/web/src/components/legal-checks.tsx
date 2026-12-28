import Link from 'next/link';
import type { LegalDocument } from '@colectia/domain';

const linkClass = 'text-primary underline';

const TEXT: Record<LegalDocument, React.ReactNode> = {
  terms: (
    <>
      Acepto los <Link href="/terminos" target="_blank" className={linkClass}>términos de uso</Link>.
    </>
  ),
  privacy: (
    <>
      Autorizo el tratamiento de mis datos para la gestión financiera del curso, según la{' '}
      <Link href="/privacidad" target="_blank" className={linkClass}>política de privacidad</Link>.
    </>
  ),
};

/** Una casilla por texto: aceptar los términos y autorizar el uso de datos son decisiones separadas. */
export function LegalChecks({ documents, checked, onChange }: { documents: LegalDocument[]; checked: LegalDocument[]; onChange: (next: LegalDocument[]) => void }) {
  return (
    <div className="flex flex-col gap-gutter-sm">
      {documents.map((d) => (
        <label key={d} className="flex items-start gap-gutter-sm text-body-md text-on-surface">
          <input
            type="checkbox"
            required
            checked={checked.includes(d)}
            onChange={(e) => onChange(e.target.checked ? [...checked, d] : checked.filter((c) => c !== d))}
            className="mt-1 accent-primary"
          />
          <span>{TEXT[d]}</span>
        </label>
      ))}
    </div>
  );
}
