import type { TemporaryPassword } from './client';

/**
 * FS-37: the temporary passwords of a `tdd_team` commit, shown once. The list comes from the commit answer and is held
 * in component state only: never in a URL, storage, log or error text, and no later read returns it. "I have noted
 * these" clears it, and leaving the batch screen clears it too.
 */
export function TemporaryPasswords({
  passwords,
  onDismiss,
}: {
  passwords: readonly TemporaryPassword[];
  onDismiss: () => void;
}) {
  return (
    <section
      aria-labelledby="passwords-title"
      className="flex flex-col gap-2 rounded-lg border-2 border-danger p-3"
    >
      <h2 id="passwords-title" className="text-lg font-extrabold">
        Temporary passwords
      </h2>
      <p role="alert" className="text-sm font-semibold text-danger">
        These passwords are shown only once. Note them now and give each one to its person
        privately. They cannot be shown again; an Admin can issue a new one later.
      </p>
      <ul className="flex flex-col gap-1 text-sm" aria-label="Temporary passwords">
        {passwords.map((p) => (
          <li key={p.user_id} className="break-all">
            {p.legacy_ref} · {p.user_id} ·{' '}
            <span className="font-mono font-bold">{p.temporary_password}</span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onDismiss}
        className="min-h-touch w-fit rounded-lg border border-transparent bg-brand px-4 text-sm font-semibold text-white"
      >
        I have noted these
      </button>
    </section>
  );
}
