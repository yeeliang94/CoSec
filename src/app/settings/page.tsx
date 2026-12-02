'use client';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import type { Capability, Company, Preferences } from '@/domain/model';
import { ROLE_LABELS, roleOf } from '@/domain/model';
import { useWorkspace, request } from '@/components/workspace';
import {
  CutText,
  Drawer,
  DrawerActions,
  Dropdown,
  Field,
  Hint,
  Message,
  PageHeader,
  SaveError,
  SectionHead,
  StatusLine,
} from '@/components/ui';
import { defaultImportSettings, IMPORT_LIMITS, limitProblem } from '@/domain/imports';
import { groupDigits, readWholeNumber } from '@/components/imports/setup';
import type { ImportList } from '@/components/imports/types';
import './settings.css';

/** An action's result for a StatusLine: a new key per result restarts its fade. */
type Result = { key: number; text: string; failure: boolean } | null;
function useResult() {
  const [result, setResult] = useState<Result>(null);
  const count = useRef(0);
  const show = (text: string, failure = false) =>
    setResult({ key: ++count.current, text, failure });
  const line = result ? (
    <StatusLine key={result.key} failure={result.failure} onExpire={() => setResult(null)}>
      {result.text}
    </StatusLine>
  ) : null;
  return { line, show, clear: () => setResult(null) };
}
const errorOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Marks a form as changed for the edit guard, and clears the mark once it is saved. */
function markDirty(form: HTMLFormElement | null, dirty: boolean) {
  if (form) form.dataset.dirty = dirty ? 'true' : 'false';
}

const TEXT_SIZES = [
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' },
  { value: 'larger', label: 'Larger' },
];
const DENSITIES = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' },
];

/** The reader's own preferences. Each one applies and saves as soon as it is changed. */
function Personal() {
  const { data, refresh } = useWorkspace();
  const [draft, setDraft] = useState<Preferences | null>(null);
  const result = useResult();
  const saving = useRef(false);
  const waiting = useRef<Preferences | null>(null);
  const savedPreferences = data?.actor.preferences;
  useEffect(() => {
    if (!savedPreferences) return;
    const app = document.querySelector('.application');
    function apply(value: Preferences) {
      if (!app) return;
      app.classList.remove(
        'text-default',
        'text-large',
        'text-larger',
        'density-comfortable',
        'density-compact',
        'reduce-motion',
      );
      app.classList.add('text-' + value.textSize, 'density-' + value.density);
      if (value.reducedMotion) app.classList.add('reduce-motion');
    }
    apply(draft ?? savedPreferences);
    return () => apply(savedPreferences);
  }, [draft, savedPreferences]);
  if (!data) return null;
  const preferences = draft || data.actor.preferences;
  /**
   * Applies a change at once and saves it. One save runs at a time: a change made meanwhile waits,
   * and only the latest one is sent next. A failed save puts back the last saved preferences.
   */
  async function choose(next: Preferences) {
    setDraft(next);
    result.clear();
    if (saving.current) {
      waiting.current = next;
      return;
    }
    saving.current = true;
    let value: Preferences | null = next;
    try {
      while (value) {
        waiting.current = null;
        await request('/api/preferences', value);
        await refresh();
        value = waiting.current;
      }
      setDraft(null);
      result.show('Preferences saved');
    } catch (e) {
      waiting.current = null;
      await refresh().catch(() => undefined);
      setDraft(null);
      result.show(errorOf(e, 'Preferences not saved'), true);
    } finally {
      saving.current = false;
    }
  }
  return (
    <section className="sec settings-sec">
      <SectionHead title="Personal preferences" />
      <div className="form">
        {result.line}
        <Field label="Text size">
          <Dropdown
            options={TEXT_SIZES}
            value={preferences.textSize}
            onChange={(value) =>
              void choose({ ...preferences, textSize: value as Preferences['textSize'] })
            }
          />
        </Field>
        <Field label="List density">
          <Dropdown
            options={DENSITIES}
            value={preferences.density}
            onChange={(value) =>
              void choose({ ...preferences, density: value as Preferences['density'] })
            }
          />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={preferences.reducedMotion}
            onChange={(e) => void choose({ ...preferences, reducedMotion: e.target.checked })}
          />
          <span>Reduce motion</span>
        </label>
      </div>
    </section>
  );
}

type AdminUser = {
  id: string;
  name: string;
  email: string;
  capabilities: Capability[];
  companyIds: string[];
  active: boolean;
  updatedAt: string;
};
function companyCount(user: AdminUser, companies: Company[]) {
  const n = user.companyIds.filter((id) => companies.some((c) => c.id === id)).length;
  if (companies.length && n === companies.length) return 'All companies';
  if (!n) return '';
  return `${n} ${n === 1 ? 'company' : 'companies'}`;
}

/** Staff accounts and the companies each one can see. Add and edit open the user drawer. */
function Users() {
  const { data } = useWorkspace();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  // null: drawer closed; 'new': New user; otherwise the user being edited.
  const [editing, setEditing] = useState<AdminUser | 'new' | null>(null);
  const [loadError, setLoadError] = useState('');
  const result = useResult();
  async function load() {
    try {
      const reply = await request<{ users: AdminUser[]; companies: Company[] }>(
        '/api/users',
        undefined,
        'GET',
      );
      setUsers(reply.users);
      setCompanies(reply.companies);
      setLoadError('');
    } catch (e) {
      setLoadError(errorOf(e, 'Users could not be loaded'));
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (!data) return null;
  // Status gets a column only while some account is switched off, so emails keep their room.
  const anyInactive = users.some((user) => !user.active);
  return (
    <section className="sec settings-sec" id="users">
      <SectionHead
        title="Users and company access"
        action={
          <button type="button" className="link" onClick={() => setEditing('new')}>
            Add user
          </button>
        }
      />
      {loadError ? <Message kind="failure">{loadError}</Message> : null}
      {result.line}
      <table className="t settings-users">
        <caption className="sr-only">Staff accounts</caption>
        <thead>
          <tr>
            <th>Staff member</th>
            <th>Email</th>
            <th>Role</th>
            <th>Companies</th>
            {anyInactive ? <th>Status</th> : null}
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id}>
              <td className="name">
                <button
                  type="button"
                  className="link"
                  aria-label={`Edit ${user.name}`}
                  onClick={() => setEditing(user)}
                >
                  <CutText text={user.name} />
                </button>
              </td>
              <td>
                <CutText text={user.email} />
              </td>
              <td>{ROLE_LABELS[roleOf(user.capabilities)]}</td>
              <td>{companyCount(user, companies)}</td>
              {anyInactive ? <td>{user.active ? 'Active' : 'Inactive'}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      {editing ? (
        <UserDrawer
          user={editing === 'new' ? null : editing}
          companies={companies}
          onClose={() => setEditing(null)}
          onSaved={async (text) => {
            setEditing(null);
            await load();
            result.show(text);
          }}
        />
      ) : null}
    </section>
  );
}

/** New user (primary "Create account") or an existing user's access (primary "Save"). */
function UserDrawer({
  user,
  companies,
  onClose,
  onSaved,
}: {
  user: AdminUser | null;
  companies: Company[];
  onClose: () => void;
  onSaved: (result: string) => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const formId = 'user-form';
  const role = user ? roleOf(user.capabilities) : 'user';
  const sortedCompanies = [...companies].sort((a, b) => a.name.localeCompare(b.name));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setError('');
    setPending(true);
    const form = new FormData(formElement);
    const body: Record<string, unknown> = {
      action: user ? 'update' : 'create',
      name: form.get('name'),
      role: form.get('role'),
      viewIdentity: form.get('viewIdentity') === 'on',
      companyIds: form.getAll('companyIds'),
      requestId: crypto.randomUUID(),
    };
    if (user) {
      body.id = user.id;
      body.expectedUpdatedAt = user.updatedAt;
      body.active = form.get('active') === 'on';
    } else body.email = form.get('email');
    if (form.get('password')) body.password = form.get('password');
    try {
      await request('/api/users', body);
      markDirty(formElement, false);
      await onSaved(user ? 'Account saved' : 'Account created');
    } catch (e) {
      setError(errorOf(e, user ? 'The account could not be saved' : 'Account not created'));
    } finally {
      setPending(false);
    }
  }
  return (
    <Drawer
      title={user ? user.name : 'New user'}
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label={user ? 'Save' : 'Create account'}
          pending={pending}
          pendingLabel={user ? 'Saving…' : 'Creating…'}
          onClose={onClose}
        />
      }
    >
      <form
        id={formId}
        className="form"
        inert={pending}
        aria-busy={pending}
        onChange={(e) => markDirty(e.currentTarget, true)}
        onSubmit={(e) => void submit(e)}
      >
        <SaveError error={error} />
        <Field label="Name">
          <input name="name" defaultValue={user?.name ?? ''} required autoFocus={!user} />
        </Field>
        {user ? (
          <Field label="Email">
            <output className="settings-value">{user.email}</output>
          </Field>
        ) : (
          <Field label="Email">
            <input name="email" type="email" required autoComplete="off" />
          </Field>
        )}
        <Field
          label={
            user
              ? 'New password (optional, 12 characters or more)'
              : 'Initial password (12 characters or more)'
          }
        >
          <input
            name="password"
            type="password"
            required={!user}
            minLength={12}
            autoComplete="new-password"
          />
        </Field>
        {user ? (
          <label className="check">
            <input type="checkbox" name="active" defaultChecked={user.active} />
            <span>Active account</span>
          </label>
        ) : null}
        <fieldset className="choices">
          <legend>Role</legend>
          <RoleChoice value="user" checked={role === 'user'} hint="Prepares and reviews work">
            User
          </RoleChoice>
          <RoleChoice
            value="admin"
            checked={role === 'admin'}
            hint="Also manages users, settings and templates"
          >
            Admin
          </RoleChoice>
        </fieldset>
        <fieldset className="choices">
          <legend>Identity numbers</legend>
          <label className="check">
            <input
              type="checkbox"
              name="viewIdentity"
              defaultChecked={user?.capabilities.includes('view_identity') ?? false}
            />
            <span>See in full</span>
            <Hint
              text="Identity numbers, dates of birth and passport expiry dates show unmasked"
              label="About seeing identity numbers in full"
            />
          </label>
        </fieldset>
        <fieldset className="choices">
          <legend>Company access</legend>
          {sortedCompanies.map((company) => (
            <label className="check" key={company.id}>
              <input
                type="checkbox"
                name="companyIds"
                value={company.id}
                defaultChecked={user?.companyIds.includes(company.id)}
              />
              <span>{company.name}</span>
            </label>
          ))}
        </fieldset>
      </form>
    </Drawer>
  );
}
function RoleChoice({
  value,
  checked,
  hint,
  children,
}: {
  value: string;
  checked: boolean;
  hint: string;
  children: ReactNode;
}) {
  return (
    <label className="check">
      <input type="radio" name="role" value={value} defaultChecked={checked} />
      <span>{children}</span>
      <Hint text={hint} label={`About ${String(children)}`} />
    </label>
  );
}

/** One settings form: saves its fields to /api/settings and reports the result above them. */
function SettingsForm({
  id,
  action,
  label,
  saved,
  build,
  children,
  actions,
}: {
  id: string;
  action: 'defaults' | 'import';
  label: string;
  /** The status line after a save, such as "Firm details saved". */
  saved: string;
  /** The values to send, or an error sentence when a field cannot be read. */
  build: (form: FormData) => Record<string, unknown> | string;
  children: ReactNode;
  /** More buttons after the save button, on the same row. */
  actions?: ReactNode;
}) {
  const { data, refresh } = useWorkspace();
  const [pending, setPending] = useState(false);
  const result = useResult();
  const requestKey = useRef('');
  if (!data) return null;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = build(new FormData(formElement));
    if (typeof values === 'string') {
      result.show(values, true);
      return;
    }
    setPending(true);
    result.clear();
    try {
      await request('/api/settings', {
        ...values,
        action,
        expectedRevision: data!.settings.revision,
        requestId: requestKey.current || (requestKey.current = crypto.randomUUID()),
      });
      requestKey.current = '';
      markDirty(formElement, false);
      await refresh();
      result.show(saved);
    } catch (e) {
      result.show(errorOf(e, 'The change could not be saved'), true);
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      id={id}
      className="form"
      inert={pending}
      aria-busy={pending}
      onInput={(e) => {
        requestKey.current = '';
        markDirty(e.currentTarget, true);
      }}
      onSubmit={(e) => void submit(e)}
    >
      {result.line}
      {children}
      <div className="btnrow">
        <button type="submit" disabled={pending}>
          {pending ? 'Saving…' : label}
        </button>
        {actions}
      </div>
    </form>
  );
}

/** Text fields: an empty one is left out, which clears the saved value. */
function textValues(form: FormData, names: string[]) {
  const values: Record<string, unknown> = {};
  for (const name of names) {
    const value = String(form.get(name) ?? '').trim();
    if (value) values[name] = value;
  }
  return values;
}

function Firm() {
  const { data } = useWorkspace();
  if (!data) return null;
  const s = data.settings;
  return (
    <section className="sec settings-sec">
      <SectionHead title="Firm" />
      <SettingsForm
        id="firm-form"
        action="defaults"
        label="Save firm details"
        saved="Firm details saved"
        build={(form) =>
          textValues(form, [
            'firmName',
            'firmRegistrationNumber',
            'firmPhone',
            'firmEmail',
            'firmAddress',
          ])
        }
      >
        <Field label="Firm name">
          <input name="firmName" defaultValue={s.firmName} required maxLength={120} />
        </Field>
        <Field label="Firm registration number">
          <input name="firmRegistrationNumber" defaultValue={s.firmRegistrationNumber ?? ''} />
        </Field>
        <Field label="Firm phone">
          <input name="firmPhone" type="tel" defaultValue={s.firmPhone ?? ''} />
        </Field>
        <Field label="Firm email">
          <input name="firmEmail" type="email" defaultValue={s.firmEmail ?? ''} />
        </Field>
        <Field label="Firm address">
          <textarea name="firmAddress" defaultValue={s.firmAddress ?? ''} rows={1} />
        </Field>
      </SettingsForm>
    </section>
  );
}

function ApprovalPolicy() {
  return (
    <section className="sec settings-sec">
      <SectionHead title="Approval policy" />
      <p className="settings-fact">
        <span>Independent review</span>
        <Hint
          text="The person who prepares a resolution cannot approve it"
          label="About independent review"
        />
      </p>
    </section>
  );
}

/**
 * A whole number field that shows "3,000,000" and regroups the digits when it is left. Its range
 * is checked as it is typed, by the same rule as the server, so "0" reads "Use at least 1" under
 * the field.
 */
function CountInput({ limit, value }: { limit: (typeof IMPORT_LIMITS)[number]; value: number }) {
  const { name } = limit;
  return (
    <input
      name={name}
      inputMode="numeric"
      className="settings-count"
      defaultValue={groupDigits(value)}
      required
      // Runs before the field reads the input's state, so a wrong value's sentence sits under it.
      onInputCapture={(e) =>
        e.currentTarget.setCustomValidity(
          e.currentTarget.value.trim()
            ? limitProblem(readWholeNumber(e.currentTarget.value), limit)
            : '',
        )
      }
      onBlur={(e) => {
        const n = readWholeNumber(e.currentTarget.value);
        if (Number.isFinite(n)) e.currentTarget.value = groupDigits(n);
      }}
    />
  );
}

/** The model gateway and limits for bulk import. The key stays in .env. */
function BulkImportSettings() {
  const { data } = useWorkspace();
  const [checking, setChecking] = useState(false);
  const [keySet, setKeySet] = useState<boolean | null>(null);
  // Typed but not saved yet: the check uses the saved values, so it waits for a save.
  const [edited, setEdited] = useState(false);
  const check = useResult();
  const revision = data?.settings.revision;
  useEffect(() => setEdited(false), [revision]);
  useEffect(() => {
    request<ImportList>('/api/imports', undefined, 'GET')
      .then((reply) => setKeySet(!reply.setupMissing.includes('API key')))
      .catch(() => setKeySet(null));
  }, []);
  if (!data) return null;
  const saved = { ...defaultImportSettings, ...(data.settings.importSettings ?? {}) };
  const missing = !saved.gatewayUrl ? 'gateway address' : !saved.model ? 'model name' : '';
  const checkOff = missing
    ? `${edited ? 'Save' : 'Enter'} the ${missing} first`
    : edited
      ? 'Save your changes first'
      : keySet === false
        ? 'Add the API key first'
        : '';
  return (
    <section className="sec settings-sec" id="bulk-import" onInput={() => setEdited(true)}>
      <SectionHead title="Bulk import" />
      {check.line}
      <SettingsForm
        id="import-form"
        action="import"
        label="Save bulk import settings"
        saved="Bulk import settings saved"
        actions={
          <Hint text={checkOff || 'Ask the gateway to answer once'} disabled={!checkOff}>
            <button
              type="button"
              disabled={checking || Boolean(checkOff)}
              onClick={async () => {
                setChecking(true);
                check.clear();
                try {
                  const reply = await request<{ seconds: number }>('/api/imports/check', {});
                  check.show(`Gateway answered in ${reply.seconds} seconds`);
                } catch (e) {
                  check.show(errorOf(e, 'The check failed'), true);
                } finally {
                  setChecking(false);
                }
              }}
            >
              {checking ? 'Checking…' : 'Check connection'}
            </button>
          </Hint>
        }
        build={(form) => {
          const values: Record<string, unknown> = {
            gatewayUrl: String(form.get('gatewayUrl') ?? '').trim(),
            model: String(form.get('model') ?? '').trim(),
            providerHeader: String(form.get('providerHeader') ?? '').trim(),
          };
          for (const limit of IMPORT_LIMITS)
            values[limit.name] = readWholeNumber(String(form.get(limit.name) ?? ''));
          return values;
        }}
      >
        <Field label="Gateway address">
          <input
            name="gatewayUrl"
            type="url"
            defaultValue={saved.gatewayUrl}
            placeholder="https://"
          />
        </Field>
        <Field label="Model name">
          <input name="model" defaultValue={saved.model} />
        </Field>
        <Field label="Provider header">
          <input name="providerHeader" defaultValue={saved.providerHeader} />
        </Field>
        <div className="field">
          <span className="settings-label">
            API key
            <Hint
              text="Set OPENAI_API_KEY in the .env file, then restart the app"
              label="About the API key"
            />
          </span>
          <span className="settings-value">
            {keySet === null ? '' : keySet ? 'Set' : 'Not set'}
          </span>
        </div>
        {IMPORT_LIMITS.map((limit) => (
          <Field key={limit.name} label={limit.label}>
            <CountInput limit={limit} value={saved[limit.name]} />
          </Field>
        ))}
      </SettingsForm>
    </section>
  );
}

export default function Settings() {
  const { data } = useWorkspace();
  const ready = Boolean(data);
  // Sections appear only once the workspace loads, so a link to #users or #bulk-import scrolls then.
  useEffect(() => {
    if (!ready || !window.location.hash) return;
    document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
  }, [ready]);
  if (!data) return null;
  const firm = data.actor.capabilities.includes('manage_catalogue');
  const admin = data.actor.capabilities.includes('manage_users');
  return (
    <>
      <PageHeader
        title="Settings"
        actions={
          data.actor.capabilities.includes('view_audit') ? (
            <Link href="/audit">Audit log</Link>
          ) : null
        }
      />
      <Personal />
      {admin ? <Users /> : null}
      {firm ? <Firm /> : null}
      {firm ? <ApprovalPolicy /> : null}
      {firm ? <BulkImportSettings /> : null}
    </>
  );
}
