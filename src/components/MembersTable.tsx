import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { clubLinks, type ChatChannelConfig } from '../config/clubLinks';
import {
  getDseStatusTone,
  getDuesSourceTone,
  getDuesStatusTone,
  getExceptionBadgeTone,
  getInviteStatusTone,
  SEMANTIC_TONE_CLASSES,
} from '../config/statusStyles';
import {
  downloadCsvFile,
  getLocalDateStamp,
  serializeMainRosterCsv,
} from '../lib/csvUtils';
import {
  DUES_SOURCE_LABELS,
  DUES_SOURCE_OPTIONS,
  formatMemberEmailsForBcc,
  getDuesSourceLabel,
  getExceptionBadges,
  type RosterSortConfig,
  type RosterSortField,
} from '../lib/dashboardMetrics';
import type {
  CurrentTermMembership,
  DuesSource,
  DuesStatus,
  InviteChannel,
} from '../types/database';

interface MembersTableProps {
  members: CurrentTermMembership[];
  activeTermId: string;
  mode: 'exceptions' | 'all';
  emptyMessage: string;
  chatChannels?: readonly ChatChannelConfig[];
  filterToolbar?: ReactNode;
  sortConfig: RosterSortConfig;
  onSortChange: (field: RosterSortField) => void;
  onUpdateDuesStatus: (
    uncEmail: string,
    duesStatus: DuesStatus,
    duesSource?: DuesSource | null,
  ) => Promise<void>;
  onUpdateDuesSource: (uncEmail: string, duesSource: DuesSource) => Promise<void>;
  onToggleInvite: (
    uncEmail: string,
    field: InviteChannel,
    invited: boolean,
  ) => Promise<void>;
  onAddPaymentEmail: (
    uncEmail: string,
    currentPaymentEmails: string[],
    newEmail: string,
  ) => Promise<void>;
  onRemovePaymentEmail: (
    uncEmail: string,
    currentPaymentEmails: string[],
    emailToRemove: string,
  ) => Promise<void>;
  onOpenHistory: (member: CurrentTermMembership) => void;
}

const DUES_OPTIONS: readonly DuesStatus[] = ['unpaid', 'paid', 'exempt'];

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function getAriaSort(
  sortConfig: RosterSortConfig,
  field: RosterSortField,
): 'ascending' | 'descending' | 'none' {
  if (sortConfig.field !== field) {
    return 'none';
  }
  return sortConfig.direction === 'asc' ? 'ascending' : 'descending';
}

function getSortSymbol(
  sortConfig: RosterSortConfig,
  field: RosterSortField,
): string {
  if (sortConfig.field !== field) {
    return '↕';
  }
  return sortConfig.direction === 'asc' ? '↑' : '↓';
}

export function MembersTable({
  members,
  activeTermId,
  mode,
  emptyMessage,
  chatChannels = clubLinks.chatChannels,
  filterToolbar,
  sortConfig,
  onSortChange,
  onUpdateDuesStatus,
  onUpdateDuesSource,
  onToggleInvite,
  onAddPaymentEmail,
  onRemovePaymentEmail,
  onOpenHistory,
}: MembersTableProps) {
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [editingPaymentFor, setEditingPaymentFor] = useState<string | null>(
    null,
  );
  const [newPaymentEmail, setNewPaymentEmail] = useState('');
  const [rowError, setRowError] = useState<{
    email: string;
    message: string;
  } | null>(null);
  const [copiedState, setCopiedState] = useState<{
    count: number;
    text: string;
  } | null>(null);
  const [fallbackCopyText, setFallbackCopyText] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const emailList = formatMemberEmailsForBcc(members);
  const showCopiedConfirmation =
    copiedState !== null && copiedState.text === emailList.text;

  async function handleCopyEmails() {
    if (emailList.count === 0) {
      return;
    }

    const copied = await copyTextWithFallback(emailList.text);
    if (!copied) {
      setCopiedState(null);
      setFallbackCopyText(emailList.text);
      return;
    }

    setFallbackCopyText(null);
    setCopiedState({ count: emailList.count, text: emailList.text });

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedState(null);
      copyTimerRef.current = null;
    }, 2500);
  }

  async function runRowAction(
    uncEmail: string,
    fallbackMessage: string,
    fn: () => Promise<void>,
  ) {
    setBusyEmail(uncEmail);
    setRowError(null);
    try {
      await fn();
    } catch (err) {
      setRowError({
        email: uncEmail,
        message: err instanceof Error ? err.message : fallbackMessage,
      });
    } finally {
      setBusyEmail(null);
    }
  }

  async function handleDuesChange(
    member: CurrentTermMembership,
    nextStatus: DuesStatus,
  ) {
    const nextSource: DuesSource | null =
      nextStatus === 'paid' ? (member.dues_source ?? 'manual') : null;
    await runRowAction(
      member.unc_email,
      'Failed to update dues status.',
      () => onUpdateDuesStatus(member.unc_email, nextStatus, nextSource),
    );
  }

  async function handleDuesSourceChange(
    uncEmail: string,
    nextSource: DuesSource,
  ) {
    await runRowAction(uncEmail, 'Failed to update dues source.', () =>
      onUpdateDuesSource(uncEmail, nextSource),
    );
  }

  async function handleInviteToggle(
    uncEmail: string,
    field: InviteChannel,
    invited: boolean,
  ) {
    await runRowAction(uncEmail, 'Failed to update invite status.', () =>
      onToggleInvite(uncEmail, field, invited),
    );
  }

  async function handleAddEmailSubmit(
    event: FormEvent<HTMLFormElement>,
    member: CurrentTermMembership,
  ) {
    event.preventDefault();
    await runRowAction(member.unc_email, 'Failed to add payment email.', async () => {
      await onAddPaymentEmail(
        member.unc_email,
        member.payment_emails,
        newPaymentEmail,
      );
      setNewPaymentEmail('');
      setEditingPaymentFor(null);
    });
  }

  async function handleRemoveEmail(
    member: CurrentTermMembership,
    emailToRemove: string,
  ) {
    await runRowAction(member.unc_email, 'Failed to remove payment email.', () =>
      onRemovePaymentEmail(member.unc_email, member.payment_emails, emailToRemove),
    );
  }

  function handleExportCsv() {
    if (members.length === 0) {
      return;
    }
    const prefix = activeTermId || 'roster';
    const filename = `${prefix}-${mode === 'exceptions' ? 'exceptions' : 'roster'}-${getLocalDateStamp()}.csv`;
    downloadCsvFile(filename, serializeMainRosterCsv(members, chatChannels));
  }

  const controlsBar = (
    <div className="roster-controls-bar">
      {filterToolbar ?? <div />}
      <div className="copy-emails-wrap">
        <span className="copy-bcc-hint" title="Comma-separated for Gmail BCC">
          Gmail BCC
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-small tabular-cell"
          disabled={emailList.count === 0}
          title="Copy deduplicated @unc.edu emails formatted for Gmail BCC"
          onClick={handleCopyEmails}
        >
          {showCopiedConfirmation
            ? `Copied ${copiedState.count} emails`
            : `Copy Emails (${emailList.count})`}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          disabled={members.length === 0}
          title="Download currently filtered and sorted rows as CSV"
          onClick={handleExportCsv}
        >
          Export CSV
        </button>
      </div>
    </div>
  );

  const fallbackRow = fallbackCopyText !== null && (
    <div className="copy-fallback-row">
      <span className="muted">
        Clipboard unavailable — copy Gmail BCC list:
      </span>
      <input
        type="text"
        className="table-input"
        aria-label="Gmail BCC email list"
        value={fallbackCopyText}
        readOnly
        onFocus={(event) => event.currentTarget.select()}
      />
      <button
        type="button"
        className="btn-ghost"
        onClick={() => setFallbackCopyText(null)}
      >
        Dismiss
      </button>
    </div>
  );

  if (members.length === 0) {
    return (
      <>
        {controlsBar}
        <p className="empty-state">{emptyMessage}</p>
      </>
    );
  }

  return (
    <>
      {controlsBar}
      {fallbackRow}
      <div className="table-scroll">
        <table className="members-table">
          <thead>
            <tr>
              <th aria-sort={getAriaSort(sortConfig, 'name')}>
                <button
                  type="button"
                  className={`sort-header-btn ${
                    sortConfig.field === 'name' ? 'is-sorted' : ''
                  }`}
                  onClick={() => onSortChange('name')}
                >
                  <span>Member</span>
                  <span className="sort-indicator" aria-hidden="true">
                    {getSortSymbol(sortConfig, 'name')}
                  </span>
                </button>
              </th>
              <th>Status / Issues</th>
              <th aria-sort={getAriaSort(sortConfig, 'dse_status')}>
                <button
                  type="button"
                  className={`sort-header-btn ${
                    sortConfig.field === 'dse_status' ? 'is-sorted' : ''
                  }`}
                  onClick={() => onSortChange('dse_status')}
                >
                  <span>DSE Status</span>
                  <span className="sort-indicator" aria-hidden="true">
                    {getSortSymbol(sortConfig, 'dse_status')}
                  </span>
                </button>
              </th>
              <th aria-sort={getAriaSort(sortConfig, 'dues_status')}>
                <button
                  type="button"
                  className={`sort-header-btn ${
                    sortConfig.field === 'dues_status' ? 'is-sorted' : ''
                  }`}
                  onClick={() => onSortChange('dues_status')}
                >
                  <span>Dues Status</span>
                  <span className="sort-indicator" aria-hidden="true">
                    {getSortSymbol(sortConfig, 'dues_status')}
                  </span>
                </button>
              </th>
              <th>Invites</th>
              <th>Linked Payment Emails</th>
              <th className="th-actions">History</th>
            </tr>
          </thead>
        <tbody>
          {members.map((member) => {
            const badges = getExceptionBadges(member);
            const isBusy = busyEmail === member.unc_email;
            const isAddingEmail = editingPaymentFor === member.unc_email;
            const hasError = rowError?.email === member.unc_email;

            return (
              <tr key={member.id}>
                <td>
                  <div className="member-name">{member.name}</div>
                  <div className="member-email">{member.unc_email}</div>
                  {hasError && (
                    <div className="row-error" role="alert">
                      {rowError.message}
                    </div>
                  )}
                </td>

                <td>
                  <div className="status-stack">
                    {member.is_active ? (
                      <span
                        className={`status-pill ${SEMANTIC_TONE_CLASSES.emerald}`}
                      >
                        <span className="status-dot" aria-hidden="true" />
                        Active
                      </span>
                    ) : badges.length > 0 ? (
                      badges.map((badge) => (
                        <span
                          key={badge.kind}
                          className={`status-pill ${
                            SEMANTIC_TONE_CLASSES[
                              getExceptionBadgeTone(badge.kind)
                            ]
                          }`}
                        >
                          <span className="status-dot" aria-hidden="true" />
                          {badge.label}
                        </span>
                      ))
                    ) : (
                      <span
                        className={`status-pill ${SEMANTIC_TONE_CLASSES.slate}`}
                      >
                        <span className="status-dot" aria-hidden="true" />
                        {mode === 'exceptions' ? 'Needs review' : 'Inactive'}
                      </span>
                    )}
                  </div>
                </td>

                <td>
                  <span
                    className={`status-pill tag-mono ${
                      SEMANTIC_TONE_CLASSES[getDseStatusTone(member.dse_status)]
                    }`}
                  >
                    <span className="status-dot" aria-hidden="true" />
                    {member.dse_status}
                  </span>
                </td>

                <td>
                  <div className="dues-cell-stack">
                    <div className="dues-source-row">
                      <select
                        aria-label={`Dues status for ${member.name}`}
                        className="dues-select"
                        value={member.dues_status}
                        disabled={isBusy}
                        onChange={(event) =>
                          handleDuesChange(
                            member,
                            event.target.value as DuesStatus,
                          )
                        }
                      >
                        {DUES_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                      <span
                        className={`status-pill ${
                          SEMANTIC_TONE_CLASSES[
                            getDuesStatusTone(member.dues_status)
                          ]
                        }`}
                      >
                        <span className="status-dot" aria-hidden="true" />
                        {member.dues_status}
                      </span>
                    </div>

                    {member.dues_status === 'paid' && (
                      <div className="dues-source-row">
                        <span
                          className={`status-pill tag-dues-source ${
                            SEMANTIC_TONE_CLASSES[
                              getDuesSourceTone(member.dues_source)
                            ]
                          }`}
                        >
                          {getDuesSourceLabel(member.dues_source)}
                        </span>
                        <select
                          aria-label={`Dues source for ${member.name}`}
                          className="dues-source-select"
                          value={member.dues_source ?? ''}
                          disabled={isBusy}
                          onChange={(event) => {
                            const nextSource = event.target.value as
                              | DuesSource
                              | '';
                            if (nextSource) {
                              void handleDuesSourceChange(
                                member.unc_email,
                                nextSource,
                              );
                            }
                          }}
                        >
                          {!member.dues_source && (
                            <option value="" disabled>
                              Set source…
                            </option>
                          )}
                          {DUES_SOURCE_OPTIONS.map((source) => (
                            <option key={source} value={source}>
                              {DUES_SOURCE_LABELS[source]}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </td>

                <td>
                  <div className="invite-toggles">
                    {chatChannels.map((channel) => {
                      const invited = member[channel.inviteField];
                      const toneClass =
                        SEMANTIC_TONE_CLASSES[getInviteStatusTone(invited)];
                      return (
                        <button
                          key={channel.id}
                          type="button"
                          aria-pressed={invited}
                          className={`invite-toggle-btn ${toneClass} ${
                            invited ? 'is-invited' : ''
                          }`}
                          disabled={isBusy}
                          onClick={() =>
                            handleInviteToggle(
                              member.unc_email,
                              channel.inviteField,
                              !invited,
                            )
                          }
                        >
                          {invited ? (
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          ) : (
                            <span className="status-dot" aria-hidden="true" />
                          )}
                          {channel.label}
                        </button>
                      );
                    })}
                  </div>
                </td>

                <td>
                  <div className="payment-emails-cell">
                    <div className="email-chips">
                      {member.payment_emails.map((email) => (
                        <span key={email} className="email-chip">
                          {email}
                          <button
                            type="button"
                            className="chip-remove"
                            aria-label={`Remove ${email}`}
                            disabled={isBusy}
                            onClick={() => handleRemoveEmail(member, email)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>

                    {isAddingEmail ? (
                      <form
                        className="inline-email-form"
                        onSubmit={(event) => handleAddEmailSubmit(event, member)}
                      >
                        <input
                          type="email"
                          value={newPaymentEmail}
                          onChange={(event) =>
                            setNewPaymentEmail(event.target.value)
                          }
                          placeholder="parent@gmail.com"
                          aria-label={`New payment email for ${member.name}`}
                          required
                          autoFocus
                        />
                        <button
                          type="submit"
                          className="btn btn-small btn-primary"
                          disabled={isBusy}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-small btn-secondary"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingPaymentFor(null);
                            setNewPaymentEmail('');
                            setRowError(null);
                          }}
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="btn-link btn-small-link"
                        disabled={isBusy}
                        onClick={() => {
                          setEditingPaymentFor(member.unc_email);
                          setNewPaymentEmail('');
                          setRowError(null);
                        }}
                      >
                        + Link email
                      </button>
                    )}
                  </div>
                </td>

                <td className="td-actions">
                  <button
                    type="button"
                    className="btn-ghost btn-history"
                    title={`View audit history for ${member.name}`}
                    onClick={() => onOpenHistory(member)}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                      <path d="M3 3v5h5" />
                      <path d="M12 7v5l3 2" />
                    </svg>
                    <span>History</span>
                  </button>
                </td>
              </tr>
            );
          })}
          </tbody>
        </table>
      </div>
    </>
  );
}
