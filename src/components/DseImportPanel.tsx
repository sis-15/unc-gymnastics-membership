import { useState, type FormEvent } from 'react';
import type { DseImportSummary } from '../lib/membershipApi';

interface DseImportPanelProps {
  activeTermId: string;
  onImport: (rawInput: string) => Promise<DseImportSummary>;
}

export function DseImportPanel({
  activeTermId,
  onImport,
}: DseImportPanelProps) {
  const [rawInput, setRawInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [summary, setSummary] = useState<DseImportSummary | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rawInput.trim()) {
      return;
    }

    setImporting(true);
    setErrorMessage(null);

    try {
      const result = await onImport(rawInput);
      setSummary(result);
      if (result.applied) {
        setRawInput('');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to import DSE roster.',
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>DSE Paste-to-Import</h2>
          <p className="muted">
            Paste tab-separated rows copied from the DSE roster page for{' '}
            <strong>{activeTermId}</strong>. Missing members are flagged{' '}
            <code>not_present</code> and never deleted.
          </p>
        </div>
      </div>

      <form className="import-form" onSubmit={handleSubmit}>
        <textarea
          className="import-textarea"
          rows={5}
          value={rawInput}
          onChange={(event) => setRawInput(event.target.value)}
          placeholder="Paste DSE roster rows here (Name, Grade, Roles, Email, Phone, Status)…"
          aria-label="DSE roster paste input"
        />

        <div className="import-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={importing || !rawInput.trim()}
          >
            {importing ? 'Importing…' : 'Import Roster'}
          </button>
          {rawInput && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={importing}
              onClick={() => setRawInput('')}
            >
              Clear
            </button>
          )}
        </div>
      </form>

      {errorMessage && (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      )}

      {summary && (
        <div className="import-summary">
          {!summary.applied ? (
            <div className="alert alert-warning">
              No valid member rows were parsed, so the database was not
              modified. Check the warnings below.
            </div>
          ) : (
            <div className="summary-pills">
              <span className="stat-pill">
                Processed: <strong>{summary.processed}</strong>
              </span>
              <span className="stat-pill">
                New: <strong>{summary.added}</strong>
              </span>
              <span className="stat-pill">
                Updated: <strong>{summary.updated}</strong>
              </span>
              <span className="stat-pill">
                Status Changes: <strong>{summary.statusChanges.length}</strong>
              </span>
              <span className="stat-pill">
                Duplicates Skipped: <strong>{summary.duplicates}</strong>
              </span>
              <span className="stat-pill">
                Missing From Import:{' '}
                <strong>{summary.missingFromImport.length}</strong>
              </span>
            </div>
          )}

          {summary.statusChanges.length > 0 && (
            <div className="import-details">
              <h3>Status Changes ({summary.statusChanges.length})</h3>
              <ul className="detail-list">
                {summary.statusChanges.map((change) => (
                  <li key={change.unc_email}>
                    <strong>{change.name || change.unc_email}</strong> (
                    <code>{change.unc_email}</code>):{' '}
                    <code>{change.previous_status}</code> →{' '}
                    <code>{change.new_status}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {summary.warnings.length > 0 && (
            <div className="import-details">
              <h3>Parse Warnings ({summary.warnings.length})</h3>
              <ul className="detail-list warning-list">
                {summary.warnings.map((warning) => (
                  <li key={`${warning.lineNumber}-${warning.reason}`}>
                    Line {warning.lineNumber}: {warning.reason} (
                    <code>{warning.rawLine}</code>)
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
