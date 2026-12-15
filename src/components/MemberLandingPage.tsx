import { useEffect, useState, type MouseEvent } from 'react';
import { clubLinks } from '../config/clubLinks';
import {
  formatDuesAmount,
  formatIncreaseDate,
  resolveActivePlanPrice,
} from '../lib/duesPricing';
import { fetchPublicCheckInConfig } from '../lib/publicSettings';
import type { DuesPlan } from '../types/database';
import { ThemeToggle } from './ThemeToggle';

interface MemberLandingPageProps {
  onNavigateAdmin: () => void;
}

export function MemberLandingPage({
  onNavigateAdmin,
}: MemberLandingPageProps) {
  const [duesRequired, setDuesRequired] = useState<boolean | null>(null);
  const [termStartDate, setTermStartDate] = useState<string | null>(null);
  const [activePlans, setActivePlans] = useState<DuesPlan[]>([]);
  const [settingsFallback, setSettingsFallback] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    let mounted = true;

    void fetchPublicCheckInConfig()
      .then((config) => {
        if (mounted) {
          setDuesRequired(config.duesRequired);
          setTermStartDate(config.termStartDate);
          setActivePlans(config.activePlans);
          setSettingsFallback(false);
        }
      })
      .catch(() => {
        if (mounted) {
          // Fall back gracefully so students can still complete DSE & TeamReach
          setDuesRequired(false);
          setTermStartDate(null);
          setActivePlans([]);
          setSettingsFallback(true);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(clubLinks.teamReachCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard API may be unavailable in some contexts; code remains visible
    }
  }

  function handleAdminLinkClick(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onNavigateAdmin();
  }

  const isLoadingSettings = duesRequired === null;
  const isOpenGym = duesRequired === false;

  return (
    <main className="landing-shell">
      <div className="landing-container">
        <header className="landing-hero">
          <div className="card-top-row">
            <span className="eyebrow">UNC Club Gymnastics</span>
            <ThemeToggle />
          </div>
          <h1>Practice &amp; Membership Checklist</h1>
          <p className="muted">
            Complete these 3 quick steps before attending practice so officers
            can verify your eligibility.
          </p>

          {isLoadingSettings && (
            <div className="hero-status hero-status-loading">
              Checking current club dues status…
            </div>
          )}

          {isOpenGym && (
            <div className="hero-status hero-status-opengym">
              Open Gym — Dues Not Required Yet
            </div>
          )}

          {duesRequired === true && (
            <div className="hero-status hero-status-required">
              Active Term — DSE &amp; Club Dues Required
            </div>
          )}

          {settingsFallback && (
            <p className="landing-fallback-note">
              Unable to reach club settings right now; ask an officer at
              practice if dues are currently required.
            </p>
          )}
        </header>

        <ol className="steps-list">
          <li className="step-card">
            <div className="step-badge" aria-hidden="true">
              1
            </div>
            <div className="step-body">
              <div className="step-heading">
                <h2>Register &amp; Sign Waiver</h2>
                <span className="badge badge-required">Required</span>
              </div>
              <p className="muted">
                Join our roster on UNC Sport Clubs&apos; DSE portal and sign the
                liability waiver with your UNC email address. Your DSE status
                must show <strong>Approved-Active</strong>.
              </p>
              <div className="step-actions">
                <a
                  href={clubLinks.dseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-tap"
                >
                  Open DSE ↗
                </a>
              </div>
            </div>
          </li>

          <li
            className={`step-card ${isOpenGym ? 'step-card-optional' : ''}`}
          >
            <div className="step-badge" aria-hidden="true">
              2
            </div>
            <div className="step-body">
              <div className="step-heading">
                <h2>Pay Club Dues</h2>
                {isLoadingSettings ? (
                  <span className="badge badge-neutral">Checking…</span>
                ) : isOpenGym ? (
                  <span className="badge badge-optional">
                    Optional · Open Gym — Dues Not Required Yet
                  </span>
                ) : (
                  <span className="badge badge-required">Required</span>
                )}
              </div>

              {isOpenGym ? (
                <p className="muted">
                  Dues are optional during open gym. Once dues collection opens
                  for the semester, pay via DueFlow using your UNC email.
                </p>
              ) : (
                <>
                  <p className="muted">
                    Pay semester or annual club dues through DueFlow to complete
                    your active membership.
                  </p>
                  <div className="step-callout">
                    <strong>Important:</strong> Enter your{' '}
                    <strong>UNC email</strong> (<code>@unc.edu</code>) in the
                    DueFlow checkout field so your payment automatically matches
                    your roster record.
                  </div>
                </>
              )}

              {activePlans.length > 0 ? (
                <div className="public-plans-grid">
                  {activePlans.map((plan) => {
                    const resolved = resolveActivePlanPrice(
                      plan,
                      termStartDate,
                    );
                    const amountLabel = formatDuesAmount(
                      resolved.currentAmount,
                    );

                    return (
                      <div key={plan.id} className="public-plan-item">
                        <a
                          href={resolved.currentCheckoutUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`btn btn-tap ${
                            isOpenGym ? 'btn-secondary' : 'btn-primary'
                          }`}
                        >
                          Pay {amountLabel} — {plan.name} ↗
                        </a>
                        {!resolved.isLatePrice &&
                          resolved.nextIncreaseDate &&
                          resolved.nextAmount !== null && (
                            <span className="plan-increase-note">
                              Increases to{' '}
                              {formatDuesAmount(resolved.nextAmount)} on{' '}
                              {formatIncreaseDate(
                                resolved.nextIncreaseDate,
                                false,
                              )}
                            </span>
                          )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="step-actions">
                  <a
                    href={clubLinks.dueflowUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`btn btn-tap ${
                      isOpenGym ? 'btn-secondary' : 'btn-primary'
                    }`}
                  >
                    Pay Dues ↗
                  </a>
                </div>
              )}
            </div>
          </li>

          <li className="step-card">
            <div className="step-badge" aria-hidden="true">
              3
            </div>
            <div className="step-body">
              <div className="step-heading">
                <h2>Join TeamReach</h2>
                <span className="badge badge-required">Required</span>
              </div>
              <p className="muted">
                Download or open the TeamReach app and request to join our group
                using the code below. Officers will approve your request once
                your eligibility is verified.
              </p>

              <div className="code-box">
                <div>
                  <span className="code-label">TeamReach Group Code</span>
                  <code className="group-code">{clubLinks.teamReachCode}</code>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={handleCopyCode}
                >
                  {copiedCode ? 'Copied!' : 'Copy Code'}
                </button>
              </div>

              <div className="step-actions">
                <a
                  href={clubLinks.teamReachUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-tap"
                >
                  Open TeamReach ↗
                </a>
              </div>
            </div>
          </li>
        </ol>

        <footer className="landing-footer">
          <a
            href="/admin"
            className="footer-admin-link"
            onClick={handleAdminLinkClick}
          >
            Officer Login
          </a>
        </footer>
      </div>
    </main>
  );
}
