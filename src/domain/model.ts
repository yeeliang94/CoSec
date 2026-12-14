import { defaultImportSettings, type ImportSettings } from './imports';
export type Capability =
  | 'prepare_job'
  | 'review_pack'
  | 'confirm_record'
  | 'manage_catalogue'
  | 'manage_users'
  | 'manage_people'
  | 'manage_templates'
  | 'generate_documents'
  | 'view_audit'
  | 'export_audit'
  /** See identity numbers, dates of birth and passport expiry dates unmasked. */
  | 'view_identity';
/**
 * Three access levels, one per person. Each adds to the one before: a Member does all the work,
 * a User admin also manages users and teams, a System admin also changes firm and app settings.
 */
export type AccessLevel = 'member' | 'user_admin' | 'system_admin';
export const ACCESS_LEVELS: readonly AccessLevel[] = ['member', 'user_admin', 'system_admin'];
export const ACCESS_LABELS: Record<AccessLevel, string> = {
  member: 'Member',
  user_admin: 'User admin',
  system_admin: 'System admin',
};
/** One short sentence per level, for the hint beside each choice. */
export const ACCESS_HINTS: Record<AccessLevel, string> = {
  member: 'Does all the work and uses templates, with no access to users or settings',
  user_admin: 'Also edits templates and manages users and teams',
  system_admin: 'Also changes firm and app settings',
};
/**
 * The lowest access level each capability needs. Typed as a full record, so a new capability
 * does not build until it is given a level: no feature can forget to decide who may use it.
 */
export const CAPABILITY_LEVEL: Record<Capability, AccessLevel> = {
  prepare_job: 'member',
  review_pack: 'member',
  confirm_record: 'member',
  manage_people: 'member',
  manage_templates: 'user_admin',
  generate_documents: 'member',
  view_audit: 'member',
  view_identity: 'member',
  manage_users: 'user_admin',
  manage_catalogue: 'system_admin',
  export_audit: 'system_admin',
};
/** Whether `level` includes everything `needed` allows. */
export function atLeast(level: AccessLevel, needed: AccessLevel) {
  return ACCESS_LEVELS.indexOf(level) >= ACCESS_LEVELS.indexOf(needed);
}
/** Every capability a level holds, worked out from `CAPABILITY_LEVEL`. */
export function capabilitiesOf(level: AccessLevel): Capability[] {
  return (Object.keys(CAPABILITY_LEVEL) as Capability[]).filter((c) =>
    atLeast(level, CAPABILITY_LEVEL[c]),
  );
}
/**
 * Whether someone at `actor` level may change an account at `target` level: only a System admin
 * makes, changes or removes a System admin, so a User admin can never lock them out.
 */
export function mayChangeAccess(actor: AccessLevel, target: AccessLevel) {
  return target !== 'system_admin' || actor === 'system_admin';
}
/** The highest level whose every capability is held: the level an Actor was loaded with. */
export function levelOf(capabilities: readonly Capability[]): AccessLevel {
  return (
    [...ACCESS_LEVELS]
      .reverse()
      .find((level) => capabilitiesOf(level).every((c) => capabilities.includes(c))) ?? 'member'
  );
}
export const ACCESS_CAPABILITIES: Record<AccessLevel, Capability[]> = {
  member: capabilitiesOf('member'),
  user_admin: capabilitiesOf('user_admin'),
  system_admin: capabilitiesOf('system_admin'),
};
/**
 * What a person can do, area by area, as the user page shows it. Each area lists what each
 * capability adds, in order; the last one the person holds is the answer, and none reads "None".
 */
export const ACCESS_AREAS: { area: string; steps: [Capability, string][] }[] = [
  {
    area: 'Companies, people, resolutions, returns and documents',
    steps: [['prepare_job', 'Full']],
  },
  {
    area: 'Templates',
    steps: [
      ['generate_documents', 'Use'],
      ['manage_templates', 'Full'],
    ],
  },
  {
    area: 'Audit log',
    steps: [
      ['view_audit', 'See'],
      ['export_audit', 'See and export'],
    ],
  },
  { area: 'Users and teams', steps: [['manage_users', 'Full']] },
  { area: 'Firm and app settings', steps: [['manage_catalogue', 'Full']] },
];
export function accessSummary(capabilities: readonly Capability[]) {
  return ACCESS_AREAS.map(({ area, steps }) => ({
    area,
    access: steps.filter(([c]) => capabilities.includes(c)).at(-1)?.[1] ?? 'None',
  }));
}
export type Actor = {
  id: string;
  name: string;
  email: string;
  /** Worked out from the person's access level on every request; never stored. */
  capabilities: Capability[];
  /**
   * The companies this person may open. Access is firm-wide, so it is every company; the field
   * stays so each company check reads the same, and so a check can still narrow it in tests.
   */
  companyIds: string[];
  preferences: Preferences;
};
export type Preferences = {
  textSize: 'default' | 'large' | 'larger';
  density: 'comfortable' | 'compact';
  reducedMotion: boolean;
};
export type Company = {
  id: string;
  name: string;
  registrationNumber: string;
  incorporationDate: string;
  financialYearEnd: string;
  legalStatus: string;
  engagementStatus: string;
  address: string;
  /** MSIC 2008 section letter; absent on records created before the industry list. */
  industry?: string;
  activity: string;
  verification: 'Unverified' | 'Reviewed';
  sourceEvidenceId: string | null;
  createdBy?: string;
  openingReview?: { reviewerId: string; at: string; basis: string };
  revision: number;
};
export type OfficerEvent = {
  id: string;
  companyId: string;
  jobId: string;
  personId: string;
  personName: string;
  route: 'appointment' | 'resignation' | 'removal' | 'other_cessation';
  effectiveDate: string;
  recordedAt: string;
  evidenceIds: string[];
  basis: string;
  reviewerId: string;
  predecessorId: string | null;
};
export type Officer = {
  personId: string;
  personName: string;
  appointedOn: string;
  eventId: string;
};
export type Document = {
  id: string;
  companyId: string;
  title: string;
  originalName: string;
  mimeType: string;
  size: number;
  sha256: string;
  storageKey: string;
  createdBy: string;
  createdAt: string;
  /** 'BO' marks restricted evidence from the retired beneficial-ownership feature; it is never shown. */
  classification: 'General' | 'BO';
  /** Set for server-generated resolution documents; uploads leave it unset. */
  generationId?: string;
};
export type Settings = {
  revision: number;
  firmName: string;
  /** Lodger details for certified extracts; absent on settings saved before they existed. */
  firmRegistrationNumber?: string;
  firmAddress?: string;
  firmPhone?: string;
  firmEmail?: string;
  selfApproval: false;
  /** Bulk import gateway and limits; absent on settings saved before bulk import. */
  importSettings?: ImportSettings;
};
export type Workspace = {
  actor: Actor;
  companies: Company[];
  documents: Omit<Document, 'storageKey'>[];
  settings: Settings;
  /** Active users, for pickers such as a resolution's owner or reviewer. */
  users: { id: string; name: string }[];
};
export const defaultPreferences: Preferences = {
  textSize: 'default',
  density: 'comfortable',
  reducedMotion: false,
};
export const defaultSettings: Settings = {
  revision: 1,
  firmName: 'CoSec Workspace',
  firmRegistrationNumber: '',
  firmAddress: '',
  firmPhone: '',
  firmEmail: '',
  selfApproval: false,
  importSettings: defaultImportSettings,
};
