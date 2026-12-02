'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { request } from '@/components/workspace';
import { afterSignInPath } from '@/components/sign-in-return';
import { Field, Message } from '@/components/ui';

/** The sign-in service's wording for a wrong email or password, in the app's own words. */
function signInError(e: unknown) {
  const text = e instanceof Error ? e.message : '';
  if (!text || /invalid (email|password)|email or password/i.test(text))
    return 'That email and password do not match.';
  return text;
}

export default function Login() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  return (
    <main className="signin">
      <section className="signin-box" aria-labelledby="signin-title">
        <div className="signin-name">CoSec Workspace</div>
        <h1 id="signin-title">Sign in</h1>
        {error ? <Message kind="failure">{error}</Message> : null}
        <form
          className="form"
          onSubmit={async (event) => {
            event.preventDefault();
            setPending(true);
            setError('');
            const data = new FormData(event.currentTarget);
            try {
              await request('/api/auth/sign-in/email', {
                email: data.get('email'),
                password: data.get('password'),
              });
              const next = new URLSearchParams(window.location.search).get('next');
              router.replace(afterSignInPath(next));
            } catch (e) {
              setError(signInError(e));
            } finally {
              setPending(false);
            }
          }}
        >
          <Field label="Email">
            <input name="email" type="email" autoComplete="username" required autoFocus />
          </Field>
          <Field label="Password">
            <input name="password" type="password" autoComplete="current-password" required />
          </Field>
          <div className="btnrow">
            <button className="primary" disabled={pending}>
              {pending ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
