import { useEffect } from 'react';
import {
  clubLinks,
  formatChatChannelList,
} from '../config/clubLinks';

interface OfficerGuideDrawerProps {
  onClose: () => void;
}

export function OfficerGuideDrawer({ onClose }: OfficerGuideDrawerProps) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const activeChannelsLabel = formatChatChannelList(clubLinks.chatChannels);

  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="officer-guide-title"
      >
        <div className="drawer-header">
          <div>
            <span className="eyebrow">Officer Reference</span>
            <h2 id="officer-guide-title">Officer Guide</h2>
            <p className="muted guide-intro">
              Active chat channels:{' '}
              <span className="tag-mono">{activeChannelsLabel}</span> · Press{' '}
              <code>Esc</code> to close
            </p>
          </div>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Close officer guide"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="drawer-body">
          <div className="guide-accordion-list">
            <details className="guide-accordion" open>
              <summary className="guide-accordion-summary">
                1. Weekly Routine
              </summary>
              <div className="guide-accordion-body">
                <p>
                  Run these four steps before practices to keep eligibility and
                  chat rosters current:
                </p>
                <ul>
                  <li>
                    <strong>DSE Paste:</strong> Copy the roster table from DSE
                    and click <strong>Import Roster</strong> (absent members
                    automatically become <code>not_present</code> without being
                    deleted).
                  </li>
                  <li>
                    <strong>DueFlow Sync:</strong> Click{' '}
                    <strong>Sync DueFlow</strong> to pull recent payments and
                    Store orders after the active term&apos;s{' '}
                    <code>start_date</code>.
                  </li>
                  <li>
                    <strong>Exceptions:</strong> Review the{' '}
                    <strong>Exceptions</strong> tab and link any unmatched
                    parent/Apple Pay emails to the student&apos;s{' '}
                    <code>@unc.edu</code> record.
                  </li>
                  <li>
                    <strong>Chat Invites:</strong> Filter by{' '}
                    <strong>Needs Invite</strong> in{' '}
                    <strong>All Members</strong>, invite cleared athletes to{' '}
                    <strong>{activeChannelsLabel}</strong>, and toggle their
                    invite chips on the row.
                  </li>
                </ul>
              </div>
            </details>

            <details className="guide-accordion">
              <summary className="guide-accordion-summary">
                2. Statuses, Filters &amp; Dues Sources
              </summary>
              <div className="guide-accordion-body">
                <ul>
                  <li>
                    <strong>Cleared:</strong> DSE is{' '}
                    <code>Approved-Active</code> and dues are <code>paid</code>{' '}
                    or <code>exempt</code>.
                  </li>
                  <li>
                    <strong>Needs Dues:</strong> DSE is{' '}
                    <code>Approved-Active</code>, dues are <code>unpaid</code>.
                  </li>
                  <li>
                    <strong>Needs DSE:</strong> Dues are <code>paid</code> or{' '}
                    <code>exempt</code>, DSE is not yet{' '}
                    <code>Approved-Active</code>.
                  </li>
                  <li>
                    <strong>Needs Invite:</strong> Cleared members missing an
                    invite in <strong>{activeChannelsLabel}</strong>.
                  </li>
                  <li>
                    <strong>Incomplete:</strong> Neither DSE nor dues cleared.
                  </li>
                  <li>
                    <strong>Dues Sources:</strong> Paid rows track whether
                    payment came from <strong>DueFlow</strong>,{' '}
                    <strong>Full Year</strong>, <strong>Exec</strong>, or{' '}
                    <strong>Manual</strong>.
                  </li>
                </ul>
              </div>
            </details>

            <details className="guide-accordion">
              <summary className="guide-accordion-summary">
                3. Adding &amp; Importing Members
              </summary>
              <div className="guide-accordion-body">
                <ul>
                  <li>
                    <strong>+ Add Member:</strong> Manually add an athlete with
                    automatic UNC email alias normalization (
                    <code>@email/@ad/@live.unc.edu → @unc.edu</code>).
                  </li>
                  <li>
                    <strong>Import CSV:</strong> Map spreadsheet columns for
                    Name, Email, Dues Coverage (<code>Full Year</code>,{' '}
                    <code>Exec</code>, <code>Exempt</code>,{' '}
                    <code>Fall Only</code>), DSE Status, and{' '}
                    <strong>{activeChannelsLabel}</strong> invite flags.
                    Email-less sheets match exact names cleanly and never invent
                    placeholders.
                  </li>
                  <li>
                    <strong>Copy Emails &amp; Export CSV:</strong> Copy
                    deduplicated visible <code>@unc.edu</code> emails formatted
                    for Gmail BCC, or download the filtered view as CSV.
                  </li>
                </ul>
              </div>
            </details>

            <details className="guide-accordion">
              <summary className="guide-accordion-summary">
                4. Audit History &amp; Reverting Edits
              </summary>
              <div className="guide-accordion-body">
                <ul>
                  <li>
                    Click <strong>History</strong> on any member row to inspect
                    every recorded change in <code>member_audit_log</code> with
                    the actor email, timestamp, and field-level diff.
                  </li>
                  <li>
                    Routine DSE re-pastes with no field changes are ignored by
                    the database noise guard.
                  </li>
                  <li>
                    Use <strong>Revert to this state</strong> on any{' '}
                    <code>UPDATE</code> entry to restore editable membership
                    columns cleanly—the revert itself is logged automatically.
                  </li>
                </ul>
              </div>
            </details>

            <details className="guide-accordion">
              <summary className="guide-accordion-summary">
                5. Semester Setup &amp; Spring Rollover
              </summary>
              <div className="guide-accordion-body">
                <ul>
                  <li>
                    <strong>Open Gym Toggle:</strong> Leave{' '}
                    <code>dues_required</code> off during open gym so members
                    with <code>Approved-Active</code> DSE show cleared on{' '}
                    <code>/</code>; turn it on once dues collection begins.
                  </li>
                  <li>
                    <strong>Terms &amp; Links:</strong> Create each semester
                    with its <code>start_date</code>, verify DueFlow checkout
                    links, and click <strong>Set Active</strong>.
                  </li>
                  <li>
                    <strong>Spring Rollover:</strong> Enabled only when the
                    active term ends in <code>-SPRING</code> and a matching{' '}
                    <code>-FALL</code> term exists for the same academic year.
                    Requires reviewing a dry-run preview and typing the exact
                    Spring term ID before carrying over <code>Full Year</code>,{' '}
                    <code>Exec</code>, and <code>Exempt</code> members.
                  </li>
                </ul>
              </div>
            </details>

            <details className="guide-accordion">
              <summary className="guide-accordion-summary">
                6. Competitions
              </summary>
              <div className="guide-accordion-body">
                <ul>
                  <li>
                    Create active meets for the semester with their DueFlow Store
                    URL and optional <code>dueflow_listing_id</code>.
                  </li>
                  <li>
                    Roster club athletes, track <code>unpaid</code> /{' '}
                    <code>paid</code> / <code>waived</code> statuses and travel
                    notes, and export the meet roster via{' '}
                    <strong>Export CSV</strong>.
                  </li>
                  <li>
                    During <strong>Sync DueFlow</strong>, paid Store orders
                    matching a meet upgrade rostered athletes from{' '}
                    <code>unpaid</code> to <code>paid</code> without altering
                    regular semester dues.
                  </li>
                </ul>
              </div>
            </details>
          </div>
        </div>
      </aside>
    </div>
  );
}
