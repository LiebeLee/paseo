import type { FileReadResult } from "@getpaseo/client/internal/daemon-client";
import {
  persistAttachmentFromBytes,
  releaseAttachmentPreviewUrl,
  resolveAttachmentPreviewUrl,
} from "@/attachments/service";
import { getFileNameFromPath } from "@/attachments/utils";

export interface ImageOriginalSource {
  load(): Promise<{ uri: string; release?: () => void }>;
}

/** Reads a workspace image at full size and exposes it as a local URL the photo library can save. */
export async function loadOriginalImageFile(input: {
  readFile(
    cwd: string,
    path: string,
    imageVariant?: "original" | "compressed",
  ): Promise<FileReadResult>;
  cwd: string;
  path: string;
}): Promise<{ uri: string; release: () => void }> {
  const file = await input.readFile(input.cwd, input.path, "original");
  const attachment = await persistAttachmentFromBytes({
    bytes: file.bytes,
    mimeType: file.mime,
    fileName: getFileNameFromPath(file.path || input.path),
  });
  const uri = await resolveAttachmentPreviewUrl(attachment);
  return {
    uri,
    release: () => {
      void releaseAttachmentPreviewUrl({ attachment, url: uri });
    },
  };
}
