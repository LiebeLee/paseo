import { LRUCache } from "lru-cache";
import sharp from "sharp";

export type ExplorerImageVariant = "original" | "compressed";

export interface CompressedImage {
  bytes: Buffer;
  mimeType: string;
}

const MAX_DIMENSION = 2048;
const JPEG_QUALITY = 82;
const PNG_QUALITY = 80;
const CACHE_MAX_BYTES = 64 * 1024 * 1024;
const COMPRESSIBLE_MIME_TYPES: Record<string, true> = {
  "image/png": true,
  "image/jpeg": true,
  "image/webp": true,
  "image/avif": true,
  "image/heic": true,
  "image/heif": true,
  "image/tiff": true,
  "image/bmp": true,
};

const cache = new LRUCache<string, CompressedImage>({
  maxSize: CACHE_MAX_BYTES,
  sizeCalculation: (entry) => entry.bytes.byteLength + entry.mimeType.length,
});

const pending = new Map<string, Promise<CompressedImage | null>>();

/**
 * Re-encodes a raster image for display. Returns null when the source is already the best
 * rendition: vector, animated, unsupported, undecodable, or when re-encoding would be larger.
 * Callers fall back to the original bytes.
 */
export async function compressExplorerImage(input: {
  resolvedPath: string;
  revision: string;
  mimeType: string;
  bytes: Buffer;
}): Promise<CompressedImage | null> {
  if (!COMPRESSIBLE_MIME_TYPES[input.mimeType]) {
    return null;
  }
  const key = `${input.resolvedPath}\u0000${input.revision}`;
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }
  const running = pending.get(key);
  if (running) {
    return await running;
  }
  const task = compress(input).then((result) => {
    if (result) {
      cache.set(key, result);
    }
    return result;
  });
  pending.set(key, task);
  try {
    return await task;
  } finally {
    if (pending.get(key) === task) {
      pending.delete(key);
    }
  }
}

async function compress(input: {
  mimeType: string;
  bytes: Buffer;
}): Promise<CompressedImage | null> {
  try {
    const source = sharp(input.bytes, { failOn: "none" });
    const metadata = await source.metadata();
    if (!metadata.width || !metadata.height) {
      return null;
    }
    if (metadata.pages !== undefined && metadata.pages > 1) {
      return null;
    }
    const longEdge = Math.max(metadata.width, metadata.height);
    const scale = Math.min(1, MAX_DIMENSION / longEdge);
    let pipeline = source.rotate();
    if (scale < 1) {
      pipeline = pipeline.resize({
        width: Math.max(1, Math.round(metadata.width * scale)),
        height: Math.max(1, Math.round(metadata.height * scale)),
        fit: "inside",
        withoutEnlargement: true,
      });
    }
    const hasAlpha = metadata.hasAlpha === true;
    const bytes = hasAlpha
      ? await pipeline.png({ compressionLevel: 9, palette: true, quality: PNG_QUALITY }).toBuffer()
      : await pipeline.jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer();
    if (bytes.byteLength >= input.bytes.byteLength) {
      return null;
    }
    return { bytes, mimeType: hasAlpha ? "image/png" : "image/jpeg" };
  } catch {
    return null;
  }
}
