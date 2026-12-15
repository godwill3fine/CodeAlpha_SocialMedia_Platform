import { Navigate, Outlet, useLocation } from 'react-router';
import { useCurrentUser } from '../api/auth';
import { Loader } from './Loader';

/** Pages behind login (R8). A signed-out visitor is sent to the login page. */
export function RequireAuth() {
  const { data: user, isPending, isError, refetch } = useCurrentUser();
  const location = useLocation();

  if (isPending) return <Loader label="Checking your session" />;

  if (isError) {
    // The server could not be reached. This is not the same as being signed out.
    return (
      <div className="loader" role="alert" style={{ flexDirection: 'column' }}>
        <p>We couldn&apos;t reach the server.</p>
        <button type="button" className="btn btn--primary" onClick={() => void refetch()}>
          Try again
        </button>
      </div>
    );
  }

  if (!user) {
    // Remember where they were going, so login can bring them back.
    const from = location.pathname + location.search;
    return <Navigate to="/login" replace state={{ from }} />;
  }
  return <Outlet />;
}

/** Login and register. Someone who is already signed in goes straight to the app. */
export function PublicOnly() {
  const { data: user, isPending } = useCurrentUser();
  const location = useLocation();

  if (isPending) return <Loader label="Checking your session" />;

  if (user) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from ?? '/'} replace />;
  }
  return <Outlet />;
}
