import { Suspense } from 'react';
import { AuditLogView } from './audit-log';

async function Content({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  return <AuditLogView groupId={groupId} />;
}

export default function AuditPage(props: { params: Promise<{ groupId: string }> }) {
  return (
    <Suspense fallback={<p className="p-gutter-lg text-body-md text-on-surface-variant">Cargando…</p>}>
      <Content params={props.params} />
    </Suspense>
  );
}
