import { useEffect, useState, type FormEvent } from 'react';
import type { SpringRolloverPlan } from '../lib/adminWorkflows';
import { getDuesSourceLabel } from '../lib/dashboardMetrics';
import {
  executeSpringRollover,
  previewSpringRollover,
  type ClubMemberOption,
  type SpringRolloverResult,
} from '../lib/membershipApi';
import type { Term } from '../types/database';
import { SpotlightCard } from './SpotlightCard';

interface SpringRolloverModalProps {
  fallTerm: Term;
  springTerm: Term;
  clubMembers: ClubMemberOption[];
  onClose: () => void;
  onCompleted: (
    summary: SpringRolloverResult & { fallTermId: string; springTermId: string },
  ) => Promise<void>;
}

export function SpringRolloverModal({
  fallTerm,
  springTerm,
  clubMembers,
  onClose,
  onCompleted,
}: SpringRolloverModalProps) {
  const [loading, setLoading] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [plan, setPlan] = useState<SpringRolloverPlan | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');

  useEffect(() => {
    let mounted = true;

    void previewSpringRollover(fallTerm.id, springTerm.id, clubMembers)
      .then((nextPlan) => {
        if (mounted) {
          setPlan(nextPlan);
          setErrorMessage(null);
        }
      })
      .catch((err: unknown) => {
        if (mounted) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Failed to load Spring Rollover preview.',
          );
        }
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [fallTerm.id, springTerm.id, clubMembers]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !executing) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, executing]);

  const actionableCount = plan
    ? plan.toCreate.length + plan.toUpgrade.length
    : 0;
  const isConfirmed = confirmText.trim() === springTerm.id;
  const canExecute =
    !loading && !executing && plan !== null && actionableCount > 0 && isConfirmed;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plan || !canExecute) {
      return;
    }

    setExecuting(true);
    setErrorMessage(null);
    try {
      const result = await executeSpringRollover(springTerm.id, plan);
      await onCompleted({
        ...result,
        fallTermId: fallTerm.id,
        springTermId: springTerm.id,
      });
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Spring Rollover failed.',
      );
    } finally {
      setExecuting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !executing) {
          onClose();
        }
      }}
    >
      <SpotlightCard
        className="modal-dialog modal-dialog-lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rollover-modal-title"
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">
              {fallTerm.id} → {springTerm.id}
            </span>
            <h2 id="rollover-modal-title">Spring Rollover Dry-Run Preview</h2>
          </div>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Close Spring Rollover modal"
            disabled={executing}
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="modal-body">
          <p className="muted rollover-intro">
            Copies eligible <strong>Full Year</strong>, <strong>Exec</strong>,
            and <strong>Exempt</strong> members from{' '}
            <span className="tag-mono">{fallTerm.id}</span> into{' '}
            <span className="tag-mono">{springTerm.id}</span> without
            overwriting existing <code>Approved-Active</code> DSE statuses or
            already-<code>paid</code> rows.
          </p>

          {errorMessage && (
            <div className="alert alert-error" role="alert">
              {errorMessage}
            </div>
          )}

          {loading || !plan ? (
            <p className="loading-state">Calculating rollover preview…</p>
          ) : (
            <form className="rollover-form" onSubmit={handleSubmit}>
              <div className="rollover-stats">
                <div className="rollover-stat-box">
                  <span className="card-label">Create New Rows</span>
                  <strong className="rollover-stat-num">
                    {plan.toCreate.length}
                  </strong>
                </div>
                <div className="rollover-stat-box">
                  <span className="card-label">Upgrade Unpaid</span>
                  <strong className="rollover-stat-num">
                    {plan.toUpgrade.length}
                  </strong>
                </div>
                <div className="rollover-stat-box">
                  <span className="card-label">Skip Already Paid</span>
                  <strong className="rollover-stat-num">
                    {plan.toSkip.length}
                  </strong>
                </div>
              </div>

              <div className="rollover-sections">
                <section className="rollover-group">
                  <h3>
                    New Spring Rows to Create ({plan.toCreate.length})
                  </h3>
                  {plan.toCreate.length === 0 ? (
                    <p className="muted">None.</p>
                  ) : (
                    <ul className="rollover-list">
                      {plan.toCreate.map((item) => (
                        <li key={item.unc_email}>
                          <span className="member-name">{item.name}</span>{' '}
                          <span className="tag-mono">{item.unc_email}</span> ·{' '}
                          <code>not_present</code> · <code>paid</code> (
                          {getDuesSourceLabel(item.dues_source)})
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="rollover-group">
                  <h3>
                    Unpaid Spring Rows to Upgrade ({plan.toUpgrade.length})
                  </h3>
                  {plan.toUpgrade.length === 0 ? (
                    <p className="muted">None.</p>
                  ) : (
                    <ul className="rollover-list">
                      {plan.toUpgrade.map((item) => (
                        <li key={item.unc_email}>
                          <span className="member-name">{item.name}</span>{' '}
                          <span className="tag-mono">{item.unc_email}</span> ·
                          keep <code>{item.current_dse_status}</code> ·{' '}
                          <code>unpaid → paid</code> (
                          {getDuesSourceLabel(item.dues_source)})
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="rollover-group">
                  <h3>
                    Already-Paid / Exempt Spring Members Skipped (
                    {plan.toSkip.length})
                  </h3>
                  {plan.toSkip.length === 0 ? (
                    <p className="muted">None.</p>
                  ) : (
                    <ul className="rollover-list">
                      {plan.toSkip.map((item) => (
                        <li key={item.unc_email}>
                          <span className="member-name">{item.name}</span>{' '}
                          <span className="tag-mono">{item.unc_email}</span> ·{' '}
                          <code>{item.current_dse_status}</code> ·{' '}
                          <code>{item.current_dues_status}</code>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {actionableCount === 0 ? (
                <div className="alert alert-success">
                  Nothing to roll over — all eligible {fallTerm.id} members are
                  already cleared for dues in {springTerm.id}.
                </div>
              ) : (
                <label className="field rollover-confirm-field">
                  <span>
                    Type <span className="tag-mono">{springTerm.id}</span> to
                    confirm rollover
                  </span>
                  <input
                    type="text"
                    value={confirmText}
                    onChange={(event) => setConfirmText(event.target.value)}
                    placeholder={springTerm.id}
                    autoComplete="off"
                    disabled={executing}
                  />
                </label>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={executing}
                  onClick={onClose}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!canExecute}
                >
                  {executing ? 'Running Rollover…' : 'Run Rollover'}
                </button>
              </div>
            </form>
          )}
        </div>
      </SpotlightCard>
    </div>
  );
}
