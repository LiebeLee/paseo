import { describe, expect, it } from "vitest";
import type { AttachmentMetadata } from "@/attachments/types";
import {
  createAssistantImageFileAcquisition,
  type AssistantImageFileAcquisitionPort,
} from "./file-acquisition";

class MemoryFileAcquisitionPort implements AssistantImageFileAcquisitionPort {
  readonly reads: Array<{ cwd: string; path: string; variant?: "original" | "compressed" }> = [];

  async readFile(cwd: string, path: string, imageVariant?: "original" | "compressed") {
    this.reads.push({ cwd, path, variant: imageVariant });
    return {
      kind: "image" as const,
      path,
      mime: "image/png",
      size: 4,
      modifiedAt: "1",
      bytes: new Uint8Array([1, 2, 3, 4]),
    };
  }

  async persist(input: { id: string; mimeType: string; fileName: string | null }) {
    return {
      id: input.id,
      mimeType: input.mimeType,
      storageType: "web-indexeddb" as const,
      storageKey: input.id,
      fileName: input.fileName,
      byteSize: 4,
      createdAt: 1,
    } satisfies AttachmentMetadata;
  }
}

describe("assistant image file acquisition", () => {
  it("recreates the same acquisition with a live port after reconnect", async () => {
    const common = {
      resolution: { kind: "file_rpc" as const, cwd: "/workspace", path: "reconnect.png" },
      serverId: "server",
      occurrenceKey: "agent:message:reconnect-image",
      unavailableMessage: "Image unavailable",
    };
    const disconnected = createAssistantImageFileAcquisition({ ...common, port: null });
    const connectedPort = new MemoryFileAcquisitionPort();
    const connected = createAssistantImageFileAcquisition({ ...common, port: connectedPort });

    expect(disconnected?.key).toBe(connected?.key);
    await expect(disconnected?.locate()).rejects.toThrow("Image unavailable");
    await expect(connected?.locate()).resolves.toMatchObject({ mimeType: "image/png" });
    expect(connectedPort.reads).toEqual([
      { cwd: "/workspace", path: "reconnect.png", variant: "original" },
    ]);
  });

  it("asks for the compressed rendition when enabled", async () => {
    const port = new MemoryFileAcquisitionPort();
    const compressed = createAssistantImageFileAcquisition({
      port,
      resolution: { kind: "file_rpc", cwd: "/workspace", path: "wide.png" },
      serverId: "server",
      occurrenceKey: "agent:message:wide",
      compressed: true,
      unavailableMessage: "Image unavailable",
    });
    const original = createAssistantImageFileAcquisition({
      port,
      resolution: { kind: "file_rpc", cwd: "/workspace", path: "wide.png" },
      serverId: "server",
      occurrenceKey: "agent:message:wide",
      unavailableMessage: "Image unavailable",
    });

    await compressed?.locate();
    await original?.locate();

    expect(compressed?.key).not.toBe(original?.key);
    expect(port.reads.map((read) => read.variant)).toEqual(["compressed", "original"]);
  });
});
