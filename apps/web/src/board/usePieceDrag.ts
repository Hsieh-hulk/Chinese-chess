import { useEffect, useEffectEvent, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { Point } from './geometry.ts';

/** Pointer travel, in board units, before a press becomes a drag. */
const DRAG_THRESHOLD_MOUSE = 10;
/** Touch presses jitter slightly on phones; a larger threshold keeps taps from turning into cancelled drags. */
const DRAG_THRESHOLD_TOUCH = 16;

interface Press {
  readonly pointerId: number;
  readonly from: number;
  readonly start: Point;
  readonly threshold: number;
  readonly isTouch: boolean;
}

export interface DragState {
  readonly from: number;
  readonly point: Point;
  readonly target: number | null;
  readonly isTouch: boolean;
}

interface PieceDragOptions {
  readonly svgRef: RefObject<SVGSVGElement | null>;
  readonly viewWidth: number;
  readonly viewHeight: number;
  readonly pointToSquare: (point: Point) => number | null;
  readonly resolveDrop?: (from: number, point: Point, exactSquare: number | null) => number | null;
  readonly canDrag: (square: number) => boolean;
  readonly onDragStart: (from: number) => void;
  readonly onDrop: (from: number, to: number | null) => void;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Drags pieces with mouse, pen or touch. The press lives in a ref and is read together with the
 * live event, because several pointer events can arrive before React renders again.
 */
export function usePieceDrag({
  svgRef,
  viewWidth,
  viewHeight,
  pointToSquare,
  resolveDrop,
  canDrag,
  onDragStart,
  onDrop,
}: PieceDragOptions) {
  const press = useRef<Press | null>(null);
  const isDragging = useRef(false);
  const suppressClick = useRef(false);
  const [dragged, setDragged] = useState<DragState | null>(null);

  const toBoardPoint = (event: { clientX: number; clientY: number }): Point => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width === 0 || bounds.height === 0) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * viewWidth,
      y: ((event.clientY - bounds.top) / bounds.height) * viewHeight,
    };
  };

  const resolveTarget = (from: number, point: Point): number | null => {
    const exactSquare = pointToSquare(point);
    if (exactSquare === null) return null;
    return resolveDrop ? resolveDrop(from, point, exactSquare) : exactSquare;
  };

  const reset = () => {
    press.current = null;
    isDragging.current = false;
    setDragged(null);
  };

  const handleMove = useEffectEvent((event: PointerEvent) => {
    const active = press.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (event.buttons === 0) return reset();
    const point = toBoardPoint(event);
    if (!isDragging.current) {
      if (distance(point, active.start) <= active.threshold) return;
      isDragging.current = true;
      onDragStart(active.from);
    }
    setDragged({ from: active.from, point, target: resolveTarget(active.from, point), isTouch: active.isTouch });
  });

  const handleUp = useEffectEvent((event: PointerEvent) => {
    const active = press.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const point = toBoardPoint(event);
    const wasDrag = isDragging.current || distance(point, active.start) > active.threshold;
    reset();
    if (!wasDrag) return;
    // The browser may send a click straight after the release; it is part of the drag.
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false));
    if (canDrag(active.from)) onDrop(active.from, resolveTarget(active.from, point));
  });

  const handleCancel = useEffectEvent((event: PointerEvent) => {
    if (event.pointerId === press.current?.pointerId) reset();
  });

  useEffect(() => {
    const move = (event: PointerEvent) => handleMove(event);
    const up = (event: PointerEvent) => handleUp(event);
    const cancel = (event: PointerEvent) => handleCancel(event);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
  }, []);

  // Browsers ignore touch-action on the children of an SVG, so scrolling is stopped here,
  // and only while a piece is held. React's own touch listeners are passive.
  useEffect(() => {
    const svg = svgRef.current;
    const holdPage = (event: TouchEvent) => {
      if (press.current && event.cancelable) event.preventDefault();
    };
    svg?.addEventListener('touchmove', holdPage, { passive: false });
    return () => svg?.removeEventListener('touchmove', holdPage);
  }, [svgRef]);

  const startPress = (event: ReactPointerEvent, square: number) => {
    if (!event.isPrimary || event.button !== 0) return;
    reset();
    if (canDrag(square)) {
      const isTouch = event.pointerType === 'touch';
      const threshold = isTouch ? DRAG_THRESHOLD_TOUCH : DRAG_THRESHOLD_MOUSE;
      press.current = { pointerId: event.pointerId, from: square, start: toBoardPoint(event), threshold, isTouch };
    }
  };

  return { dragged, startPress, isClickSuppressed: () => suppressClick.current };
}
