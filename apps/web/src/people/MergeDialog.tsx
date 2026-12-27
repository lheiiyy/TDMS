import { useState } from 'react';
import type { ApiError } from '../auth/client';
import { peopleWriteApi, type MergeAnswer, type PersonRow } from './client';
import { checkReason, matchName, mergeBody, PERSON_ID } from './rules';
import { BTN, CARD, Field, FailureNote, PRIMARY, useReport } from './ui';

/** What the preview says moves to the survivor (ids only; never a value). */
export function MovesText({ moves }: { moves: MergeAnswer['moves'] }) {
  const parts = [
    moves.employee ? 'the employee record' : undefined,
    moves.user ? 'the user account' : undefined,
  ].filter((p): p is string => p !== undefined);
  return (
    <p className="text-sm">
      {parts.length === 0
        ? 'No employee record or user account moves.'
        : `Moves to the surviving person: ${parts.join(' and ')}.`}
    </p>
  );
}

/**
 * Merge by confirmation (D006): choose the survivor, read the preview, then confirm with a reason
 * and both row versions. The merged-away person is deactivated and linked, never deleted.
 */
export function MergeDialog({
  person,
  suggestions,
  onMerged,
  onCancel,
}: {
  person: PersonRow;
  /** Ids of persons the Admin may pick quickly (the matches of a duplicate check). */
  suggestions?: readonly string[];
  onMerged: () => void;
  onCancel: () => void;
}) {
  const report = useReport();
  const [intoId, setIntoId] = useState('');
  const [idProblem, setIdProblem] = useState<string | undefined>(undefined);
  const [preview, setPreview] = useState<MergeAnswer | undefined>(undefined);
  const [reason, setReason] = useState('');
  const [reasonProblem, setReasonProblem] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | undefined>(undefined);
  const [validationText, setValidationText] = useState<string | undefined>(undefined);

  const fail = (error: ApiError) => {
    report(error);
    // A VALIDATION on `into_id` is a rule of the merge (same person, both have an employee): its
    // message names no value, so it is shown as the API wrote it.
    const onInto = error.fields?.find((f) => f.path === 'into_id');
    setValidationText(error.code === 'VALIDATION' ? (onInto?.message ?? undefined) : undefined);
    setFailure(error);
  };

  const readPreview = async () => {
    setFailure(undefined);
    setValidationText(undefined);
    setPreview(undefined);
    if (!PERSON_ID.test(intoId.trim())) {
      setIdProblem('Enter the person ID of the survivor, for example PER-000001.');
      return;
    }
    setIdProblem(undefined);
    setBusy(true);
    const answer = await peopleWriteApi.merge(person.id, mergeBody(intoId));
    setBusy(false);
    if (answer.ok) setPreview(answer.data);
    else fail(answer.error);
  };

  const confirm = async () => {
    if (preview === undefined) return;
    const problem = checkReason(reason);
    setReasonProblem(problem);
    if (problem !== undefined) return;
    setBusy(true);
    setFailure(undefined);
    const answer = await peopleWriteApi.merge(
      person.id,
      // The survivor the Admin has read in the preview, never the field (it may hold another ID).
      mergeBody(preview.into.id, {
        reason,
        rowVersion: preview.from.row_version,
        intoRowVersion: preview.into.row_version,
      }),
    );
    setBusy(false);
    if (answer.ok) onMerged();
    else fail(answer.error);
  };

  return (
    <section aria-labelledby="merge-title" className={CARD}>
      <h2 id="merge-title" className="text-lg font-extrabold">
        Merge this person into another
      </h2>
      <p className="text-sm text-ink-secondary">
        This person is deactivated and linked to the one you choose. Nothing is deleted. Review the
        preview, then confirm.
      </p>
      {suggestions !== undefined && suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Possible matches">
          {suggestions.map((id) => (
            <button
              key={id}
              type="button"
              disabled={busy}
              className={`${BTN} disabled:opacity-60`}
              onClick={() => {
                setIntoId(id);
                setPreview(undefined);
              }}
            >
              Use {id}
            </button>
          ))}
        </div>
      )}
      <Field
        id="merge-into"
        label="Person ID to keep"
        value={intoId}
        error={idProblem}
        maxLength={20}
        locked={busy}
        onChange={(v) => {
          if (busy) return;
          setIntoId(v);
          setPreview(undefined);
        }}
      />
      <button type="button" disabled={busy} className={BTN} onClick={() => void readPreview()}>
        {busy && preview === undefined ? 'Checking' : 'Preview the merge'}
      </button>
      {validationText !== undefined && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {validationText}
        </p>
      )}
      {preview !== undefined && (
        <div className="flex flex-col gap-2" aria-live="polite">
          <p className="text-sm">
            <span className="font-semibold">{matchName(preview.from)}</span> ({preview.from.id})
            will be merged into <span className="font-semibold">{matchName(preview.into)}</span> (
            {preview.into.id}).
          </p>
          <MovesText moves={preview.moves} />
          <Field
            id="merge-reason"
            label="Reason for the merge"
            value={reason}
            error={reasonProblem}
            maxLength={520}
            onChange={setReason}
          />
          <button type="button" disabled={busy} className={PRIMARY} onClick={() => void confirm()}>
            {busy ? 'Merging' : 'Confirm the merge'}
          </button>
        </div>
      )}
      {validationText === undefined && <FailureNote error={failure} />}
      <button type="button" className={BTN} onClick={onCancel}>
        Cancel
      </button>
    </section>
  );
}
