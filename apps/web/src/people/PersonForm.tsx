import { useEffect, useRef, useState } from 'react';
import { peopleWriteApi, type MatchRow, type PersonRow } from './client';
import type { ApiError } from '../auth/client';
import {
  checkPersonForm,
  checkReason,
  createBody,
  duplicateBody,
  EMPTY_PERSON_FORM,
  formFromPerson,
  hasChanges,
  matchName,
  problemsFromApi,
  updateBody,
  type FormProblems,
  type PersonFormValues,
} from './rules';
import { BTN, CARD, Field, FailureNote, Panel, PRIMARY, useReport } from './ui';

/**
 * The match prompt (D006). Shows each possible match by name and active flag (never a mobile or a
 * birth date), lets the Admin open the existing person, and, when creating, confirm "different
 * person" with a written reason. Pure view: props in, markup out.
 */
export function MatchPrompt({
  matches,
  mode,
  reason,
  reasonProblem,
  busy,
  onReason,
  onOpen,
  onConfirm,
  onCancel,
}: {
  matches: readonly MatchRow[];
  /** `create` offers the override; `info` (the edit form) only shows the matches. */
  mode: 'create' | 'info';
  reason: string;
  reasonProblem?: string | undefined;
  busy: boolean;
  onReason: (value: string) => void;
  onOpen: (personId: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The prompt opens below the form, off screen on a phone: focus brings it into view, and a
    // keyboard or screen reader user lands on it. A new answer (new `matches`) does so again.
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'center' });
  }, [matches]);
  return (
    <section aria-labelledby="match-title" className={CARD}>
      <div role="alert" className="flex flex-col gap-3">
        <h2
          ref={heading}
          id="match-title"
          tabIndex={-1}
          className="text-lg font-extrabold outline-none"
        >
          {matches.length === 0 ? 'No possible duplicate found' : 'Possible duplicate'}
        </h2>
        {matches.length > 0 && (
          <p className="text-sm text-ink-secondary">
            {matches.length === 1 ? 'This person looks' : 'These people look'} like the one you
            entered. Open the existing record, or confirm that this is a different person.
          </p>
        )}
      </div>
      <ul className="flex flex-col gap-2">
        {matches.map((m) => (
          <li
            key={m.id}
            className="flex flex-col gap-2 rounded-lg border border-card-line p-3 text-sm md:flex-row md:items-center md:justify-between"
          >
            <span>
              <span className="block font-semibold">{matchName(m)}</span>
              <span className="block text-ink-secondary">
                {m.id} · {m.is_active ? 'Active' : 'Not active'}
              </span>
            </span>
            <button
              type="button"
              className={BTN}
              onClick={() => {
                onOpen(m.id);
              }}
            >
              Open existing person
            </button>
          </li>
        ))}
      </ul>
      {mode === 'create' && matches.length > 0 && (
        <div className="flex flex-col gap-2">
          <Field
            id="override-reason"
            label="Why is this a different person?"
            value={reason}
            error={reasonProblem}
            maxLength={520}
            onChange={onReason}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={PRIMARY} onClick={onConfirm}>
              {busy ? 'Saving' : 'This is a different person'}
            </button>
            <button type="button" className={BTN} onClick={onCancel}>
              Change what I entered
            </button>
          </div>
        </div>
      )}
      {(mode === 'info' || matches.length === 0) && (
        <button type="button" className={BTN} onClick={onCancel}>
          Close
        </button>
      )}
    </section>
  );
}

/** Create (with the match prompt on a possible duplicate) or edit a person. System Admin only; the API decides. */
export function PersonForm({
  person,
  onSaved,
  onCancel,
  onOpenPerson,
}: {
  /** Absent: create. Present: edit that person. */
  person?: PersonRow;
  onSaved: (person: PersonRow) => void;
  onCancel: () => void;
  onOpenPerson: (personId: string) => void;
}) {
  const report = useReport();
  const original = person === undefined ? EMPTY_PERSON_FORM : formFromPerson(person);
  const [values, setValues] = useState<PersonFormValues>(original);
  const [problems, setProblems] = useState<FormProblems>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [matches, setMatches] = useState<MatchRow[] | undefined>(undefined);
  const [reason, setReason] = useState('');
  const [reasonProblem, setReasonProblem] = useState<string | undefined>(undefined);
  const closeMatches = () => {
    setMatches(undefined);
    setReason('');
    setReasonProblem(undefined);
  };
  const set = (key: keyof PersonFormValues) => (value: string) => {
    if (busy) return;
    setValues({ ...values, [key]: value });
    // D006: the matches and the override reason belong to the values that were checked. After an
    // edit of a checked field (names, mobile, birth date) the server must check again.
    if (key in duplicateBody(values)) closeMatches();
  };

  const fail = (error: ApiError) => {
    report(error);
    if (error.code === 'VALIDATION') setProblems(problemsFromApi(error));
    setFailure(error);
  };
  const readMatches = async (): Promise<boolean> => {
    const found = await peopleWriteApi.duplicateCheck(duplicateBody(values));
    if (!found.ok) {
      fail(found.error);
      return false;
    }
    setMatches(found.data.possible_matches.filter((m) => m.id !== person?.id));
    return true;
  };

  const submit = async () => {
    setFailure(undefined);
    setNotice(undefined);
    const local = checkPersonForm(values);
    setProblems(local);
    if (Object.keys(local).length > 0) return;
    setBusy(true);
    if (person === undefined) {
      const saved = await peopleWriteApi.createPerson(createBody(values));
      if (saved.ok) onSaved(saved.data);
      else if (saved.error.code === 'CONFLICT') await readMatches();
      else fail(saved.error);
    } else {
      const body = updateBody(original, values, person.row_version);
      if (!hasChanges(body)) {
        setNotice('Nothing was changed.');
      } else {
        const saved = await peopleWriteApi.updatePerson(person.id, body);
        if (saved.ok) onSaved(saved.data);
        else fail(saved.error);
      }
    }
    setBusy(false);
  };

  const confirmDifferent = async () => {
    const problem = checkReason(reason);
    setReasonProblem(problem);
    if (problem !== undefined) return;
    setBusy(true);
    setFailure(undefined);
    const saved = await peopleWriteApi.createPerson(createBody(values, reason));
    if (saved.ok) onSaved(saved.data);
    else fail(saved.error);
    setBusy(false);
  };

  const checkDuplicates = async () => {
    setFailure(undefined);
    const local = checkPersonForm(values);
    setProblems(local);
    if (Object.keys(local).length > 0) return;
    setBusy(true);
    await readMatches();
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <Panel
        titleId="person-form-title"
        title={person === undefined ? 'New person' : 'Edit person'}
        onSubmit={() => {
          void submit();
        }}
      >
        <Field
          id="pf-first"
          label="First name"
          value={values.first_name}
          locked={busy}
          error={problems.first_name}
          maxLength={80}
          onChange={set('first_name')}
        />
        <Field
          id="pf-middle"
          label="Middle name (optional)"
          value={values.middle_name}
          locked={busy}
          error={problems.middle_name}
          maxLength={80}
          onChange={set('middle_name')}
        />
        <Field
          id="pf-last"
          label="Last name"
          value={values.last_name}
          locked={busy}
          error={problems.last_name}
          maxLength={80}
          onChange={set('last_name')}
        />
        <Field
          id="pf-suffix"
          label="Suffix (optional)"
          value={values.suffix}
          locked={busy}
          error={problems.suffix}
          maxLength={20}
          onChange={set('suffix')}
        />
        <Field
          id="pf-mobile"
          label="Mobile"
          value={values.mobile}
          locked={busy}
          error={problems.mobile}
          maxLength={20}
          onChange={set('mobile')}
        />
        <Field
          id="pf-birth"
          label="Birth date (optional)"
          type="date"
          value={values.birth_date}
          locked={busy}
          error={problems.birth_date}
          onChange={set('birth_date')}
        />
        <FailureNote error={failure} />
        {notice !== undefined && (
          <p role="status" className="text-sm text-ink-secondary">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={PRIMARY}>
            {busy ? 'Saving' : person === undefined ? 'Create person' : 'Save changes'}
          </button>
          {person !== undefined && (
            <button
              type="button"
              disabled={busy}
              className={BTN}
              onClick={() => {
                void checkDuplicates();
              }}
            >
              Check for duplicates
            </button>
          )}
          <button type="button" className={BTN} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </Panel>
      {matches !== undefined && (
        <MatchPrompt
          matches={matches}
          mode={person === undefined ? 'create' : 'info'}
          reason={reason}
          reasonProblem={reasonProblem ?? problems.reason}
          busy={busy}
          onReason={setReason}
          onOpen={onOpenPerson}
          onConfirm={() => {
            void confirmDifferent();
          }}
          onCancel={closeMatches}
        />
      )}
    </div>
  );
}
