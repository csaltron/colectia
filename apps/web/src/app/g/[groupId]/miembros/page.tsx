import { Suspense } from 'react';
import { Members } from './members';

async function Content({ params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  return <Members groupId={groupId} />;
}

export default function MembersPage(props: { params: Promise<{ groupId: string }> }) {
  return (
    <Suspense fallback={<p className="p-gutter-lg text-body-md text-on-surface-variant">Cargando…</p>}>
      <Content params={props.params} />
    </Suspense>
  );
}
