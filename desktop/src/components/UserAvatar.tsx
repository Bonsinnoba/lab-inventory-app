import { useEffect, useState } from 'react';
import { fetchAvatarObjectUrl } from '../api/auth';

export function initialsFor(name: string | null | undefined, username?: string | null): string {
  const source = (name || '').trim() || (username || '').trim();
  if (!source) return '?';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export default function UserAvatar({ user, size = 32, className = '' }: {
  user: { id?: string; display_name?: string | null; username?: string | null; avatar_path?: string | null } | null;
  size?: number;
  className?: string;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const userId = user?.id;

  useEffect(() => {
    const changed = () => setRefresh(value => value + 1);
    window.addEventListener('labos-user-updated', changed);
    return () => window.removeEventListener('labos-user-updated', changed);
  }, []);

  useEffect(() => {
    if (!userId) { setObjectUrl(null); return; }
    let cancelled = false;
    let url: string | null = null;
    fetchAvatarObjectUrl(userId).then(result => {
      if (cancelled) { if (result) URL.revokeObjectURL(result); return; }
      url = result;
      setObjectUrl(result);
    });
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url); };
  }, [userId, refresh]);

  const initials = initialsFor(user?.display_name, user?.username);
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.38) };

  if (objectUrl) {
    return <img src={objectUrl} alt="" className={`rounded-full object-cover bg-accent ${className}`} style={style} />;
  }
  return (
    <div className={`rounded-full bg-accent text-bg flex items-center justify-center font-semibold select-none ${className}`} style={style} aria-hidden="true">
      {initials}
    </div>
  );
}
