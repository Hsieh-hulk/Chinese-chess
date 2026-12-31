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
  readonly bounds: DOMRect | null;
  readonly wasAlreadySelected: boolean;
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
  readonly touchLift?: number;
  readonly minY?: number;
  readonly dragNodeRef?: RefObject<HTMLElement | SVGElement | null>;
  readonly formatDragTransform?: (point: Point) => string;
  readonly onDragStart: (from: number) => void;
  readonly onDrop: (from: number, to: number | null) => void;
  readonly onTapRelease?: (square: number, wasAlreadySelected: boolean) => void;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const TOUCH_SUPPRESS_MS = 350;
const defaultDragTransform = (point: Point): string => `translate3d(${point.x}px, ${point.y}px, 0)`;

function latestPointerCoords(event: PointerEvent): { clientX: number; clientY: number } {
  const coalesced = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : undefined;
  return coalesced && coalesced.length > 0 ? coalesced[coalesced.length - 1]! : event;
}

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
  touchLift = 0,
  minY = 0,
  dragNodeRef,
  formatDragTransform = defaultDragTransform,
  onDragStart,
  onDrop,
  onTapRelease,
}: PieceDragOptions) {
  const press = useRef<Press | null>(null);
  const isDragging = useRef(false);
  const lastTargetRef = useRef<number | null>(null);
  const lastRawPointRef = useRef<Point | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dragged, setDragged] = useState<DragState | null>(null);

  const toBoardPoint = (event: { clientX: number; clientY: number }, bounds: DOMRect | null): Point => {
    const rect = bounds ?? svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - rect.left) / rect.width) * viewWidth,
      y: ((event.clientY - rect.top) / rect.height) * viewHeight,
    };
  };

  const applyLift = (point: Point, isTouch: boolean): Point =>
    isTouch && touchLift > 0 ? { x: point.x, y: Math.max(minY, point.y - touchLift) } : point;

  const resolveTarget = (from: number, point: Point): number | null => {
    const exactSquare = pointToSquare(point);
    if (exactSquare === null) return null;
    return resolveDrop ? resolveDrop(from, point, exactSquare) : exactSquare;
  };

  const clearSuppressedClick = () => {
    if (suppressTimerRef.current !== null) {
      clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
    suppressClickRef.current = false;
  };

  const markPointerHandled = (pointerType?: string) => {
    clearSuppressedClick();
    suppressClickRef.current = true;
    const delay = pointerType === 'touch' ? TOUCH_SUPPRESS_MS : 300;
    suppressTimerRef.current = setTimeout(() => {
      suppressTimerRef.current = null;
      suppressClickRef.current = false;
    }, delay);
  };

  const scheduleSuppressClear = (isTouch: boolean) => {
    if (suppressTimerRef.current !== null) clearTimeout(suppressTimerRef.current);
    suppressClickRef.current = true;
    suppressTimerRef.current = setTimeout(() => {
      suppressTimerRef.current = null;
      suppressClickRef.current = false;
    }, isTouch ? TOUCH_SUPPRESS_MS : 0);
  };

  const consumeSuppressedClick = (): boolean => {
    if (!suppressClickRef.current) return false;
    clearSuppressedClick();
    return true;
  };

  const reset = () => {
    press.current = null;
    isDragging.current = false;
    lastTargetRef.current = null;
    lastRawPointRef.current = null;
    setDragged(null);
  };

  const handleMove = useEffectEvent((event: PointerEvent) => {
    const active = press.current;
    if (!active || event.pointerId !== active.pointerId) return;
    if (event.buttons === 0) return reset();
    const coords = latestPointerCoords(event);
    const rawPoint = toBoardPoint(coords, active.bounds);
    const lifted = applyLift(rawPoint, active.isTouch);
    if (!isDragging.current) {
      if (distance(rawPoint, active.start) <= active.threshold) return;
      isDragging.current = true;
      onDragStart(active.from);
      const nextTarget = resolveTarget(active.from, lifted);
      lastTargetRef.current = nextTarget;
      lastRawPointRef.current = { x: coords.clientX, y: coords.clientY };
      setDragged({ from: active.from, point: lifted, target: nextTarget, isTouch: active.isTouch });
      return;
    }
    const nextTarget = resolveTarget(active.from, lifted);
    if (dragNodeRef?.current) {
      const prev = lastRawPointRef.current;
      if (!prev || prev.x !== coords.clientX || prev.y !== coords.clientY) {
        lastRawPointRef.current = { x: coords.clientX, y: coords.clientY };
        dragNodeRef.current.style.transform = formatDragTransform(lifted);
      }
      if (nextTarget !== lastTargetRef.current) {
        lastTargetRef.current = nextTarget;
        setDragged({ from: active.from, point: lifted, target: nextTarget, isTouch: active.isTouch });
      }
      return;
    }
    lastTargetRef.current = nextTarget;
    lastRawPointRef.current = { x: coords.clientX, y: coords.clientY };
    setDragged({ from: active.from, point: lifted, target: nextTarget, isTouch: active.isTouch });
  });

  const handleRawUpdate = useEffectEvent((event: PointerEvent) => {
    const active = press.current;
    if (!active || !isDragging.current || !dragNodeRef?.current || event.pointerId !== active.pointerId) return;
    const coords = latestPointerCoords(event);
    const prev = lastRawPointRef.current;
    if (prev && prev.x === coords.clientX && prev.y === coords.clientY) return;
    lastRawPointRef.current = { x: coords.clientX, y: coords.clientY };
    const lifted = applyLift(toBoardPoint(coords, active.bounds), active.isTouch);
    dragNodeRef.current.style.transform = formatDragTransform(lifted);
  });

  const handleUp = useEffectEvent((event: PointerEvent) => {
    const active = press.current;
    if (!active) {
      if (suppressClickRef.current && event.pointerType !== 'touch') {
        scheduleSuppressClear(false);
      }
      return;
    }
    if (event.pointerId !== active.pointerId) return;
    const rawPoint = toBoardPoint(event, active.bounds);
    const wasDrag = isDragging.current || distance(rawPoint, active.start) > active.threshold;
    const lifted = applyLift(rawPoint, active.isTouch);
    reset();
    // The browser may send a click straight after the release; it is part of this pointer interaction.
    scheduleSuppressClear(active.isTouch);
    if (!wasDrag) {
      onTapRelease?.(active.from, active.wasAlreadySelected);
      return;
    }
    if (canDrag(active.from)) onDrop(active.from, resolveTarget(active.from, lifted));
  });

  const handleCancel = useEffectEvent((event: PointerEvent) => {
    if (event.pointerId === press.current?.pointerId) reset();
  });

  useEffect(() => {
    const move = (event: PointerEvent) => handleMove(event);
    const rawUpdate = (event: Event) => handleRawUpdate(event as PointerEvent);
    const up = (event: PointerEvent) => handleUp(event);
    const cancel = (event: PointerEvent) => handleCancel(event);
    const supportsRaw = 'onpointerrawupdate' in window;
    window.addEventListener('pointermove', move);
    if (supportsRaw) window.addEventListener('pointerrawupdate', rawUpdate);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      if (supportsRaw) window.removeEventListener('pointerrawupdate', rawUpdate);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      if (suppressTimerRef.current !== null) clearTimeout(suppressTimerRef.current);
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

  const startPress = (event: ReactPointerEvent, square: number, wasAlreadySelected = false) => {
    if (!event.isPrimary || event.button !== 0) return;
    clearSuppressedClick();
    reset();
    if (canDrag(square)) {
      const isTouch = event.pointerType === 'touch';
      const threshold = isTouch ? DRAG_THRESHOLD_TOUCH : DRAG_THRESHOLD_MOUSE;
      const bounds = svgRef.current?.getBoundingClientRect() ?? null;
      press.current = {
        pointerId: event.pointerId,
        from: square,
        start: toBoardPoint(event, bounds),
        threshold,
        isTouch,
        bounds,
        wasAlreadySelected,
      };
    }
  };

  return { dragged, startPress, markPointerHandled, clearSuppressedClick, consumeSuppressedClick };
}
