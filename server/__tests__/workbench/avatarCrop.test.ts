import { describe, expect, test } from 'bun:test';
import {
  clampSquareCrop,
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
} from '../../../shared/workbench/avatarCrop';

describe('Avatar Crop & Region Screenshot Geometry Engine', () => {
  test('rotation helpers normalize angles and swap dimensions accurately at 90/270 degrees', () => {
    expect(normalizeRotationDeg(0)).toBe(0);
    expect(normalizeRotationDeg(90)).toBe(90);
    expect(normalizeRotationDeg(450)).toBe(90);
    expect(normalizeRotationDeg(-90)).toBe(270);

    expect(getRotatedDimensions(1920, 1080, 0)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(getRotatedDimensions(1920, 1080, 90)).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(getRotatedDimensions(1920, 1080, 180)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(getRotatedDimensions(1920, 1080, 270)).toEqual({
      width: 1080,
      height: 1920,
    });
  });

  test('createCenteredSquareCrop & moveSquareCrop stay clamped inside image bounds without shrinking', () => {
    const imgSize = { width: 1200, height: 800 };
    const initial = createCenteredSquareCrop(imgSize, 0.5);
    expect(initial).toEqual({ x: 400, y: 200, size: 400 });

    const movedPastBottomRight = moveSquareCrop(initial, 5000, 5000, imgSize);
    expect(movedPastBottomRight).toEqual({ x: 800, y: 400, size: 400 });

    const movedPastTopLeft = moveSquareCrop(initial, -5000, -5000, imgSize);
    expect(movedPastTopLeft).toEqual({ x: 0, y: 0, size: 400 });
  });

  test('resizeSquareCropFromCorner anchors opposite corner across nw/ne/sw/se', () => {
    const imgSize = { width: 1000, height: 1000 };
    const start = { x: 300, y: 300, size: 200 };

    // Drag se outward -> top-left (300, 300) anchored
    const seOut = resizeSquareCropFromCorner(
      start,
      'se',
      { x: 650, y: 600 },
      imgSize,
    );
    expect(seOut).toEqual({ x: 300, y: 300, size: 350 });

    // Drag nw outward -> bottom-right (500, 500) anchored
    const nwOut = resizeSquareCropFromCorner(
      start,
      'nw',
      { x: 100, y: 200 },
      imgSize,
    );
    expect(nwOut).toEqual({ x: 100, y: 100, size: 400 });

    // Drag ne outward beyond top edge -> bottom-left (300, 500) anchored, max size limited by y=500 -> 500
    const neClamped = resizeSquareCropFromCorner(
      start,
      'ne',
      { x: 950, y: -50 },
      imgSize,
    );
    expect(neClamped).toEqual({ x: 300, y: 0, size: 500 });

    // Drag sw inward past min size -> clamps to minSize (24) while keeping top-right (500, 300)
    const swMin = resizeSquareCropFromCorner(
      start,
      'sw',
      { x: 495, y: 305 },
      imgSize,
      24,
    );
    expect(swMin).toEqual({ x: 476, y: 300, size: 24 });
  });

  test('drawNewSquareCropFromDrag handles all 4 drag quadrants cleanly like a screenshot tool', () => {
    const screen = { width: 1920, height: 1080 };

    // Down-right drag
    const dr = drawNewSquareCropFromDrag(
      { x: 200, y: 150 },
      { x: 450, y: 300 },
      screen,
    );
    expect(dr).toEqual({ x: 200, y: 150, size: 250 });

    // Up-left drag
    const ul = drawNewSquareCropFromDrag(
      { x: 600, y: 500 },
      { x: 400, y: 420 },
      screen,
    );
    expect(ul).toEqual({ x: 400, y: 300, size: 200 });

    // Down-left drag
    const dl = drawNewSquareCropFromDrag(
      { x: 800, y: 200 },
      { x: 650, y: 400 },
      screen,
    );
    expect(dl).toEqual({ x: 600, y: 200, size: 200 });

    // Up-right drag
    const ur = drawNewSquareCropFromDrag(
      { x: 300, y: 700 },
      { x: 420, y: 500 },
      screen,
    );
    expect(ur).toEqual({ x: 300, y: 500, size: 200 });
  });

  test('zoom, recenter, 90deg crop transform, and stage coordinate conversions are accurate', () => {
    const imgSize = { width: 1000, height: 800 };
    const base = createCenteredSquareCrop(imgSize, 1); // x:100, y:0, size:800
    expect(base).toEqual({ x: 100, y: 0, size: 800 });

    const zoomed2x = zoomSquareCropAtCenter(base, 2, imgSize);
    expect(zoomed2x).toEqual({ x: 300, y: 200, size: 400 });

    const recentered = recenterSquareCrop(400, { x: 950, y: 50 }, imgSize);
    expect(recentered).toEqual({ x: 600, y: 0, size: 400 });

    const rotatedCw = rotateCropSquare90(
      { x: 100, y: 50, size: 200 },
      imgSize,
      1,
    );
    // In 800x1000 rotated frame: x' = 800 - 50 - 200 = 550, y' = 100
    expect(rotatedCw).toEqual({ x: 550, y: 100, size: 200 });

    const layout = fitImageIntoStage(imgSize, 520, 340, 10);
    // availW=500, availH=320 => scale = min(0.5, 0.4) = 0.4
    expect(layout.scale).toBeCloseTo(0.4, 5);
    expect(layout.drawWidth).toBeCloseTo(400, 5);
    expect(layout.drawHeight).toBeCloseTo(320, 5);
    expect(layout.offsetX).toBeCloseTo(60, 5);
    expect(layout.offsetY).toBeCloseTo(10, 5);

    const stageBox = imageRectToStageRect(
      { x: 100, y: 200, size: 300 },
      layout,
    );
    expect(stageBox).toEqual({ x: 100, y: 90, size: 120 });

    const backPt = stagePointToImagePoint({ x: 100, y: 90 }, layout, imgSize);
    expect(backPt).toEqual({ x: 100, y: 200 });

    expect(
      clampSquareCrop({ x: -10, y: -10, size: 5000 }, { width: 10, height: 10 }),
    ).toEqual({ x: 0, y: 0, size: 10 });
  });
});
