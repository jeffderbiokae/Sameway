import { Muted } from '@/components/form-text';

/** "Saved copy from 07:42. Pull down or reopen to refresh." */
export function SavedNote({ savedAt }: { savedAt: string | null }) {
  if (!savedAt) return null;
  const date = new Date(savedAt);
  const when = `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)}`;
  return <Muted>{`Saved copy from ${when}. It updates when you are back online.`}</Muted>;
}
