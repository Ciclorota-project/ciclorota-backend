const DEFAULT_MAX_DIMENSION = 1600;
const DEFAULT_QUALITY = 0.8;
const MAX_SERVER_UPLOAD_BYTES = 4 * 1024 * 1024;

/**
 * Redimensiona e comprime uma imagem no browser via <canvas> antes do upload,
 * mantendo a proporção (máximo 1600 px no maior lado) em WebP (fallback JPEG).
 */
export async function compressCheckpointImage(
  file: File,
  options?: { maxDimension?: number; quality?: number }
): Promise<File> {
  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options?.quality ?? DEFAULT_QUALITY;

  try {
    const loaded = await loadImageSource(file);

    try {
      const { width: srcWidth, height: srcHeight } = loaded;
      const longestSide = Math.max(srcWidth, srcHeight);
      const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;
      const targetWidth = Math.max(1, Math.round(srcWidth * scale));
      const targetHeight = Math.max(1, Math.round(srcHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const context = canvas.getContext('2d');
      if (!context) {
        return file;
      }

      context.drawImage(loaded.source, 0, 0, targetWidth, targetHeight);

      let blob = await canvasToBlob(canvas, 'image/webp', quality);
      let targetMime = 'image/webp';
      let targetExt = 'webp';

      // Alguns browsers retornam null ou caem para PNG se WebP não for suportado.
      if (!blob || blob.type !== 'image/webp') {
        blob = await canvasToBlob(canvas, 'image/jpeg', quality);
        targetMime = 'image/jpeg';
        targetExt = 'jpg';
      }

      if (!blob) {
        return file;
      }

      // Se a versão comprimida ficou maior que a original e a original já cabe no limite, mantém a original.
      if (blob.size >= file.size && file.size <= MAX_SERVER_UPLOAD_BYTES) {
        return file;
      }

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'checkpoint';
      return new File([blob], `${baseName}.${targetExt}`, {
        type: targetMime,
        lastModified: Date.now()
      });
    } finally {
      loaded.cleanup();
    }
  } catch {
    return file;
  }
}

async function loadImageSource(
  file: File
): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close()
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Não foi possível decodificar a imagem.'));
      img.src = objectUrl;
    });

    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      cleanup: () => URL.revokeObjectURL(objectUrl)
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}
