import { useOverlayRegistration, type KeyboardInputEvent } from "@/keyboard";
import { Modal } from "@/components/ui/modal";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StyleSheet } from "react-native-unistyles";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Download, ImageDown, X } from "lucide-react-native";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { ImageOriginalSource } from "@/assistant-image/original-image";
import type { AttachmentMetadata } from "@/attachments/types";
import {
  type AttachmentPreviewUrl,
  useAttachmentPreviewUrl,
} from "@/attachments/use-attachment-preview-url";
import { isNative } from "@/constants/platform";
import { ToastViewport, type ToastApi, useToastHost } from "@/components/toast-host";
import { PhotoLibraryPermissionError } from "@/media/photo-library-permission";
import { saveImageToAlbum } from "@/media/save-image-to-album";
import { compressImageForDisplay } from "@/media/compress-image";
import { SPACING } from "@/styles/theme";
import { WindowChromeRootRegion } from "@/utils/desktop-window";
import { ZoomableImage } from "@/components/zoomable-viewport/image";
import type { ViewportSize } from "@/components/zoomable-viewport/geometry";
import type { ZoomableViewportAction } from "@/components/zoomable-viewport/types";
import { useGlobalOverlayLayer } from "@/lib/overlay-root";
import { WindowSafeArea } from "@/window-layout";

export type ImageLightboxSource =
  | { type: "attachment"; metadata: AttachmentMetadata; title?: string }
  | {
      type: "uri";
      uri: string;
      contentSize?: ViewportSize;
      title?: string;
      mimeType?: string;
      original?: ImageOriginalSource;
    };

interface AttachmentLightboxProps {
  source: ImageLightboxSource | null;
  onClose: () => void;
}

const ModalRoot = isNative ? GestureHandlerRootView : View;
const LIGHTBOX_FIT = { padding: SPACING[4], maxWidth: 960, maxHeight: 640 };

// The lightbox owns source resolution, compressed rendering, and the save/original actions.
// eslint-disable-next-line complexity
export function AttachmentLightbox({ source, onClose }: AttachmentLightboxProps) {
  const { t } = useTranslation();
  const { api: toast, toast: toastState, dismiss: dismissToast } = useToastHost();
  const metadata = source?.type === "attachment" ? source.metadata : null;
  const attachmentPreview = useAttachmentPreviewUrl(metadata);
  const raw: AttachmentPreviewUrl =
    source?.type === "uri" ? { status: "ready", url: source.uri } : attachmentPreview;
  const rawUrl = raw.status === "ready" ? raw.url : null;
  const mimeType = source?.type === "attachment" ? source.metadata.mimeType : source?.mimeType;
  // Local attachments are re-encoded on the phone; daemon-backed URIs arrive compressed already.
  const display = useDisplayImage(rawUrl, mimeType, source?.type === "attachment");
  const displayUrl = display.status === "ready" ? display.uri : null;
  const title = source?.title;
  const contentSize = source?.type === "uri" ? source.contentSize : undefined;
  const [errored, setErrored] = useState(false);
  const failed = errored || raw.status === "failed" || display.status === "failed";
  const { saving, savingOriginal, saveToPhotos, saveOriginal } = useSavingActions({
    displayUrl,
    rawUrl,
    source,
    t,
    toast,
  });
  const modalLayer = useGlobalOverlayLayer("modal", source !== null);

  useEffect(() => {
    setErrored(false);
  }, [metadata?.id, rawUrl]);

  const handleOverlayKeyDown = useCallback(
    (event: KeyboardInputEvent) => {
      if (event.key !== "Escape") return false;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return true;
    },
    [onClose],
  );
  const setOverlayScope = useOverlayRegistration({
    keys: ["Escape"],
    active: source !== null,
    layer: modalLayer,
    onKeyDown: handleOverlayKeyDown,
  });

  // Only local files can go to the photo library; remote and blob URLs cannot.
  const canSaveToPhotos = isNative && displayUrl?.startsWith("file://") === true;
  const hasOriginal = source?.type === "attachment" ? rawUrl !== null : Boolean(source?.original);
  const actions = useMemo(
    () =>
      buildLightboxActions({
        canSaveToPhotos,
        hasOriginal,
        onClose,
        saveOriginal,
        saveToPhotos,
        saving: saving || savingOriginal,
        t,
      }),
    [canSaveToPhotos, hasOriginal, onClose, saveOriginal, saveToPhotos, saving, savingOriginal, t],
  );

  const handleImageError = useCallback(() => setErrored(true), []);

  if (!source) {
    return null;
  }

  return (
    <Modal transparent animationType="fade" statusBarTranslucent visible onRequestClose={onClose}>
      <ModalRoot style={styles.root}>
        {/* The modal draws over the whole window: its insets are the window's, not the ones left
            where the image was opened (inside a sheet tab, the bottom one is already spent). */}
        <WindowSafeArea>
          <WindowChromeRootRegion corners="both">
            <View ref={setOverlayScope} style={styles.root}>
              <Pressable
                testID="attachment-lightbox-backdrop"
                accessibilityRole="button"
                accessibilityLabel={t("message.attachments.dismissImage")}
                onPress={onClose}
                style={styles.backdrop}
              />
              <LightboxImageArea title={title}>
                {failed ? (
                  <Text style={styles.errorText}>{t("message.attachments.imageLoadFailed")}</Text>
                ) : null}
                {!failed && displayUrl ? (
                  <ZoomableImage
                    accessibilityLabel={t("composer.attachments.openImage")}
                    actions={actions}
                    contentSize={contentSize}
                    fit={LIGHTBOX_FIT}
                    onError={handleImageError}
                    onPressOutsideContent={onClose}
                    style={styles.imageViewport}
                    testID="attachment-lightbox"
                    uri={displayUrl}
                  />
                ) : null}
              </LightboxImageArea>
              <ToastViewport onDismiss={dismissToast} toast={toastState} />
            </View>
          </WindowChromeRootRegion>
        </WindowSafeArea>
      </ModalRoot>
    </Modal>
  );
}
type DisplayImage =
  | { status: "loading" }
  | { status: "ready"; uri: string; compressed: boolean }
  | { status: "failed" };

function useDisplayImage(
  uri: string | null,
  mimeType: string | undefined,
  compress: boolean,
): DisplayImage {
  const [state, setState] = useState<DisplayImage>({ status: "loading" });
  useEffect(() => {
    if (!uri) {
      setState({ status: "loading" });
      return;
    }
    if (!compress) {
      setState({ status: "ready", uri, compressed: false });
      return;
    }
    let active = true;
    setState({ status: "loading" });
    void (async () => {
      try {
        const result = await compressImageForDisplay({ uri, mimeType });
        if (active) setState({ status: "ready", ...result });
      } catch {
        if (active) setState({ status: "ready", uri, compressed: false });
      }
    })();
    return () => {
      active = false;
    };
  }, [compress, mimeType, uri]);
  return state;
}

function useSavingActions({
  source,
  rawUrl,
  displayUrl,
  t,
  toast,
}: {
  source: ImageLightboxSource | null;
  rawUrl: string | null;
  displayUrl: string | null;
  t: TFunction;
  toast: ToastApi;
}) {
  const [saving, setSaving] = useState(false);
  const [savingOriginal, setSavingOriginal] = useState(false);
  const savingRef = useRef(false);
  const showSaved = useCallback(() => {
    toast.show(t("message.attachments.savedToPhotos"), { variant: "success" });
  }, [t, toast]);
  const reportError = useCallback(
    (error: unknown) => {
      console.error("[image-lightbox] Failed to save image to the photo library", { error });
      toast.error(
        error instanceof PhotoLibraryPermissionError
          ? t("message.attachments.photoPermissionDenied")
          : t("message.attachments.saveFailed"),
      );
    },
    [t, toast],
  );

  const saveToPhotos = useCallback(async () => {
    if (!displayUrl || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await saveImageToAlbum(displayUrl);
      showSaved();
    } catch (error) {
      reportError(error);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [displayUrl, reportError, showSaved]);

  const saveOriginal = useCallback(async () => {
    if (!source || savingRef.current) return;
    savingRef.current = true;
    setSavingOriginal(true);
    let loaded: { uri: string; release?: () => void } | null = null;
    try {
      if (source.type === "attachment") {
        loaded = rawUrl ? { uri: rawUrl } : null;
      } else {
        loaded = (await source.original?.load()) ?? null;
      }
      if (!loaded) return;
      await saveImageToAlbum(loaded.uri);
      showSaved();
    } catch (error) {
      reportError(error);
    } finally {
      loaded?.release?.();
      savingRef.current = false;
      setSavingOriginal(false);
    }
  }, [rawUrl, reportError, showSaved, source]);

  return { saving, savingOriginal, saveToPhotos, saveOriginal };
}

function buildLightboxActions({
  canSaveToPhotos,
  hasOriginal,
  onClose,
  saveOriginal,
  saveToPhotos,
  saving,
  t,
}: {
  canSaveToPhotos: boolean;
  hasOriginal: boolean;
  onClose: () => void;
  saveOriginal: () => void;
  saveToPhotos: () => void;
  saving: boolean;
  t: TFunction;
}): ZoomableViewportAction[] {
  const next: ZoomableViewportAction[] = [];
  if (canSaveToPhotos) {
    next.push({
      icon: ImageDown,
      label: t("message.attachments.saveToPhotos"),
      onPress: saveToPhotos,
      testID: "attachment-lightbox-save",
      disabled: saving,
    });
    if (hasOriginal) {
      next.push({
        icon: Download,
        label: t("message.attachments.saveOriginal"),
        onPress: saveOriginal,
        testID: "attachment-lightbox-save-original",
        disabled: saving,
      });
    }
  }
  next.push({
    icon: X,
    label: t("message.attachments.closeImage"),
    onPress: onClose,
    testID: "attachment-lightbox-close",
  });
  return next;
}

function LightboxImageArea({ title, children }: { title?: string; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const style = useMemo(
    () => [
      styles.contentLayer,
      {
        paddingTop: insets.top,
        paddingRight: insets.right,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
      },
    ],
    [insets.bottom, insets.left, insets.right, insets.top],
  );
  return (
    <View pointerEvents="box-none" style={style}>
      {title ? (
        <View pointerEvents="none" style={styles.titleBar}>
          <Text
            ellipsizeMode="middle"
            numberOfLines={1}
            style={styles.titleText}
            testID="attachment-lightbox-title"
          >
            {title}
          </Text>
        </View>
      ) : null}
      <View pointerEvents="box-none" style={styles.imageArea}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.9)",
  },
  contentLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  imageArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  imageViewport: {
    flex: 1,
    width: "100%",
    alignSelf: "center",
  },
  errorText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  titleBar: {
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[2],
  },
  titleText: {
    color: theme.colors.palette.white,
    fontFamily: theme.fontFamily.mono,
    fontSize: theme.fontSize.sm,
  },
}));
