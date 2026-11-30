import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, ImagePlus, Loader2, Pencil } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { ImageProcessingError, processAvatar } from '@/lib/image';
import { AuthServiceError, uploadAvatar } from '@/services/authService';

type AvatarEditorProps = {
  displayName: string;
  avatarUrl: string | null;
  canEdit: boolean;
};

const getInitials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

export default function AvatarEditor({ displayName, avatarUrl, canEdit }: AvatarEditorProps) {
  const { session, refreshProfile } = useAuth();
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen]);

  useEffect(() => {
    if (!message || message.isError) return;
    const timer = window.setTimeout(() => setMessage(null), 3000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const choose = (input: HTMLInputElement | null) => {
    setIsMenuOpen(false);
    input?.click();
  };

  // Saves right after the photo is picked, with no extra confirmation step.
  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !session) return;
    setIsSaving(true);
    setMessage(null);
    try {
      const photo = await processAvatar(file);
      await uploadAvatar(session.user.id, photo);
      await refreshProfile();
      setMessage({ text: 'Foto atualizada.', isError: false });
    } catch (caught) {
      const text =
        caught instanceof ImageProcessingError || caught instanceof AuthServiceError
          ? caught.message
          : 'Não foi possível salvar a foto. Tente novamente.';
      setMessage({ text, isError: true });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <span className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-pitch-100 text-3xl font-extrabold text-pitch-800 ring-4 ring-pitch-50">
        {avatarUrl ? (
          <img src={avatarUrl} alt={`Foto de ${displayName}`} className="h-full w-full object-cover" />
        ) : (
          getInitials(displayName)
        )}
        {isSaving && (
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-navy-900/50">
            <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden="true" />
          </span>
        )}
      </span>

      {canEdit && (
        <>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => setIsMenuOpen((open) => !open)}
            aria-label="Alterar foto de perfil"
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full bg-navy-900 text-white shadow-card ring-2 ring-white transition-colors hover:bg-navy-700 disabled:opacity-60"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </button>

          {isMenuOpen && (
            <div
              role="menu"
              className="absolute left-1/2 top-full z-20 mt-3 w-56 -translate-x-1/2 overflow-hidden rounded-2xl bg-white p-1.5 text-left shadow-card ring-1 ring-navy-100 sm:left-0 sm:translate-x-0"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(cameraInputRef.current)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-50"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                Tirar foto
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => choose(galleryInputRef.current)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold text-navy-800 transition-colors hover:bg-navy-50"
              >
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                Carregar da galeria
              </button>
            </div>
          )}

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="user"
            className="hidden"
            onChange={(event) => void handleFile(event)}
            aria-label="Tirar foto com a câmera"
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => void handleFile(event)}
            aria-label="Escolher foto da galeria"
          />
        </>
      )}

      {message && (
        <p
          role={message.isError ? 'alert' : 'status'}
          className={`mt-3 w-48 text-xs font-semibold ${message.isError ? 'text-red-700' : 'text-pitch-800'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
