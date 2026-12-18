import { useMemo, useState, type FormEvent } from 'react';
import {
  getActiveFlagTone,
  getCompetitionPaymentTone,
  SEMANTIC_TONE_CLASSES,
} from '../config/statusStyles';
import {
  downloadCsvFile,
  getLocalDateStamp,
  serializeCompetitionRosterCsv,
  slugifyFilenamePart,
} from '../lib/csvUtils';
import type {
  ClubMemberOption,
  CompetitionInput,
} from '../lib/membershipApi';
import type {
  Competition,
  CompetitionMember,
  CompetitionPaymentStatus,
} from '../types/database';
import { ExternalLinkIcon } from './ExternalLinkIcon';

interface CompetitionsPanelProps {
  activeTermId: string;
  competitions: Competition[];
  competitionMembers: CompetitionMember[];
  clubMembers: ClubMemberOption[];
  onCreateCompetition: (input: CompetitionInput) => Promise<void>;
  onUpdateCompetition: (
    competitionId: string,
    input: Partial<CompetitionInput>,
  ) => Promise<void>;
  onDeleteCompetition: (competitionId: string) => Promise<void>;
  onAddCompetitionMember: (
    competitionId: string,
    uncEmail: string,
  ) => Promise<void>;
  onUpdateCompetitionMember: (
    rosterId: string,
    input: { payment_status?: CompetitionPaymentStatus; notes?: string | null },
  ) => Promise<void>;
  onRemoveCompetitionMember: (rosterId: string) => Promise<void>;
}

interface MeetDraft {
  name: string;
  event_date: string;
  dueflow_url: string;
  dueflow_listing_id: string;
  is_active: boolean;
}

type StatusFilter = 'all' | CompetitionPaymentStatus;

const PAYMENT_STATUS_OPTIONS: readonly CompetitionPaymentStatus[] = [
  'unpaid',
  'paid',
  'waived',
];

export function CompetitionsPanel({
  activeTermId,
  competitions,
  competitionMembers,
  clubMembers,
  onCreateCompetition,
  onUpdateCompetition,
  onDeleteCompetition,
  onAddCompetitionMember,
  onUpdateCompetitionMember,
  onRemoveCompetitionMember,
}: CompetitionsPanelProps) {
  const termMeets = useMemo(
    () => competitions.filter((comp) => comp.term_id === activeTermId),
    [competitions, activeTermId],
  );

  const [selectedMeetId, setSelectedMeetId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Add Meet form
  const [newName, setNewName] = useState('');
  const [newEventDate, setNewEventDate] = useState('');
  const [newDueflowUrl, setNewDueflowUrl] = useState('');
  const [newListingId, setNewListingId] = useState('');
  const [newIsActive, setNewIsActive] = useState(true);

  // Inline Meet edit
  const [editingMeetId, setEditingMeetId] = useState<string | null>(null);
  const [meetDraft, setMeetDraft] = useState<MeetDraft | null>(null);

  // Roster management
  const [memberToAdd, setMemberToAdd] = useState('');
  const [noteEdits, setNoteEdits] = useState<Record<string, string>>({});

  const effectiveSelectedMeetId = useMemo(() => {
    if (termMeets.some((m) => m.id === selectedMeetId)) {
      return selectedMeetId;
    }
    const firstActive = termMeets.find((m) => m.is_active);
    return firstActive?.id ?? termMeets[0]?.id ?? '';
  }, [termMeets, selectedMeetId]);

  const selectedMeet = useMemo(
    () => termMeets.find((m) => m.id === effectiveSelectedMeetId) ?? null,
    [termMeets, effectiveSelectedMeetId],
  );

  const meetRoster = useMemo(
    () =>
      competitionMembers.filter(
        (row) => row.competition_id === effectiveSelectedMeetId,
      ),
    [competitionMembers, effectiveSelectedMeetId],
  );

  const rosterCounts = useMemo(() => {
    let unpaid = 0;
    let paid = 0;
    let waived = 0;
    for (const row of meetRoster) {
      if (row.payment_status === 'paid') {
        paid += 1;
      } else if (row.payment_status === 'waived') {
        waived += 1;
      } else {
        unpaid += 1;
      }
    }
    return { total: meetRoster.length, unpaid, paid, waived };
  }, [meetRoster]);

  const filteredRoster = useMemo(() => {
    if (statusFilter === 'all') {
      return meetRoster;
    }
    return meetRoster.filter((row) => row.payment_status === statusFilter);
  }, [meetRoster, statusFilter]);

  const availableMembers = useMemo(() => {
    const rosteredEmails = new Set(
      meetRoster.map((row) => row.unc_email.trim().toLowerCase()),
    );
    return clubMembers.filter(
      (member) => !rosteredEmails.has(member.unc_email.trim().toLowerCase()),
    );
  }, [clubMembers, meetRoster]);

  async function runAction(key: string, fn: () => Promise<void>) {
    setBusyKey(key);
    setErrorMessage(null);
    try {
      await fn();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateMeet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction('create-meet', async () => {
      await onCreateCompetition({
        term_id: activeTermId,
        name: newName,
        event_date: newEventDate,
        dueflow_url: newDueflowUrl || null,
        dueflow_listing_id: newListingId || null,
        is_active: newIsActive,
      });
      setNewName('');
      setNewEventDate('');
      setNewDueflowUrl('');
      setNewListingId('');
      setNewIsActive(true);
    });
  }

  function startEditMeet(meet: Competition) {
    setEditingMeetId(meet.id);
    setMeetDraft({
      name: meet.name,
      event_date: meet.event_date,
      dueflow_url: meet.dueflow_url ?? '',
      dueflow_listing_id: meet.dueflow_listing_id ?? '',
      is_active: meet.is_active,
    });
    setErrorMessage(null);
  }

  async function handleSaveMeet(meetId: string) {
    if (!meetDraft) {
      return;
    }
    await runAction(`save-meet-${meetId}`, async () => {
      await onUpdateCompetition(meetId, {
        name: meetDraft.name,
        event_date: meetDraft.event_date,
        dueflow_url: meetDraft.dueflow_url || null,
        dueflow_listing_id: meetDraft.dueflow_listing_id || null,
        is_active: meetDraft.is_active,
      });
      setEditingMeetId(null);
      setMeetDraft(null);
    });
  }

  async function handleToggleMeetActive(meet: Competition) {
    await runAction(`toggle-meet-${meet.id}`, async () => {
      await onUpdateCompetition(meet.id, { is_active: !meet.is_active });
    });
  }

  async function handleDeleteMeet(meet: Competition) {
    const confirmed = window.confirm(
      `Delete "${meet.name}" and its competition roster?`,
    );
    if (!confirmed) {
      return;
    }
    await runAction(`delete-meet-${meet.id}`, async () => {
      await onDeleteCompetition(meet.id);
    });
  }

  async function handleAddAthlete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!effectiveSelectedMeetId || !memberToAdd) {
      return;
    }
    await runAction('add-athlete', async () => {
      await onAddCompetitionMember(effectiveSelectedMeetId, memberToAdd);
      setMemberToAdd('');
    });
  }

  async function handleStatusChange(
    row: CompetitionMember,
    nextStatus: CompetitionPaymentStatus,
  ) {
    await runAction(`status-${row.id}`, async () => {
      await onUpdateCompetitionMember(row.id, { payment_status: nextStatus });
    });
  }

  async function handleSaveNote(row: CompetitionMember) {
    const edited = noteEdits[row.id] ?? row.notes ?? '';
    await runAction(`note-${row.id}`, async () => {
      await onUpdateCompetitionMember(row.id, { notes: edited || null });
      setNoteEdits((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    });
  }

  async function handleRemoveAthlete(row: CompetitionMember) {
    await runAction(`remove-${row.id}`, async () => {
      await onRemoveCompetitionMember(row.id);
    });
  }

  function handleExportMeetCsv() {
    if (!selectedMeet || filteredRoster.length === 0) {
      return;
    }
    const filename = `${slugifyFilenamePart(selectedMeet.name)}-${getLocalDateStamp()}.csv`;
    downloadCsvFile(filename, serializeCompetitionRosterCsv(filteredRoster));
  }

  return (
    <div className="terms-links-stack">
      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      {/* Manage Meets */}
      <section className="subsection-flat">
        <div className="subsection-header">
          <h3>Meets ({activeTermId})</h3>
        </div>

        {termMeets.length === 0 ? (
          <p className="empty-state">
            No competition meets configured for {activeTermId} yet.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="members-table">
              <thead>
                <tr>
                  <th>Meet</th>
                  <th>Date</th>
                  <th>DueFlow URL</th>
                  <th>Status</th>
                  <th className="th-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {termMeets.map((meet) => {
                  const isEditing = editingMeetId === meet.id && meetDraft;
                  const isSelected = meet.id === effectiveSelectedMeetId;

                  return (
                    <tr key={meet.id}>
                      <td>
                        {isEditing ? (
                          <div className="inline-stack-inputs">
                            <input
                              type="text"
                              className="table-input"
                              aria-label={`Meet name for ${meet.name}`}
                              value={meetDraft.name}
                              onChange={(e) =>
                                setMeetDraft({
                                  ...meetDraft,
                                  name: e.target.value,
                                })
                              }
                              required
                            />
                            <input
                              type="text"
                              className="table-input table-input-sm"
                              aria-label={`Listing ID for ${meet.name}`}
                              value={meetDraft.dueflow_listing_id}
                              placeholder="Listing ID (optional)"
                              onChange={(e) =>
                                setMeetDraft({
                                  ...meetDraft,
                                  dueflow_listing_id: e.target.value,
                                })
                              }
                            />
                          </div>
                        ) : (
                          <div>
                            <strong className="member-name">
                              {meet.name}
                            </strong>
                            {meet.dueflow_listing_id && (
                              <div className="member-email">
                                {meet.dueflow_listing_id}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="tabular-cell">
                        {isEditing ? (
                          <input
                            type="date"
                            className="date-input"
                            aria-label={`Event date for ${meet.name}`}
                            value={meetDraft.event_date}
                            onChange={(e) =>
                              setMeetDraft({
                                ...meetDraft,
                                event_date: e.target.value,
                              })
                            }
                            required
                          />
                        ) : (
                          meet.event_date
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <input
                            type="url"
                            className="table-input table-input-url"
                            aria-label={`DueFlow URL for ${meet.name}`}
                            value={meetDraft.dueflow_url}
                            placeholder="https://..."
                            onChange={(e) =>
                              setMeetDraft({
                                ...meetDraft,
                                dueflow_url: e.target.value,
                              })
                            }
                          />
                        ) : meet.dueflow_url ? (
                          <a
                            href={meet.dueflow_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="checkout-url-link"
                            title={meet.dueflow_url}
                          >
                            <span className="checkout-url-text">
                              {meet.dueflow_url}
                            </span>
                            <ExternalLinkIcon />
                          </a>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>

                      <td>
                        {isEditing ? (
                          <label className="inline-checkbox">
                            <input
                              type="checkbox"
                              checked={meetDraft.is_active}
                              onChange={(e) =>
                                setMeetDraft({
                                  ...meetDraft,
                                  is_active: e.target.checked,
                                })
                              }
                            />
                            <span>Active</span>
                          </label>
                        ) : (
                          <span
                            className={`status-pill ${
                              SEMANTIC_TONE_CLASSES[
                                getActiveFlagTone(meet.is_active)
                              ]
                            }`}
                          >
                            <span className="status-dot" aria-hidden="true" />
                            {meet.is_active ? 'Active' : 'Inactive'}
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
                                disabled={busyKey === `save-meet-${meet.id}`}
                                onClick={() => handleSaveMeet(meet.id)}
                              >
                                {busyKey === `save-meet-${meet.id}`
                                  ? 'Saving…'
                                  : 'Save'}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                disabled={busyKey === `save-meet-${meet.id}`}
                                onClick={() => {
                                  setEditingMeetId(null);
                                  setMeetDraft(null);
                                }}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className={`btn-ghost ${isSelected ? 'btn-ghost-primary' : ''}`}
                                onClick={() => {
                                  setSelectedMeetId(meet.id);
                                  setStatusFilter('all');
                                }}
                              >
                                {isSelected ? 'Viewing' : 'Roster'}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                onClick={() => startEditMeet(meet)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn-ghost"
                                disabled={busyKey === `toggle-meet-${meet.id}`}
                                onClick={() => handleToggleMeetActive(meet)}
                              >
                                {meet.is_active ? 'Deactivate' : 'Activate'}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost btn-ghost-danger"
                                disabled={busyKey === `delete-meet-${meet.id}`}
                                onClick={() => handleDeleteMeet(meet)}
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

        <form className="inline-add-block" onSubmit={handleCreateMeet}>
          <h4>Add Meet</h4>
          <div className="compact-link-grid">
            <label className="field">
              <span>Meet Name</span>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Carolina Classic"
                required
              />
            </label>
            <label className="field">
              <span>Event Date</span>
              <input
                type="date"
                value={newEventDate}
                onChange={(e) => setNewEventDate(e.target.value)}
                required
              />
            </label>
            <label className="field field-wide">
              <span>DueFlow Store URL</span>
              <input
                type="url"
                value={newDueflowUrl}
                onChange={(e) => setNewDueflowUrl(e.target.value)}
                placeholder="https://club-gymnastics...dueflow.co/shop/..."
              />
            </label>
            <label className="field">
              <span>DueFlow Listing ID</span>
              <input
                type="text"
                value={newListingId}
                onChange={(e) => setNewListingId(e.target.value)}
                placeholder="lst_... (optional)"
              />
            </label>
          </div>
          <div className="import-actions">
            <label className="inline-checkbox">
              <input
                type="checkbox"
                checked={newIsActive}
                onChange={(e) => setNewIsActive(e.target.checked)}
              />
              <span>Active</span>
            </label>
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={busyKey === 'create-meet'}
            >
              {busyKey === 'create-meet' ? 'Adding…' : '+ Add Meet'}
            </button>
          </div>
        </form>
      </section>

      {/* Competition Roster */}
      {selectedMeet && (
        <section className="subsection-flat">
          <div className="plans-header">
            <div>
              <h3>{selectedMeet.name} — Roster</h3>
              <p className="muted tabular-cell">
                {selectedMeet.event_date} · {rosterCounts.paid} paid ·{' '}
                {rosterCounts.unpaid} unpaid · {rosterCounts.waived} waived
              </p>
            </div>

            <div className="roster-toolbar-actions">
              <div className="tabs" role="tablist" aria-label="Filter meet roster">
                <button
                  type="button"
                  className={`tab-btn ${statusFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('all')}
                >
                  All ({rosterCounts.total})
                </button>
                <button
                  type="button"
                  className={`tab-btn ${statusFilter === 'unpaid' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('unpaid')}
                >
                  Unpaid ({rosterCounts.unpaid})
                </button>
                <button
                  type="button"
                  className={`tab-btn ${statusFilter === 'paid' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('paid')}
                >
                  Paid ({rosterCounts.paid})
                </button>
                <button
                  type="button"
                  className={`tab-btn ${statusFilter === 'waived' ? 'is-active' : ''}`}
                  onClick={() => setStatusFilter('waived')}
                >
                  Waived ({rosterCounts.waived})
                </button>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={filteredRoster.length === 0}
                onClick={handleExportMeetCsv}
              >
                Export CSV
              </button>
            </div>
          </div>

          <form className="inline-roster-add" onSubmit={handleAddAthlete}>
            <select
              aria-label={`Add athlete to ${selectedMeet.name}`}
              className="dues-select member-link-select"
              value={memberToAdd}
              disabled={availableMembers.length === 0 || busyKey === 'add-athlete'}
              onChange={(e) => setMemberToAdd(e.target.value)}
            >
              <option value="">
                {availableMembers.length === 0
                  ? 'All club members rostered'
                  : 'Select club member…'}
              </option>
              {availableMembers.map((member) => (
                <option key={member.unc_email} value={member.unc_email}>
                  {member.name} ({member.unc_email})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="btn btn-secondary btn-small"
              disabled={!memberToAdd || busyKey === 'add-athlete'}
            >
              {busyKey === 'add-athlete' ? 'Adding…' : '+ Add Athlete'}
            </button>
          </form>

          {filteredRoster.length === 0 ? (
            <p className="empty-state">
              {meetRoster.length === 0
                ? 'No athletes rostered for this meet yet.'
                : 'No athletes match this payment filter.'}
            </p>
          ) : (
            <div className="table-scroll">
              <table className="members-table">
                <thead>
                  <tr>
                    <th>Athlete</th>
                    <th>Fee Status</th>
                    <th>Notes</th>
                    <th className="th-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoster.map((row) => {
                    const currentNote = noteEdits[row.id] ?? row.notes ?? '';
                    const isNoteDirty =
                      noteEdits[row.id] !== undefined &&
                      noteEdits[row.id] !== (row.notes ?? '');

                    return (
                      <tr key={row.id}>
                        <td>
                          <div className="member-name">
                            {row.member_name || row.unc_email}
                          </div>
                          <div className="member-email">{row.unc_email}</div>
                        </td>

                        <td>
                          <div className="dues-source-row">
                            <select
                              aria-label={`Meet payment status for ${row.unc_email}`}
                              className="dues-select"
                              value={row.payment_status}
                              disabled={busyKey === `status-${row.id}`}
                              onChange={(e) =>
                                handleStatusChange(
                                  row,
                                  e.target.value as CompetitionPaymentStatus,
                                )
                              }
                            >
                              {PAYMENT_STATUS_OPTIONS.map((option) => (
                                <option key={option} value={option}>
                                  {option}
                                </option>
                              ))}
                            </select>
                            <span
                              className={`status-pill ${
                                SEMANTIC_TONE_CLASSES[
                                  getCompetitionPaymentTone(row.payment_status)
                                ]
                              }`}
                            >
                              <span className="status-dot" aria-hidden="true" />
                              {row.payment_status}
                            </span>
                          </div>
                        </td>

                        <td>
                          <div className="inline-note-edit">
                            <input
                              type="text"
                              className="table-input"
                              aria-label={`Notes for ${row.unc_email}`}
                              value={currentNote}
                              placeholder="Carpool / hotel / flight…"
                              onChange={(e) =>
                                setNoteEdits((prev) => ({
                                  ...prev,
                                  [row.id]: e.target.value,
                                }))
                              }
                            />
                            {isNoteDirty && (
                              <button
                                type="button"
                                className="btn-ghost btn-ghost-primary"
                                disabled={busyKey === `note-${row.id}`}
                                onClick={() => handleSaveNote(row)}
                              >
                                Save
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="td-actions">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn-ghost btn-ghost-danger"
                              disabled={busyKey === `remove-${row.id}`}
                              onClick={() => handleRemoveAthlete(row)}
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
