import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { useLogin } from '../api/auth';
import { ApiError } from '../api/client';
import { AuthCard } from '../components/AuthCard';
import { Field } from '../components/Field';

export function LoginPage() {
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const error = login.error instanceof ApiError ? login.error : null;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    login.mutate({ email, password });
  }

  // On success the route guard sees the new session and moves the user on.
  return (
    <AuthCard title="Welcome back">
      <form className="auth__form" onSubmit={handleSubmit} noValidate>
        {error && (
          <p className="alert" role="alert">
            {error.message}
          </p>
        )}
        <Field
          label="Email address"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={error?.fields.email}
          required
        />
        <Field
          label="Password"
          type="password"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={error?.fields.password}
          required
        />
        <button type="submit" className="btn btn--primary btn--block" disabled={login.isPending}>
          {login.isPending ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      <p className="auth__switch">
        New here? <Link to="/register">Create an account</Link>
      </p>
    </AuthCard>
  );
}
