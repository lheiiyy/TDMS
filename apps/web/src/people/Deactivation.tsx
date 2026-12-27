import { useState } from 'react';
import type { ApiError } from '../auth/client';
import { useAuth } from '../auth/useAuth';
import { usePaged } from '../admin/paging';
import { FailedState, LoadMore } from '../admin/ScreenFrame';
import { peopleWriteApi, type ApprovalItem } from './client';
import {
  approvalsOfSubject,
  canDecide,
  checkDeactivation,
  checkReason,
  decisionBody,
  type SubjectType,
} from './rules';
import { BTN, CARD, Field, FailureNote, Panel, PRIMARY, useReport } from './ui';

const STATUS_TEXT: Record<ApprovalItem['status'], string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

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

/** One request row with its decision form. No approve or reject button on one's own request. */
export function ApprovalCard({
  item,
  meUserId,
  onDecided,
}: {
  item: ApprovalItem;
  meUserId: string | undefined;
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
          <Field
            id={`remark-${item.id}`}
            label="Remark (required)"
            value={remark}
            error={problem}
            maxLength={520}
            onChange={setRemark}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              className={PRIMARY}
              onClick={() => void decide('approved')}
            >
              Approve deactivation
            </button>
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

/** The inbox: pending deactivation requests the API lets this approver see. */
export function DeactivationQueue({ canRequest }: { canRequest: boolean }) {
  const { state: auth } = useAuth();
  const meUserId = auth.status === 'signed-in' ? auth.user.user_id : undefined;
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
                .map((item) => (
                  <ApprovalCard
                    key={item.id}
                    item={item}
                    meUserId={meUserId}
                    onDecided={list.reload}
                  />
                ))}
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

/** The deactivation requests of one employee, for the profile (status and remark). */
export function EmployeeApprovals({ employeeId }: { employeeId: string }) {
  const list = usePaged(
    (cursor) => peopleWriteApi.approvals('pending', cursor),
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
          No pending deactivation request is listed for you.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {own.map((i) => (
            <li key={i.id} className="rounded-lg border border-card-line p-3 text-sm">
              {STATUS_TEXT[i.status]} · requested {i.created_at.slice(0, 10)}
            </li>
          ))}
        </ul>
      )}
      <LoadMore nextCursor={list.state.nextCursor} onMore={list.more} />
    </div>
  );
}
