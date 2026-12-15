import { Link } from 'react-router';
import { APP_NAME } from '../config';

/** Two interlocking candy links, then the name. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <g transform="rotate(-18 20 20)" stroke="#2e1a17" strokeWidth="2.5" strokeLinejoin="round">
        <rect x="3" y="12" width="22" height="16" rx="8" fill="#f5a9da" />
        <rect x="15" y="12" width="22" height="16" rx="8" fill="#d5f25a" />
      </g>
    </svg>
  );
}

export function Logo() {
  return (
    <Link to="/" className="logo" aria-label={`${APP_NAME} home`}>
      <LogoMark className="logo__mark" />
      <span className="logo__name">{APP_NAME}</span>
    </Link>
  );
}
