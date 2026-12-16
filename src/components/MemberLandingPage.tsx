import { useEffect, useState, type MouseEvent } from 'react';
import { clubLinks } from '../config/clubLinks';
import {
  fetchPublicCheckInConfig,
  formatOrderDeadline,
  resolvePublicCheckoutButtons,
} from '../lib/publicSettings';
import type { DuesPlan, StoreItem } from '../types/database';
import { ThemeToggle } from './ThemeToggle';

interface MemberLandingPageProps {
  onNavigateAdmin: () => void;
}

export function MemberLandingPage({
  onNavigateAdmin,
}: MemberLandingPageProps) {
  const [duesRequired, setDuesRequired] = useState<boolean | null>(null);
  const [activePlans, setActivePlans] = useState<DuesPlan[]>([]);
  const [storeItems, setStoreItems] = useState<StoreItem[]>([]);
  const [settingsFallback, setSettingsFallback] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    let mounted = true;

    void fetchPublicCheckInConfig()
      .then((config) => {
        if (mounted) {
          setDuesRequired(config.duesRequired);
          setActivePlans(config.activePlans);
          setStoreItems(config.storeItems);
          setSettingsFallback(false);
        }
      })
      .catch(() => {
        if (mounted) {
          // Fall back gracefully so students can still complete DSE & TeamReach
          setDuesRequired(false);
          setActivePlans([]);
          setStoreItems([]);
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
  const checkoutButtons = resolvePublicCheckoutButtons(
    activePlans,
    clubLinks.dueflowUrl,
  );

  return (
    <main className="landing-shell">
      <div className="landing-container">
        <header className="landing-hero">
          <div className="card-top-row">
            <span className="eyebrow">UNC Club Gymnastics</span>
            <ThemeToggle />
          </div>
          <h1>Practice Check-In</h1>

          {isLoadingSettings && (
            <div className="hero-status">
              <span className="status-indicator status-inactive">
                <span className="status-dot" aria-hidden="true" />
                Checking dues status…
              </span>
            </div>
          )}

          {isOpenGym && (
            <div className="hero-status">
              <span className="status-indicator status-active">
                <span className="status-dot" aria-hidden="true" />
                Open Gym — Dues Not Required Yet
              </span>
            </div>
          )}

          {duesRequired === true && (
            <div className="hero-status">
              <span className="status-indicator status-info">
                <span className="status-dot" aria-hidden="true" />
                Active Term — DSE &amp; Club Dues Required
              </span>
            </div>
          )}

          {storeItems.length > 0 && (
            <div className="hero-jump-row">
              <a href="#merch" className="btn-link btn-small-link">
                Merch &amp; Leotards ({storeItems.length}) ↓
              </a>
            </div>
          )}

          {settingsFallback && (
            <p className="landing-fallback-note">
              Unable to load club settings; confirm dues status with an officer
              at practice.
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
                <span className="status-indicator status-info">
                  <span className="status-dot" aria-hidden="true" />
                  Required
                </span>
              </div>
              <p className="muted">
                Join the DSE roster with your UNC email and sign the waiver.
                Status must show <strong>Approved-Active</strong>.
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
                  <span className="status-indicator status-inactive">
                    <span className="status-dot" aria-hidden="true" />
                    Checking…
                  </span>
                ) : isOpenGym ? (
                  <span className="status-indicator status-active">
                    <span className="status-dot" aria-hidden="true" />
                    Optional · Open Gym
                  </span>
                ) : (
                  <span className="status-indicator status-info">
                    <span className="status-dot" aria-hidden="true" />
                    Required
                  </span>
                )}
              </div>

              {isOpenGym ? (
                <p className="muted">
                  Dues are optional during open gym. Pay on DueFlow once dues
                  collection opens for the semester.
                </p>
              ) : (
                <div className="step-callout">
                  Enter your <strong>UNC email</strong> (
                  <span className="tag-mono">@unc.edu</span>) at DueFlow
                  checkout so your payment links to your roster profile.
                </div>
              )}

              <div className="step-actions">
                {checkoutButtons.map((button) => (
                  <a
                    key={button.key}
                    href={button.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`btn btn-tap ${
                      isOpenGym ? 'btn-secondary' : 'btn-primary'
                    }`}
                  >
                    {button.label} ↗
                  </a>
                ))}
              </div>
            </div>
          </li>

          <li className="step-card">
            <div className="step-badge" aria-hidden="true">
              3
            </div>
            <div className="step-body">
              <div className="step-heading">
                <h2>Join TeamReach</h2>
                <span className="status-indicator status-info">
                  <span className="status-dot" aria-hidden="true" />
                  Required
                </span>
              </div>
              <p className="muted">
                Request to join with the code below. Officers approve requests
                once your eligibility is verified.
              </p>

              <div className="code-box">
                <div>
                  <span className="code-label">Group Code</span>
                  <span className="group-code">{clubLinks.teamReachCode}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={handleCopyCode}
                >
                  {copiedCode ? 'Copied' : 'Copy Code'}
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

        {storeItems.length > 0 && (
          <section
            id="merch"
            className="store-section"
            aria-label="Merch and Leotards"
          >
            <div className="store-section-header">
              <h2>Merch &amp; Leotards</h2>
              <span className="tag-mono">DueFlow Store</span>
            </div>

            <ul className="store-items-list">
              {storeItems.map((item) => {
                const deadlineLabel = formatOrderDeadline(item.order_deadline);
                return (
                  <li key={item.id} className="store-item-row">
                    <div className="store-item-info">
                      <div className="store-item-meta">
                        <span className="tag-mono store-category-tag">
                          {item.category === 'leotard' ? 'Leotard' : 'Merch'}
                        </span>
                        {deadlineLabel && (
                          <span className="store-deadline tabular-cell">
                            {deadlineLabel}
                          </span>
                        )}
                      </div>
                      <strong className="store-item-title">{item.title}</strong>
                    </div>

                    <a
                      href={item.dueflow_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-tap store-order-btn"
                    >
                      Order on DueFlow ↗
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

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
