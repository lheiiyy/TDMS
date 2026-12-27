import { useState } from 'react';
import { FailedState } from '../admin/ScreenFrame';
import { useLoad } from '../admin/useLoad';
import type { Capability } from '../auth/client';
import { canSee } from '../shell/capabilities';
import { peopleWriteApi, peopleApi, type MatchRow } from './client';
import { SensitiveValue } from './EmployeeProfile';
import { MergeDialog } from './MergeDialog';
import { PersonForm } from './PersonForm';
import { fullName, WRITE_PERM } from './rules';
import { BTN } from './ui';

/**
 * One person record (opened from a match, a new person or an employee profile): the fields as the
 * API returns them, with Edit (PERM-110) and Merge (PERM-114) shown only when the capability list
 * holds them. The API refuses everyone else anyway.
 */
export function PersonView({
  id,
  capabilities,
  onBack,
  onOpenPerson,
  onChanged,
}: {
  id: string;
  capabilities: readonly Capability[] | undefined;
  onBack: () => void;
  onOpenPerson: (personId: string) => void;
  onChanged: () => void;
}) {
  const person = useLoad(() => peopleApi.person(id), `person-view:${id}`);
  const [mode, setMode] = useState<'view' | 'edit' | 'merge'>('view');
  const [matches, setMatches] = useState<MatchRow[] | undefined>(undefined);
  const back = (
    <button type="button" onClick={onBack} className={BTN}>
      Back to the list
    </button>
  );
  if (person.state.status === 'loading')
    return (
      <p role="status" className="text-sm text-ink-muted">
        Loading
      </p>
    );
  if (person.state.status === 'error')
    return (
      <div className="flex flex-col gap-3">
        <FailedState
          error={person.state.error}
          text={person.state.error.status === 404 ? 'This person was not found.' : undefined}
          onRetry={person.reload}
        />
        {back}
      </div>
    );
  const p = person.state.data;
  if (mode === 'edit')
    return (
      <PersonForm
        person={p}
        onCancel={() => {
          // Read again: after a conflict the row on this screen (and its version) is out of date.
          setMode('view');
          person.reload();
        }}
        onSaved={() => {
          setMode('view');
          person.reload();
          onChanged();
        }}
        onOpenPerson={onOpenPerson}
      />
    );
  if (mode === 'merge')
    return (
      <MergeDialog
        person={p}
        suggestions={matches?.map((m) => m.id)}
        onCancel={() => {
          setMode('view');
          person.reload();
        }}
        onMerged={() => {
          setMode('view');
          person.reload();
          onChanged();
        }}
      />
    );
  const startMerge = async () => {
    // The matches are only suggestions for the survivor; a failed read leaves the field to type in.
    const found = await peopleWriteApi.duplicateCheck({
      first_name: p.first_name,
      last_name: p.last_name,
      mobile: p.mobile,
      birth_date: p.birth_date,
    });
    setMatches(found.ok ? found.data.possible_matches.filter((m) => m.id !== p.id) : undefined);
    setMode('merge');
  };
  return (
    <div className="flex flex-col gap-4">
      {back}
      <h2 className="text-xl font-extrabold">{fullName(p)}</h2>
      <dl>
        <SensitiveValue label="Mobile" value={p.mobile} />
        <SensitiveValue label="Birth date" value={p.birth_date} />
      </dl>
      <p className="text-sm">
        {p.merged_into_id !== null
          ? `Merged into ${p.merged_into_id}.`
          : p.is_active
            ? 'Person record: active.'
            : 'Person record: not active.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {canSee(capabilities, WRITE_PERM.person) && (
          <button
            type="button"
            className={BTN}
            onClick={() => {
              setMode('edit');
            }}
          >
            Edit person
          </button>
        )}
        {canSee(capabilities, WRITE_PERM.merge) && p.is_active && (
          <button
            type="button"
            className={BTN}
            onClick={() => {
              void startMerge();
            }}
          >
            Merge into another person
          </button>
        )}
      </div>
    </div>
  );
}
