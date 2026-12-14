'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ACCESS_HINTS,
  ACCESS_LABELS,
  ACCESS_LEVELS,
  levelOf,
  mayChangeAccess,
} from '@/domain/model';
import { request, useWorkspace } from '@/components/workspace';
import { canLeaveEditing } from '@/components/edit-guard';
import {
  Combobox,
  confirmAction,
  Drawer,
  DrawerActions,
  Field,
  Hint,
  SaveError,
  SectionHead,
} from '@/components/ui';
import { markDirty, useFormError, type TeamRow, type UserRow } from './shared';

/**
 * A first or new password, easy to read out: four groups of four letters and digits ("kT7v-q2Rm-
 * 9xWp-4hLc"), with look-alikes such as 0 and O left out.
 */
export function newPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  // 220 is the largest multiple of the 55 letters under 256, so every letter is equally likely.
  const picked: string[] = [];
  while (picked.length < 16)
    for (const b of crypto.getRandomValues(new Uint8Array(32)))
      if (b < 220 && picked.length < 16) picked.push(letters[b % letters.length]);
  return [0, 4, 8, 12].map((i) => picked.slice(i, i + 4).join('')).join('-');
}

/** A password to hand over: shown in full with a Copy link, since the admin passes it on. */
function PasswordField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  return (
    <Field label={label}>
      <span className="settings-password">
        {/* The Field labels its one child, here the row, so the input carries its own name. */}
        <input
          aria-label={label}
          name="password"
          value={value}
          required
          minLength={12}
          maxLength={128}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            if (timer.current !== null) window.clearTimeout(timer.current);
            setCopied(false);
            onChange(e.target.value);
          }}
        />
        <button
          type="button"
          className="link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              if (timer.current !== null) window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => setCopied(false), 2000);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </span>
    </Field>
  );
}

/**
 * Add a person, or change one person's details, teams, manager and access (DESIGN.md "Drawer").
 * Editing also offers the account actions: a new password, signing out everywhere, and
 * deactivating or reactivating the account.
 */
export function UserDrawer({
  user,
  users,
  teams,
  onClose,
  onSaved,
}: {
  user: UserRow | null;
  users: UserRow[];
  teams: TeamRow[];
  onClose: () => void;
  onSaved: (result: string, id: string) => Promise<void>;
}) {
  const { data, refresh } = useWorkspace();
  // Only the fields this form shows an error under; any other error shows at the top.
  const error = useFormError(
    teams.length ? ['email', 'reportsTo', 'teamIds'] : ['email', 'reportsTo'],
  );
  const passwordError = useFormError([]);
  const [pending, setPending] = useState(false);
  const [reportsTo, setReportsTo] = useState(user?.reportsTo ?? '');
  const [password, setPassword] = useState(() => (user ? '' : newPassword()));
  const [settingPassword, setSettingPassword] = useState(false);
  const formId = 'user-form';
  const mine = data ? levelOf(data.actor.capabilities) : 'member';
  const self = user?.id === data?.actor.id;
  // Only a System admin grants System admin (the page offers no edit of one to anyone else), and
  // nobody changes their own access.
  const levels = ACCESS_LEVELS.filter((level) => mayChangeAccess(mine, level));
  const accessLocked = self;
  const managers = users
    .filter((u) => u.active && u.id !== user?.id)
    .map((u) => ({ value: u.id, label: u.name }));

  async function send(
    body: Record<string, unknown>,
    done: string,
    failed: string,
    shown: typeof error = error,
  ) {
    shown.clear();
    setPending(true);
    try {
      const reply = await request<{ id: string }>('/api/users', body);
      const refreshesUsers =
        body.action === 'create' ||
        body.action === 'update' ||
        body.action === 'deactivate' ||
        body.action === 'reactivate';
      await Promise.all([onSaved(done, reply.id), refreshesUsers ? refresh() : Promise.resolve()]);
      return true;
    } catch (e) {
      shown.fail(e, failed);
      return false;
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const body: Record<string, unknown> = {
      action: user ? 'update' : 'create',
      name: form.get('name'),
      title: form.get('title'),
      teamIds: form.getAll('teamIds'),
      reportsTo: reportsTo || null,
      access: form.get('access') ?? user?.access ?? 'member',
    };
    if (user) {
      body.id = user.id;
      body.expectedUpdatedAt = user.updatedAt;
    } else {
      body.email = form.get('email');
      body.password = password;
    }
    if (
      await send(
        body,
        user ? 'User saved' : 'User added',
        user ? 'The user could not be saved' : 'User not added',
      )
    )
      markDirty(formElement, false);
  }

  async function account(action: 'sign_out' | 'deactivate' | 'reactivate') {
    if (!user) return;
    // An account action closes the drawer, so unsaved details would be lost without asking.
    if (!(await canLeaveEditing())) return;
    if (action !== 'reactivate') {
      const ok = await confirmAction(
        action === 'sign_out'
          ? {
              message: `Sign ${user.name} out everywhere?`,
              confirmLabel: 'Sign out everywhere',
              cancelLabel: 'Cancel',
            }
          : {
              message: `Deactivate ${user.name}?`,
              confirmLabel: 'Deactivate and sign out',
              cancelLabel: 'Cancel',
            },
      );
      if (!ok) return;
    }
    const words = {
      sign_out: [`${user.name} signed out everywhere`, 'Not signed out'],
      deactivate: [`${user.name} deactivated`, 'Not deactivated'],
      reactivate: [`${user.name} reactivated`, 'Not reactivated'],
    }[action];
    await send({ action, id: user.id }, words[0], words[1]);
  }

  return (
    <Drawer
      title={user ? user.name : 'Add user'}
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label={user ? 'Save changes' : 'Add user'}
          pending={pending}
          pendingLabel={user ? 'Saving…' : 'Adding…'}
          onClose={onClose}
        />
      }
    >
      <form
        id={formId}
        className="form"
        inert={pending}
        aria-busy={pending}
        onChange={(e) => {
          markDirty(e.currentTarget, true);
          error.clear();
        }}
        onSubmit={(e) => void submit(e)}
      >
        <SaveError error={error.general} />
        <Field label="Name" error={error.at('name')}>
          <input
            name="name"
            defaultValue={user?.name ?? ''}
            required
            minLength={2}
            maxLength={200}
            autoFocus={!user}
          />
        </Field>
        {user ? (
          <div className="field">
            <span>Email</span>
            <span className="settings-value">{user.email}</span>
          </div>
        ) : (
          <Field label="Email" error={error.at('email')}>
            <input name="email" type="email" required maxLength={255} autoComplete="off" />
          </Field>
        )}
        <Field label="Title">
          <input name="title" defaultValue={user?.title ?? ''} maxLength={120} />
        </Field>
        <Field label="Reports to" error={error.at('reportsTo')}>
          <Combobox
            value={reportsTo}
            onChange={(value) => {
              setReportsTo(value);
              error.clear();
            }}
            options={managers}
            valueLabel={users.find((u) => u.id === reportsTo)?.name}
            clearLabel="No one"
            placeholder="No one"
            searchPlaceholder="Search people"
            emptyText="No matching people"
          />
        </Field>
        {teams.length ? (
          <fieldset
            className="choices"
            aria-describedby={error.at('teamIds') ? 'user-teams-error' : undefined}
          >
            <legend>Teams</legend>
            {teams.map((t) => (
              <label className="check" key={t.id}>
                <input
                  type="checkbox"
                  name="teamIds"
                  value={t.id}
                  defaultChecked={user?.teamIds.includes(t.id) ?? false}
                />
                <span>{t.name}</span>
              </label>
            ))}
            {error.at('teamIds') ? (
              <p
                className="err-text"
                id="user-teams-error"
                ref={(el) => el?.scrollIntoView({ block: 'nearest' })}
              >
                {error.at('teamIds')}
              </p>
            ) : null}
          </fieldset>
        ) : null}
        {accessLocked ? (
          <div className="field">
            <span className="settings-label">
              Access
              <Hint
                text="Ask another admin to change your own access"
                label="Why access cannot be changed here"
              />
            </span>
            <span className="settings-value">{ACCESS_LABELS[user!.access]}</span>
          </div>
        ) : (
          <fieldset className="choices">
            <legend>Access</legend>
            {levels.map((level) => (
              <label className="check" key={level}>
                <input
                  type="radio"
                  name="access"
                  value={level}
                  // The hint's text sits inside the label; the option's name is the level alone.
                  aria-label={ACCESS_LABELS[level]}
                  defaultChecked={(user?.access ?? 'member') === level}
                />
                <span>{ACCESS_LABELS[level]}</span>
                <Hint text={ACCESS_HINTS[level]} label={`About ${ACCESS_LABELS[level]}`} />
              </label>
            ))}
          </fieldset>
        )}
        {user ? null : (
          <PasswordField label="First password" value={password} onChange={setPassword} />
        )}
      </form>
      {user && !self ? (
        <section className="sec settings-account">
          <SectionHead title="Account" />
          {settingPassword ? (
            <form
              className="form"
              inert={pending}
              onChange={() => passwordError.clear()}
              onSubmit={async (event) => {
                event.preventDefault();
                if (!(await canLeaveEditing())) return;
                if (
                  await send(
                    { action: 'set_password', id: user.id, password },
                    `New password set for ${user.name}`,
                    'Password not set',
                    passwordError,
                  )
                )
                  setSettingPassword(false);
              }}
            >
              <SaveError error={passwordError.general} />
              <PasswordField label="New password" value={password} onChange={setPassword} />
              <div className="btnrow">
                <button type="submit" disabled={pending}>
                  Set password and sign out
                </button>
                <button type="button" onClick={() => setSettingPassword(false)}>
                  Keep current password
                </button>
              </div>
            </form>
          ) : (
            <div className="btnrow">
              <button
                type="button"
                onClick={() => {
                  setPassword(newPassword());
                  setSettingPassword(true);
                }}
              >
                Set new password
              </button>
              {user.active ? (
                <>
                  <button type="button" onClick={() => void account('sign_out')}>
                    Sign out everywhere
                  </button>
                  <button type="button" onClick={() => void account('deactivate')}>
                    Deactivate user
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => void account('reactivate')}>
                  Reactivate user
                </button>
              )}
            </div>
          )}
        </section>
      ) : null}
    </Drawer>
  );
}
