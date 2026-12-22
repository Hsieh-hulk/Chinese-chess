import { useEffect, useEffectEvent, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { pointToSquare, VIEW_HEIGHT, VIEW_WIDTH, type Point } from './geometry.ts';

/** Pointer travel, in board units, before a press becomes a drag. */
const DRAG_THRESHOLD = 10;

interface Press {
  readonly pointerId: number;
  readonly from: number;
  readonly start: Point;
}

interface PieceDragOptions {
  readonly svgRef: RefObject<SVGSVGElement | null>;
  readonly flipped: boolean;
  readonly canDrag: (square: number) => boolean;
  readonly onDragStart: (from: number) => void;
  readonly onDrop: (from: number, to: number | null) => void;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Drags pieces with mouse, pen or touch. The press lives in a ref and is read together with the
 * live event, because several pointer events can arrive before React renders again.
 */
export function usePieceDrag({ svgRef, flipped, canDrag, onDragStart, onDrop }: PieceDragOptions) {
  const press = useRef<Press | null>(null);
  const isDragging = useRef(false);
  const suppressClick = useRef(false);
  const [dragged, setDragged] = useState<{ from: number; point: Point } | null>(null);

  const toBoardPoint = (event: { clientX: number; clientY: number }): Point => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * VIEW_WIDTH,
      y: ((event.clientY - bounds.top) / bounds.height) * VIEW_HEIGHT,
    };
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
      if (distance(point, active.start) <= DRAG_THRESHOLD) return;
      isDragging.current = true;
      onDragStart(active.from);
    }
    setDragged({ from: active.from, point });
  });

  const handleUp = useEffectEvent((event: PointerEvent) => {
    const active = press.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const point = toBoardPoint(event);
    const wasDrag = isDragging.current || distance(point, active.start) > DRAG_THRESHOLD;
    reset();
    if (!wasDrag) return;
    // The browser may send a click straight after the release; it is part of the drag.
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false));
    if (canDrag(active.from)) onDrop(active.from, pointToSquare(point, flipped));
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
    if (canDrag(square)) press.current = { pointerId: event.pointerId, from: square, start: toBoardPoint(event) };
  };

  return { dragged, startPress, isClickSuppressed: () => suppressClick.current };
}
