import { useMemo, useState, type FormEvent } from 'react';
import {
  formatDuesAmount,
  formatIncreaseDate,
  resolveActivePlanPrice,
} from '../lib/duesPricing';
import type { CreateTermInput, DuesPlanInput } from '../lib/membershipApi';
import type { DuesPlan, PlanType, Term } from '../types/database';

interface TermsAndPricingPanelProps {
  activeTermId: string;
  terms: Term[];
  duesPlans: DuesPlan[];
  onCreateTerm: (input: CreateTermInput) => Promise<void>;
  onUpdateTermStartDate: (
    termId: string,
    startDate: string | null,
  ) => Promise<void>;
  onSetActiveTerm: (termId: string) => Promise<void>;
  onCreateDuesPlan: (input: DuesPlanInput) => Promise<void>;
  onUpdateDuesPlan: (
    planId: string,
    input: Partial<DuesPlanInput>,
  ) => Promise<void>;
  onDeleteDuesPlan: (planId: string) => Promise<void>;
}

interface PlanDraft {
  name: string;
  coverage: PlanType;
  base_amount: string;
  late_amount: string;
  increase_after_weeks: string;
  increase_date_override: string;
  base_checkout_url: string;
  late_checkout_url: string;
  sort_order: string;
  is_active: boolean;
}

function emptyPlanDraft(nextSortOrder = 0): PlanDraft {
  return {
    name: '',
    coverage: 'semester',
    base_amount: '',
    late_amount: '',
    increase_after_weeks: '',
    increase_date_override: '',
    base_checkout_url: '',
    late_checkout_url: '',
    sort_order: String(nextSortOrder),
    is_active: true,
  };
}

function planToDraft(plan: DuesPlan): PlanDraft {
  return {
    name: plan.name,
    coverage: plan.coverage,
    base_amount: String(plan.base_amount),
    late_amount: plan.late_amount === null ? '' : String(plan.late_amount),
    increase_after_weeks:
      plan.increase_after_weeks === null
        ? ''
        : String(plan.increase_after_weeks),
    increase_date_override: plan.increase_date_override ?? '',
    base_checkout_url: plan.base_checkout_url,
    late_checkout_url: plan.late_checkout_url ?? '',
    sort_order: String(plan.sort_order),
    is_active: plan.is_active,
  };
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid numeric value: "${raw}"`);
  }
  return num;
}

function draftToPlanInput(termId: string, draft: PlanDraft): DuesPlanInput {
  const name = draft.name.trim();
  const baseCheckoutUrl = draft.base_checkout_url.trim();
  const baseAmount = parseOptionalNumber(draft.base_amount);

  if (!name) {
    throw new Error('Plan name is required.');
  }
  if (baseAmount === null) {
    throw new Error('Base amount is required.');
  }
  if (!baseCheckoutUrl) {
    throw new Error('Base checkout URL is required.');
  }

  const lateAmount = parseOptionalNumber(draft.late_amount);
  const increaseAfterWeeks = parseOptionalNumber(draft.increase_after_weeks);
  const sortOrder = parseOptionalNumber(draft.sort_order) ?? 0;

  return {
    term_id: termId,
    name,
    coverage: draft.coverage,
    base_amount: baseAmount,
    late_amount: lateAmount,
    increase_after_weeks:
      increaseAfterWeeks === null ? null : Math.round(increaseAfterWeeks),
    increase_date_override: draft.increase_date_override.trim() || null,
    base_checkout_url: baseCheckoutUrl,
    late_checkout_url: draft.late_checkout_url.trim() || null,
    is_active: draft.is_active,
    sort_order: Math.round(sortOrder),
  };
}

function formatPlanPreview(
  plan: DuesPlan,
  termStartDate: string | null,
): string {
  const resolved = resolveActivePlanPrice(plan, termStartDate);
  const current = formatDuesAmount(resolved.currentAmount);

  if (
    !resolved.isLatePrice &&
    resolved.nextIncreaseDate &&
    resolved.nextAmount !== null
  ) {
    return `Active now: ${current} · Increases to ${formatDuesAmount(resolved.nextAmount)} on ${formatIncreaseDate(resolved.nextIncreaseDate)}`;
  }

  if (resolved.isLatePrice) {
    return `Active now: ${current} (late price active)`;
  }

  return `Active now: ${current} (fixed price)`;
}

interface PlanFormFieldsProps {
  draft: PlanDraft;
  onChange: (next: PlanDraft) => void;
  submitLabel: string;
  busy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel?: () => void;
}

function PlanFormFields({
  draft,
  onChange,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: PlanFormFieldsProps) {
  return (
    <form className="pricing-form" onSubmit={onSubmit}>
      <div className="form-grid">
        <label className="field">
          <span>Plan Name</span>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
            placeholder="Semester Dues"
            required
          />
        </label>

        <label className="field">
          <span>Coverage</span>
          <select
            className="form-select"
            value={draft.coverage}
            onChange={(e) =>
              onChange({ ...draft, coverage: e.target.value as PlanType })
            }
          >
            <option value="semester">semester</option>
            <option value="annual">annual</option>
          </select>
        </label>

        <label className="field">
          <span>Base Amount ($)</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={draft.base_amount}
            onChange={(e) =>
              onChange({ ...draft, base_amount: e.target.value })
            }
            placeholder="45"
            required
          />
        </label>

        <label className="field">
          <span>Late Amount ($)</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={draft.late_amount}
            onChange={(e) =>
              onChange({ ...draft, late_amount: e.target.value })
            }
            placeholder="50 (optional)"
          />
        </label>

        <label className="field">
          <span>Increase After Weeks</span>
          <input
            type="number"
            min="0"
            step="1"
            value={draft.increase_after_weeks}
            onChange={(e) =>
              onChange({ ...draft, increase_after_weeks: e.target.value })
            }
            placeholder="3"
          />
        </label>

        <label className="field">
          <span>Override Increase Date</span>
          <input
            type="date"
            value={draft.increase_date_override}
            onChange={(e) =>
              onChange({ ...draft, increase_date_override: e.target.value })
            }
          />
        </label>

        <label className="field field-wide">
          <span>Base DueFlow Checkout URL</span>
          <input
            type="url"
            value={draft.base_checkout_url}
            onChange={(e) =>
              onChange({ ...draft, base_checkout_url: e.target.value })
            }
            placeholder="https://club-gymnastics...dueflow.co/shop/..."
            required
          />
        </label>

        <label className="field field-wide">
          <span>Late DueFlow Checkout URL (optional)</span>
          <input
            type="url"
            value={draft.late_checkout_url}
            onChange={(e) =>
              onChange({ ...draft, late_checkout_url: e.target.value })
            }
            placeholder="Falls back to Base URL if blank"
          />
        </label>

        <label className="field">
          <span>Sort Order</span>
          <input
            type="number"
            step="1"
            value={draft.sort_order}
            onChange={(e) => onChange({ ...draft, sort_order: e.target.value })}
          />
        </label>

        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={draft.is_active}
            onChange={(e) =>
              onChange({ ...draft, is_active: e.target.checked })
            }
          />
          <span>Active (visible to students)</span>
        </label>
      </div>

      <div className="import-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function TermsAndPricingPanel({
  activeTermId,
  terms,
  duesPlans,
  onCreateTerm,
  onUpdateTermStartDate,
  onSetActiveTerm,
  onCreateDuesPlan,
  onUpdateDuesPlan,
  onDeleteDuesPlan,
}: TermsAndPricingPanelProps) {
  const [selectedTermId, setSelectedTermId] = useState<string>(activeTermId);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Term drafts
  const [newTermId, setNewTermId] = useState('');
  const [newTermName, setNewTermName] = useState('');
  const [newTermYear, setNewTermYear] = useState('');
  const [newTermStartDate, setNewTermStartDate] = useState('');
  const [startDateEdits, setStartDateEdits] = useState<Record<string, string>>(
    {},
  );

  // Plan drafts
  const [showAddPlan, setShowAddPlan] = useState(false);
  const [newPlanDraft, setNewPlanDraft] = useState<PlanDraft>(() =>
    emptyPlanDraft(duesPlans.length),
  );
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editPlanDraft, setEditPlanDraft] = useState<PlanDraft | null>(null);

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

  async function handleSaveStartDate(term: Term) {
    const edited = startDateEdits[term.id] ?? term.start_date ?? '';
    await runAction(`save-date-${term.id}`, async () => {
      await onUpdateTermStartDate(term.id, edited || null);
      setStartDateEdits((prev) => {
        const next = { ...prev };
        delete next[term.id];
        return next;
      });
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

  async function handleCreatePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction('create-plan', async () => {
      const input = draftToPlanInput(effectiveSelectedTermId, newPlanDraft);
      await onCreateDuesPlan(input);
      setShowAddPlan(false);
      setNewPlanDraft(emptyPlanDraft(plansForSelectedTerm.length + 1));
    });
  }

  async function handleUpdatePlan(
    event: FormEvent<HTMLFormElement>,
    planId: string,
  ) {
    event.preventDefault();
    if (!editPlanDraft) {
      return;
    }
    await runAction(`edit-plan-${planId}`, async () => {
      const input = draftToPlanInput(effectiveSelectedTermId, editPlanDraft);
      await onUpdateDuesPlan(planId, input);
      setEditingPlanId(null);
      setEditPlanDraft(null);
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
              Manage academic terms, edit term start dates (used for DueFlow
              payment cutoffs and weekly price increases), and switch the active
              term.
            </p>
          </div>
        </div>

        <div className="table-scroll">
          <table className="members-table">
            <thead>
              <tr>
                <th>Term ID</th>
                <th>Name</th>
                <th>Academic Year</th>
                <th>Start Date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => {
                const isActive = term.id === activeTermId;
                const currentStartDate =
                  startDateEdits[term.id] ?? term.start_date ?? '';
                const isDateDirty =
                  startDateEdits[term.id] !== undefined &&
                  startDateEdits[term.id] !== (term.start_date ?? '');

                return (
                  <tr key={term.id}>
                    <td>
                      <code>{term.id}</code>
                    </td>
                    <td>
                      <strong className="member-name">{term.name}</strong>
                    </td>
                    <td>{term.academic_year ?? '—'}</td>
                    <td>
                      <div className="inline-date-edit">
                        <input
                          type="date"
                          aria-label={`Start date for ${term.id}`}
                          className="date-input"
                          value={currentStartDate}
                          onChange={(e) =>
                            setStartDateEdits((prev) => ({
                              ...prev,
                              [term.id]: e.target.value,
                            }))
                          }
                        />
                        {isDateDirty && (
                          <button
                            type="button"
                            className="btn btn-small btn-primary"
                            disabled={busyKey === `save-date-${term.id}`}
                            onClick={() => handleSaveStartDate(term)}
                          >
                            Save
                          </button>
                        )}
                      </div>
                    </td>
                    <td>
                      {isActive ? (
                        <span className="badge badge-active">Active Term</span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-small btn-secondary"
                          disabled={busyKey === `activate-${term.id}`}
                          onClick={() => handleActivateTerm(term)}
                        >
                          Set Active
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <form className="add-term-form" onSubmit={handleCreateTerm}>
          <h4>Create New Term</h4>
          <div className="form-grid">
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
              <span>Name</span>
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
              {busyKey === 'create-term' ? 'Creating…' : '+ Create Term'}
            </button>
          </div>
        </form>
      </section>

      {/* Dues Plans Manager */}
      <section className="subsection">
        <div className="subsection-header plans-header">
          <div>
            <h3>Dues Plans Manager</h3>
            <p className="muted">
              Configure checkout links and scheduled price increases for{' '}
              <strong>{selectedTerm?.name ?? effectiveSelectedTermId}</strong>
              {selectedTerm?.start_date
                ? ` (starts ${selectedTerm.start_date})`
                : ' (no start date set yet)'}
              .
            </p>
          </div>

          <div className="plans-toolbar">
            <select
              aria-label="Select term for dues plans"
              className="dues-select"
              value={effectiveSelectedTermId}
              onChange={(e) => {
                setSelectedTermId(e.target.value);
                setEditingPlanId(null);
                setEditPlanDraft(null);
              }}
            >
              {terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name} ({term.id})
                  {term.id === activeTermId ? ' — Active' : ''}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-primary btn-small"
              onClick={() => {
                setShowAddPlan((prev) => !prev);
                setNewPlanDraft(emptyPlanDraft(plansForSelectedTerm.length));
              }}
            >
              {showAddPlan ? 'Close Form' : '+ Add Dues Plan'}
            </button>
          </div>
        </div>

        {showAddPlan && (
          <div className="plan-editor-box">
            <h4>Add Dues Plan for {effectiveSelectedTermId}</h4>
            <PlanFormFields
              draft={newPlanDraft}
              onChange={setNewPlanDraft}
              submitLabel="Add Plan"
              busy={busyKey === 'create-plan'}
              onSubmit={handleCreatePlan}
              onCancel={() => setShowAddPlan(false)}
            />
          </div>
        )}

        {plansForSelectedTerm.length === 0 ? (
          <p className="empty-state">
            No dues plans configured for {effectiveSelectedTermId} yet. The
            public page will fall back to the default DueFlow link until a plan
            is added.
          </p>
        ) : (
          <div className="plans-list">
            {plansForSelectedTerm.map((plan) => {
              const isEditing = editingPlanId === plan.id && editPlanDraft;
              const previewText = formatPlanPreview(
                plan,
                selectedTerm?.start_date ?? null,
              );

              return (
                <article key={plan.id} className="plan-card">
                  {isEditing ? (
                    <>
                      <h4>Edit {plan.name}</h4>
                      <PlanFormFields
                        draft={editPlanDraft}
                        onChange={setEditPlanDraft}
                        submitLabel="Save Plan"
                        busy={busyKey === `edit-plan-${plan.id}`}
                        onSubmit={(e) => handleUpdatePlan(e, plan.id)}
                        onCancel={() => {
                          setEditingPlanId(null);
                          setEditPlanDraft(null);
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <div className="plan-card-top">
                        <div className="plan-title-group">
                          <strong className="member-name">{plan.name}</strong>
                          <span className="badge badge-required">
                            {plan.coverage}
                          </span>
                          <span
                            className={`badge ${
                              plan.is_active
                                ? 'badge-active'
                                : 'badge-neutral'
                            }`}
                          >
                            {plan.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </div>

                        <div className="plan-actions">
                          <button
                            type="button"
                            className="btn btn-small btn-secondary"
                            onClick={() => {
                              setEditingPlanId(plan.id);
                              setEditPlanDraft(planToDraft(plan));
                            }}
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
                        </div>
                      </div>

                      <div className="plan-preview-badge">{previewText}</div>

                      <div className="plan-meta-urls">
                        <div>
                          <span className="muted">Base URL:</span>{' '}
                          <code className="url-code">
                            {plan.base_checkout_url}
                          </code>
                        </div>
                        {plan.late_checkout_url && (
                          <div>
                            <span className="muted">Late URL:</span>{' '}
                            <code className="url-code">
                              {plan.late_checkout_url}
                            </code>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
