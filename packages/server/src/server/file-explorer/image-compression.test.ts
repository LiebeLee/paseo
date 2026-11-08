import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compressExplorerImage } from "./image-compression.js";

let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "paseo-image-compression-"));
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("compressExplorerImage", () => {
  it("downscales a large JPEG to the display bound", async () => {
    const bytes = await sharp({
      create: {
        width: 3000,
        height: 1200,
        channels: 3,
        background: { r: 30, g: 120, b: 200 },
      },
    })
      .jpeg({ quality: 100 })
      .toBuffer();

    const result = await compressExplorerImage({
      resolvedPath: path.join(directory, "large.jpg"),
      revision: "1",
      mimeType: "image/jpeg",
      bytes,
    });

    expect(result).not.toBeNull();
    expect(result!.mimeType).toBe("image/jpeg");
    expect(result!.bytes.byteLength).toBeLessThan(bytes.byteLength);
    const metadata = await sharp(result!.bytes).metadata();
    expect(Math.max(metadata.width ?? 0, metadata.height ?? 0)).toBe(2048);
  });

  it("keeps transparency and the PNG container for an alpha image", async () => {
    const bytes = await sharp({
      create: {
        width: 2400,
        height: 2400,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 0.4 },
      },
    })
      .png()
      .toBuffer();

    const result = await compressExplorerImage({
      resolvedPath: path.join(directory, "alpha.png"),
      revision: "1",
      mimeType: "image/png",
      bytes,
    });

    expect(result).not.toBeNull();
    expect(result!.mimeType).toBe("image/png");
    const metadata = await sharp(result!.bytes).metadata();
    expect(metadata.hasAlpha).toBe(true);
    expect(Math.max(metadata.width ?? 0, metadata.height ?? 0)).toBe(2048);
  });

  it("leaves a tiny image alone when re-encoding would be larger", async () => {
    const bytes = await sharp({
      create: {
        width: 4,
        height: 4,
        channels: 3,
        background: { r: 1, g: 2, b: 3 },
      },
    })
      .jpeg({ quality: 90 })
      .toBuffer();

    const result = await compressExplorerImage({
      resolvedPath: path.join(directory, "tiny.jpg"),
      revision: "1",
      mimeType: "image/jpeg",
      bytes,
    });

    expect(result).toBeNull();
  });

  it("keeps animated and vector images untouched", async () => {
    const gif = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .gif()
      .toBuffer();

    expect(
      await compressExplorerImage({
        resolvedPath: path.join(directory, "animation.gif"),
        revision: "1",
        mimeType: "image/gif",
        bytes: gif,
      }),
    ).toBeNull();

    expect(
      await compressExplorerImage({
        resolvedPath: path.join(directory, "vector.svg"),
        revision: "1",
        mimeType: "image/svg+xml",
        bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      }),
    ).toBeNull();
  });
});
