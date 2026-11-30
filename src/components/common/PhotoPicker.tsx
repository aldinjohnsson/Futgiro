import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, ImagePlus, User } from 'lucide-react';
import { ImageProcessingError, processAvatar } from '@/lib/image';

type PhotoPickerProps = {
  onChange: (photo: Blob | null) => void;
  currentUrl?: string | null;
  disabled?: boolean;
};

export default function PhotoPicker({ onChange, currentUrl = null, disabled = false }: PhotoPickerProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const photo = await processAvatar(file);
      setPreviewUrl(URL.createObjectURL(photo));
      onChange(photo);
    } catch (caught) {
      setError(caught instanceof ImageProcessingError ? caught.message : 'Não foi possível usar essa foto.');
    }
  };

  const shownUrl = previewUrl ?? currentUrl;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <span className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-full bg-navy-50 text-navy-300 ring-4 ring-pitch-100">
        {shownUrl ? (
          <img src={shownUrl} alt="Pré-visualização da foto de perfil" className="h-full w-full object-cover" />
        ) : (
          <User className="h-10 w-10" aria-hidden="true" />
        )}
      </span>

      <div className="flex w-full flex-col gap-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => cameraInputRef.current?.click()}
            className="flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-navy-700 disabled:opacity-60"
          >
            <Camera className="h-4 w-4" aria-hidden="true" />
            Tirar foto
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => galleryInputRef.current?.click()}
            className="flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-navy-800 ring-1 ring-navy-200 transition-colors hover:bg-navy-50 disabled:opacity-60"
          >
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            Escolher da galeria
          </button>
        </div>
        <p className="text-xs text-navy-500">No computador, “Tirar foto” abre a seleção de arquivos ou a webcam, conforme o navegador.</p>
        {error && (
          <p role="alert" className="text-xs font-semibold text-red-700">
            {error}
          </p>
        )}
      </div>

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
    </div>
  );
}
