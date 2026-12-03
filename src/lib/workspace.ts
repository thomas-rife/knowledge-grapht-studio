export type Rect = { x: number; y: number; width: number; height: number };
export type DeskSize = { width: number; height: number };
export type Snap = 'left' | 'right' | 'full' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type DeskWindow = { materialId: string; rect: Rect; snap?: Snap; restoreRect?: Rect; minimized?: boolean };
export const snaps: Snap[] = ['left', 'right', 'full', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
const GAP = 4;
export const MIN_WORKSPACE_HEIGHT = 420;
export const MAX_WORKSPACE_HEIGHT = 12000;
export function fitWorkspaceHeight(height: number): number {
  return Math.round(Math.max(MIN_WORKSPACE_HEIGHT, Math.min(height, MAX_WORKSPACE_HEIGHT)));
}
export function readWorkspaceHeight(raw: string | null): number | null {
  if (!raw) return null;
  const height = Number(raw);
  return Number.isFinite(height) && height >= MIN_WORKSPACE_HEIGHT && height <= MAX_WORKSPACE_HEIGHT ? Math.round(height) : null;
}
export function fitRect(rect: Rect, size: DeskSize): Rect {
  const width = Math.min(Math.max(280, rect.width), Math.max(0, size.width - GAP * 2));
  const height = Math.min(Math.max(220, rect.height), Math.max(0, size.height - GAP * 2));
  // Let windows cross the canvas edges, keeping a draggable part of the title bar reachable.
  const visibleWidth = Math.min(96, width, size.width);
  const visibleHeader = Math.min(16, height, size.height);
  return { width, height, x: Math.max(visibleWidth - width, Math.min(rect.x, size.width - visibleWidth)), y: Math.max(visibleHeader - 28, Math.min(rect.y, size.height - 28)) };
}
export function snapRect(snap: Snap, size: DeskSize): Rect {
  const width = (size.width - GAP * 3) / 2;
  const height = (size.height - GAP * 3) / 2;
  if (snap === 'full') return { x: GAP, y: GAP, width: size.width - GAP * 2, height: size.height - GAP * 2 };
  return {
    x: snap.includes('right') ? width + GAP * 2 : GAP,
    y: snap.includes('bottom') ? height + GAP * 2 : GAP,
    width, height: snap === 'left' || snap === 'right' ? size.height - GAP * 2 : height,
  };
}
export function edgeSnap(x: number, y: number, size: DeskSize): Snap | undefined {
  // Crossing an edge should allow parking a window off-canvas, rather than force a snap.
  if (x < 0 || y < 0 || x > size.width || y > size.height) return;
  if (size.width < 620) return y < 12 ? 'full' : undefined;
  if (x < 12) return y < 85 ? 'top-left' : y > size.height - 85 ? 'bottom-left' : 'left';
  if (x > size.width - 12) return y < 85 ? 'top-right' : y > size.height - 85 ? 'bottom-right' : 'right';
  if (y < 12) return 'full';
}
export function readWindows(raw: string | null, materialIds: Set<string>): DeskWindow[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed.filter((item): item is DeskWindow => {
      if (!item || typeof item.materialId !== 'string' || !materialIds.has(item.materialId) || seen.has(item.materialId)) return false;
      if (!item.rect || !['x', 'y', 'width', 'height'].every((key) => typeof item.rect[key] === 'number' && Number.isFinite(item.rect[key]))) return false;
      if (item.snap && !snaps.includes(item.snap)) return false;
      if (item.restoreRect && !['x', 'y', 'width', 'height'].every((key) => typeof item.restoreRect[key] === 'number' && Number.isFinite(item.restoreRect[key]))) return false;
      seen.add(item.materialId);
      return true;
    });
  } catch { return []; }
}
