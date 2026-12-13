'use client';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useWorkspace, request } from '@/components/workspace';
import { Field, Hint, SectionHead } from '@/components/ui';
import { defaultImportSettings, IMPORT_LIMITS, limitProblem } from '@/domain/imports';
import { groupDigits, readWholeNumber } from '@/components/imports/setup';
import type { ImportList } from '@/components/imports/types';
import { errorOf, markDirty, useResult } from './shared';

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

export function Firm() {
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

export function ApprovalPolicy() {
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
export function BulkImportSettings() {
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
