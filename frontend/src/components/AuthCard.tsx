import type { ReactNode } from 'react';
import { APP_NAME, APP_TAGLINE } from '../config';
import { LogoMark } from './Logo';

/** The framed card shared by the login and register pages. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth">
      <span className="auth__shape auth__shape--1" aria-hidden="true" />
      <span className="auth__shape auth__shape--2" aria-hidden="true" />
      <span className="auth__shape auth__shape--3" aria-hidden="true" />
      <main className="card auth__card">
        <div className="auth__banner">
          <LogoMark className="logo__mark" />
          <p className="logo__name">{APP_NAME}</p>
          <p className="auth__tagline">{APP_TAGLINE}</p>
        </div>
        <div className="auth__body">
          <h1>{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}
