export interface CompressedImage {
  uri: string;
  compressed: boolean;
}

/**
 * Browser and desktop web cannot decode arbitrary local files synchronously; the daemon already
 * sends compressed renditions for workspace images, so local attachments stay as they are.
 */
export async function compressImageForDisplay(input: {
  uri: string;
  mimeType?: string | null;
}): Promise<CompressedImage> {
  return { uri: input.uri, compressed: false };
}
