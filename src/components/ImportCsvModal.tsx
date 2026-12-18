import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { clubLinks } from '../config/clubLinks';
import {
  autoDetectCsvColumns,
  planCsvImport,
  type CsvColumnMapping,
} from '../lib/csvImport';
import { parseCsv } from '../lib/csvUtils';
import {
  executeCsvImport,
  type ClubMemberOption,
  type CsvImportApplySummary,
} from '../lib/membershipApi';
import type { CurrentTermMembership } from '../types/database';
import { SpotlightCard } from './SpotlightCard';

interface ImportCsvModalProps {
  activeTermId: string;
  existingMembers: CurrentTermMembership[];
  clubMembers: ClubMemberOption[];
  onClose: () => void;
  onCompleted: (summary: CsvImportApplySummary) => Promise<void>;
}

const BASE_COLUMN_ROLES: ReadonlyArray<{
  key: keyof CsvColumnMapping;
  label: string;
}> = [
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'UNC Email' },
  { key: 'dues', label: 'Dues Coverage / Status' },
  { key: 'dseStatus', label: 'DSE Status' },
];

export function ImportCsvModal({
  activeTermId,
  existingMembers,
  clubMembers,
  onClose,
  onCompleted,
}: ImportCsvModalProps) {
  const columnRoles = useMemo(() => {
    const channelRoles = clubLinks.chatChannels.map((channel) => ({
      key: (channel.id === 'groupme'
        ? 'groupmeInvited'
        : 'teamreachInvited') as keyof CsvColumnMapping,
      label: `${channel.label} Invited`,
    }));
    return [...BASE_COLUMN_ROLES, ...channelRoles];
  }, []);
  const [step, setStep] = useState<'map' | 'preview'>('map');
  const [fileName, setFileName] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<CsvColumnMapping>({
    name: null,
    email: null,
    dues: null,
    dseStatus: null,
    groupmeInvited: null,
    teamreachInvited: null,
  });
  const [allowDowngrade, setAllowDowngrade] = useState(false);
  const [allowOverwriteApprovedDse, setAllowOverwriteApprovedDse] =
    useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !applying) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, applying]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setErrorMessage(null);
    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      setFileName(file.name);
      setHeaders(parsed.headers);
      setRows(parsed.rows);
      setMapping(autoDetectCsvColumns(parsed.headers));
      setStep('map');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to parse CSV file.',
      );
      setFileName(null);
      setHeaders([]);
      setRows([]);
    }
  }

  function handleRoleChange(role: keyof CsvColumnMapping, rawIndex: string) {
    const colIndex = rawIndex === '' ? null : Number(rawIndex);
    setMapping((prev) => {
      const next: CsvColumnMapping = { ...prev };
      if (colIndex !== null) {
        for (const key of Object.keys(next) as Array<keyof CsvColumnMapping>) {
          if (key !== role && next[key] === colIndex) {
            next[key] = null;
          }
        }
      }
      next[role] = colIndex;
      return next;
    });
  }

  const canPreview =
    rows.length > 0 && (mapping.email !== null || mapping.name !== null);

  const previewPlan = useMemo(() => {
    if (step !== 'preview') {
      return null;
    }
    return planCsvImport(rows, mapping, existingMembers, clubMembers, {
      allowDowngrade,
      allowOverwriteApprovedDse,
    });
  }, [
    step,
    rows,
    mapping,
    existingMembers,
    clubMembers,
    allowDowngrade,
    allowOverwriteApprovedDse,
  ]);

  const actionableCount = previewPlan
    ? previewPlan.toCreate.length + previewPlan.toUpgrade.length
    : 0;

  async function handleApply() {
    if (!previewPlan || actionableCount === 0) {
      return;
    }

    setApplying(true);
    setErrorMessage(null);
    try {
      const summary = await executeCsvImport(activeTermId, previewPlan);
      await onCompleted(summary);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'CSV import failed.',
      );
    } finally {
      setApplying(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !applying) {
          onClose();
        }
      }}
    >
      <SpotlightCard
        className="modal-dialog modal-dialog-lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-csv-modal-title"
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">
              {activeTermId || 'Active Term'} ·{' '}
              {step === 'map'
                ? 'Step 1 — Upload & Map Columns'
                : 'Step 2 — Dry-Run Preview'}
            </span>
            <h2 id="import-csv-modal-title">Import CSV Sheet</h2>
          </div>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Close CSV import modal"
            disabled={applying}
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="modal-body">
          {errorMessage && (
            <div className="alert alert-error" role="alert">
              {errorMessage}
            </div>
          )}

          {step === 'map' ? (
            <div className="csv-step-stack">
              <label className="field">
                <span>Upload CSV File</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="csv-file-input"
                  onChange={handleFileChange}
                />
                {fileName && (
                  <span className="muted field-help">
                    Loaded <span className="tag-mono">{fileName}</span> (
                    {rows.length} rows, {headers.length} columns)
                  </span>
                )}
              </label>

              {headers.length > 0 && (
                <>
                  <div className="csv-mapping-grid">
                    {columnRoles.map((role) => (
                      <label key={role.key} className="field">
                        <span>{role.label}</span>
                        <select
                          className="form-select"
                          value={
                            mapping[role.key] === null
                              ? ''
                              : String(mapping[role.key])
                          }
                          onChange={(e) =>
                            handleRoleChange(role.key, e.target.value)
                          }
                        >
                          <option value="">— Ignore / Not Present —</option>
                          {headers.map((header, idx) => (
                            <option key={`${header}-${idx}`} value={idx}>
                              {header || `Column ${idx + 1}`}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>

                  {mapping.email === null && mapping.name !== null && (
                    <div className="alert alert-warning">
                      <strong>Email-less sheet mode:</strong> Rows will match
                      existing club members by exact case-insensitive{' '}
                      <strong>Name</strong>. Ambiguous or missing names are
                      flagged for manual review without creating placeholders.
                    </div>
                  )}

                  <div className="csv-guardrails">
                    <label className="inline-checkbox">
                      <input
                        type="checkbox"
                        checked={allowDowngrade}
                        onChange={(e) => setAllowDowngrade(e.target.checked)}
                      />
                      <span>
                        Allow downgrading existing paid / exempt dues to unpaid
                      </span>
                    </label>
                    <label className="inline-checkbox">
                      <input
                        type="checkbox"
                        checked={allowOverwriteApprovedDse}
                        onChange={(e) =>
                          setAllowOverwriteApprovedDse(e.target.checked)
                        }
                      />
                      <span>
                        Allow overwriting Approved-Active DSE statuses
                      </span>
                    </label>
                  </div>
                </>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={onClose}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!canPreview}
                  onClick={() => setStep('preview')}
                >
                  Preview Import →
                </button>
              </div>
            </div>
          ) : (
            previewPlan && (
              <div className="csv-step-stack">
                <div className="rollover-stats csv-preview-stats">
                  <div className="rollover-stat-box">
                    <span className="card-label">New Members</span>
                    <strong className="rollover-stat-num">
                      {previewPlan.toCreate.length}
                    </strong>
                  </div>
                  <div className="rollover-stat-box">
                    <span className="card-label">Status Upgrades</span>
                    <strong className="rollover-stat-num">
                      {previewPlan.toUpgrade.length}
                    </strong>
                  </div>
                  <div className="rollover-stat-box">
                    <span className="card-label">Unchanged</span>
                    <strong className="rollover-stat-num">
                      {previewPlan.unchanged.length}
                    </strong>
                  </div>
                  <div className="rollover-stat-box">
                    <span className="card-label">Unmatched</span>
                    <strong className="rollover-stat-num">
                      {previewPlan.unmatched.length}
                    </strong>
                  </div>
                </div>

                <div className="rollover-sections">
                  <details
                    className="rollover-group"
                    open={previewPlan.toCreate.length > 0}
                  >
                    <summary className="csv-summary-toggle">
                      New Members ({previewPlan.toCreate.length})
                    </summary>
                    {previewPlan.toCreate.length === 0 ? (
                      <p className="muted">None.</p>
                    ) : (
                      <ul className="rollover-list">
                        {previewPlan.toCreate.map((item) => (
                          <li key={item.unc_email}>
                            <span className="member-name">{item.name}</span>{' '}
                            <span className="tag-mono">{item.unc_email}</span> ·{' '}
                            <code>{item.dse_status}</code> ·{' '}
                            <code>{item.dues_status}</code>
                            {item.dues_source ? ` (${item.dues_source})` : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>

                  <details
                    className="rollover-group"
                    open={previewPlan.toUpgrade.length > 0}
                  >
                    <summary className="csv-summary-toggle">
                      Status Upgrades ({previewPlan.toUpgrade.length})
                    </summary>
                    {previewPlan.toUpgrade.length === 0 ? (
                      <p className="muted">None.</p>
                    ) : (
                      <ul className="rollover-list">
                        {previewPlan.toUpgrade.map((item) => (
                          <li key={item.unc_email}>
                            <span className="member-name">{item.name}</span>{' '}
                            <span className="tag-mono">{item.unc_email}</span>:{' '}
                            {item.changes.join(', ')}
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>

                  <details
                    className="rollover-group"
                    open={previewPlan.unmatched.length > 0}
                  >
                    <summary className="csv-summary-toggle">
                      Unmatched / Needs Attention ({previewPlan.unmatched.length})
                    </summary>
                    {previewPlan.unmatched.length === 0 ? (
                      <p className="muted">None.</p>
                    ) : (
                      <ul className="rollover-list warning-list">
                        {previewPlan.unmatched.map((item) => (
                          <li key={`${item.rowNumber}-${item.rawName}-${item.rawEmail}`}>
                            Row {item.rowNumber}:{' '}
                            <strong>{item.rawName || item.rawEmail || 'Blank'}</strong>{' '}
                            {item.rawEmail && item.rawName ? `(${item.rawEmail}) ` : ''}
                            — {item.reason}
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>

                  <details className="rollover-group">
                    <summary className="csv-summary-toggle">
                      Unchanged (Skipped) ({previewPlan.unchanged.length})
                    </summary>
                    {previewPlan.unchanged.length === 0 ? (
                      <p className="muted">None.</p>
                    ) : (
                      <ul className="rollover-list">
                        {previewPlan.unchanged.map((item) => (
                          <li key={item.unc_email}>
                            {item.name} ({item.unc_email})
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                </div>

                <div className="modal-actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={applying}
                    onClick={() => setStep('map')}
                  >
                    ← Back to Mapping
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={applying || actionableCount === 0}
                    onClick={handleApply}
                  >
                    {applying
                      ? 'Applying Import…'
                      : `Apply Import (${actionableCount})`}
                  </button>
                </div>
              </div>
            )
          )}
        </div>
      </SpotlightCard>
    </div>
  );
}
