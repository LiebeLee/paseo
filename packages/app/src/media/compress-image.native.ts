import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { Image } from "react-native";
import type { CompressedImage } from "./compress-image";

const MAX_DIMENSION = 2048;
const COMPRESSION_QUALITY = 0.8;
const CACHE_CAPACITY = 24;

const cache = new Map<string, Promise<CompressedImage>>();

function cacheKey(uri: string, mimeType: string | null | undefined): string {
  return `${uri}\u0000${mimeType ?? ""}`;
}

function remember(key: string, value: Promise<CompressedImage>): Promise<CompressedImage> {
  cache.set(key, value);
  while (cache.size > CACHE_CAPACITY) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  void value.catch(() => {
    if (cache.get(key) === value) cache.delete(key);
  });
  return value;
}

/**
 * Re-encodes a local image at display size before the viewer sees it. Saving uses the same URI, so
 * the default photo-library entry is the compressed rendition; the original stays on disk for the
 * explicit original-save action.
 */
export function compressImageForDisplay(input: {
  uri: string;
  mimeType?: string | null;
}): Promise<CompressedImage> {
  if (!isCompressible(input.uri, input.mimeType)) {
    return Promise.resolve({ uri: input.uri, compressed: false });
  }
  const key = cacheKey(input.uri, input.mimeType);
  const cached = cache.get(key);
  if (cached) return cached;
  return remember(key, compress(input.uri, input.mimeType ?? null));
}

function isCompressible(uri: string, mimeType: string | null | undefined): boolean {
  if (!uri.startsWith("file://")) return false;
  if (mimeType === "image/svg+xml" || mimeType === "image/gif") return false;
  return mimeType === null || mimeType === undefined || mimeType.startsWith("image/");
}

async function compress(uri: string, mimeType: string | null): Promise<CompressedImage> {
  try {
    const { width, height } = await getImageSize(uri);
    if (width <= 0 || height <= 0) return { uri, compressed: false };
    const longEdge = Math.max(width, height);
    const scale = Math.min(1, MAX_DIMENSION / longEdge);
    const context = ImageManipulator.manipulate(uri);
    if (scale < 1) {
      context.resize({
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
      });
    }
    const image = await context.renderAsync();
    try {
      const result = await image.saveAsync({
        compress: COMPRESSION_QUALITY,
        format: mimeType === "image/png" ? SaveFormat.PNG : SaveFormat.JPEG,
      });
      if (result.uri === uri) {
        return { uri, compressed: false };
      }
      return { uri: result.uri, compressed: true };
    } finally {
      image.release();
      context.release();
    }
  } catch (error) {
    console.warn("[images] Failed to compress image for display", { uri, error });
    return { uri, compressed: false };
  }
}

function getImageSize(uri: string): Promise<{ width: number; height: number }> {
  const { promise, resolve, reject } = Promise.withResolvers<{ width: number; height: number }>();
  Image.getSize(
    uri,
    (width, height) => resolve({ width, height }),
    (error) => reject(error),
  );
  return promise;
}
