export const maximumZoom = 5;

export function viewportTransform({ width, height, imageWidth, imageHeight }, view) {
  if (![width, height, imageWidth, imageHeight].every(value => Number.isFinite(value) && value > 0)) return null;
  const scale = Math.min(width / imageWidth, height / imageHeight) * view.zoom;
  const x = (width - imageWidth * scale) / 2 + view.panX;
  const y = (height - imageHeight * scale) / 2 + view.panY;
  return {
    scale, x, y,
    toViewport: (xPx, yPx) => ({ x: x + xPx * scale, y: y + yPx * scale }),
    toSource(localX, localY) {
      if (localX < x || localX >= x + imageWidth * scale || localY < y || localY >= y + imageHeight * scale) return null;
      const xPx = (localX - x) / scale;
      const yPx = (localY - y) / scale;
      return xPx >= 0 && xPx < imageWidth && yPx >= 0 && yPx < imageHeight ? { x_px: xPx, y_px: yPx } : null;
    },
  };
}

export function zoomAround(size, view, zoom, x = size.width / 2, y = size.height / 2) {
  zoom = Math.min(maximumZoom, Math.max(1, zoom));
  const ratio = zoom / view.zoom;
  return {
    zoom,
    panX: view.panX * ratio + (x - size.width / 2) * (1 - ratio),
    panY: view.panY * ratio + (y - size.height / 2) * (1 - ratio),
  };
}

export function constrainPan(size, view) {
  const transform = viewportTransform(size, view);
  if (!transform) return view;
  const limitX = Math.max(0, (size.imageWidth * transform.scale - size.width) / 2);
  const limitY = Math.max(0, (size.imageHeight * transform.scale - size.height) / 2);
  return { ...view, panX: Math.min(limitX, Math.max(-limitX, view.panX)),
    panY: Math.min(limitY, Math.max(-limitY, view.panY)) };
}
