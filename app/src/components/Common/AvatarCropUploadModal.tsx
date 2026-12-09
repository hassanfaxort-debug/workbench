import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from '@heroui/react';
import { useDropzone } from 'react-dropzone';
import { Icon } from '@/components/Common/Iconify/icons';
import axiosInstance from '@/lib/axios';
import { getBlinkoEndpoint } from '@/lib/blinkoEndpoint';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import {
  createCenteredSquareCrop,
  drawNewSquareCropFromDrag,
  fitImageIntoStage,
  getRotatedDimensions,
  imageRectToStageRect,
  moveSquareCrop,
  normalizeRotationDeg,
  recenterSquareCrop,
  resizeSquareCropFromCorner,
  rotateCropSquare90,
  stagePointToImagePoint,
  zoomSquareCropAtCenter,
  type CropCorner,
  type CropSquareRect,
} from '../../../../shared/workbench/avatarCrop';

export interface AvatarCropUploadModalProps {
  isOpen: boolean;
  initialFile?: File | null;
  onOpenChange: (open: boolean) => void;
  onUploaded: (result: { filePath: string; fileName?: string }) => Promise<void> | void;
  modalTitle?: string;
  emptyPickerTitle?: string;
  previewTitle?: string;
  previewShape?: 'circle' | 'rounded-square';
  filePrefix?: string;
  maxOutputSize?: number;
}

type SourceKind = 'file' | 'screenshot' | 'clipboard';

type DragMode =
  | {
      kind: 'move';
      startClient: { x: number; y: number };
      startRect: CropSquareRect;
    }
  | {
      kind: 'resize';
      corner: CropCorner;
      startRect: CropSquareRect;
    }
  | {
      kind: 'draw';
      anchorImgPt: { x: number; y: number };
      startClient: { x: number; y: number };
      prevRect: CropSquareRect;
      moved: boolean;
    };

const DEFAULT_STAGE_W = 520;
const DEFAULT_STAGE_H = 340;

function drawRotatedSourceToCanvas(
  img: HTMLImageElement,
  rotationDeg: number,
): HTMLCanvasElement {
  const norm = normalizeRotationDeg(rotationDeg);
  const rotSize = getRotatedDimensions(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    norm,
  );
  const canvas = document.createElement('canvas');
  canvas.width = rotSize.width;
  canvas.height = rotSize.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(rotSize.width / 2, rotSize.height / 2);
  ctx.rotate((norm * Math.PI) / 180);
  ctx.drawImage(
    img,
    -(img.naturalWidth || img.width) / 2,
    -(img.naturalHeight || img.height) / 2,
  );
  ctx.restore();
  return canvas;
}

function loadHtmlImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法读取该图片，请更换其他图片重试'));
    img.src = url;
  });
}

async function canvasToFile(
  canvas: HTMLCanvasElement,
  fileName: string,
  mimeType = 'image/png',
): Promise<File> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), mimeType, 0.92),
  );
  if (!blob) {
    throw new Error('生成裁剪图片失败');
  }
  return new File([blob], fileName, { type: mimeType });
}

export const AvatarCropUploadModal: React.FC<AvatarCropUploadModalProps> = ({
  isOpen,
  initialFile,
  onOpenChange,
  onUploaded,
  modalTitle = '上传 / 截图设置头像',
  emptyPickerTitle = '选择图片或直接截图，并在画布中裁剪为头像',
  previewTitle = '头像预览',
  previewShape = 'circle',
  filePrefix = 'avatar',
  maxOutputSize = 512,
}) => {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceKind, setSourceKind] = useState<SourceKind>('file');
  const [imageElement, setImageElement] = useState<HTMLImageElement | null>(null);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [cropRect, setCropRect] = useState<CropSquareRect>({
    x: 0,
    y: 0,
    size: 100,
  });
  const [isCapturingScreen, setIsCapturingScreen] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [stageSize, setStageSize] = useState({
    width: DEFAULT_STAGE_W,
    height: DEFAULT_STAGE_H,
  });

  const objectUrlRef = useRef<string | null>(null);
  const rotatedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewSmallCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<DragMode | null>(null);

  const revokeCurrentUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  const resetEditorState = useCallback(() => {
    revokeCurrentUrl();
    rotatedCanvasRef.current = null;
    dragStateRef.current = null;
    setSourceFile(null);
    setImageElement(null);
    setRotation(0);
    setErrorMsg(null);
    setIsCapturingScreen(false);
    setIsUploading(false);
  }, [revokeCurrentUrl]);

  const loadImageFile = useCallback(
    async (file: File, kind: SourceKind) => {
      setErrorMsg(null);
      if (file.type && !file.type.startsWith('image/')) {
        setErrorMsg('请选择图片格式的文件（PNG / JPG / WebP / GIF 等）');
        return;
      }
      const nextUrl = URL.createObjectURL(file);
      try {
        const img = await loadHtmlImageFromUrl(nextUrl);
        revokeCurrentUrl();
        objectUrlRef.current = nextUrl;

        const rotSize = getRotatedDimensions(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          0,
        );
        rotatedCanvasRef.current = drawRotatedSourceToCanvas(img, 0);
        setSourceFile(file);
        setSourceKind(kind);
        setRotation(0);
        setImageElement(img);
        setCropRect(
          createCenteredSquareCrop(
            rotSize,
            kind === 'screenshot' ? 0.55 : 0.82,
          ),
        );
      } catch (err: any) {
        URL.revokeObjectURL(nextUrl);
        setErrorMsg(err?.message || '读取图片失败，请重试');
      }
    },
    [revokeCurrentUrl],
  );

  // Clean up on modal close or load initialFile on open
  useEffect(() => {
    if (!isOpen) {
      resetEditorState();
      return;
    }
    if (initialFile) {
      void loadImageFile(initialFile, 'file');
    }
  }, [isOpen, initialFile, loadImageFile, resetEditorState]);

  useEffect(() => {
    return () => {
      revokeCurrentUrl();
    };
  }, [revokeCurrentUrl]);

  // Listen for Ctrl/Cmd + V paste while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((item) => item.type.startsWith('image/'));
      if (!imgItem) return;
      const pastedFile = imgItem.getAsFile();
      if (!pastedFile) return;
      e.preventDefault();
      const namedFile = pastedFile.name
        ? pastedFile
        : new File([pastedFile], `clipboard-shot-${Date.now()}.png`, {
            type: pastedFile.type || 'image/png',
          });
      void loadImageFile(namedFile, 'clipboard');
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, loadImageFile]);

  // Observe responsive stage dimensions
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !imageElement) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [imageElement]);

  const rotatedSize = useMemo(() => {
    if (!imageElement) return { width: 1, height: 1 };
    return getRotatedDimensions(
      imageElement.naturalWidth || imageElement.width,
      imageElement.naturalHeight || imageElement.height,
      rotation,
    );
  }, [imageElement, rotation]);

  const stageLayout = useMemo(
    () => fitImageIntoStage(rotatedSize, stageSize.width, stageSize.height, 14),
    [rotatedSize, stageSize],
  );

  const stageCropRect = useMemo(
    () => imageRectToStageRect(cropRect, stageLayout),
    [cropRect, stageLayout],
  );

  // Sync offscreen rotated source canvas when image or rotation changes
  useEffect(() => {
    if (!imageElement) {
      rotatedCanvasRef.current = null;
      return;
    }
    rotatedCanvasRef.current = drawRotatedSourceToCanvas(imageElement, rotation);
  }, [imageElement, rotation]);

  // Render image stage canvas + live circular preview canvases
  useEffect(() => {
    const srcCanvas = rotatedCanvasRef.current;
    const stageCanvas = stageCanvasRef.current;
    if (!srcCanvas || !stageCanvas) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    stageCanvas.width = Math.max(1, Math.round(stageSize.width * dpr));
    stageCanvas.height = Math.max(1, Math.round(stageSize.height * dpr));
    const ctx = stageCanvas.getContext('2d');
    if (ctx) {
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, stageSize.width, stageSize.height);
      ctx.drawImage(
        srcCanvas,
        stageLayout.offsetX,
        stageLayout.offsetY,
        stageLayout.drawWidth,
        stageLayout.drawHeight,
      );
      ctx.restore();
    }

    const drawPreview = (canvasEl: HTMLCanvasElement | null, targetPx: number) => {
      if (!canvasEl) return;
      canvasEl.width = targetPx;
      canvasEl.height = targetPx;
      const pctx = canvasEl.getContext('2d');
      if (!pctx) return;
      pctx.clearRect(0, 0, targetPx, targetPx);
      pctx.drawImage(
        srcCanvas,
        cropRect.x,
        cropRect.y,
        cropRect.size,
        cropRect.size,
        0,
        0,
        targetPx,
        targetPx,
      );
    };

    drawPreview(previewCanvasRef.current, 144);
    drawPreview(previewSmallCanvasRef.current, 72);
  }, [imageElement, rotation, cropRect, stageLayout, stageSize]);

  const handleScreenCapture = async () => {
    setErrorMsg(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      setErrorMsg(
        '当前浏览器环境暂不支持直接屏幕截取（非 HTTPS/本地环境或系统限制），请使用系统截图后直接按 ⌘+V / Ctrl+V 粘贴',
      );
      return;
    }

    setIsCapturingScreen(true);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = true;
      video.autoplay = true;
      video.srcObject = stream;

      await Promise.race([
        video.play().catch(() => {}),
        new Promise((r) => window.setTimeout(r, 300)),
      ]);

      await new Promise<void>((resolve, reject) => {
        if (
          video.readyState >= 2 &&
          video.videoWidth > 0 &&
          video.videoHeight > 0
        ) {
          resolve();
          return;
        }
        let done = false;
        const finish = (err?: Error) => {
          if (done) return;
          done = true;
          window.clearTimeout(timer);
          window.clearInterval(poll);
          video.onloadeddata = null;
          video.oncanplay = null;
          video.onloadedmetadata = null;
          video.onerror = null;
          if (err) reject(err);
          else resolve();
        };
        const check = () => {
          if (
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.videoHeight > 0
          ) {
            finish();
          }
        };
        const timer = window.setTimeout(() => {
          finish(new Error('屏幕截图等待超时，请重试'));
        }, 6000);
        const poll = window.setInterval(check, 50);
        video.onloadeddata = check;
        video.oncanplay = check;
        video.onloadedmetadata = () => {
          void video.play().catch(() => {});
          check();
        };
        video.onerror = () => finish(new Error('读取屏幕画面失败'));
      });

      await new Promise((r) => window.setTimeout(r, 150));

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) {
        throw new Error('未能获取到有效屏幕画面，请重试');
      }

      const capCanvas = document.createElement('canvas');
      capCanvas.width = vw;
      capCanvas.height = vh;
      const capCtx = capCanvas.getContext('2d');
      if (!capCtx) {
        throw new Error('无法初始化画布');
      }
      capCtx.drawImage(video, 0, 0, vw, vh);
      video.srcObject = null;

      const shotFile = await canvasToFile(
        capCanvas,
        `screen-capture-${Date.now()}.png`,
        'image/png',
      );
      await loadImageFile(shotFile, 'screenshot');
    } catch (err: any) {
      const name = err?.name || '';
      if (name === 'AbortError' || name === 'NotAllowedError') {
        setErrorMsg('已取消屏幕截图，或未授予屏幕录制权限');
      } else {
        setErrorMsg(
          err?.message ||
            '屏幕截图失败，可使用系统截图后直接按 ⌘+V / Ctrl+V 粘贴到此处',
        );
      }
    } finally {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      setIsCapturingScreen(false);
    }
  };

  const handleReadClipboardButton = async () => {
    setErrorMsg(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.read !== 'function'
    ) {
      setErrorMsg('请直接按下 ⌘+V（macOS）或 Ctrl+V（Windows）粘贴剪贴板中的截图');
      return;
    }
    try {
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imageType = item.types.find((type) => type.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const file = new File([blob], `clipboard-${Date.now()}.png`, {
            type: imageType,
          });
          await loadImageFile(file, 'clipboard');
          return;
        }
      }
      setErrorMsg('剪贴板中暂未检测到图片，请先截图后再粘贴');
    } catch {
      setErrorMsg(
        '浏览器未授权直接读取剪贴板，请直接在弹窗内按 ⌘+V / Ctrl+V 粘贴截图',
      );
    }
  };

  const { getRootProps, getInputProps, open: openFilePicker, isDragActive } =
    useDropzone({
      multiple: false,
      noClick: true,
      accept: {
        'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'],
      },
      onDrop: (acceptedFiles) => {
        const picked = acceptedFiles[0];
        if (picked) {
          void loadImageFile(picked, 'file');
        }
      },
      onDropRejected: () => {
        setErrorMsg('请选择有效的图片文件（PNG / JPG / WebP / GIF 等）');
      },
    });

  const handleRotate = (dir: 1 | -1) => {
    if (!imageElement) return;
    const prevRotSize = rotatedSize;
    setRotation((prev) => normalizeRotationDeg(prev + dir * 90));
    setCropRect((prev) => rotateCropSquare90(prev, prevRotSize, dir));
  };

  const maxSquareSide = Math.min(rotatedSize.width, rotatedSize.height);
  const currentZoom =
    cropRect.size > 0
      ? Number(
          Math.min(4, Math.max(1, maxSquareSide / cropRect.size)).toFixed(2),
        )
      : 1;

  const getRelativeStagePoint = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imageElement || e.button !== 0) return;
    const pt = getRelativeStagePoint(e.clientX, e.clientY);
    const { x: bx, y: by, size: bs } = stageCropRect;
    const insideBox =
      pt.x >= bx && pt.x <= bx + bs && pt.y >= by && pt.y <= by + bs;

    e.currentTarget.setPointerCapture(e.pointerId);
    if (insideBox) {
      dragStateRef.current = {
        kind: 'move',
        startClient: { x: e.clientX, y: e.clientY },
        startRect: cropRect,
      };
    } else {
      dragStateRef.current = {
        kind: 'draw',
        anchorImgPt: stagePointToImagePoint(pt, stageLayout, rotatedSize),
        startClient: { x: e.clientX, y: e.clientY },
        prevRect: cropRect,
        moved: false,
      };
    }
  };

  const handleCornerPointerDown = (
    corner: CropCorner,
    e: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (!imageElement || e.button !== 0) return;
    e.stopPropagation();
    stageRef.current?.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      kind: 'resize',
      corner,
      startRect: cropRect,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !imageElement) return;

    if (drag.kind === 'move') {
      const dx = (e.clientX - drag.startClient.x) / stageLayout.scale;
      const dy = (e.clientY - drag.startClient.y) / stageLayout.scale;
      setCropRect(moveSquareCrop(drag.startRect, dx, dy, rotatedSize));
      return;
    }

    const pt = getRelativeStagePoint(e.clientX, e.clientY);
    const imgPt = stagePointToImagePoint(pt, stageLayout, rotatedSize);

    if (drag.kind === 'resize') {
      setCropRect(
        resizeSquareCropFromCorner(
          drag.startRect,
          drag.corner,
          imgPt,
          rotatedSize,
        ),
      );
      return;
    }

    if (drag.kind === 'draw') {
      const dist = Math.hypot(
        e.clientX - drag.startClient.x,
        e.clientY - drag.startClient.y,
      );
      if (dist >= 4) {
        drag.moved = true;
        setCropRect(
          drawNewSquareCropFromDrag(drag.anchorImgPt, imgPt, rotatedSize),
        );
      }
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    dragStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag && drag.kind === 'draw' && !drag.moved && imageElement) {
      const pt = getRelativeStagePoint(e.clientX, e.clientY);
      const imgPt = stagePointToImagePoint(pt, stageLayout, rotatedSize);
      setCropRect(recenterSquareCrop(drag.prevRect.size, imgPt, rotatedSize));
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!imageElement) return;
    const step = e.deltaY < 0 ? 0.12 : -0.12;
    const nextZoom = Math.min(4, Math.max(1, currentZoom + step));
    setCropRect((prev) => zoomSquareCropAtCenter(prev, nextZoom, rotatedSize));
  };

  const uploadFileToServer = async (fileToUpload: File) => {
    const formData = new FormData();
    formData.append('file', fileToUpload);

    const { onUploadProgress } = RootStore.Get(ToastPlugin)
      .setSizeThreshold(40)
      .uploadProgress(fileToUpload);

    const response = await axiosInstance.post(
      getBlinkoEndpoint('/api/file/upload'),
      formData,
      { onUploadProgress },
    );
    await onUploaded(response.data);
  };

  const handleConfirmCropUpload = async () => {
    const srcCanvas = rotatedCanvasRef.current;
    if (!srcCanvas || isUploading) return;
    setIsUploading(true);
    setErrorMsg(null);
    try {
      const outSize = Math.min(maxOutputSize, Math.max(128, Math.round(cropRect.size)));
      const outCanvas = document.createElement('canvas');
      outCanvas.width = outSize;
      outCanvas.height = outSize;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('无法生成裁剪画布');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        srcCanvas,
        cropRect.x,
        cropRect.y,
        cropRect.size,
        cropRect.size,
        0,
        0,
        outSize,
        outSize,
      );

      const croppedFile = await canvasToFile(
        outCanvas,
        `${filePrefix}-${Date.now()}.png`,
        'image/png',
      );
      await uploadFileToServer(croppedFile);
      onOpenChange(false);
    } catch (err: any) {
      setErrorMsg(err?.message || '头像上传失败，请重试');
    } finally {
      setIsUploading(false);
    }
  };

  const handleUploadOriginal = async () => {
    if (!sourceFile || isUploading) return;
    setIsUploading(true);
    setErrorMsg(null);
    try {
      await uploadFileToServer(sourceFile);
      onOpenChange(false);
    } catch (err: any) {
      setErrorMsg(err?.message || '头像上传失败，请重试');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="3xl"
      scrollBehavior="inside"
    >
      <ModalContent>
        {(onClose) => (
          <>
            <ModalHeader className="flex items-center justify-between gap-2 pb-2">
              <div className="flex items-center gap-2">
                <Icon
                  icon="solar:scissors-linear"
                  width="18"
                  height="18"
                  className="text-primary"
                />
                <span>{modalTitle}</span>
              </div>
              <span className="text-[11px] font-normal text-desc hidden sm:inline">
                支持本地选图裁剪、一键屏幕截图与 ⌘/Ctrl+V 粘贴截图
              </span>
            </ModalHeader>

            <ModalBody className="gap-3">
              <div {...getRootProps()} className="relative flex flex-col gap-3">
                <input
                  {...(getInputProps({
                    'data-avatar-file-input': 'true',
                  } as any) as React.InputHTMLAttributes<HTMLInputElement>)}
                />

                {errorMsg && (
                  <Alert
                    color="warning"
                    variant="faded"
                    title={errorMsg}
                    className="py-2 text-xs"
                  />
                )}

                {!imageElement ? (
                  <div
                    data-avatar-empty-picker="true"
                    className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 flex flex-col items-center justify-center text-center gap-4 transition-colors ${
                      isDragActive
                        ? 'border-primary bg-primary/10'
                        : 'border-default-300 bg-default-50/70 hover:border-primary/50'
                    }`}
                  >
                    <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                      <Icon icon="tabler:upload" width="28" height="28" />
                    </div>

                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-semibold text-foreground">
                        {emptyPickerTitle}
                      </p>
                      <p className="text-xs text-desc">
                        可将图片拖入此处，或直接按下{' '}
                        <kbd className="px-1.5 py-0.5 rounded bg-default-200/80 font-mono text-[11px]">
                          ⌘/Ctrl + V
                        </kbd>{' '}
                        粘贴刚刚截取的屏幕画面
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                      <Button
                        color="primary"
                        variant="flat"
                        data-avatar-pick-file-btn="true"
                        onPress={openFilePicker}
                        startContent={
                          <Icon icon="tabler:upload" width="16" height="16" />
                        }
                      >
                        选择本地图片
                      </Button>

                      <Button
                        color="secondary"
                        variant="flat"
                        data-avatar-screen-capture-btn="true"
                        isLoading={isCapturingScreen}
                        onPress={() => void handleScreenCapture()}
                        startContent={
                          !isCapturingScreen ? (
                            <Icon
                              icon="solar:scissors-linear"
                              width="16"
                              height="16"
                            />
                          ) : undefined
                        }
                      >
                        屏幕截图
                      </Button>

                      <Button
                        variant="bordered"
                        data-avatar-paste-btn="true"
                        onPress={() => void handleReadClipboardButton()}
                        startContent={
                          <Icon
                            icon="solar:clipboard-text-linear"
                            width="16"
                            height="16"
                          />
                        }
                      >
                        读取剪贴板截图
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {/* Quick Source & Transform Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="flat"
                          data-avatar-reselect-btn="true"
                          onPress={openFilePicker}
                          startContent={
                            <Icon icon="tabler:upload" width="14" height="14" />
                          }
                        >
                          换一张图
                        </Button>
                        <Button
                          size="sm"
                          variant="flat"
                          color="secondary"
                          data-avatar-screen-capture-btn="true"
                          isLoading={isCapturingScreen}
                          onPress={() => void handleScreenCapture()}
                          startContent={
                            !isCapturingScreen ? (
                              <Icon
                                icon="solar:scissors-linear"
                                width="14"
                                height="14"
                              />
                            ) : undefined
                          }
                        >
                          重新截屏
                        </Button>
                        <Button
                          size="sm"
                          variant="light"
                          onPress={() => handleRotate(1)}
                          title="顺时针旋转 90°"
                          startContent={
                            <Icon
                              icon="solar:restart-linear"
                              width="14"
                              height="14"
                            />
                          }
                        >
                          旋转 90°
                        </Button>
                        <Button
                          size="sm"
                          variant="light"
                          onPress={() =>
                            setCropRect(
                              createCenteredSquareCrop(rotatedSize, 1),
                            )
                          }
                        >
                          最大正方形
                        </Button>
                      </div>

                      <span className="text-[11px] text-desc font-mono">
                        原图 {rotatedSize.width}×{rotatedSize.height} · 选区{' '}
                        {Math.round(cropRect.size)}×{Math.round(cropRect.size)}
                      </span>
                    </div>

                    {/* Interactive Crop / Region Screenshot Stage + Live Preview */}
                    <div className="flex flex-col md:flex-row gap-4 items-stretch">
                      <div
                        ref={stageRef}
                        data-avatar-crop-stage="true"
                        onPointerDown={handleStagePointerDown}
                        onPointerMove={handleStagePointerMove}
                        onPointerUp={handleStagePointerUp}
                        onWheel={handleStageWheel}
                        className="relative flex-1 min-h-[280px] sm:min-h-[340px] rounded-xl bg-neutral-950/90 overflow-hidden select-none touch-none border border-default-200 cursor-crosshair"
                      >
                        <canvas
                          ref={stageCanvasRef}
                          className="w-full h-full block pointer-events-none"
                        />

                        {/* Darkened Backdrop Mask with Rectangular Cutout + Circular Avatar Guide */}
                        <div
                          className="absolute inset-0 pointer-events-none"
                          aria-hidden="true"
                        >
                          <div
                            style={{
                              position: 'absolute',
                              left: stageCropRect.x,
                              top: stageCropRect.y,
                              width: stageCropRect.size,
                              height: stageCropRect.size,
                              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.56)',
                            }}
                            className="border-2 border-white/95"
                          >
                            {/* Circular guide showing exact rounded avatar crop */}
                            <div className="w-full h-full rounded-full border border-dashed border-white/80" />
                          </div>
                        </div>

                        {/* Interactive Box & Corner Resize Handles */}
                        <div
                          data-avatar-crop-box="true"
                          style={{
                            position: 'absolute',
                            left: stageCropRect.x,
                            top: stageCropRect.y,
                            width: stageCropRect.size,
                            height: stageCropRect.size,
                          }}
                          className="cursor-move pointer-events-none"
                        >
                          {(['nw', 'ne', 'sw', 'se'] as CropCorner[]).map(
                            (corner) => {
                              const posCls =
                                corner === 'nw'
                                  ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                                  : corner === 'ne'
                                    ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                    : corner === 'sw'
                                      ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                      : '-bottom-1.5 -right-1.5 cursor-nwse-resize';
                              return (
                                <button
                                  key={corner}
                                  type="button"
                                  aria-label={`调整选区 ${corner}`}
                                  data-crop-handle={corner}
                                  onPointerDown={(e) =>
                                    handleCornerPointerDown(corner, e)
                                  }
                                  className={`pointer-events-auto absolute w-3.5 h-3.5 rounded-full bg-primary border-2 border-white shadow ${posCls}`}
                                />
                              );
                            },
                          )}
                        </div>

                        {isDragActive && (
                          <div className="absolute inset-0 bg-primary/25 border-2 border-primary flex items-center justify-center text-white text-sm font-semibold pointer-events-none">
                            松开鼠标替换为新图片
                          </div>
                        )}
                      </div>

                      {/* Live Circular Avatar Preview Column */}
                      <div className="w-full md:w-44 shrink-0 rounded-xl border border-default-200/80 bg-default-50/70 p-3 flex md:flex-col items-center justify-between md:justify-start gap-3">
                        <div className="text-xs font-semibold text-foreground">
                          {previewTitle}
                        </div>

                        <div className="flex items-center gap-3 md:flex-col">
                          <canvas
                            ref={previewCanvasRef}
                            data-avatar-preview-canvas="true"
                            className={`w-20 h-20 ${previewShape === 'rounded-square' ? 'rounded-2xl' : 'rounded-full'} border-2 border-primary/40 shadow-sm object-cover bg-default-100`}
                          />
                          <canvas
                            ref={previewSmallCanvasRef}
                            className={`w-9 h-9 ${previewShape === 'rounded-square' ? 'rounded-lg' : 'rounded-full'} border border-default-300 shadow-xs object-cover bg-default-100`}
                          />
                        </div>

                        <div className="text-[11px] text-desc text-center leading-relaxed">
                          {sourceKind === 'screenshot' ||
                          sourceKind === 'clipboard'
                            ? '可直接在左侧框外拖拽重画选区，或拖动边框/四角微调'
                            : '拖动白框移动位置，拖动四角或滚轮调整大小'}
                        </div>
                      </div>
                    </div>

                    {/* Zoom Slider */}
                    <div className="flex items-center gap-3 px-1">
                      <span className="text-xs text-desc shrink-0">
                        放大选区 ({currentZoom.toFixed(1)}x)
                      </span>
                      <input
                        type="range"
                        aria-label="调整裁剪框大小"
                        min={1}
                        max={4}
                        step={0.05}
                        value={currentZoom}
                        onChange={(e) => {
                          const nextZ = Number(e.target.value);
                          setCropRect((prev) =>
                            zoomSquareCropAtCenter(prev, nextZ, rotatedSize),
                          );
                        }}
                        className="flex-1 accent-primary cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>
            </ModalBody>

            <ModalFooter className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="text-[11px] text-desc">
                支持直接按 <span className="font-mono">⌘/Ctrl + V</span> 粘贴截图替换
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="light" onPress={onClose} isDisabled={isUploading}>
                  取消
                </Button>
                {imageElement && sourceFile && sourceKind === 'file' && (
                  <Button
                    variant="flat"
                    data-avatar-upload-original="true"
                    isLoading={isUploading}
                    onPress={() => void handleUploadOriginal()}
                  >
                    使用原图上传
                  </Button>
                )}
                {imageElement && (
                  <Button
                    color="primary"
                    data-avatar-confirm-upload="true"
                    isLoading={isUploading}
                    onPress={() => void handleConfirmCropUpload()}
                    startContent={
                      !isUploading ? (
                        <Icon
                          icon="solar:check-circle-linear"
                          width="16"
                          height="16"
                        />
                      ) : undefined
                    }
                  >
                    确定裁剪并上传
                  </Button>
                )}
              </div>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
};
