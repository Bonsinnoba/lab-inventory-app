import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Check, CheckCheck, X, AlertTriangle, Wrench, FlaskConical, ClipboardList } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getNotifications, markAllNotificationsRead, markNotificationRead, ExperienceNotification } from '../api/experience';
import { useBackgroundPollingPaused } from '../lib/backgroundPolling';

const icon = (type: string) => type.includes('maintenance') || type.includes('calibration')
  ? Wrench
  : type.includes('task') ? ClipboardList : type.includes('experiment') ? FlaskConical : AlertTriangle;

export default function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 8, right: 8 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const qc = useQueryClient();
  const pollingPaused = useBackgroundPollingPaused();
  const { data } = useQuery({
    queryKey: ['experience', 'notifications'],
    queryFn: getNotifications,
    refetchInterval: pollingPaused ? false : 30000,
    refetchOnReconnect: !pollingPaused,
    refetchOnWindowFocus: !pollingPaused,
  });

  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener('labos:notifications', on);
    return () => window.removeEventListener('labos:notifications', on);
  }, []);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const maxTop = Math.max(8, window.innerHeight - 548);
      setPosition({
        top: Math.max(8, Math.min(rect.top, maxTop)),
        right: Math.max(8, window.innerWidth - rect.left + 8),
      });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const unread = data?.unread || 0;
  const read = async (notification: ExperienceNotification) => {
    if (notification.read_at) return;
    await markNotificationRead(notification.id);
    qc.invalidateQueries({ queryKey: ['experience', 'notifications'] });
  };

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
        className="relative p-2 hover:bg-surface-raised rounded-sm text-text-secondary hover:text-text-primary"
      >
        <Bell size={18} />
        {unread > 0 && <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-accent text-white text-[9px] font-bold flex items-center justify-center">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && createPortal(
        <>
          <button
            type="button"
            aria-label="Close notifications"
            className="fixed inset-0 z-[9998] cursor-default"
            onClick={() => setOpen(false)}
          />
          <section
            role="dialog"
            aria-modal="false"
            aria-label="Notifications"
            className="fixed z-[9999] w-[360px] max-w-[calc(100vw-16px)] max-h-[540px] bg-surface border border-border shadow-2xl rounded-md overflow-hidden"
            style={{ top: position.top, right: position.right }}
          >
            <header className="px-4 py-3 border-b border-border flex items-center justify-between">
              <div><div className="page-kicker">LABOS / NOTIFICATIONS</div><h2 className="font-semibold text-sm">Activity requiring attention</h2></div>
              <div className="flex items-center gap-1">
                {unread > 0 && <button type="button" onClick={async () => { await markAllNotificationsRead(); qc.invalidateQueries({ queryKey: ['experience', 'notifications'] }); }} title="Mark all read" className="p-1.5 hover:bg-surface-raised rounded"><CheckCheck size={15} /></button>}
                <button type="button" onClick={() => setOpen(false)} title="Close notifications" aria-label="Close notifications" className="p-1.5 hover:bg-surface-raised rounded"><X size={15} /></button>
              </div>
            </header>
            <div className="max-h-[420px] overflow-auto">
              {!data?.items.length
                ? <div className="p-8 text-center text-sm text-text-secondary">No notifications.</div>
                : data.items.map(notification => {
                  const Icon = icon(notification.type);
                  return (
                    <button
                      key={notification.id}
                      type="button"
                      onClick={() => void read(notification)}
                      className={`w-full text-left px-4 py-3 border-b border-border hover:bg-surface-raised ${!notification.read_at ? 'bg-accent/5' : ''}`}
                    >
                      <div className="flex gap-3">
                        <span className="mt-0.5 text-accent"><Icon size={16} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex justify-between gap-2"><strong className="text-sm">{notification.title}</strong>{!notification.read_at && <span className="text-accent"><Check size={13} /></span>}</span>
                          <span className="block text-xs text-text-secondary mt-1">{notification.body}</span>
                          <span className="block text-[10px] text-text-secondary mt-2">{new Date(notification.created_at).toLocaleString()}</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
            </div>
          </section>
        </>,
        document.body,
      )}
    </div>
  );
}