import { useState } from 'react';
import type { ApiError, SessionUser } from '../auth/client';
import { useAuth } from '../auth/useAuth';
import { usePaged } from '../admin/paging';
import { useLoad } from '../admin/useLoad';
import { FailedState, LoadMore } from '../admin/ScreenFrame';
import { peopleApi, peopleWriteApi, type ApprovalItem } from './client';
import {
  approvalsOfSubject,
  canApprove,
  canDecide,
  checkDeactivation,
  checkReason,
  decisionBody,
  isOwnRecord,
  type SubjectType,
} from './rules';
import { BTN, CARD, Field, FailureNote, Panel, PRIMARY, useReport } from './ui';

const STATUS_TEXT: Record<ApprovalItem['status'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

type Me = Pick<SessionUser, 'user_id' | 'hr_employee_no'>;

/** One line: the status, the dates, who decided, and the reason (pending) or the remark (decided). */
function requestSummary(i: ApprovalItem): string {
  const parts = [STATUS_TEXT[i.status], `requested ${i.created_at.slice(0, 10)}`];
  if (i.decided_at !== null)
    parts.push(
      `decided ${i.decided_at.slice(0, 10)}${i.decided_by === null ? '' : ` by ${i.decided_by}`}`,
    );
  if (i.remark !== null && i.remark !== '')
    parts.push(`${i.status === 'pending' ? 'Reason' : 'Remark'}: ${i.remark}`);
  return parts.join(' · ');
}

/**
 * Request the deactivation of an employee (the id comes from the open record) or of a TDD user
 * (the id is typed). A sent request can be withdrawn here, in this visit: the approvals inbox
 * never lists a person's own requests (rule AR-15), so there is no later list to withdraw from.
 */
export function DeactivationRequest({
  subjectType,
  subjectId,
  subjectLabel,
  onChanged,
}: {
  subjectType: SubjectType;
  /** Fixed for an employee; empty for a user, who is typed. */
  subjectId: string;
  subjectLabel?: string;
  onChanged?: () => void;
}) {
  const report = useReport();
  const [typedId, setTypedId] = useState('');
  const [reason, setReason] = useState('');
  const [problems, setProblems] = useState<{ subject?: string; reason?: string }>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | undefined>(undefined);
  const [sent, setSent] = useState<ApprovalItem | undefined>(undefined);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawProblem, setWithdrawProblem] = useState<string | undefined>(undefined);
  const [withdrawn, setWithdrawn] = useState(false);
  const id = subjectType === 'user' ? typedId : subjectId;
  const title = subjectType === 'user' ? 'Request a user deactivation' : 'Request deactivation';

  const send = async () => {
    setFailure(undefined);
    const checked = checkDeactivation(subjectType, id, reason);
    if (!checked.ok) {
      setProblems({ subject: checked.problems.subject, reason: checked.problems.reason });
      return;
    }
    setProblems({});
    setBusy(true);
    const answer = await peopleWriteApi.requestDeactivation(checked.body);
    setBusy(false);
    if (answer.ok) {
      setSent(answer.data);
      onChanged?.();
    } else {
      report(answer.error);
      setFailure(answer.error);
    }
  };
  const withdraw = async () => {
    if (sent === undefined) return;
    const problem = checkReason(withdrawReason);
    setWithdrawProblem(problem);
    if (problem !== undefined) return;
    setBusy(true);
    setFailure(undefined);
    const answer = await peopleWriteApi.withdrawDeactivation(sent.id, {
      reason: withdrawReason.trim(),
    });
    setBusy(false);
    if (answer.ok) {
      setWithdrawn(true);
      onChanged?.();
    } else {
      report(answer.error);
      setFailure(answer.error);
    }
  };

  if (sent !== undefined) {
    return (
      <section aria-labelledby="deact-sent" className={CARD}>
        <h3 id="deact-sent" className="font-bold">
          {withdrawn ? 'Request withdrawn' : 'Request sent'}
        </h3>
        <p role="status" className="text-sm">
          {withdrawn
            ? 'The request was withdrawn. Nothing was deactivated.'
            : 'Another System Admin decides this request. You cannot approve your own request.'}
        </p>
        {!withdrawn && (
          <>
            <Field
              id="withdraw-reason"
              label="Reason to withdraw"
              value={withdrawReason}
              error={withdrawProblem}
              maxLength={520}
              onChange={setWithdrawReason}
            />
            <button type="button" disabled={busy} className={BTN} onClick={() => void withdraw()}>
              {busy ? 'Withdrawing' : 'Withdraw the request'}
            </button>
          </>
        )}
        <FailureNote error={failure} />
      </section>
    );
  }
  return (
    <Panel titleId={`deact-${subjectType}`} title={title} onSubmit={() => void send()}>
      {subjectType === 'user' ? (
        <Field
          id="deact-user-id"
          label="User ID"
          value={typedId}
          error={problems.subject}
          maxLength={12}
          onChange={setTypedId}
        />
      ) : (
        subjectLabel !== undefined && <p className="text-sm">{subjectLabel}</p>
      )}
      <Field
        id={`deact-reason-${subjectType}`}
        label="Reason"
        value={reason}
        error={problems.reason}
        maxLength={520}
        onChange={setReason}
      />
      <FailureNote error={failure} />
      <button type="submit" disabled={busy} className={PRIMARY}>
        {busy ? 'Sending' : 'Send the request'}
      </button>
    </Panel>
  );
}

/**
 * One request row with its decision form. No approve or reject button on a request the viewer
 * raised, and no approve button on a request about the viewer's own record.
 */
export function ApprovalCard({
  item,
  meUserId,
  ownRecord,
  onRetrySubject,
  onDecided,
}: {
  item: ApprovalItem;
  meUserId: string | undefined;
  /** Is the request about the viewer's own record? Undefined while that is not known: no Approve. */
  ownRecord: boolean | undefined;
  /** Set when the subject could not be read, so the check can be tried again. */
  onRetrySubject?: (() => void) | undefined;
  onDecided: () => void;
}) {
  const report = useReport();
  const [remark, setRemark] = useState('');
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | undefined>(undefined);
  const decide = async (decision: 'approved' | 'rejected') => {
    const checked = decisionBody(item, decision, remark);
    if (!checked.ok) {
      setProblem(checked.problem);
      return;
    }
    setProblem(undefined);
    setBusy(true);
    setFailure(undefined);
    const answer = await peopleWriteApi.decide(item.id, checked.body);
    setBusy(false);
    if (answer.ok) onDecided();
    else {
      report(answer.error);
      setFailure(answer.error);
    }
  };
  const own = item.status === 'pending' && meUserId !== undefined && item.requested_by === meUserId;
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-card-line bg-surface p-3 text-sm">
      <span className="font-semibold">
        {item.subject_type === 'users' ? 'User' : 'Employee'} {item.subject_id}
      </span>
      <span className="text-ink-secondary">
        {STATUS_TEXT[item.status]} · requested {item.created_at.slice(0, 10)}
        {item.remark !== null && item.remark !== '' ? ` · ${item.remark}` : ''}
      </span>
      {own && (
        <span className="text-ink-secondary">
          You raised this request. Another System Admin decides it.
        </span>
      )}
      {canDecide(item, meUserId) && (
        <div className="flex flex-col gap-2">
          {ownRecord === true && (
            <span className="text-ink-secondary">
              This request is about your own record. Another System Admin approves it.
            </span>
          )}
          {onRetrySubject !== undefined && (
            <span role="alert" className="flex flex-col gap-2 text-ink-secondary">
              The employee could not be read, so this request cannot be approved here yet.
              <button type="button" className={BTN} onClick={onRetrySubject}>
                Try again
              </button>
            </span>
          )}
          <Field
            id={`remark-${item.id}`}
            label="Remark (required)"
            value={remark}
            error={problem}
            maxLength={520}
            onChange={setRemark}
          />
          <div className="flex flex-wrap gap-2">
            {canApprove(item, meUserId, ownRecord) && (
              <button
                type="button"
                disabled={busy}
                className={PRIMARY}
                onClick={() => void decide('approved')}
              >
                Approve deactivation
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              className={BTN}
              onClick={() => void decide('rejected')}
            >
              Reject
            </button>
          </div>
          <FailureNote error={failure} />
        </div>
      )}
    </li>
  );
}

/** A request about an employee: reads the employee to know whether it is the viewer's own record. */
function EmployeeApprovalCard({
  item,
  me,
  onDecided,
}: {
  item: ApprovalItem;
  me: Me | undefined;
  onDecided: () => void;
}) {
  const employee = useLoad(
    () => peopleApi.employee(item.subject_id),
    `approval-subject:${item.subject_id}`,
  );
  const hrNo = employee.state.status === 'ready' ? employee.state.data.hr_employee_no : undefined;
  return (
    <ApprovalCard
      item={item}
      meUserId={me?.user_id}
      ownRecord={isOwnRecord(item, me, hrNo)}
      onRetrySubject={employee.state.status === 'error' ? employee.reload : undefined}
      onDecided={onDecided}
    />
  );
}

/** The inbox: pending deactivation requests the API lets this approver see. */
export function DeactivationQueue({ canRequest }: { canRequest: boolean }) {
  const { state: auth } = useAuth();
  const me = auth.status === 'signed-in' ? auth.user : undefined;
  const list = usePaged((cursor) => peopleWriteApi.approvals('pending', cursor), 'deactivations');
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-extrabold">Deactivation requests</h2>
      {list.state.status === 'loading' && (
        <p role="status" className="text-sm text-ink-muted">
          Loading
        </p>
      )}
      {list.state.status === 'error' && (
        <FailedState error={list.state.error} onRetry={list.reload} />
      )}
      {list.state.status === 'ready' && (
        <>
          {list.state.data.filter((i) => i.kind === 'EMPLOYEE_DEACTIVATION').length === 0 ? (
            <p className="text-sm text-ink-secondary">
              There are no pending deactivation requests.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {list.state.data
                .filter((i) => i.kind === 'EMPLOYEE_DEACTIVATION')
                .map((item) =>
                  item.subject_type === 'users' ? (
                    <ApprovalCard
                      key={item.id}
                      item={item}
                      meUserId={me?.user_id}
                      ownRecord={isOwnRecord(item, me, undefined)}
                      onDecided={list.reload}
                    />
                  ) : (
                    <EmployeeApprovalCard
                      key={item.id}
                      item={item}
                      me={me}
                      onDecided={list.reload}
                    />
                  ),
                )}
            </ul>
          )}
          <LoadMore nextCursor={list.state.nextCursor} onMore={list.more} />
        </>
      )}
      {canRequest && (
        <DeactivationRequest subjectType="user" subjectId="" onChanged={list.reload} />
      )}
    </div>
  );
}

/** The deactivation requests of one employee with their decisions, for the profile (every status). */
export function EmployeeApprovals({ employeeId }: { employeeId: string }) {
  const list = usePaged(
    (cursor) => peopleWriteApi.approvals(undefined, cursor),
    `approvals:${employeeId}`,
  );
  if (list.state.status === 'loading')
    return (
      <p role="status" className="text-sm text-ink-muted">
        Loading requests
      </p>
    );
  if (list.state.status === 'error')
    return (
      <p role="alert" className="text-sm text-ink-secondary">
        The deactivation requests could not be shown.{' '}
        <button type="button" onClick={list.reload} className={BTN}>
          Try again
        </button>
      </p>
    );
  const own = approvalsOfSubject(list.state.data, employeeId);
  return (
    <div className="flex flex-col gap-2">
      {own.length === 0 ? (
        <p className="text-sm text-ink-secondary">
          {list.state.nextCursor === undefined
            ? 'No deactivation request is listed for you.'
            : 'No deactivation request is in the records loaded so far.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {own.map((i) => (
            <li key={i.id} className="rounded-lg border border-card-line p-3 text-sm">
              {requestSummary(i)}
            </li>
          ))}
        </ul>
      )}
      <LoadMore nextCursor={list.state.nextCursor} onMore={list.more} />
    </div>
  );
}
