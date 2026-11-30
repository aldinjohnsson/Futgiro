const AVATAR_SIZE = 400;
const AVATAR_QUALITY = 0.85;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

export class ImageProcessingError extends Error {}

// Crops the photo to a centered square, shrinks it and converts it to JPEG so uploads stay small.
export async function processAvatar(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new ImageProcessingError('Escolha um arquivo de imagem.');
  if (file.size > MAX_FILE_BYTES) throw new ImageProcessingError('A imagem é muito grande. Escolha uma de até 15 MB.');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageProcessingError('Não foi possível ler essa imagem. Tente outra.');
  }

  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new ImageProcessingError('Não foi possível processar a imagem neste aparelho.');
  }
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    AVATAR_SIZE,
    AVATAR_SIZE,
  );
  bitmap.close();

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImageProcessingError('Não foi possível processar a imagem.'))),
      'image/jpeg',
      AVATAR_QUALITY,
    );
  });
}
