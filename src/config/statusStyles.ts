import type {
  CompetitionPaymentStatus,
  DuesSource,
  DuesStatus,
} from '../types/database';
import type {
  ExceptionBadgeKind,
  RosterFilterPreset,
} from '../lib/dashboardMetrics';

export type SemanticTone =
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'sky'
  | 'slate';

export interface SemanticToneMeta {
  tone: SemanticTone;
  className: string;
  familyLabel: string;
  meaning: string;
}

export const SEMANTIC_TONE_CLASSES: Record<SemanticTone, string> = {
  emerald: 'tone-emerald',
  amber: 'tone-amber',
  rose: 'tone-rose',
  violet: 'tone-violet',
  sky: 'tone-sky',
  slate: 'tone-slate',
};

export interface PresetStyleMeta {
  tone: SemanticTone;
  className: string;
  label: string;
  description: string;
}

export const ROSTER_PRESET_STYLES: Record<RosterFilterPreset, PresetStyleMeta> =
  {
    all: {
      tone: 'slate',
      className: SEMANTIC_TONE_CLASSES.slate,
      label: 'All',
      description: 'Every member in the active term',
    },
    cleared: {
      tone: 'emerald',
      className: SEMANTIC_TONE_CLASSES.emerald,
      label: 'Cleared',
      description: 'Approved-Active DSE and paid or exempt dues',
    },
    needs_dues: {
      tone: 'amber',
      className: SEMANTIC_TONE_CLASSES.amber,
      label: 'Needs Dues',
      description: 'Approved-Active DSE awaiting dues payment',
    },
    needs_dse: {
      tone: 'rose',
      className: SEMANTIC_TONE_CLASSES.rose,
      label: 'Needs DSE',
      description: 'Dues settled, awaiting Approved-Active DSE',
    },
    needs_invite: {
      tone: 'violet',
      className: SEMANTIC_TONE_CLASSES.violet,
      label: 'Needs Invite',
      description: 'Cleared members awaiting a chat channel invite',
    },
    incomplete: {
      tone: 'slate',
      className: SEMANTIC_TONE_CLASSES.slate,
      label: 'Incomplete',
      description: 'Missing both Approved-Active DSE and dues',
    },
  };

export const OFFICER_GUIDE_STATUS_LEGEND: readonly SemanticToneMeta[] = [
  {
    tone: 'emerald',
    className: SEMANTIC_TONE_CLASSES.emerald,
    familyLabel: 'Emerald',
    meaning:
      'Cleared filter, Approved-Active DSE, paid dues, and completed chat invites',
  },
  {
    tone: 'amber',
    className: SEMANTIC_TONE_CLASSES.amber,
    familyLabel: 'Amber',
    meaning: 'Needs Dues filter, unpaid dues, and Pending / Incomplete DSE',
  },
  {
    tone: 'rose',
    className: SEMANTIC_TONE_CLASSES.rose,
    familyLabel: 'Rose',
    meaning:
      'Needs DSE filter, Not in latest DSE (not_present), and unmatched payment warnings',
  },
  {
    tone: 'violet',
    className: SEMANTIC_TONE_CLASSES.violet,
    familyLabel: 'Violet',
    meaning: 'Needs Invite filter and pending chat-invite indicators only',
  },
  {
    tone: 'sky',
    className: SEMANTIC_TONE_CLASSES.sky,
    familyLabel: 'Carolina Blue / Sky',
    meaning: 'Primary actions and exempt / waived / Full Year / Exec badges',
  },
  {
    tone: 'slate',
    className: SEMANTIC_TONE_CLASSES.slate,
    familyLabel: 'Slate',
    meaning: 'All filter, Incomplete filter, and neutral metadata labels',
  },
];

export function getToneClass(tone: SemanticTone): string {
  return SEMANTIC_TONE_CLASSES[tone];
}

export function getDseStatusTone(dseStatus: string): SemanticTone {
  switch (dseStatus) {
    case 'Approved-Active':
      return 'emerald';
    case 'not_present':
    case 'Disapproved':
    case 'Denied':
    case 'Expired':
    case 'Suspended':
    case 'Withdrawn':
      return 'rose';
    case 'Pending':
    case 'Incomplete':
    case 'Waitlisted':
    case 'Approved-Inactive':
    case 'Inactive':
      return 'amber';
    case 'Approved':
      return 'sky';
    default:
      return 'slate';
  }
}

export function getDuesStatusTone(duesStatus: DuesStatus): SemanticTone {
  switch (duesStatus) {
    case 'paid':
      return 'emerald';
    case 'unpaid':
      return 'amber';
    case 'exempt':
      return 'sky';
  }
}

export function getDuesSourceTone(source: DuesSource | null): SemanticTone {
  switch (source) {
    case 'full_year':
    case 'exec':
      return 'sky';
    case 'dueflow':
      return 'emerald';
    case 'manual':
    case null:
      return 'slate';
  }
}

export function getInviteStatusTone(invited: boolean): SemanticTone {
  return invited ? 'emerald' : 'violet';
}

export function getCompetitionPaymentTone(
  status: CompetitionPaymentStatus,
): SemanticTone {
  switch (status) {
    case 'paid':
      return 'emerald';
    case 'waived':
      return 'sky';
    case 'unpaid':
      return 'amber';
  }
}

export function getExceptionBadgeTone(kind: ExceptionBadgeKind): SemanticTone {
  switch (kind) {
    case 'not_present':
      return 'rose';
    case 'dse_incomplete':
    case 'dues_unpaid':
      return 'amber';
  }
}

export function getActiveFlagTone(isActive: boolean): SemanticTone {
  return isActive ? 'emerald' : 'slate';
}
