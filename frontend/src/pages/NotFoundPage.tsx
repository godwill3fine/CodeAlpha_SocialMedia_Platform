import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="auth">
      <main className="card card--lime" style={{ maxWidth: 420, textAlign: 'center' }}>
        <div className="stack stack--tight">
          <h1>Nothing here</h1>
          <p>We couldn&apos;t find that page.</p>
          <Link to="/" className="btn btn--primary" style={{ alignSelf: 'center' }}>
            Back to the feed
          </Link>
        </div>
      </main>
    </div>
  );
}
