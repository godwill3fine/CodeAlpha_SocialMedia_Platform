interface AvatarProps {
  user: { id: string; displayName: string; photoUrl: string | null };
  size?: 'sm' | 'md' | 'lg';
}

/**
 * The profile photo, or the first letter of the display name on a candy colour
 * picked from the user id, so the same person always gets the same colour.
 */
export function Avatar({ user, size = 'md' }: AvatarProps) {
  const colour = (Number.parseInt(user.id, 10) || 0) % 4;
  const initial = Array.from(user.displayName.trim())[0]?.toUpperCase() ?? '?';

  return (
    <span className={`avatar avatar--${size} avatar--c${colour}`}>
      {user.photoUrl ? <img src={user.photoUrl} alt="" /> : <span aria-hidden="true">{initial}</span>}
    </span>
  );
}
