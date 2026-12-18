import { useEffect, useState, type FormEvent } from 'react';
import {
  DUES_SOURCE_LABELS,
  DUES_SOURCE_OPTIONS,
  prepareManualMemberInput,
  type ManualMemberInput,
} from '../lib/dashboardMetrics';
import type { DuesSource, DuesStatus } from '../types/database';
import { SpotlightCard } from './SpotlightCard';

interface AddMemberModalProps {
  isOpen: boolean;
  activeTermId: string;
  onClose: () => void;
  onAddMember: (input: ManualMemberInput) => Promise<void>;
}

const DSE_STATUS_OPTIONS = [
  'not_present',
  'Approved-Active',
  'Pending',
  'Incomplete',
  'Disapproved',
  'Approved-Inactive',
] as const;

export function AddMemberModal({
  isOpen,
  activeTermId,
  onClose,
  onAddMember,
}: AddMemberModalProps) {
  const [name, setName] = useState('');
  const [uncEmail, setUncEmail] = useState('');
  const [dseStatus, setDseStatus] = useState<string>('not_present');
  const [duesStatus, setDuesStatus] = useState<DuesStatus>('unpaid');
  const [duesSource, setDuesSource] = useState<DuesSource>('manual');
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, saving, onClose]);

  if (!isOpen) {
    return null;
  }

  function resetForm() {
    setName('');
    setUncEmail('');
    setDseStatus('not_present');
    setDuesStatus('unpaid');
    setDuesSource('manual');
    setErrorMessage(null);
  }

  function handleClose() {
    if (saving) {
      return;
    }
    resetForm();
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    let normalizedPayload: ReturnType<typeof prepareManualMemberInput>;
    try {
      normalizedPayload = prepareManualMemberInput({
        name,
        unc_email: uncEmail,
        dse_status: dseStatus,
        dues_status: duesStatus,
        dues_source: duesStatus === 'paid' ? duesSource : null,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Please check member details.',
      );
      return;
    }

    setSaving(true);
    try {
      await onAddMember(normalizedPayload);
      resetForm();
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to add member.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <SpotlightCard
        className="modal-dialog modal-dialog-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-member-modal-title"
      >
        <div className="modal-header">
          <div>
            <span className="eyebrow">{activeTermId || 'Active Term'}</span>
            <h2 id="add-member-modal-title">Add Member</h2>
          </div>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Close add member modal"
            disabled={saving}
            onClick={handleClose}
          >
            Close
          </button>
        </div>

        <div className="modal-body">
          <form className="modal-form" onSubmit={handleSubmit}>
            <label className="field">
              <span>Full Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
                required
                autoFocus
                disabled={saving}
              />
            </label>

            <label className="field">
              <span>UNC Email</span>
              <input
                type="email"
                value={uncEmail}
                onChange={(e) => setUncEmail(e.target.value)}
                placeholder="jane.doe@unc.edu"
                required
                disabled={saving}
              />
              <span className="muted field-help">
                <span className="tag-mono">@email / @ad / @live.unc.edu</span>{' '}
                aliases normalize to <span className="tag-mono">@unc.edu</span>.
              </span>
            </label>

            <div className="modal-form-grid">
              <label className="field">
                <span>DSE Status</span>
                <select
                  className="form-select"
                  value={dseStatus}
                  onChange={(e) => setDseStatus(e.target.value)}
                  disabled={saving}
                >
                  {DSE_STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Dues Status</span>
                <select
                  className="form-select"
                  value={duesStatus}
                  onChange={(e) => setDuesStatus(e.target.value as DuesStatus)}
                  disabled={saving}
                >
                  <option value="unpaid">unpaid</option>
                  <option value="paid">paid</option>
                  <option value="exempt">exempt</option>
                </select>
              </label>
            </div>

            {duesStatus === 'paid' && (
              <label className="field">
                <span>Dues Source</span>
                <select
                  className="form-select"
                  value={duesSource}
                  onChange={(e) => setDuesSource(e.target.value as DuesSource)}
                  disabled={saving}
                >
                  {DUES_SOURCE_OPTIONS.map((source) => (
                    <option key={source} value={source}>
                      {DUES_SOURCE_LABELS[source]}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {errorMessage && (
              <div className="alert alert-error" role="alert">
                {errorMessage}
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={handleClose}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving}
              >
                {saving ? 'Saving…' : 'Save Member'}
              </button>
            </div>
          </form>
        </div>
      </SpotlightCard>
    </div>
  );
}
