import { NavLink, Outlet } from 'react-router';
import { useCurrentUser, useLogout } from '../api/auth';
import { useUnreadCount } from '../api/messages';
import { Avatar } from './Avatar';
import { Logo } from './Logo';

/** The header and content area shared by every signed-in page. */
export function AppShell() {
  const { data: user } = useCurrentUser();
  const logout = useLogout();
  const { data: unread = 0 } = useUnreadCount();

  if (!user) return null; // RequireAuth guarantees a user; this only satisfies the type checker.

  return (
    <>
      <header className="header">
        <div className="header__inner">
          <Logo />
          <nav className="header__nav" aria-label="Main">
            <NavLink to="/" end className="nav-link">
              Feed
            </NavLink>
            <NavLink to="/messages" className="nav-link">
              Messages
              {unread > 0 && (
                <span className="badge">
                  {unread > 99 ? '99+' : unread}
                  <span className="visually-hidden"> unread</span>
                </span>
              )}
            </NavLink>
            <NavLink to={`/u/${user.username}`} className="user-chip" aria-label="Your profile">
              <Avatar user={user} size="sm" />
              <span className="user-chip__name">{user.displayName}</span>
            </NavLink>
            <button
              type="button"
              className="btn btn--small"
              onClick={() => logout.mutate()}
              disabled={logout.isPending}
            >
              Log out
            </button>
          </nav>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  );
}
