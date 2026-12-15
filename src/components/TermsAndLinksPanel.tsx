import { useMemo, useState, type FormEvent } from 'react';
import type {
  CreateTermInput,
  DuesPlanInput,
  UpdateTermInput,
} from '../lib/membershipApi';
import type { DuesPlan, PlanType, Term } from '../types/database';

interface TermsAndLinksPanelProps {
  activeTermId: string;
  terms: Term[];
  duesPlans: DuesPlan[];
  onCreateTerm: (input: CreateTermInput) => Promise<void>;
  onUpdateTerm: (termId: string, input: UpdateTermInput) => Promise<void>;
  onSetActiveTerm: (termId: string) => Promise<void>;
  onCreateDuesPlan: (input: DuesPlanInput) => Promise<void>;
  onUpdateDuesPlan: (
    planId: string,
    input: Partial<DuesPlanInput>,
  ) => Promise<void>;
  onDeleteDuesPlan: (planId: string) => Promise<void>;
}

interface TermEditDraft {
  name: string;
  academic_year: string;
  start_date: string;
}

interface PlanEditDraft {
  name: string;
  coverage: PlanType;
  base_checkout_url: string;
  is_active: boolean;
}

function ExternalLinkIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  );
}

export function TermsAndLinksPanel({
  activeTermId,
  terms,
  duesPlans,
  onCreateTerm,
  onUpdateTerm,
  onSetActiveTerm,
  onCreateDuesPlan,
  onUpdateDuesPlan,
  onDeleteDuesPlan,
}: TermsAndLinksPanelProps) {
  const [selectedTermId, setSelectedTermId] = useState<string>(activeTermId);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [newTermId, setNewTermId] = useState('');
  const [newTermName, setNewTermName] = useState('');
  const [newTermYear, setNewTermYear] = useState('');
  const [newTermStartDate, setNewTermStartDate] = useState('');

  const [editingTermId, setEditingTermId] = useState<string | null>(null);
  const [termDraft, setTermDraft] = useState<TermEditDraft | null>(null);

  const [newLinkName, setNewLinkName] = useState('');
  const [newLinkCoverage, setNewLinkCoverage] = useState<PlanType>('semester');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkActive, setNewLinkActive] = useState(true);

  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState<PlanEditDraft | null>(null);

  const effectiveSelectedTermId = useMemo(() => {
    if (terms.some((term) => term.id === selectedTermId)) {
      return selectedTermId;
    }
    return activeTermId;
  }, [terms, selectedTermId, activeTermId]);

  const selectedTerm = useMemo(
    () => terms.find((term) => term.id === effectiveSelectedTermId) ?? null,
    [terms, effectiveSelectedTermId],
  );

  const plansForSelectedTerm = useMemo(
    () =>
      duesPlans.filter((plan) => plan.term_id === effectiveSelectedTermId),
    [duesPlans, effectiveSelectedTermId],
  );

  async function runAction(key: string, fn: () => Promise<void>) {
    setBusyKey(key);
    setErrorMessage(null);
    try {
      await fn();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Operation failed.',
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction('create-term', async () => {
      const normalizedId = newTermId.trim().toUpperCase();
      await onCreateTerm({
        id: normalizedId,
        name: newTermName,
        academic_year: newTermYear || null,
        start_date: newTermStartDate || null,
      });
      setSelectedTermId(normalizedId);
      setNewTermId('');
      setNewTermName('');
      setNewTermYear('');
      setNewTermStartDate('');
    });
  }

  function startEditTerm(term: Term) {
    setEditingTermId(term.id);
    setTermDraft({
      name: term.name,
      academic_year: term.academic_year ?? '',
      start_date: term.start_date ?? '',
    });
    setErrorMessage(null);
  }

  async function handleSaveTerm(termId: string) {
    if (!termDraft) {
      return;
    }
    await runAction(`save-term-${termId}`, async () => {
      await onUpdateTerm(termId, {
        name: termDraft.name,
        academic_year: termDraft.academic_year || null,
        start_date: termDraft.start_date || null,
      });
      setEditingTermId(null);
      setTermDraft(null);
    });
  }

  async function handleActivateTerm(term: Term) {
    const confirmed = window.confirm(
      `Switch active term to ${term.name} (${term.id})? The Officer Dashboard, DSE imports, DueFlow sync, and check-in page will immediately target this term.`,
    );
    if (!confirmed) {
      return;
    }

    await runAction(`activate-${term.id}`, async () => {
      await onSetActiveTerm(term.id);
      setSelectedTermId(term.id);
    });
  }

  async function handleCreateLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction('create-link', async () => {
      await onCreateDuesPlan({
        term_id: effectiveSelectedTermId,
        name: newLinkName,
        coverage: newLinkCoverage,
        base_checkout_url: newLinkUrl,
        is_active: newLinkActive,
        sort_order: plansForSelectedTerm.length,
      });
      setNewLinkName('');
      setNewLinkCoverage('semester');
      setNewLinkUrl('');
      setNewLinkActive(true);
    });
  }

  function startEditPlan(plan: DuesPlan) {
    setEditingPlanId(plan.id);
    setPlanDraft({
      name: plan.name,
      coverage: plan.coverage,
      base_checkout_url: plan.base_checkout_url,
      is_active: plan.is_active,
    });
    setErrorMessage(null);
  }

  async function handleSavePlan(planId: string) {
    if (!planDraft) {
      return;
    }
    await runAction(`save-plan-${planId}`, async () => {
      await onUpdateDuesPlan(planId, {
        name: planDraft.name,
        coverage: planDraft.coverage,
        base_checkout_url: planDraft.base_checkout_url,
        is_active: planDraft.is_active,
      });
      setEditingPlanId(null);
      setPlanDraft(null);
    });
  }

  async function handleTogglePlanActive(plan: DuesPlan) {
    await runAction(`toggle-plan-${plan.id}`, async () => {
      await onUpdateDuesPlan(plan.id, { is_active: !plan.is_active });
    });
  }

  async function handleDeletePlan(plan: DuesPlan) {
    const confirmed = window.confirm(
      `Delete "${plan.name}" from ${plan.term_id}?`,
    );
    if (!confirmed) {
      return;
    }
    await runAction(`delete-plan-${plan.id}`, async () => {
      await onDeleteDuesPlan(plan.id);
    });
  }

  return (
    <div className="terms-links-stack">
      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      {/* Term Manager */}
      <section className="subsection-flat">
        <div className="subsection-header">
          <h3>Terms</h3>
        </div>

        <div className="table-scroll">
          <table className="members-table">
            <thead>
              <tr>
                <th>Term ID</th>
                <th>Display Name</th>
                <th>Academic Year</th>
                <th>Start Date</th>
                <th>Status</th>
                <th className="th-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => {
                const isActive = term.id === activeTermId;
                const isEditing = editingTermId === term.id && termDraft;

                return (
                  <tr key={term.id}>
                    <td>
                      <span className="tag-mono">{term.id}</span>
                    </td>

                    <td>
                      {isEditing ? (
                        <input
                          type="text"
                          className="table-input"
                          aria-label={`Display name for ${term.id}`}
                          value={termDraft.name}
                          onChange={(e) =>
                            setTermDraft({ ...termDraft, name: e.target.value })
                          }
                          required
                        />
                      ) : (
                        <strong className="member-name">{term.name}</strong>
                      )}
                    </td>

                    <td className="tabular-cell">
                      {isEditing ? (
                        <input
                          type="text"
                          className="table-input table-input-sm"
                          aria-label={`Academic year for ${term.id}`}
                          value={termDraft.academic_year}
                          placeholder="2027-2028"
                          onChange={(e) =>
                            setTermDraft({
                              ...termDraft,
                              academic_year: e.target.value,
                            })
                          }
                        />
                      ) : (
                        term.academic_year ?? '—'
                      )}
                    </td>

                    <td className="tabular-cell">
                      {isEditing ? (
                        <input
                          type="date"
                          className="date-input"
                          aria-label={`Start date for ${term.id}`}
                          value={termDraft.start_date}
                          onChange={(e) =>
                            setTermDraft({
                              ...termDraft,
                              start_date: e.target.value,
                            })
                          }
                        />
                      ) : (
                        term.start_date ?? '—'
                      )}
                    </td>

                    <td>
                      {isActive ? (
                        <span className="status-indicator status-active">
                          <span className="status-dot" aria-hidden="true" />
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost btn-ghost-primary"
                          disabled={
                            busyKey === `activate-${term.id}` ||
                            Boolean(isEditing)
                          }
                          onClick={() => handleActivateTerm(term)}
                        >
                          Set Active
                        </button>
                      )}
                    </td>

                    <td className="td-actions">
                      <div className="row-actions">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              className="btn-ghost btn-ghost-primary"
                              disabled={busyKey === `save-term-${term.id}`}
                              onClick={() => handleSaveTerm(term.id)}
                            >
                              {busyKey === `save-term-${term.id}`
                                ? 'Saving…'
                                : 'Save'}
                            </button>
                            <button
                              type="button"
                              className="btn-ghost"
                              disabled={busyKey === `save-term-${term.id}`}
                              onClick={() => {
                                setEditingTermId(null);
                                setTermDraft(null);
                              }}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn-ghost"
                            onClick={() => startEditTerm(term)}
                          >
                            Edit
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <form className="inline-add-block" onSubmit={handleCreateTerm}>
          <h4>Add Term</h4>
          <div className="compact-term-grid">
            <label className="field">
              <span>Term ID</span>
              <input
                type="text"
                value={newTermId}
                onChange={(e) => setNewTermId(e.target.value)}
                placeholder="2027-FALL"
                required
              />
            </label>
            <label className="field">
              <span>Display Name</span>
              <input
                type="text"
                value={newTermName}
                onChange={(e) => setNewTermName(e.target.value)}
                placeholder="Fall 2027"
                required
              />
            </label>
            <label className="field">
              <span>Academic Year</span>
              <input
                type="text"
                value={newTermYear}
                onChange={(e) => setNewTermYear(e.target.value)}
                placeholder="2027-2028"
              />
            </label>
            <label className="field">
              <span>Start Date</span>
              <input
                type="date"
                value={newTermStartDate}
                onChange={(e) => setNewTermStartDate(e.target.value)}
              />
            </label>
          </div>
          <div className="import-actions">
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={busyKey === 'create-term'}
            >
              {busyKey === 'create-term' ? 'Adding…' : '+ Add Term'}
            </button>
          </div>
        </form>
      </section>

      {/* Dues Checkout Links Manager */}
      <section className="subsection-flat">
        <div className="plans-header">
          <div>
            <h3>Dues Checkout Links</h3>
            <p className="muted">
              DueFlow links for{' '}
              <strong>{selectedTerm?.name ?? effectiveSelectedTermId}</strong>
            </p>
          </div>

          <select
            aria-label="Select term for dues links"
            className="dues-select"
            value={effectiveSelectedTermId}
            onChange={(e) => {
              setSelectedTermId(e.target.value);
              setEditingPlanId(null);
              setPlanDraft(null);
            }}
          >
            {terms.map((term) => (
              <option key={term.id} value={term.id}>
                {term.name} ({term.id})
                {term.id === activeTermId ? ' — Active' : ''}
              </option>
            ))}
          </select>
        </div>

        {plansForSelectedTerm.length === 0 ? (
          <p className="empty-state">
            No links configured for {effectiveSelectedTermId}. Default{' '}
            <span className="tag-mono">clubLinks.ts</span> fallback is active.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="members-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Coverage</th>
                  <th>Checkout URL</th>
                  <th>Status</th>
                  <th className="th-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {plansForSelectedTerm.map((plan) => {
                  const isEditing = editingPlanId === plan.id && planDraft;

                  return (
                    <tr key={plan.id}>
                      <td>
                        {isEditing ? (
                          <input
                            type="text"
                            className="table-input"
                            aria-label={`Link name for ${plan.name}`}
                            value={planDraft.name}
                            onChange={(e) =>
                              setPlanDraft({
                                ...planDraft,
                                name: e.target.value,
                              })
                            }
                            required
                          />
                        ) : (
                          <strong className="member-name">{plan.name}</strong>
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <select
                            aria-label={`Coverage for ${plan.name}`}
                            className="dues-select"
                            value={planDraft.coverage}
                            onChange={(e) =>
                              setPlanDraft({
                                ...planDraft,
                                coverage: e.target.value as PlanType,
                              })
                            }
                          >
                            <option value="semester">semester</option>
                            <option value="annual">annual</option>
                          </select>
                        ) : (
                          <span className="tag-mono">{plan.coverage}</span>
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <input
                            type="url"
                            className="table-input table-input-url"
                            aria-label={`Checkout URL for ${plan.name}`}
                            value={planDraft.base_checkout_url}
                            onChange={(e) =>
                              setPlanDraft({
                                ...planDraft,
                                base_checkout_url: e.target.value,
                              })
                            }
                            required
                          />
                        ) : (
                          <a
                            href={plan.base_checkout_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="checkout-url-link"
                            title={plan.base_checkout_url}
                          >
                            <span className="checkout-url-text">
                              {plan.base_checkout_url}
                            </span>
                            <ExternalLinkIcon />
                          </a>
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <label className="inline-checkbox">
                            <input
                              type="checkbox"
                              checked={planDraft.is_active}
                              onChange={(e) =>
                                setPlanDraft({
                                  ...planDraft,
                                  is_active: e.target.checked,
                                })
                              }
                            />
                            <span>Active</span>
                          </label>
                        ) : (
                          <span
                            className={`status-indicator ${
                              plan.is_active
                                ? 'status-active'
                                : 'status-inactive'
                            }`}
                          >
                            <span className="status-dot" aria-hidden="true" />
                            {plan.is_active ? 'Active' : 'Inactive'}
                          </span>
                        )}
                      </td>

                      <td className="td-actions">
                        <div className="row-actions">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                className="btn-ghost btn-ghost-primary"
                                disabled={busyKey === `save-plan-${plan.id}`}
                                onClick={() => handleSavePlan(plan.id)}
                              >
                                {busyKey === `save-plan-${plan.id}`
                                  ? 'Saving…'
                                  : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                disabled={busyKey === `save-plan-${plan.id}`}
                                onClick={() => {
                                  setEditingPlanId(null);
                                  setPlanDraft(null);
                                }}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn-ghost"
                                onClick={() => startEditPlan(plan)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                disabled={busyKey === `toggle-plan-${plan.id}`}
                                onClick={() => handleTogglePlanActive(plan)}
                              >
                                {plan.is_active ? 'Deactivate' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost btn-ghost-danger"
                                disabled={busyKey === `delete-plan-${plan.id}`}
                                onClick={() => handleDeletePlan(plan)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <form className="inline-add-block" onSubmit={handleCreateLink}>
          <h4>Add Dues Link</h4>
          <div className="compact-link-grid">
            <label className="field">
              <span>Name</span>
              <input
                type="text"
                value={newLinkName}
                onChange={(e) => setNewLinkName(e.target.value)}
                placeholder="Semester Dues"
                required
              />
            </label>
            <label className="field">
              <span>Coverage</span>
              <select
                className="form-select"
                value={newLinkCoverage}
                onChange={(e) =>
                  setNewLinkCoverage(e.target.value as PlanType)
                }
              >
                <option value="semester">semester</option>
                <option value="annual">annual</option>
              </select>
            </label>
            <label className="field field-wide">
              <span>DueFlow Checkout URL</span>
              <input
                type="url"
                value={newLinkUrl}
                onChange={(e) => setNewLinkUrl(e.target.value)}
                placeholder="https://club-gymnastics...dueflow.co/shop/..."
                required
              />
            </label>
          </div>
          <div className="import-actions">
            <label className="inline-checkbox">
              <input
                type="checkbox"
                checked={newLinkActive}
                onChange={(e) => setNewLinkActive(e.target.checked)}
              />
              <span>Active</span>
            </label>
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={busyKey === 'create-link'}
            >
              {busyKey === 'create-link' ? 'Adding…' : '+ Add Link'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
