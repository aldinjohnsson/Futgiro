import { useEffect, type ReactNode } from 'react';

type ModalShellProps = {
  titleId: string;
  onClose: () => void;
  // Forms set this so a click outside, or Esc (also pressed inside date pickers), never throws away typed data.
  persistent?: boolean;
  children: ReactNode;
};

export default function ModalShell({ titleId, onClose, persistent = false, children }: ModalShellProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !persistent) onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, persistent]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy-900/60 backdrop-blur-sm animate-fade-in sm:items-center sm:p-6"
      onClick={persistent ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-lift animate-sheet-up sm:rounded-3xl"
      >
        {children}
      </div>
    </div>
  );
}