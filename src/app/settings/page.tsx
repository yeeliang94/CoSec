'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Capability, Company, Preferences } from '@/domain/model';
import { ROLE_LABELS, roleOf } from '@/domain/model';
import { useWorkspace, PageHeader, request } from '@/components/workspace';
import { ActionForm } from '@/components/forms';
import { defaultImportSettings } from '@/domain/imports';
function Personal() {
  const { data, refresh } = useWorkspace();
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState<Preferences | null>(null);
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
  function preview(next: Preferences) {
    setDraft(next);
  }
  async function save(value: Preferences) {
    setPending(true);
    setStatus('');
    try {
      await request('/api/preferences', value);
      await refresh();
      setDraft(null);
      setStatus('Preferences saved');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Preferences could not be saved');
    } finally {
      setPending(false);
    }
  }
  return (
    <section data-dirty={draft ? 'true' : 'false'}>
      <h2>Personal preferences</h2>
      <div className="form-grid">
        <label>
          Text size
          <select
            value={preferences.textSize}
            onChange={(e) =>
              preview({ ...preferences, textSize: e.target.value as Preferences['textSize'] })
            }
          >
            <option value="default">Default</option>
            <option value="large">Large</option>
            <option value="larger">Larger</option>
          </select>
        </label>
        <label>
          List density
          <select
            value={preferences.density}
            onChange={(e) =>
              preview({ ...preferences, density: e.target.value as Preferences['density'] })
            }
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </label>
        <label className="inline">
          <input
            type="checkbox"
            checked={preferences.reducedMotion}
            onChange={(e) => preview({ ...preferences, reducedMotion: e.target.checked })}
          />
          Reduce motion
        </label>
      </div>
      <div className="actions">
        <button disabled={pending} onClick={() => void save(preferences)}>
          {pending ? 'Saving…' : 'Save preferences'}
        </button>
        <button
          disabled={pending}
          onClick={() => {
            const value: Preferences = {
              textSize: 'default',
              density: 'comfortable',
              reducedMotion: false,
            };
            preview(value);
            void save(value);
          }}
        >
          Reset preferences
        </button>
        <span role="status" className="metadata">
          {status}
        </span>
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
function Users() {
  const { data } = useWorkspace();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function load() {
    try {
      const result = await request<{ users: AdminUser[]; companies: Company[] }>(
        '/api/users',
        undefined,
        'GET',
      );
      setUsers(result.users);
      setCompanies(result.companies);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Users unavailable');
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (!data) return null;
  const companyNames = (user: AdminUser) =>
    companies.length && user.companyIds.length === companies.length
      ? 'All companies'
      : companies
          .filter((company) => user.companyIds.includes(company.id))
          .map((company) => company.name)
          .join(', ');
  return (
    <section id="users">
      <div className="page-header">
        <h2>Users and company access</h2>
        <button
          onClick={() => {
            setSelected(null);
            setCreating(true);
          }}
        >
          Add user
        </button>
      </div>
      {error ? (
        <div className="feedback error" role="alert">
          {error}
        </div>
      ) : null}
      <div className="table-wrap">
        <table className="users-table">
          <caption className="sr-only">Internal staff accounts</caption>
          <thead>
            <tr>
              <th>Staff member</th>
              <th>Email</th>
              <th>Role</th>
              <th>Companies</th>
              <th>Status</th>
              <th>Access</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td>{user.name}</td>
                <td className="user-email">{user.email}</td>
                <td>{ROLE_LABELS[roleOf(user.capabilities)]}</td>
                <td className="user-companies" title={companyNames(user)}>
                  {companyNames(user)}
                </td>
                <td>{user.active ? 'Active' : 'Inactive'}</td>
                <td>
                  <button
                    className="text-button"
                    onClick={() => {
                      setSelected(user);
                      setCreating(false);
                    }}
                  >
                    Edit access
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected || creating ? (
        <div className="form-section">
          <div className="page-header">
            <h3>{selected ? 'Edit ' + selected.name : 'New staff account'}</h3>
            <button
              onClick={() => {
                setSelected(null);
                setCreating(false);
              }}
            >
              Close form
            </button>
          </div>
          <form
            key={selected?.id || 'new'}
            onSubmit={async (event) => {
              event.preventDefault();
              setError('');
              setPending(true);
              const form = new FormData(event.currentTarget);
              const body: Record<string, unknown> = {
                action: selected ? 'update' : 'create',
                name: form.get('name'),
                role: form.get('role'),
                companyIds: form.getAll('companyIds'),
                requestId: crypto.randomUUID(),
              };
              if (selected) {
                body.id = selected.id;
                body.expectedUpdatedAt = selected.updatedAt;
                body.active = form.get('active') === 'on';
              } else body.email = form.get('email');
              if (form.get('password')) body.password = form.get('password');
              try {
                await request('/api/users', body);
                await load();
                setSelected(null);
                setCreating(false);
              } catch (e) {
                setError(e instanceof Error ? e.message : 'User could not be saved');
              } finally {
                setPending(false);
              }
            }}
          >
            <div className="form-grid">
              <label>
                Name
                <input name="name" defaultValue={selected?.name || ''} required />
              </label>
              {!selected ? (
                <label>
                  Email
                  <input name="email" type="email" required autoComplete="off" />
                </label>
              ) : (
                <label className="inline">
                  <input type="checkbox" name="active" defaultChecked={selected.active} />
                  Active account
                </label>
              )}
              <label className="full">
                {selected ? 'New password (optional)' : 'Initial password'}
                <input
                  name="password"
                  type="password"
                  required={!selected}
                  minLength={12}
                  autoComplete="new-password"
                />
              </label>
              <fieldset>
                <legend>Role</legend>
                <label className="inline">
                  <input
                    type="radio"
                    name="role"
                    value="user"
                    defaultChecked={!selected || roleOf(selected.capabilities) === 'user'}
                  />
                  User — prepares and reviews work, and sees identity numbers
                </label>
                <label className="inline">
                  <input
                    type="radio"
                    name="role"
                    value="admin"
                    defaultChecked={selected ? roleOf(selected.capabilities) === 'admin' : false}
                  />
                  Admin — also manages users, settings and templates
                </label>
              </fieldset>
              <fieldset>
                <legend>Company access</legend>
                {companies.map((company) => (
                  <label className="inline" key={company.id}>
                    <input
                      type="checkbox"
                      name="companyIds"
                      value={company.id}
                      defaultChecked={selected?.companyIds.includes(company.id)}
                    />
                    {company.name}
                  </label>
                ))}
              </fieldset>
            </div>
            <div className="actions">
              <button disabled={pending}>{pending ? 'Saving…' : 'Save account access'}</button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
/** The model gateway and limits for bulk import. The key stays in .env. */
function BulkImportSettings() {
  const { data } = useWorkspace();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  if (!data) return null;
  const values = { ...defaultImportSettings, ...(data.settings.importSettings ?? {}) };
  return (
    <section id="bulk-import">
      <h2>Bulk import</h2>
      <ActionForm
        url="/api/settings"
        action="import"
        label="Save bulk import settings"
        extra={{ expectedRevision: data.settings.revision }}
        fields={[
          { name: 'gatewayUrl', label: 'Gateway address', value: values.gatewayUrl, full: true },
          { name: 'model', label: 'Model name', value: values.model },
          { name: 'providerHeader', label: 'Provider header', value: values.providerHeader },
          {
            name: 'companiesAtOnce',
            label: 'Companies read at a time',
            type: 'number',
            value: String(values.companiesAtOnce),
          },
          {
            name: 'maxTurns',
            label: 'Turns per company',
            type: 'number',
            value: String(values.maxTurns),
          },
          {
            name: 'maxMinutes',
            label: 'Minutes per company',
            type: 'number',
            value: String(values.maxMinutes),
          },
          {
            name: 'maxTokensPerCompany',
            label: 'Tokens per company',
            type: 'number',
            value: String(values.maxTokensPerCompany),
          },
          {
            name: 'dailyTokenLimit',
            label: 'Tokens per day',
            type: 'number',
            value: String(values.dailyTokenLimit),
          },
        ]}
      />
      <div className="actions">
        <button
          type="button"
          disabled={checking || !values.gatewayUrl}
          onClick={async () => {
            setChecking(true);
            setResult(null);
            try {
              const reply = await request<{ seconds: number }>('/api/imports/check', {});
              setResult({ ok: true, text: `The gateway answered in ${reply.seconds} seconds.` });
            } catch (e) {
              setResult({ ok: false, text: e instanceof Error ? e.message : 'The check failed.' });
            } finally {
              setChecking(false);
            }
          }}
        >
          {checking ? 'Checking…' : 'Check connection'}
        </button>
        {result ? (
          <span role="status" className={result.ok ? 'metadata' : 'feedback error'}>
            {result.text}
          </span>
        ) : null}
      </div>
    </section>
  );
}

export default function Settings() {
  const { data } = useWorkspace();
  if (!data) return null;
  const firm = data.actor.capabilities.includes('manage_catalogue');
  const admin = data.actor.capabilities.includes('manage_users');
  return (
    <>
      <PageHeader title="Settings">
        {data.actor.capabilities.includes('view_audit') ? (
          <Link className="section-link" href="/audit">
            Audit log
          </Link>
        ) : null}
      </PageHeader>
      <div className="settings-sections">
        <Personal />
        {admin ? <Users /> : null}
        {firm ? (
          <section>
            <h2>Firm</h2>
            <ActionForm
              url="/api/settings"
              action="defaults"
              label="Save firm details"
              extra={{ expectedRevision: data.settings.revision }}
              fields={[
                {
                  name: 'firmName',
                  label: 'Firm name',
                  value: data.settings.firmName,
                  required: true,
                  full: true,
                },
                {
                  name: 'firmRegistrationNumber',
                  label: 'Firm registration number',
                  value: data.settings.firmRegistrationNumber ?? '',
                },
                {
                  name: 'firmPhone',
                  label: 'Firm phone',
                  value: data.settings.firmPhone ?? '',
                },
                {
                  name: 'firmEmail',
                  label: 'Firm email',
                  value: data.settings.firmEmail ?? '',
                },
                {
                  name: 'firmAddress',
                  label: 'Firm address',
                  type: 'textarea',
                  value: data.settings.firmAddress ?? '',
                  full: true,
                },
              ]}
            />
            <dl className="record-meta form-section">
              <div>
                <dt>Approval policy</dt>
                <dd>Independent review</dd>
              </div>
            </dl>
          </section>
        ) : null}
        {firm ? <BulkImportSettings /> : null}
      </div>
    </>
  );
}
