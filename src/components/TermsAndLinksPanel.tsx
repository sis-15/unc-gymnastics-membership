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

  // Add Term form
  const [newTermId, setNewTermId] = useState('');
  const [newTermName, setNewTermName] = useState('');
  const [newTermYear, setNewTermYear] = useState('');
  const [newTermStartDate, setNewTermStartDate] = useState('');

  // Inline Term editing
  const [editingTermId, setEditingTermId] = useState<string | null>(null);
  const [termDraft, setTermDraft] = useState<TermEditDraft | null>(null);

  // Add Dues Link form
  const [newLinkName, setNewLinkName] = useState('');
  const [newLinkCoverage, setNewLinkCoverage] = useState<PlanType>('semester');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkActive, setNewLinkActive] = useState(true);

  // Inline Dues Link editing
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
      `Switch active term to ${term.name} (${term.id})? The Officer Dashboard, DSE imports, DueFlow sync, and student check-in page will immediately target this term.`,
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
    <div className="terms-pricing-stack">
      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      {/* Term Manager */}
      <section className="subsection">
        <div className="subsection-header">
          <div>
            <h3>Term Manager</h3>
            <p className="muted">
              Manage academic terms, edit display details or start dates (used
              for DueFlow payment cutoffs), and switch the active term.
            </p>
          </div>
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
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => {
                const isActive = term.id === activeTermId;
                const isEditing = editingTermId === term.id && termDraft;

                return (
                  <tr key={term.id}>
                    <td>
                      <code>{term.id}</code>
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

                    <td>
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

                    <td>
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
                        <span className="badge badge-active">Active Term</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-small btn-secondary"
                          disabled={busyKey === `activate-${term.id}` || Boolean(isEditing)}
                          onClick={() => handleActivateTerm(term)}
                        >
                          Set Active
                        </button>
                      )}
                    </td>

                    <td>
                      <div className="row-actions">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-small btn-primary"
                              disabled={busyKey === `save-term-${term.id}`}
                              onClick={() => handleSaveTerm(term.id)}
                            >
                              {busyKey === `save-term-${term.id}`
                                ? 'Saving…'
                                : 'Save'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-small btn-secondary"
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
                            className="btn btn-small btn-secondary"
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

        <form className="add-term-form" onSubmit={handleCreateTerm}>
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
      <section className="subsection">
        <div className="subsection-header plans-header">
          <div>
            <h3>Dues Checkout Links</h3>
            <p className="muted">
              Manage DueFlow checkout links for{' '}
              <strong>{selectedTerm?.name ?? effectiveSelectedTermId}</strong>.
              DueFlow controls all pricing and late-fee schedules.
            </p>
          </div>

          <div className="plans-toolbar">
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
        </div>

        {plansForSelectedTerm.length === 0 ? (
          <p className="empty-state">
            No DueFlow links configured for {effectiveSelectedTermId} yet. The
            public check-in page falls back to the default link in{' '}
            <code>clubLinks.ts</code>.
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
                  <th>Actions</th>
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
                          <span className="badge badge-required">
                            {plan.coverage}
                          </span>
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
                          <code className="url-code">
                            {plan.base_checkout_url}
                          </code>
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
                            className={`badge ${
                              plan.is_active
                                ? 'badge-active'
                                : 'badge-neutral'
                            }`}
                          >
                            {plan.is_active ? 'Active' : 'Inactive'}
                          </span>
                        )}
                      </td>

                      <td>
                        <div className="row-actions">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-small btn-primary"
                                disabled={busyKey === `save-plan-${plan.id}`}
                                onClick={() => handleSavePlan(plan.id)}
                              >
                                {busyKey === `save-plan-${plan.id}`
                                  ? 'Saving…'
                                  : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-small btn-secondary"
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
                                className="btn btn-small btn-secondary"
                                onClick={() => startEditPlan(plan)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-small btn-secondary"
                                disabled={busyKey === `toggle-plan-${plan.id}`}
                                onClick={() => handleTogglePlanActive(plan)}
                              >
                                {plan.is_active ? 'Deactivate' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-small btn-danger"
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

        <form className="add-term-form" onSubmit={handleCreateLink}>
          <h4>Add Dues Link for {effectiveSelectedTermId}</h4>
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
              <span>Active (visible to students)</span>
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
