import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { useRegister } from '../api/auth';
import { ApiError } from '../api/client';
import { AuthCard } from '../components/AuthCard';
import { Field } from '../components/Field';

export function RegisterPage() {
  const register = useRegister();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const error = register.error instanceof ApiError ? register.error : null;
  const hasFieldErrors = error !== null && Object.keys(error.fields).length > 0;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    register.mutate({ username, email, password });
  }

  return (
    <AuthCard title="Join us">
      <form className="auth__form" onSubmit={handleSubmit} noValidate>
        {/* Field problems are shown under each field; anything else (too many attempts, no connection) goes here. */}
        {error && !hasFieldErrors && (
          <p className="alert" role="alert">
            {error.message}
          </p>
        )}
        <Field
          label="Username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          hint="3 to 30 letters, numbers or underscores."
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          error={error?.fields.username}
          required
        />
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
          autoComplete="new-password"
          hint="At least 8 characters."
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={error?.fields.password}
          required
        />
        <button type="submit" className="btn btn--primary btn--block" disabled={register.isPending}>
          {register.isPending ? 'Creating your account…' : 'Create account'}
        </button>
      </form>
      <p className="auth__switch">
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </AuthCard>
  );
}
