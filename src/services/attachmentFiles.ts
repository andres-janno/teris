// src/services/attachmentFiles.ts — faili ettevalmistus brauseris enne üleslaadimist: PDF kontroll; pildil EXIF-i aeg ja koht,
// vähendamine (pikem külg 2560 px, JPEG ~85%, orientatsioon õigeks) ja eelvaade (~400 px).
import {
  FILE_TYPE_MESSAGE, IMAGE_JPEG_QUALITY, IMAGE_LONG_SIDE, MAX_PDF_BYTES, THUMB_JPEG_QUALITY, THUMB_LONG_SIDE,
  type AttachmentKind, type GeoPoint
} from './attachmentTypes';
import { fitWithin, jpegFileName, metaFromExif } from './attachmentMeta';

export type FileSource = 'camera' | 'picker';

export interface PreparedUpload {
  file: Blob;
  fileName: string;
  kind: AttachmentKind;
  thumb: Blob | null;
  width: number | null;
  height: number | null;
  takenAt: string | null;
  location: GeoPoint | null;
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImage = (f: File) => IMAGE_TYPES.includes(f.type) || (!f.type && /\.(jpe?g|png|webp)$/i.test(f.name));

function draw(bitmap: ImageBitmap, longSide: number, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const { width, height } = fitWithin(bitmap.width, bitmap.height, longSide);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Pildi vähendamine ebaõnnestus'));
  ctx.fillStyle = 'white'; // läbipaistev PNG ei tohi JPEG-is mustaks minna
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve({ blob: b, width, height }) : reject(new Error('Pildi vähendamine ebaõnnestus'))), 'image/jpeg', quality)
  );
}

async function readMeta(file: File): Promise<{ takenAt: string | null; location: GeoPoint | null }> {
  try {
    const exifr = (await import('exifr')).default;
    const [exif, gps] = await Promise.all([
      exifr.parse(file, { pick: ['DateTimeOriginal', 'OffsetTimeOriginal', 'CreateDate', 'OffsetTimeDigitized'], reviveValues: false }).catch(() => null),
      exifr.gps(file).catch(() => null)
    ]);
    return metaFromExif(exif, gps);
  } catch {
    return { takenAt: null, location: null };
  }
}

/** Telefoni kaamera asukoht, kui pildil endal GPS-i pole (brauser küsib luba; 4 s piir). */
function currentPosition(): Promise<GeoPoint | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ type: 'Point', coordinates: [p.coords.longitude, p.coords.latitude] }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 60_000 }
    );
  });
}

export async function prepareFile(file: File, source: FileSource): Promise<PreparedUpload> {
  if (isPdf(file)) {
    if (file.size > MAX_PDF_BYTES) throw new Error('PDF on liiga suur (kuni 20 MB)');
    return { file, fileName: file.name, kind: 'PDF', thumb: null, width: null, height: null, takenAt: null, location: null };
  }
  if (!isImage(file)) throw new Error(FILE_TYPE_MESSAGE);
  const meta = await readMeta(file);
  let { takenAt, location } = meta;
  if (source === 'camera') {
    // Kaamerapildi fail on tehtud pildistamise hetkel; Android eemaldab sageli GPS-i, siis küsime selle brauserilt
    if (!takenAt && file.lastModified > 0) takenAt = new Date(file.lastModified).toISOString();
    if (!location) location = await currentPosition();
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Pilti ei saa avada (fail on vigane või vorming pole toetatud)');
  }
  try {
    const main = await draw(bitmap, IMAGE_LONG_SIDE, IMAGE_JPEG_QUALITY);
    const thumb = await draw(bitmap, THUMB_LONG_SIDE, THUMB_JPEG_QUALITY);
    return { file: main.blob, fileName: jpegFileName(file.name), kind: 'IMAGE', thumb: thumb.blob, width: main.width, height: main.height, takenAt, location };
  } finally {
    bitmap.close();
  }
}
