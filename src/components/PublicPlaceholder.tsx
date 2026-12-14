interface PublicPlaceholderProps {
  onNavigateAdmin: () => void;
}

export function PublicPlaceholder({
  onNavigateAdmin,
}: PublicPlaceholderProps) {
  return (
    <main className="placeholder-shell">
      <div className="placeholder-card">
        <span className="eyebrow">UNC Club Gymnastics</span>
        <h1>Membership Portal</h1>
        <p className="muted">
          The public 3-step member onboarding guide (DSE registration, club
          dues, and TeamReach) will be added in Phase 5.
        </p>
        <div className="placeholder-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={onNavigateAdmin}
          >
            Officer Dashboard →
          </button>
        </div>
      </div>
    </main>
  );
}
