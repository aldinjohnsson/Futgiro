import { Bell, X } from 'lucide-react';
import type { AppNotification } from '@/types/futgiro';

type NotificationsPopupProps = {
  items: AppNotification[];
  onDismiss: (ids: string[]) => void;
};

// Stack of warnings (booking requests and answers, payment charges). Dismissing marks them as read.
export default function NotificationsPopup({ items, onDismiss }: NotificationsPopupProps) {
  if (items.length === 0) return null;
  const shown = items.slice(-3);
  return (
    <div className="fixed inset-x-4 top-20 z-50 flex flex-col gap-3 sm:left-auto sm:right-6 sm:w-96" role="region" aria-label="Avisos">
      {shown.map((item) => (
        <div key={item.id} role="status" className="flex gap-3 rounded-2xl bg-white p-4 shadow-xl ring-1 ring-navy-100 animate-fade-in">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pitch-100 text-pitch-800">
            <Bell className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-navy-900">{item.title}</p>
            <p className="mt-0.5 text-sm text-navy-600">{item.body}</p>
          </div>
          <button
            type="button"
            onClick={() => onDismiss([item.id])}
            aria-label="Dispensar aviso"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-navy-500 hover:bg-navy-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      {items.length > 1 && (
        <button
          type="button"
          onClick={() => onDismiss(items.map((item) => item.id))}
          className="self-end rounded-full bg-navy-900 px-4 py-2 text-xs font-bold text-white"
        >
          Dispensar todos ({items.length})
        </button>
      )}
    </div>
  );
}
