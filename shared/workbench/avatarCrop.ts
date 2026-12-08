export interface ImageSize {
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface CropSquareRect {
  x: number;
  y: number;
  size: number;
}

export type CropCorner = 'nw' | 'ne' | 'sw' | 'se';

export interface StageFitLayout {
  scale: number;
  offsetX: number;
  offsetY: number;
  drawWidth: number;
  drawHeight: number;
}

export function normalizeRotationDeg(deg: number): 0 | 90 | 180 | 270 {
  const norm = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (norm === 90 || norm === 180 || norm === 270) return norm;
  return 0;
}

export function getRotatedDimensions(
  width: number,
  height: number,
  rotationDeg: number,
): ImageSize {
  const norm = normalizeRotationDeg(rotationDeg);
  if (norm === 90 || norm === 270) {
    return { width: Math.max(1, height), height: Math.max(1, width) };
  }
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

export function clampSquareCrop(
  rect: CropSquareRect,
  imgSize: ImageSize,
  minSize = 24,
): CropSquareRect {
  const w = Math.max(1, imgSize.width);
  const h = Math.max(1, imgSize.height);
  const maxSide = Math.min(w, h);
  const effMin = Math.min(maxSide, Math.max(1, minSize));
  const size = Math.min(maxSide, Math.max(effMin, rect.size));
  const x = Math.min(Math.max(0, rect.x), Math.max(0, w - size));
  const y = Math.min(Math.max(0, rect.y), Math.max(0, h - size));
  return { x, y, size };
}

export function createCenteredSquareCrop(
  imgSize: ImageSize,
  ratio = 0.82,
): CropSquareRect {
  const w = Math.max(1, imgSize.width);
  const h = Math.max(1, imgSize.height);
  const maxSide = Math.min(w, h);
  const clampedRatio = Math.min(1, Math.max(0.1, ratio));
  const size = Math.max(1, maxSide * clampedRatio);
  return {
    x: (w - size) / 2,
    y: (h - size) / 2,
    size,
  };
}

export function moveSquareCrop(
  rect: CropSquareRect,
  deltaX: number,
  deltaY: number,
  imgSize: ImageSize,
  minSize = 24,
): CropSquareRect {
  return clampSquareCrop(
    {
      x: rect.x + deltaX,
      y: rect.y + deltaY,
      size: rect.size,
    },
    imgSize,
    minSize,
  );
}

/**
 * Resize the crop square from a corner handle while pinning the opposite corner in place.
 */
export function resizeSquareCropFromCorner(
  startRect: CropSquareRect,
  corner: CropCorner,
  pointerPt: Point2D,
  imgSize: ImageSize,
  minSize = 24,
): CropSquareRect {
  const w = Math.max(1, imgSize.width);
  const h = Math.max(1, imgSize.height);
  const anchorX =
    corner === 'se' || corner === 'ne'
      ? startRect.x
      : startRect.x + startRect.size;
  const anchorY =
    corner === 'se' || corner === 'sw'
      ? startRect.y
      : startRect.y + startRect.size;

  const availX = corner === 'se' || corner === 'ne' ? w - anchorX : anchorX;
  const availY = corner === 'se' || corner === 'sw' ? h - anchorY : anchorY;
  const maxSide = Math.max(1, Math.min(availX, availY));
  const effMin = Math.min(maxSide, Math.max(1, minSize));

  const spanX =
    corner === 'se' || corner === 'ne'
      ? pointerPt.x - anchorX
      : anchorX - pointerPt.x;
  const spanY =
    corner === 'se' || corner === 'sw'
      ? pointerPt.y - anchorY
      : anchorY - pointerPt.y;
  const rawSize = Math.max(spanX, spanY);
  const size = Math.min(maxSide, Math.max(effMin, rawSize));

  const x = corner === 'se' || corner === 'ne' ? anchorX : anchorX - size;
  const y = corner === 'se' || corner === 'sw' ? anchorY : anchorY - size;
  return clampSquareCrop({ x, y, size }, imgSize, effMin);
}

/**
 * Create a square crop selection by dragging from `anchorPt` toward `currentPt`
 * (ideal for freely selecting any region on a captured screenshot).
 */
export function drawNewSquareCropFromDrag(
  anchorPt: Point2D,
  currentPt: Point2D,
  imgSize: ImageSize,
  minSize = 24,
): CropSquareRect {
  const w = Math.max(1, imgSize.width);
  const h = Math.max(1, imgSize.height);
  const ax = Math.min(w, Math.max(0, anchorPt.x));
  const ay = Math.min(h, Math.max(0, anchorPt.y));
  const dx = currentPt.x - ax;
  const dy = currentPt.y - ay;

  const right = dx >= 0;
  const down = dy >= 0;
  const maxSide = Math.min(right ? w - ax : ax, down ? h - ay : ay);
  const rawSide = Math.max(Math.abs(dx), Math.abs(dy));

  if (maxSide < 1) {
    return clampSquareCrop(
      { x: ax - minSize / 2, y: ay - minSize / 2, size: minSize },
      imgSize,
      minSize,
    );
  }

  const effMin = Math.min(maxSide, Math.max(1, minSize));
  const size = Math.min(maxSide, Math.max(effMin, rawSide));
  const x = right ? ax : ax - size;
  const y = down ? ay : ay - size;
  return clampSquareCrop({ x, y, size }, imgSize, effMin);
}

export function recenterSquareCrop(
  currentSize: number,
  centerPt: Point2D,
  imgSize: ImageSize,
  minSize = 24,
): CropSquareRect {
  const eff = clampSquareCrop(
    {
      x: centerPt.x - currentSize / 2,
      y: centerPt.y - currentSize / 2,
      size: currentSize,
    },
    imgSize,
    minSize,
  );
  return eff;
}

export function zoomSquareCropAtCenter(
  rect: CropSquareRect,
  zoomFactor: number,
  imgSize: ImageSize,
  minSize = 24,
): CropSquareRect {
  const maxSide = Math.min(Math.max(1, imgSize.width), Math.max(1, imgSize.height));
  const safeZoom = Math.min(8, Math.max(1, zoomFactor));
  const nextSize = Math.max(Math.min(maxSide, minSize), maxSide / safeZoom);
  const cx = rect.x + rect.size / 2;
  const cy = rect.y + rect.size / 2;
  return clampSquareCrop(
    {
      x: cx - nextSize / 2,
      y: cy - nextSize / 2,
      size: nextSize,
    },
    imgSize,
    minSize,
  );
}

export function rotateCropSquare90(
  rect: CropSquareRect,
  prevImgSize: ImageSize,
  direction: 1 | -1,
): CropSquareRect {
  const { width: prevW, height: prevH } = prevImgSize;
  const nextSize: ImageSize = { width: prevH, height: prevW };
  const nextRect: CropSquareRect =
    direction === 1
      ? {
          x: prevH - rect.y - rect.size,
          y: rect.x,
          size: rect.size,
        }
      : {
          x: rect.y,
          y: prevW - rect.x - rect.size,
          size: rect.size,
        };
  return clampSquareCrop(nextRect, nextSize, 1);
}

export function fitImageIntoStage(
  imgSize: ImageSize,
  stageWidth: number,
  stageHeight: number,
  padding = 12,
): StageFitLayout {
  const w = Math.max(1, imgSize.width);
  const h = Math.max(1, imgSize.height);
  const availW = Math.max(1, stageWidth - padding * 2);
  const availH = Math.max(1, stageHeight - padding * 2);
  const scale = Math.min(availW / w, availH / h);
  const drawWidth = w * scale;
  const drawHeight = h * scale;
  const offsetX = (stageWidth - drawWidth) / 2;
  const offsetY = (stageHeight - drawHeight) / 2;
  return { scale, offsetX, offsetY, drawWidth, drawHeight };
}

export function stagePointToImagePoint(
  stagePt: Point2D,
  layout: StageFitLayout,
  imgSize: ImageSize,
): Point2D {
  const rawX = (stagePt.x - layout.offsetX) / layout.scale;
  const rawY = (stagePt.y - layout.offsetY) / layout.scale;
  return {
    x: Math.min(imgSize.width, Math.max(0, rawX)),
    y: Math.min(imgSize.height, Math.max(0, rawY)),
  };
}

export function imageRectToStageRect(
  rect: CropSquareRect,
  layout: StageFitLayout,
): { x: number; y: number; size: number } {
  return {
    x: layout.offsetX + rect.x * layout.scale,
    y: layout.offsetY + rect.y * layout.scale,
    size: rect.size * layout.scale,
  };
}
