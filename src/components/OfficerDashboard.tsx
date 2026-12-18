import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  evaluateSpringRolloverGate,
} from '../lib/adminWorkflows';
import {
  computeDashboardSummary,
  countRosterPresets,
  filterMembers,
  filterMembersByPreset,
  getNextSortConfig,
  sortMembers,
  type ManualMemberInput,
  type RosterFilterPreset,
  type RosterSortConfig,
  type RosterSortField,
} from '../lib/dashboardMetrics';
import {
  addCompetitionMember,
  addManualMember,
  addMemberPaymentEmail,
  createCompetition,
  createDuesPlan,
  createStoreItem,
  createTerm,
  deleteCompetition,
  deleteDuesPlan,
  deleteStoreItem,
  fetchDashboardData,
  importDseRoster,
  invokeDueFlowSync,
  removeCompetitionMember,
  removeMemberPaymentEmail,
  resolveUnmatchedPayment,
  setActiveTerm,
  updateCompetition,
  updateCompetitionMember,
  updateDuesPlan,
  updateDuesRequired,
  updateMemberDuesSource,
  updateMemberDuesStatus,
  updateMemberInviteStatus,
  updateStoreItem,
  updateTerm,
  type CompetitionInput,
  type CreateTermInput,
  type CsvImportApplySummary,
  type DashboardData,
  type DseImportSummary,
  type DueFlowSyncSummary,
  type DuesPlanInput,
  type SpringRolloverResult,
  type StoreItemInput,
  type UpdateTermInput,
} from '../lib/membershipApi';
import { requireSupabase } from '../lib/supabase';
import type {
  CompetitionPaymentStatus,
  CurrentTermMembership,
  DuesSource,
  DuesStatus,
  InviteChannel,
  UnmatchedPayment,
} from '../types/database';
import { AddMemberModal } from './AddMemberModal';
import { ChangelogModal } from './ChangelogModal';
import { CompetitionsPanel } from './CompetitionsPanel';
import { DseImportPanel } from './DseImportPanel';
import { ImportCsvModal } from './ImportCsvModal';
import { MemberHistoryDrawer } from './MemberHistoryDrawer';
import { MembersTable } from './MembersTable';
import { MerchPanel } from './MerchPanel';
import { OfficerGuideDrawer } from './OfficerGuideDrawer';
import { SpringRolloverModal } from './SpringRolloverModal';
import { TermsAndLinksPanel } from './TermsAndLinksPanel';
import { ThemeToggle } from './ThemeToggle';
import { UnmatchedPaymentsPanel } from './UnmatchedPaymentsPanel';

interface OfficerDashboardProps {
  officerEmail: string;
  onNavigateHome: () => void;
}

type RosterTab = 'exceptions' | 'all' | 'terms' | 'merch' | 'competitions';

const ROSTER_PRESET_OPTIONS: ReadonlyArray<{
  id: RosterFilterPreset;
  label: string;
  dotClass?: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'cleared', label: 'Cleared', dotClass: 'status-active' },
  { id: 'needs_dues', label: 'Needs Dues', dotClass: 'status-info' },
  { id: 'needs_dse', label: 'Needs DSE', dotClass: 'status-dse_incomplete' },
  { id: 'needs_invite', label: 'Needs Invite', dotClass: 'status-not_present' },
  { id: 'incomplete', label: 'Incomplete', dotClass: 'status-dues_unpaid' },
];

function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return 'Never';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown';
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function OfficerDashboard({
  officerEmail,
  onNavigateHome,
}: OfficerDashboardProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingDues, setTogglingDues] = useState(false);
  const [syncingDueFlow, setSyncingDueFlow] = useState(false);
  const [dueFlowSummary, setDueFlowSummary] =
    useState<DueFlowSyncSummary | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<RosterTab>('exceptions');
  const [searchQuery, setSearchQuery] = useState('');
  const [activePreset, setActivePreset] = useState<RosterFilterPreset>('all');
  const [sortConfig, setSortConfig] = useState<RosterSortConfig>({
    field: 'name',
    direction: 'asc',
  });
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [historyMemberEmail, setHistoryMemberEmail] = useState<string | null>(
    null,
  );
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [rolloverSummary, setRolloverSummary] = useState<
    (SpringRolloverResult & { fallTermId: string; springTermId: string }) | null
  >(null);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [csvSummary, setCsvSummary] = useState<CsvImportApplySummary | null>(
    null,
  );
  const [guideOpen, setGuideOpen] = useState(false);

  const loadData = useCallback(async () => {
    setErrorMessage(null);
    try {
      const next = await fetchDashboardData();
      setData(next);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to load dashboard data.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    void fetchDashboardData()
      .then((next) => {
        if (mounted) {
          setData(next);
          setErrorMessage(null);
        }
      })
      .catch((err: unknown) => {
        if (mounted) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Failed to load dashboard data.',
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
  }, []);

  const summary = useMemo(
    () => computeDashboardSummary(data?.members ?? []),
    [data?.members],
  );

  const exceptionMembers = useMemo(
    () =>
      sortMembers(
        (data?.members ?? []).filter((member) => !member.is_active),
        sortConfig,
      ),
    [data?.members, sortConfig],
  );

  const searchFilteredMembers = useMemo(
    () => filterMembers(data?.members ?? [], searchQuery),
    [data?.members, searchQuery],
  );

  const presetCounts = useMemo(
    () => countRosterPresets(searchFilteredMembers),
    [searchFilteredMembers],
  );

  const filteredAllMembers = useMemo(
    () =>
      sortMembers(
        filterMembersByPreset(searchFilteredMembers, activePreset),
        sortConfig,
      ),
    [searchFilteredMembers, activePreset, sortConfig],
  );

  const rolloverGate = useMemo(
    () =>
      data
        ? evaluateSpringRolloverGate(
            data.settings.active_term_id,
            data.terms,
          )
        : {
            allowed: false,
            reason: 'Loading terms…',
            springTerm: null,
            fallTerm: null,
          },
    [data],
  );

  const historyMember = useMemo(
    () =>
      historyMemberEmail && data
        ? (data.members.find((m) => m.unc_email === historyMemberEmail) ?? null)
        : null,
    [historyMemberEmail, data],
  );

  function handleSortChange(field: RosterSortField) {
    setSortConfig((current) => getNextSortConfig(current, field));
  }

  async function handleRolloverCompleted(
    summaryResult: SpringRolloverResult & {
      fallTermId: string;
      springTermId: string;
    },
  ) {
    setRolloverSummary(summaryResult);
    await loadData();
  }

  async function handleCsvImportCompleted(summaryResult: CsvImportApplySummary) {
    setCsvSummary(summaryResult);
    await loadData();
  }

  async function handleToggleDuesRequired() {
    if (!data) {
      return;
    }
    setTogglingDues(true);
    setErrorMessage(null);
    try {
      await updateDuesRequired(!data.settings.dues_required);
      await loadData();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to update dues_required setting.',
      );
    } finally {
      setTogglingDues(false);
    }
  }

  async function handleImport(rawInput: string): Promise<DseImportSummary> {
    if (!data) {
      throw new Error('Dashboard settings have not loaded yet.');
    }
    const result = await importDseRoster(
      rawInput,
      data.settings.active_term_id,
      data.members,
    );
    if (result.applied) {
      await loadData();
    }
    return result;
  }

  async function handleUpdateDuesStatus(
    uncEmail: string,
    duesStatus: DuesStatus,
    duesSource?: DuesSource | null,
  ) {
    if (!data) {
      return;
    }
    await updateMemberDuesStatus(
      uncEmail,
      data.settings.active_term_id,
      duesStatus,
      duesSource,
    );
    await loadData();
  }

  async function handleUpdateDuesSource(
    uncEmail: string,
    duesSource: DuesSource,
  ) {
    if (!data) {
      return;
    }
    await updateMemberDuesSource(
      uncEmail,
      data.settings.active_term_id,
      duesSource,
    );
    await loadData();
  }

  async function handleToggleInvite(
    uncEmail: string,
    field: InviteChannel,
    invited: boolean,
  ) {
    if (!data) {
      return;
    }
    await updateMemberInviteStatus(
      uncEmail,
      data.settings.active_term_id,
      field,
      invited,
    );
    await loadData();
  }

  async function handleAddManualMember(input: ManualMemberInput) {
    if (!data) {
      throw new Error('Dashboard settings have not loaded yet.');
    }
    await addManualMember(data.settings.active_term_id, input);
    await loadData();
  }

  async function handleAddPaymentEmail(
    uncEmail: string,
    currentPaymentEmails: string[],
    newEmail: string,
  ) {
    await addMemberPaymentEmail(uncEmail, currentPaymentEmails, newEmail);
    await loadData();
  }

  async function handleRemovePaymentEmail(
    uncEmail: string,
    currentPaymentEmails: string[],
    emailToRemove: string,
  ) {
    await removeMemberPaymentEmail(
      uncEmail,
      currentPaymentEmails,
      emailToRemove,
    );
    await loadData();
  }

  async function handleSyncDueFlow() {
    setSyncingDueFlow(true);
    setErrorMessage(null);
    setDueFlowSummary(null);
    try {
      const summaryResult = await invokeDueFlowSync();
      setDueFlowSummary(summaryResult);
      await loadData();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to sync DueFlow.',
      );
    } finally {
      setSyncingDueFlow(false);
    }
  }

  async function handleLinkUnmatchedPayment(
    payment: UnmatchedPayment,
    member: CurrentTermMembership,
  ) {
    if (!data) {
      return;
    }
    await resolveUnmatchedPayment(payment, member, data.settings.active_term_id);
    await loadData();
  }

  async function handleCreateTerm(input: CreateTermInput) {
    await createTerm(input);
    await loadData();
  }

  async function handleUpdateTerm(termId: string, input: UpdateTermInput) {
    await updateTerm(termId, input);
    await loadData();
  }

  async function handleSetActiveTerm(termId: string) {
    await setActiveTerm(termId);
    await loadData();
  }

  async function handleCreateDuesPlan(input: DuesPlanInput) {
    await createDuesPlan(input);
    await loadData();
  }

  async function handleUpdateDuesPlan(
    planId: string,
    input: Partial<DuesPlanInput>,
  ) {
    await updateDuesPlan(planId, input);
    await loadData();
  }

  async function handleDeleteDuesPlan(planId: string) {
    await deleteDuesPlan(planId);
    await loadData();
  }

  async function handleCreateStoreItem(input: StoreItemInput) {
    await createStoreItem(input);
    await loadData();
  }

  async function handleUpdateStoreItem(
    itemId: string,
    input: Partial<StoreItemInput>,
  ) {
    await updateStoreItem(itemId, input);
    await loadData();
  }

  async function handleDeleteStoreItem(itemId: string) {
    await deleteStoreItem(itemId);
    await loadData();
  }

  async function handleCreateCompetition(input: CompetitionInput) {
    await createCompetition(input);
    await loadData();
  }

  async function handleUpdateCompetition(
    competitionId: string,
    input: Partial<CompetitionInput>,
  ) {
    await updateCompetition(competitionId, input);
    await loadData();
  }

  async function handleDeleteCompetition(competitionId: string) {
    await deleteCompetition(competitionId);
    await loadData();
  }

  async function handleAddCompetitionMember(
    competitionId: string,
    uncEmail: string,
  ) {
    await addCompetitionMember(competitionId, uncEmail);
    await loadData();
  }

  async function handleUpdateCompetitionMember(
    rosterId: string,
    input: { payment_status?: CompetitionPaymentStatus; notes?: string | null },
  ) {
    await updateCompetitionMember(rosterId, input);
    await loadData();
  }

  async function handleRemoveCompetitionMember(rosterId: string) {
    await removeCompetitionMember(rosterId);
    await loadData();
  }

  async function handleSignOut() {
    const supabase = requireSupabase();
    await supabase.auth.signOut();
  }

  if (loading && !data) {
    return (
      <main className="dashboard-shell">
        <p className="loading-state">Loading officer dashboard…</p>
      </main>
    );
  }

  const duesRequired = data?.settings.dues_required ?? false;
  const unmatchedPayments = data?.unmatchedPayments ?? [];
  const totalExceptions = exceptionMembers.length + unmatchedPayments.length;
  const lastDseImportAt =
    data?.settings.last_dse_import_at ?? data?.lastImport?.created_at ?? null;
  const lastDueFlowSyncAt = data?.settings.last_dueflow_sync_at ?? null;

  return (
    <div className="dashboard-shell">
      <header className="topbar">
        <div className="topbar-left">
          <span className="eyebrow">UNC Club Gymnastics</span>
          <div className="title-row">
            <h1>Officer Dashboard</h1>
            {data?.settings.active_term_id && (
              <span className="tag-mono tag-term">
                {data.settings.active_term_id}
              </span>
            )}
          </div>
          <div className="last-synced-bar tabular-cell">
            <span>
              <strong>Last DSE Import:</strong> {formatTimestamp(lastDseImportAt)}
            </span>
            <span className="sync-bar-sep" aria-hidden="true">
              ·
            </span>
            <span>
              <strong>Last DueFlow Sync:</strong>{' '}
              {formatTimestamp(lastDueFlowSyncAt)}
            </span>
          </div>
        </div>

        <div className="topbar-actions">
          <label className="toggle-control">
            <input
              type="checkbox"
              checked={duesRequired}
              disabled={togglingDues || !data}
              onChange={handleToggleDuesRequired}
            />
            <span className="toggle-track" aria-hidden="true" />
            <span className="toggle-label">
              {duesRequired ? 'Dues Required' : 'Open Gym (Dues Optional)'}
            </span>
          </label>

          <button
            type="button"
            className="btn btn-primary"
            disabled={syncingDueFlow || !data}
            onClick={handleSyncDueFlow}
          >
            {syncingDueFlow ? 'Syncing DueFlow…' : 'Sync DueFlow'}
          </button>

          <span className="tooltip-wrap" title={rolloverGate.reason}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!rolloverGate.allowed || !data}
              title={rolloverGate.reason}
              onClick={() => setRolloverOpen(true)}
            >
              Spring Rollover
            </button>
          </span>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setGuideOpen(true)}
          >
            Officer Guide
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={onNavigateHome}
          >
            Member Page
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleSignOut}
            title={`Signed in as ${officerEmail}`}
          >
            Sign Out
          </button>

          <ThemeToggle />
        </div>
      </header>

      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      {dueFlowSummary && (
        <div className="alert alert-success" role="status">
          <div className="alert-row">
            <span>
              <strong>DueFlow sync complete:</strong> Processed{' '}
              {dueFlowSummary.processed} · Matched {dueFlowSummary.matched}
              {dueFlowSummary.competitionMatched
                ? ` (${dueFlowSummary.competitionMatched} meet)`
                : ''}{' '}
              · Unmatched {dueFlowSummary.unmatched} · Skipped{' '}
              {dueFlowSummary.skipped}
            </span>
            <button
              type="button"
              className="btn-link btn-small-link"
              onClick={() => setDueFlowSummary(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {rolloverSummary && (
        <div className="alert alert-success" role="status">
          <div className="alert-row">
            <span>
              <strong>
                Spring rollover complete ({rolloverSummary.fallTermId} →{' '}
                {rolloverSummary.springTermId}):
              </strong>{' '}
              Created {rolloverSummary.created} · Upgraded{' '}
              {rolloverSummary.upgraded} · Skipped {rolloverSummary.skipped}
            </span>
            <button
              type="button"
              className="btn-link btn-small-link"
              onClick={() => setRolloverSummary(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {csvSummary && (
        <div className="alert alert-success" role="status">
          <div className="alert-row">
            <span>
              <strong>CSV import applied:</strong> Created {csvSummary.created}{' '}
              · Upgraded {csvSummary.upgraded} · Unchanged{' '}
              {csvSummary.unchanged} · Unmatched {csvSummary.unmatched}
            </span>
            <button
              type="button"
              className="btn-link btn-small-link"
              onClick={() => setCsvSummary(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <section className="cards-grid" aria-label="Membership summary">
        <article className="summary-card card-active">
          <span className="card-label">Active Members</span>
          <strong className="card-value">{summary.activeMembers}</strong>
          <span className="card-sub">
            of {summary.totalMembers} total in term
          </span>
        </article>

        <article className="summary-card">
          <span className="card-label">DSE Incomplete</span>
          <strong className="card-value">{summary.dseIncomplete}</strong>
          <span className="card-sub">not yet Approved-Active</span>
        </article>

        <article className="summary-card">
          <span className="card-label">Dues Unpaid</span>
          <strong className="card-value">{summary.duesUnpaid}</strong>
          <span className="card-sub">
            {duesRequired ? 'required for active status' : 'optional (open gym)'}
          </span>
        </article>

        <article className="summary-card">
          <span className="card-label">Last DSE Sync</span>
          <strong className="card-value card-value-sm">
            {formatTimestamp(data?.lastImport?.created_at ?? null)}
          </strong>
          <span className="card-sub">
            {data?.lastImport
              ? `${data.lastImport.records_processed} records processed`
              : 'No imports recorded yet'}
          </span>
        </article>
      </section>

      <DseImportPanel
        activeTermId={data?.settings.active_term_id ?? ''}
        onImport={handleImport}
      />

      <section className="panel">
        <div className="roster-toolbar">
          <div className="tabs" role="tablist" aria-label="Roster views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'exceptions'}
              className={`tab-btn ${activeTab === 'exceptions' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('exceptions')}
            >
              Exceptions ({totalExceptions})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'all'}
              className={`tab-btn ${activeTab === 'all' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('all')}
            >
              All Members ({summary.totalMembers})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'terms'}
              className={`tab-btn ${activeTab === 'terms' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('terms')}
            >
              Terms &amp; Links ({data?.terms.length ?? 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'merch'}
              className={`tab-btn ${activeTab === 'merch' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('merch')}
            >
              Merch ({data?.storeItems.length ?? 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'competitions'}
              className={`tab-btn ${activeTab === 'competitions' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('competitions')}
            >
              Competitions ({data?.competitions.filter((c) => c.term_id === data.settings.active_term_id).length ?? 0})
            </button>
          </div>

          {(activeTab === 'exceptions' || activeTab === 'all') && (
            <div className="roster-toolbar-actions">
              {activeTab === 'all' && (
                <input
                  type="search"
                  className="search-input"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search by name, UNC email, or payment email…"
                  aria-label="Search members"
                />
              )}
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={!data}
                onClick={() => setCsvImportOpen(true)}
              >
                Import CSV
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={!data}
                onClick={() => setAddMemberOpen(true)}
              >
                + Add Member
              </button>
            </div>
          )}
        </div>

        {activeTab === 'exceptions' ? (
          <>
            <UnmatchedPaymentsPanel
              payments={unmatchedPayments}
              members={data?.members ?? []}
              onLinkToMember={handleLinkUnmatchedPayment}
            />
            <MembersTable
              members={exceptionMembers}
              activeTermId={data?.settings.active_term_id ?? ''}
              mode="exceptions"
              emptyMessage={
                unmatchedPayments.length > 0
                  ? 'No member compliance/dues exceptions in the current term.'
                  : 'No exceptions! Every member in the current term meets active eligibility.'
              }
              sortConfig={sortConfig}
              onSortChange={handleSortChange}
              onUpdateDuesStatus={handleUpdateDuesStatus}
              onUpdateDuesSource={handleUpdateDuesSource}
              onToggleInvite={handleToggleInvite}
              onAddPaymentEmail={handleAddPaymentEmail}
              onRemovePaymentEmail={handleRemovePaymentEmail}
              onOpenHistory={(member) => setHistoryMemberEmail(member.unc_email)}
            />
          </>
        ) : activeTab === 'all' ? (
          <MembersTable
            members={filteredAllMembers}
            activeTermId={data?.settings.active_term_id ?? ''}
            mode="all"
            emptyMessage={
              (data?.members.length ?? 0) === 0
                ? 'No members in this term yet. Paste a DSE roster above to begin.'
                : 'No members match the current search and status filter.'
            }
            filterToolbar={
              <div
                className="tabs roster-preset-chips"
                role="group"
                aria-label="Filter members by status"
              >
                {ROSTER_PRESET_OPTIONS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={activePreset === preset.id}
                    className={`tab-btn filter-chip ${
                      activePreset === preset.id ? 'is-active' : ''
                    }`}
                    onClick={() => setActivePreset(preset.id)}
                  >
                    {preset.dotClass && (
                      <span
                        className={`status-dot ${preset.dotClass}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {preset.label} ({presetCounts[preset.id]})
                    </span>
                  </button>
                ))}
              </div>
            }
            sortConfig={sortConfig}
            onSortChange={handleSortChange}
            onUpdateDuesStatus={handleUpdateDuesStatus}
            onUpdateDuesSource={handleUpdateDuesSource}
            onToggleInvite={handleToggleInvite}
            onAddPaymentEmail={handleAddPaymentEmail}
            onRemovePaymentEmail={handleRemovePaymentEmail}
            onOpenHistory={(member) => setHistoryMemberEmail(member.unc_email)}
          />
        ) : activeTab === 'terms' ? (
          <TermsAndLinksPanel
            activeTermId={data?.settings.active_term_id ?? ''}
            terms={data?.terms ?? []}
            duesPlans={data?.duesPlans ?? []}
            onCreateTerm={handleCreateTerm}
            onUpdateTerm={handleUpdateTerm}
            onSetActiveTerm={handleSetActiveTerm}
            onCreateDuesPlan={handleCreateDuesPlan}
            onUpdateDuesPlan={handleUpdateDuesPlan}
            onDeleteDuesPlan={handleDeleteDuesPlan}
          />
        ) : activeTab === 'merch' ? (
          <MerchPanel
            storeItems={data?.storeItems ?? []}
            onCreateStoreItem={handleCreateStoreItem}
            onUpdateStoreItem={handleUpdateStoreItem}
            onDeleteStoreItem={handleDeleteStoreItem}
          />
        ) : (
          <CompetitionsPanel
            activeTermId={data?.settings.active_term_id ?? ''}
            competitions={data?.competitions ?? []}
            competitionMembers={data?.competitionMembers ?? []}
            clubMembers={data?.clubMembers ?? []}
            onCreateCompetition={handleCreateCompetition}
            onUpdateCompetition={handleUpdateCompetition}
            onDeleteCompetition={handleDeleteCompetition}
            onAddCompetitionMember={handleAddCompetitionMember}
            onUpdateCompetitionMember={handleUpdateCompetitionMember}
            onRemoveCompetitionMember={handleRemoveCompetitionMember}
          />
        )}
      </section>

      <footer className="dashboard-footer">
        <span className="muted">UNC Club Gymnastics · Officer Dashboard</span>
        <button
          type="button"
          className="footer-changelog-btn"
          onClick={() => setChangelogOpen(true)}
        >
          Changelog
        </button>
      </footer>

      <ChangelogModal
        isOpen={changelogOpen}
        onClose={() => setChangelogOpen(false)}
      />

      <AddMemberModal
        isOpen={addMemberOpen}
        activeTermId={data?.settings.active_term_id ?? ''}
        onClose={() => setAddMemberOpen(false)}
        onAddMember={handleAddManualMember}
      />

      {historyMember && (
        <MemberHistoryDrawer
          key={historyMember.unc_email}
          member={historyMember}
          activeTermId={data?.settings.active_term_id ?? ''}
          onClose={() => setHistoryMemberEmail(null)}
          onReverted={loadData}
        />
      )}

      {rolloverOpen && rolloverGate.fallTerm && rolloverGate.springTerm && (
        <SpringRolloverModal
          fallTerm={rolloverGate.fallTerm}
          springTerm={rolloverGate.springTerm}
          clubMembers={data?.clubMembers ?? []}
          onClose={() => setRolloverOpen(false)}
          onCompleted={handleRolloverCompleted}
        />
      )}

      {csvImportOpen && data && (
        <ImportCsvModal
          activeTermId={data.settings.active_term_id}
          existingMembers={data.members}
          clubMembers={data.clubMembers}
          onClose={() => setCsvImportOpen(false)}
          onCompleted={handleCsvImportCompleted}
        />
      )}

      {guideOpen && (
        <OfficerGuideDrawer onClose={() => setGuideOpen(false)} />
      )}
    </div>
  );
}
