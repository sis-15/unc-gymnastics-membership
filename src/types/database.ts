export type DuesStatus = 'unpaid' | 'paid' | 'exempt';
export type DuesSource = 'dueflow' | 'full_year' | 'exec' | 'manual';
export type InviteChannel = 'groupme_invited' | 'teamreach_invited';
export type PlanType = 'semester' | 'annual';
export type StoreItemCategory = 'merch' | 'leotard';

export interface AppSettings {
  id: number;
  active_term_id: string;
  dues_required: boolean;
  last_dse_import_at: string | null;
  last_dueflow_sync_at: string | null;
}

export interface Term {
  id: string;
  name: string;
  academic_year: string | null;
  start_date: string | null;
  is_active: boolean;
}

export interface DuesPlan {
  id: string;
  term_id: string;
  name: string;
  coverage: PlanType;
  base_checkout_url: string;
  is_active: boolean;
  sort_order: number;
}

export interface StoreItem {
  id: string;
  title: string;
  category: StoreItemCategory;
  dueflow_url: string;
  dueflow_listing_id: string | null;
  order_deadline: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface CurrentTermMembership {
  id: string;
  unc_email: string;
  name: string;
  payment_emails: string[];
  member_created_at: string;
  term_id: string;
  dse_status: string;
  dues_status: DuesStatus;
  dues_source: DuesSource | null;
  plan_type: PlanType | null;
  amount_paid: number | null;
  last_dse_sync: string | null;
  dues_required: boolean;
  is_active: boolean;
  groupme_invited: boolean;
  teamreach_invited: boolean;
}

export interface ImportLog {
  id: string;
  imported_by: string | null;
  created_at: string;
  records_processed: number;
  new_members: number;
  updated_members: number;
  status_changes: number;
}

export interface MemberAuditLogEntry {
  id: number;
  unc_email: string;
  term_id: string;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  changed_by: string;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  changed_at: string;
}

export interface UnmatchedPayment {
  id: string;
  dueflow_payment_id: string;
  payer_email: string;
  amount_paid: number | null;
  plan_type: PlanType | null;
  paid_at: string;
  resolved_member_email: string | null;
  created_at: string;
}

export type CompetitionPaymentStatus = 'unpaid' | 'paid' | 'waived';

export interface Competition {
  id: string;
  term_id: string;
  name: string;
  location: string | null;
  event_date: string;
  registration_deadline: string | null;
  dueflow_url: string | null;
  dueflow_listing_id: string | null;
  is_active: boolean;
}

export interface CompetitionMember {
  id: string;
  competition_id: string;
  unc_email: string;
  member_name?: string;
  payment_status: CompetitionPaymentStatus;
  amount_paid: number | null;
  events: string[];
  notes: string | null;
}

export interface PublicCompetitionStatus {
  competition_id: string;
  name: string;
  event_date: string;
  payment_status: CompetitionPaymentStatus;
  dueflow_url: string | null;
}

export interface PublicCheckInStatusResult {
  found: boolean;
  dse_status: string | null;
  dues_status: DuesStatus | null;
  dues_required: boolean;
  is_active: boolean;
  competitions: PublicCompetitionStatus[];
}
