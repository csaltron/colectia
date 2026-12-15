import { Suspense } from 'react';
import { Dashboard } from './dashboard';

async function Content({ params }: { params: Promise<{ groupId: string; periodId: string }> }) {
  const { groupId, periodId } = await params;
  return <Dashboard groupId={groupId} periodId={periodId} />;
}

export default function PeriodPage(props: { params: Promise<{ groupId: string; periodId: string }> }) {
  return (
    <Suspense fallback={<p className="p-gutter-lg text-body-md text-on-surface-variant">Cargando…</p>}>
      <Content params={props.params} />
    </Suspense>
  );
}
