import { createBrowserRouter } from 'react-router';
import { AppShell } from './components/AppShell';
import { PublicOnly, RequireAuth } from './components/RouteGuards';
import { ConversationPage } from './pages/ConversationPage';
import { HomePage } from './pages/HomePage';
import { InboxPage } from './pages/InboxPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PostPage } from './pages/PostPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';

export const router = createBrowserRouter([
  {
    // Login and register: for visitors who are not signed in.
    element: <PublicOnly />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
    ],
  },
  {
    // Everything else needs a session (R8).
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'posts/:id', element: <PostPage /> },
          { path: 'u/:username', element: <ProfilePage /> },
          { path: 'messages', element: <InboxPage /> },
          { path: 'messages/:id', element: <ConversationPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
]);
