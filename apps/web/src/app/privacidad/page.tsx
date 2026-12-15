import Link from 'next/link';
import { PRIVACY_POLICY_VERSION } from '@colectia/domain';

// BORRADOR: requiere revisión legal y definir el responsable del tratamiento antes de invitar apoderados reales.
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl p-gutter-lg flex flex-col gap-gutter-md text-body-lg text-on-surface">
      <p className="rounded-md bg-warning-container text-on-warning-container p-3 text-body-md">
        Borrador ({PRIVACY_POLICY_VERSION}). Pendiente de revisión legal antes del uso con familias reales.
      </p>
      <h1 className="font-headline text-headline-lg">Política de privacidad de Colectia</h1>
      <h2 className="font-headline font-semibold text-title-md">Responsable</h2>
      <p>[Por definir: persona o directiva responsable del tratamiento y su correo de contacto.]</p>
      <h2 className="font-headline font-semibold text-title-md">Qué datos tratamos</h2>
      <p>Nombre y correo de los miembros del curso, nombre visible de cada familia, los aportes y pagos registrados y los comprobantes que adjunte la tesorería. No pedimos RUT ni datos de los estudiantes.</p>
      <h2 className="font-headline font-semibold text-title-md">Para qué</h2>
      <p>Solo para administrar y transparentar las finanzas del curso. No vendemos ni compartimos datos con terceros, no mostramos publicidad y no usamos herramientas de seguimiento externas.</p>
      <h2 className="font-headline font-semibold text-title-md">Quién los ve</h2>
      <p>Los miembros del curso según su rol. Un apoderado ve los movimientos del curso y solo los aportes de su familia.</p>
      <h2 className="font-headline font-semibold text-title-md">Dónde se guardan</h2>
      <p>En servidores de Google Cloud en la región de Santiago de Chile.</p>
      <h2 className="font-headline font-semibold text-title-md">Tus derechos</h2>
      <p>Puedes pedir acceso, rectificación o eliminación de tus datos escribiendo al responsable. Los registros financieros del curso se conservan anonimizados para no romper la trazabilidad de las rendiciones.</p>
      <h2 className="font-headline font-semibold text-title-md">Marco legal</h2>
      <p>Ley 19.628 sobre protección de la vida privada. Desde el 15 de octubre de 2027, Ley 21.719 de protección de datos personales.</p>
      <Link href="/" className="text-primary underline">Volver</Link>
    </main>
  );
}
