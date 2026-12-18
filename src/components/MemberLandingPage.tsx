import { useEffect, useState, type FormEvent, type MouseEvent } from 'react';
import type { ChatChannelId } from '../config/clubLinks';
import {
  CHAT_INVITE_FALLBACK_MESSAGE,
  clubLinks,
  formatChatChannelList,
} from '../config/clubLinks';
import {
  getCompetitionPaymentTone,
  SEMANTIC_TONE_CLASSES,
} from '../config/statusStyles';
import {
  checkInStatus,
  fetchPublicCheckInConfig,
  formatOrderDeadline,
  resolvePublicCheckoutButtons,
} from '../lib/publicSettings';
import type {
  DuesPlan,
  PublicCheckInStatusResult,
  StoreItem,
} from '../types/database';
import { SpotlightCard } from './SpotlightCard';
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
  const [copiedChannelId, setCopiedChannelId] =
    useState<ChatChannelId | null>(null);
  const [lookupEmail, setLookupEmail] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [statusResult, setStatusResult] =
    useState<PublicCheckInStatusResult | null>(null);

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

  async function handleCopyCode(channelId: ChatChannelId, code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedChannelId(channelId);
      window.setTimeout(
        () =>
          setCopiedChannelId((current) =>
            current === channelId ? null : current,
          ),
        2000,
      );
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

  async function handleStatusSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lookupEmail.trim()) {
      return;
    }
    setCheckingStatus(true);
    setLookupError(null);
    try {
      const result = await checkInStatus(lookupEmail);
      setStatusResult(result);
    } catch (err) {
      setLookupError(
        err instanceof Error ? err.message : 'Unable to check status.',
      );
      setStatusResult(null);
    } finally {
      setCheckingStatus(false);
    }
  }

  const isLoadingSettings = duesRequired === null;
  const isOpenGym = duesRequired === false;
  const checkoutButtons = resolvePublicCheckoutButtons(
    activePlans,
    clubLinks.dueflowUrl,
  );

  function renderChatChannelCards(compact = false) {
    return (
      <div className="chat-channels-list">
        {clubLinks.chatChannels.map((channel) => (
          <div key={channel.id} className="chat-channel-card">
            <div className="chat-channel-head">
              <strong>{channel.label}</strong>
              {!channel.url && !channel.code && (
                <span className="muted">{CHAT_INVITE_FALLBACK_MESSAGE}</span>
              )}
            </div>
            {channel.code && (
              <div className="code-box">
                <div>
                  <span className="code-label">Group Code</span>
                  <span className="group-code">{channel.code}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={() => handleCopyCode(channel.id, channel.code!)}
                >
                  {copiedChannelId === channel.id ? 'Copied' : 'Copy Code'}
                </button>
              </div>
            )}
            {channel.url && (
              <div className="step-actions">
                <a
                  href={channel.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`btn btn-secondary btn-tap ${compact ? 'btn-small' : ''}`}
                >
                  Open {channel.label} ↗
                </a>
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <main className="landing-shell">
      <div className="landing-container">
        <SpotlightCard as="header" className="landing-hero">
          <div className="card-top-row">
            <span className="eyebrow">UNC Club Gymnastics</span>
            <ThemeToggle />
          </div>
          <h1>Practice Check-In</h1>

          {isLoadingSettings && (
            <div className="hero-status">
              <span
                className={`status-indicator ${SEMANTIC_TONE_CLASSES.slate}`}
              >
                <span className="status-dot" aria-hidden="true" />
                Checking dues status…
              </span>
            </div>
          )}

          {isOpenGym && (
            <div className="hero-status">
              <span
                className={`status-indicator ${SEMANTIC_TONE_CLASSES.emerald}`}
              >
                <span className="status-dot" aria-hidden="true" />
                Open Gym — Dues Not Required Yet
              </span>
            </div>
          )}

          {duesRequired === true && (
            <div className="hero-status">
              <span className={`status-indicator ${SEMANTIC_TONE_CLASSES.sky}`}>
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
        </SpotlightCard>

        <SpotlightCard
          as="section"
          className="checkin-lookup-card"
          aria-label="Check your eligibility status"
        >
          <form className="checkin-lookup-form" onSubmit={handleStatusSubmit}>
            <input
              type="email"
              value={lookupEmail}
              onChange={(e) => setLookupEmail(e.target.value)}
              placeholder="Check status with @unc.edu email…"
              aria-label="UNC email for status check"
              required
            />
            <button
              type="submit"
              className="btn btn-primary"
              disabled={checkingStatus || !lookupEmail.trim()}
            >
              {checkingStatus ? 'Checking…' : 'Check Status'}
            </button>
          </form>

          {lookupError && (
            <div className="alert alert-error" role="alert">
              {lookupError}
            </div>
          )}

          {statusResult && (
            <div className="lookup-result">
              {!statusResult.found ? (
                <div className="lookup-status-row">
                  <span
                    className={`status-pill ${SEMANTIC_TONE_CLASSES.rose}`}
                  >
                    <span className="status-dot" aria-hidden="true" />
                    Not on roster yet — complete Step 1 below
                  </span>
                </div>
              ) : (
                <div className="lookup-status-row">
                  <span
                    className={`status-pill ${
                      statusResult.is_active
                        ? SEMANTIC_TONE_CLASSES.emerald
                        : SEMANTIC_TONE_CLASSES.amber
                    }`}
                  >
                    <span className="status-dot" aria-hidden="true" />
                    {statusResult.is_active
                      ? 'Cleared for Practice'
                      : 'Action Needed'}
                  </span>
                  <span className="muted tabular-cell">
                    DSE: <span className="tag-mono">{statusResult.dse_status}</span>{' '}
                    · Dues:{' '}
                    <span className="tag-mono">
                      {statusResult.dues_required
                        ? statusResult.dues_status
                        : `${statusResult.dues_status} (open gym)`}
                    </span>
                  </span>
                </div>
              )}

              {statusResult.found && statusResult.is_active && (
                <div className="lookup-chat-channels">
                  <span className="code-label">Club Chat Access</span>
                  {renderChatChannelCards(true)}
                </div>
              )}

              {statusResult.competitions.length > 0 && (
                <div className="lookup-competitions">
                  {statusResult.competitions.map((comp) => {
                    const statusClass =
                      SEMANTIC_TONE_CLASSES[
                        getCompetitionPaymentTone(comp.payment_status)
                      ];
                    const statusLabel =
                      comp.payment_status === 'paid'
                        ? 'Paid'
                        : comp.payment_status === 'waived'
                          ? 'Waived'
                          : 'Unpaid';

                    return (
                      <div
                        key={comp.competition_id}
                        className="lookup-comp-card"
                      >
                        <div className="lookup-comp-info">
                          <strong className="member-name">{comp.name}</strong>
                          <div className="lookup-comp-meta">
                            <span className="muted tabular-cell">
                              {comp.event_date}
                            </span>
                            <span className={`status-pill ${statusClass}`}>
                              <span className="status-dot" aria-hidden="true" />
                              {statusLabel}
                            </span>
                          </div>
                        </div>

                        {comp.payment_status === 'unpaid' &&
                          comp.dueflow_url && (
                            <a
                              href={comp.dueflow_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-primary btn-small"
                            >
                              Pay Meet Fee ↗
                            </a>
                          )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </SpotlightCard>

        <ol className="steps-list">
          <SpotlightCard as="li" className="step-card">
            <div className="step-badge" aria-hidden="true">
              1
            </div>
            <div className="step-body">
              <div className="step-heading">
                <h2>Register &amp; Sign Waiver</h2>
                <span className={`status-indicator ${SEMANTIC_TONE_CLASSES.sky}`}>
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
          </SpotlightCard>

          <SpotlightCard
            as="li"
            className={`step-card ${isOpenGym ? 'step-card-optional' : ''}`}
          >
            <div className="step-badge" aria-hidden="true">
              2
            </div>
            <div className="step-body">
              <div className="step-heading">
                <h2>Pay Club Dues</h2>
                {isLoadingSettings ? (
                  <span
                    className={`status-indicator ${SEMANTIC_TONE_CLASSES.slate}`}
                  >
                    <span className="status-dot" aria-hidden="true" />
                    Checking…
                  </span>
                ) : isOpenGym ? (
                  <span
                    className={`status-indicator ${SEMANTIC_TONE_CLASSES.emerald}`}
                  >
                    <span className="status-dot" aria-hidden="true" />
                    Optional · Open Gym
                  </span>
                ) : (
                  <span
                    className={`status-indicator ${SEMANTIC_TONE_CLASSES.sky}`}
                  >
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
          </SpotlightCard>

          <SpotlightCard as="li" className="step-card">
            <div className="step-badge" aria-hidden="true">
              3
            </div>
            <div className="step-body">
              <div className="step-heading">
                <h2>Join {formatChatChannelList(clubLinks.chatChannels)}</h2>
                <span className={`status-indicator ${SEMANTIC_TONE_CLASSES.sky}`}>
                  <span className="status-dot" aria-hidden="true" />
                  Required
                </span>
              </div>
              <p className="muted">
                Join the club chat channel(s) below once your eligibility is
                cleared by an officer.
              </p>

              {renderChatChannelCards(false)}
            </div>
          </SpotlightCard>
        </ol>

        {storeItems.length > 0 && (
          <SpotlightCard
            as="section"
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
          </SpotlightCard>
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
