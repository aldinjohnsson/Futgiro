import { ImageProcessingError } from '@/lib/image';

const COVER_WIDTH = 1200;
const COVER_HEIGHT = 675; // 16:9
const COVER_QUALITY = 0.82;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

// Crops the photo to a centered 16:9 banner, shrinks it and converts it to JPEG so uploads stay small.
export async function processCover(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new ImageProcessingError('Escolha um arquivo de imagem.');
  if (file.size > MAX_FILE_BYTES) throw new ImageProcessingError('A imagem é muito grande. Escolha uma de até 15 MB.');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageProcessingError('Não foi possível ler essa imagem. Tente outra.');
  }

  const targetRatio = COVER_WIDTH / COVER_HEIGHT;
  let sourceWidth = bitmap.width;
  let sourceHeight = bitmap.height;
  if (sourceWidth / sourceHeight > targetRatio) sourceWidth = sourceHeight * targetRatio;
  else sourceHeight = sourceWidth / targetRatio;

  const canvas = document.createElement('canvas');
  canvas.width = COVER_WIDTH;
  canvas.height = COVER_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new ImageProcessingError('Não foi possível processar a imagem neste aparelho.');
  }
  context.drawImage(bitmap, (bitmap.width - sourceWidth) / 2, (bitmap.height - sourceHeight) / 2, sourceWidth, sourceHeight, 0, 0, COVER_WIDTH, COVER_HEIGHT);
  bitmap.close();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImageProcessingError('Não foi possível processar a imagem.'))),
      'image/jpeg',
      COVER_QUALITY,
    );
  });
}
