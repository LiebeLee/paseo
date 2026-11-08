import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttachmentMetadata } from "@/attachments/types";
import type { AttachmentPreviewUrl } from "@/attachments/use-attachment-preview-url";
import { AttachmentLightbox, type ImageLightboxSource } from "./attachment-lightbox";

const {
  theme,
  imageMetadata,
  useAttachmentPreviewUrlMock,
  platform,
  saveImageToAlbumMock,
  compressImageForDisplayMock,
} = vi.hoisted(() => {
  const hoistedTheme = {
    spacing: { 1: 4, 2: 8, 3: 12, 4: 16 },
    iconSize: { sm: 14, md: 18, lg: 22 },
    borderWidth: { 1: 1 },
    opacity: { 50: 0.5 },
    borderRadius: { full: 999, md: 6, lg: 8 },
    fontSize: { xs: 11, sm: 13, base: 15 },
    fontWeight: { normal: "400" },
    fontFamily: { ui: "system-ui", mono: "monospace" },
    colors: {
      surface1: "#111",
      surface2: "#222",
      foreground: "#fff",
      foregroundMuted: "#aaa",
      border: "#555",
      borderAccent: "#444",
      palette: { white: "#fff" },
    },
  };

  const hoistedImageMetadata: AttachmentMetadata = {
    id: "img-1",
    mimeType: "image/png",
    storageType: "web-indexeddb",
    storageKey: "img-1",
    fileName: "img-1.png",
    byteSize: 42,
    createdAt: 1,
  };

  return {
    theme: hoistedTheme,
    imageMetadata: hoistedImageMetadata,
    platform: { isWeb: true, isNative: false },
    saveImageToAlbumMock: vi.fn<(uri: string) => Promise<void>>(async () => undefined),
    compressImageForDisplayMock: vi.fn<
      (input: { uri: string; mimeType?: string | null }) => Promise<{
        uri: string;
        compressed: boolean;
      }>
    >(async ({ uri }) => ({ uri, compressed: false })),
    useAttachmentPreviewUrlMock: vi.fn<
      (metadata: AttachmentMetadata | null) => AttachmentPreviewUrl
    >(() => ({ status: "ready", url: "blob:preview" })),
  };
});
const attachmentSource: ImageLightboxSource = { type: "attachment", metadata: imageMetadata };
const assistantImageSource: ImageLightboxSource = {
  type: "uri",
  uri: "blob:assistant-image",
};
const loadOriginalMock = vi.fn(async () => ({ uri: "file:///full.jpg" }));
const daemonImageSource: ImageLightboxSource = {
  type: "uri",
  uri: "file:///compressed.jpg",
  original: { load: loadOriginalMock },
};

vi.mock("react-native-unistyles", () => ({
  StyleSheet: {
    create: (factory: unknown) => (typeof factory === "function" ? factory(theme) : factory),
  },
  useUnistyles: () => ({ theme }),
}));
vi.mock("@/components/toast-host", () => ({
  useToastHost: () => ({
    api: { show: () => () => undefined, copied: () => undefined, error: () => undefined },
    toast: null,
    dismiss: () => undefined,
  }),
  ToastViewport: () => null,
}));

vi.mock("@/constants/platform", () => platform);
vi.mock("@/media/save-image-to-album", () => ({ saveImageToAlbum: saveImageToAlbumMock }));
vi.mock("@/media/compress-image", () => ({
  compressImageForDisplay: compressImageForDisplayMock,
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({
        "message.attachments.closeImage": "Close image",
        "message.attachments.dismissImage": "Dismiss image",
        "message.attachments.imageLoadFailed": "Couldn't load image",
      })[key] ?? key,
  }),
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

vi.mock("@/window-layout", () => ({
  WindowSafeArea: ({ children }: { children?: React.ReactNode }) => children,
}));

vi.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "gesture-handler-root" }, children),
}));

vi.mock("lucide-react-native", () => {
  const createIcon = (name: string) => (props: Record<string, unknown>) =>
    React.createElement("span", { ...props, "data-icon": name });
  return {
    Download: createIcon("Download"),
    ImageDown: createIcon("ImageDown"),
    X: createIcon("X"),
  };
});

vi.mock("@/components/zoomable-viewport/image", () => ({
  ZoomableImage: (props: Record<string, unknown>) => {
    const actions = props.actions as Array<{
      label: string;
      onPress: () => void;
      testID?: string;
    }>;
    return React.createElement(
      "div",
      {
        "data-testid": `${String(props.testID)}-image`,
        "data-source": props.uri,
        role: "img",
      },
      actions.map((action) =>
        React.createElement(
          "button",
          {
            "aria-label": action.label,
            "data-testid": action.testID,
            key: action.label,
            onClick: action.onPress,
            type: "button",
          },
          action.label,
        ),
      ),
    );
  },
}));

vi.mock("react-native", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("react-native");
  const Modal = ({ visible = true, children }: { visible?: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement("div", { "data-testid": "lightbox-modal" }, children) : null;
  return { ...actual, Modal };
});

vi.mock("@/attachments/use-attachment-preview-url", () => ({
  useAttachmentPreviewUrl: (metadata: AttachmentMetadata | null) =>
    useAttachmentPreviewUrlMock(metadata),
}));

let root: Root | null = null;
let container: HTMLElement | null = null;

beforeEach(() => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  dom.window.requestAnimationFrame = vi.fn(() => 1);
  dom.window.cancelAnimationFrame = vi.fn();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("HTMLElement", dom.window.HTMLElement);
  vi.stubGlobal("Node", dom.window.Node);
  vi.stubGlobal("navigator", dom.window.navigator);

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  useAttachmentPreviewUrlMock.mockReturnValue({ status: "ready", url: "blob:preview" });
  platform.isWeb = true;
  platform.isNative = false;
  saveImageToAlbumMock.mockClear();
  loadOriginalMock.mockClear();
  compressImageForDisplayMock.mockReset();
  compressImageForDisplayMock.mockImplementation(async ({ uri }) => ({
    uri,
    compressed: false,
  }));
});

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
  }
  root = null;
  container = null;
  vi.unstubAllGlobals();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function render(element: React.ReactElement) {
  act(() => {
    root?.render(element);
  });
}

function click(element: Element) {
  act(() => {
    element.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  });
}

function queryByTestId(testID: string): HTMLElement | null {
  return document.querySelector(`[data-testid="${testID}"]`);
}

describe("AttachmentLightbox", () => {
  it("renders nothing when the source is null", () => {
    render(<AttachmentLightbox source={null} onClose={vi.fn()} />);

    expect(queryByTestId("attachment-lightbox-backdrop")).toBeNull();
    expect(queryByTestId("attachment-lightbox-image")).toBeNull();
  });

  it("renders the image when metadata is provided", async () => {
    render(<AttachmentLightbox source={attachmentSource} onClose={vi.fn()} />);
    await flush();

    const image = queryByTestId("attachment-lightbox-image");
    expect(image).not.toBeNull();
    expect(image?.getAttribute("data-source")).toBe("blob:preview");
  });

  it("renders a direct timeline image without resolving attachment storage", async () => {
    render(<AttachmentLightbox source={assistantImageSource} onClose={vi.fn()} />);
    await flush();

    const image = queryByTestId("attachment-lightbox-image");
    expect(image?.getAttribute("data-source")).toBe("blob:assistant-image");
    expect(useAttachmentPreviewUrlMock).toHaveBeenLastCalledWith(null);
  });

  it("calls onClose when the backdrop is pressed", () => {
    const onClose = vi.fn();
    render(<AttachmentLightbox source={attachmentSource} onClose={onClose} />);

    const backdrop = queryByTestId("attachment-lightbox-backdrop");
    expect(backdrop).not.toBeNull();
    click(backdrop!);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose when the close button is pressed", async () => {
    const onClose = vi.fn();
    render(<AttachmentLightbox source={attachmentSource} onClose={onClose} />);
    await flush();

    const closeButton = document.querySelector(
      '[aria-label="Close image"][data-testid="attachment-lightbox-close"]',
    );
    expect(closeButton).not.toBeNull();
    click(closeButton!);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows error text when the preview URL fails to resolve", () => {
    useAttachmentPreviewUrlMock.mockReturnValue({ status: "failed" });
    render(<AttachmentLightbox source={attachmentSource} onClose={vi.fn()} />);

    expect(queryByTestId("attachment-lightbox-image")).toBeNull();
    expect(document.body.textContent ?? "").toContain("Couldn't load image");
  });

  it("shows neither the image nor an error while the preview URL resolves", () => {
    useAttachmentPreviewUrlMock.mockReturnValue({ status: "loading" });
    render(<AttachmentLightbox source={attachmentSource} onClose={vi.fn()} />);

    expect(queryByTestId("attachment-lightbox-image")).toBeNull();
    expect(document.body.textContent ?? "").not.toContain("Couldn't load image");
  });

  it("closes on Escape key on web", () => {
    const onClose = vi.fn();
    render(<AttachmentLightbox source={attachmentSource} onClose={onClose} />);

    act(() => {
      window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("saves the compressed rendition by default and the original on demand", async () => {
    platform.isWeb = false;
    platform.isNative = true;
    useAttachmentPreviewUrlMock.mockReturnValue({
      status: "ready",
      url: "file:///original.png",
    });
    compressImageForDisplayMock.mockResolvedValue({
      uri: "file:///compressed.jpg",
      compressed: true,
    });
    render(<AttachmentLightbox source={attachmentSource} onClose={vi.fn()} />);
    await flush();

    const image = queryByTestId("attachment-lightbox-image");
    expect(image?.getAttribute("data-source")).toBe("file:///compressed.jpg");

    click(queryByTestId("attachment-lightbox-save")!);
    await flush();
    expect(saveImageToAlbumMock).toHaveBeenLastCalledWith("file:///compressed.jpg");

    click(queryByTestId("attachment-lightbox-save-original")!);
    await flush();
    expect(saveImageToAlbumMock).toHaveBeenLastCalledWith("file:///original.png");
  });

  it("saves a daemon image through its original loader", async () => {
    platform.isWeb = false;
    platform.isNative = true;
    render(<AttachmentLightbox source={daemonImageSource} onClose={vi.fn()} />);
    await flush();

    click(queryByTestId("attachment-lightbox-save-original")!);
    await flush();

    expect(loadOriginalMock).toHaveBeenCalledTimes(1);
    expect(saveImageToAlbumMock).toHaveBeenLastCalledWith("file:///full.jpg");
  });
});
