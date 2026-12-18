import { useState } from 'react';
import { SEMANTIC_TONE_CLASSES } from '../config/statusStyles';
import type {
  CurrentTermMembership,
  UnmatchedPayment,
} from '../types/database';

interface UnmatchedPaymentsPanelProps {
  payments: UnmatchedPayment[];
  members: CurrentTermMembership[];
  onLinkToMember: (
    payment: UnmatchedPayment,
    member: CurrentTermMembership,
  ) => Promise<void>;
}

function formatPaidAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatAmount(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) {
    return '—';
  }
  return `$${amount.toFixed(2)}`;
}

export function UnmatchedPaymentsPanel({
  payments,
  members,
  onLinkToMember,
}: UnmatchedPaymentsPanelProps) {
  const [selectedMemberByPayment, setSelectedMemberByPayment] = useState<
    Record<string, string>
  >({});
  const [linkingPaymentId, setLinkingPaymentId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  if (payments.length === 0) {
    return null;
  }

  async function handleLink(payment: UnmatchedPayment) {
    const selectedEmail = selectedMemberByPayment[payment.id];
    const member = members.find((m) => m.unc_email === selectedEmail);
    if (!member) {
      setLinkError('Select a member before linking.');
      return;
    }

    setLinkingPaymentId(payment.id);
    setLinkError(null);
    try {
      await onLinkToMember(payment, member);
    } catch (err) {
      setLinkError(
        err instanceof Error ? err.message : 'Failed to link payment.',
      );
    } finally {
      setLinkingPaymentId(null);
    }
  }

  return (
    <div className="unmatched-section">
      <div className="unmatched-header">
        <h3>Unmatched DueFlow Payments ({payments.length})</h3>
        <span className={`status-pill ${SEMANTIC_TONE_CLASSES.rose}`}>
          <span className="status-dot" aria-hidden="true" />
          Needs linking
        </span>
      </div>

      {linkError && (
        <div className="alert alert-error" role="alert">
          {linkError}
        </div>
      )}

      <div className="table-scroll">
        <table className="members-table">
          <thead>
            <tr>
              <th>Payer Email</th>
              <th>Amount</th>
              <th>Plan</th>
              <th>Paid Date</th>
              <th>Link to Member</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((payment) => {
              const selectedEmail = selectedMemberByPayment[payment.id] ?? '';
              const isBusy = linkingPaymentId === payment.id;

              return (
                <tr key={payment.id}>
                  <td>
                    <span className="tag-mono">{payment.payer_email}</span>
                  </td>
                  <td className="tabular-cell">
                    {formatAmount(payment.amount_paid)}
                  </td>
                  <td>{payment.plan_type ?? '—'}</td>
                  <td className="tabular-cell">
                    {formatPaidAt(payment.paid_at)}
                  </td>
                  <td>
                    <div className="link-payment-controls">
                      <select
                        aria-label={`Select member for ${payment.payer_email}`}
                        className="dues-select member-link-select"
                        value={selectedEmail}
                        disabled={isBusy || members.length === 0}
                        onChange={(event) =>
                          setSelectedMemberByPayment((prev) => ({
                            ...prev,
                            [payment.id]: event.target.value,
                          }))
                        }
                      >
                        <option value="">
                          {members.length === 0
                            ? 'No members in term'
                            : 'Select member…'}
                        </option>
                        {members.map((member) => (
                          <option
                            key={member.unc_email}
                            value={member.unc_email}
                          >
                            {member.name} ({member.unc_email})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        className="btn btn-small btn-primary"
                        disabled={isBusy || !selectedEmail}
                        onClick={() => handleLink(payment)}
                      >
                        {isBusy ? 'Linking…' : 'Link to Member'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
