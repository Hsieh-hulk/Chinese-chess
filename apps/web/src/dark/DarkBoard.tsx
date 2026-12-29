import {
  colorOf, DARK_FILES, DARK_RANKS, DARK_SQUARES, darkRequests, formatDarkRequest, formatDarkSquare, opponentOf, pieceName,
  type DarkCell, type DarkGame, type DarkRequest, type Side,
} from '@xiangqi/rules';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { cornerBracketsPath, PieceDefs, WoodPiece, WoodSurface } from '../board/BoardSurface.tsx';
import { capturedPieces } from '../board/captured.ts';
import { CapturedTray } from '../board/CapturedTray.tsx';
import { CELL, type Point } from '../board/geometry.ts';
import { clientToSvgPoint, resolveTargetSquare } from '../board/touchTarget.ts';
import { usePieceDrag } from '../board/usePieceDrag.ts';
import { SIDE_NAMES } from '../labels.ts';

const MARGIN = 12;
const LANDSCAPE_WIDTH = DARK_FILES * CELL + MARGIN * 2;
const LANDSCAPE_HEIGHT = DARK_RANKS * CELL + MARGIN * 2;
const PORTRAIT_WIDTH = DARK_RANKS * CELL + MARGIN * 2;
const PORTRAIT_HEIGHT = DARK_FILES * CELL + MARGIN * 2;
const PIECE_RADIUS = CELL * 0.44;
const HINT_ZONE_SIZE = CELL * 0.92;
const SNAP_FACTOR = 0.64;
const TOUCH_DRAG_LIFT = 26;
const PORTRAIT_QUERY = '(max-width: 640px) and (orientation: portrait)';

const lines = (count: number, start: number) => Array.from({ length: count + 1 }, (_, i) => start + i * CELL);

/** Landscape 8x4 grid with classic center diagonal X. */
const LANDSCAPE_GRID = [
  ...lines(DARK_FILES, MARGIN).map((x) => `M${x} ${MARGIN}V${LANDSCAPE_HEIGHT - MARGIN}`),
  ...lines(DARK_RANKS, MARGIN).map((y) => `M${MARGIN} ${y}H${LANDSCAPE_WIDTH - MARGIN}`),
  `M${MARGIN + 3 * CELL} ${MARGIN + CELL}L${MARGIN + 5 * CELL} ${MARGIN + 3 * CELL}`,
  `M${MARGIN + 5 * CELL} ${MARGIN + CELL}L${MARGIN + 3 * CELL} ${MARGIN + 3 * CELL}`,
].join('');

/** Portrait 4x8 grid (rotated 90 degrees clockwise for big thumb-friendly mobile cells). */
const PORTRAIT_GRID = [
  ...lines(DARK_RANKS, MARGIN).map((x) => `M${x} ${MARGIN}V${PORTRAIT_HEIGHT - MARGIN}`),
  ...lines(DARK_FILES, MARGIN).map((y) => `M${MARGIN} ${y}H${PORTRAIT_WIDTH - MARGIN}`),
  `M${MARGIN + CELL} ${MARGIN + 3 * CELL}L${MARGIN + 3 * CELL} ${MARGIN + 5 * CELL}`,
  `M${MARGIN + 3 * CELL} ${MARGIN + 3 * CELL}L${MARGIN + CELL} ${MARGIN + 5 * CELL}`,
].join('');

function centerOfSquare(square: number, portrait: boolean): Point {
  const file = square % DARK_FILES;
  const rank = Math.floor(square / DARK_FILES);
  if (portrait) {
    return {
      x: MARGIN + (DARK_RANKS - 1 - rank + 0.5) * CELL,
      y: MARGIN + (file + 0.5) * CELL,
    };
  }
  return {
    x: MARGIN + (file + 0.5) * CELL,
    y: MARGIN + (DARK_RANKS - rank - 0.5) * CELL,
  };
}

/** Maps a point in dark-board SVG units to its square index, or null outside the grid. */
export function pointToDarkSquare({ x, y }: Point, portrait = false): number | null {
  const right = (portrait ? PORTRAIT_WIDTH : LANDSCAPE_WIDTH) - MARGIN;
  const bottom = (portrait ? PORTRAIT_HEIGHT : LANDSCAPE_HEIGHT) - MARGIN;
  if (x < MARGIN || x >= right || y < MARGIN || y >= bottom) return null;
  if (portrait) {
    const col = Math.floor((x - MARGIN) / CELL);
    const row = Math.floor((y - MARGIN) / CELL);
    const rank = DARK_RANKS - 1 - col;
    const file = row;
    return rank * DARK_FILES + file;
  }
  const file = Math.floor((x - MARGIN) / CELL);
  const rank = DARK_RANKS - 1 - Math.floor((y - MARGIN) / CELL);
  return rank * DARK_FILES + file;
}

function usePortraitBoard(): boolean {
  const [portrait, setPortrait] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(PORTRAIT_QUERY).matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(PORTRAIT_QUERY);
    const sync = () => setPortrait(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return portrait;
}

interface TrackedCell {
  /** Stable for the whole game, so a moving piece can be animated. */
  readonly id: number;
  readonly square: number;
  readonly cell: Exclude<DarkCell, null>;
}

function trackCells(game: DarkGame): TrackedCell[] {
  const start = Array.from({ length: DARK_SQUARES }, (_, square) => ({ id: square, square }));
  const places = game.history.reduce((pieces, { action }) => {
    if (action.kind === 'flip') return pieces;
    return pieces
      .filter((piece) => piece.square !== action.to)
      .map((piece) => (piece.square === action.from ? { ...piece, square: action.to } : piece));
  }, start);
  return places.flatMap((place) => {
    const cell = game.position.board[place.square];
    return cell ? [{ ...place, cell }] : [];
  });
}

function describeCell(cell: DarkCell, square: number): string | undefined {
  if (!cell) return undefined;
  const name = cell === 'hidden' ? '蓋住的棋子' : `${SIDE_NAMES[cell.side]}${pieceName(cell)}`;
  return `${name} ${formatDarkSquare(square)}`;
}

export interface DarkBoardProps {
  readonly game: DarkGame;
  /** Seats this player may move for. */
  readonly controls: readonly Side[];
  /** Colour played by the bottom seat, or null before the first flip. */
  readonly bottomColor?: Side | null;
  /** Shown across the board once the game is over. */
  readonly announcement: string | null;
  /** Asks for a second tap before a piece is turned up or moved. */
  readonly confirmMoves?: boolean;
  readonly onRequest: (request: DarkRequest) => void;
  /** Optional tactile callback when a player selects a face-up piece. */
  readonly onSelect?: () => void;
}

/** Half a board of 32 squares. Adapts to portrait 4x8 on phones for large, crisp touch targets. */
export function DarkBoard({
  game, controls, bottomColor = null, announcement, confirmMoves = false, onRequest, onSelect,
}: DarkBoardProps) {
  const { position } = game;
  const portrait = usePortraitBoard();
  const width = portrait ? PORTRAIT_WIDTH : LANDSCAPE_WIDTH;
  const height = portrait ? PORTRAIT_HEIGHT : LANDSCAPE_HEIGHT;
  const grid = portrait ? PORTRAIT_GRID : LANDSCAPE_GRID;
  const frameWidth = (portrait ? DARK_RANKS : DARK_FILES) * CELL;
  const frameHeight = (portrait ? DARK_FILES : DARK_RANKS) * CELL;
  const centerOf = (square: number) => centerOfSquare(square, portrait);

  const svgRef = useRef<SVGSVGElement>(null);
  const [selection, setSelection] = useState<{ square: number; position: DarkGame['position'] } | null>(null);
  const [proposal, setProposal] = useState<{ request: DarkRequest; position: DarkGame['position'] } | null>(null);
  const [pressedSquare, setPressedSquare] = useState<number | null>(null);
  // Both belong to the position they were made in.
  const selected = selection?.position === position ? selection.square : null;
  const proposed = proposal?.position === position ? proposal.request : null;

  const requests = useMemo(() => darkRequests(position), [position]);
  const pieces = useMemo(() => trackCells(game), [game]);
  const captured = useMemo(() => capturedPieces(game.history), [game.history]);
  const isActive = !game.result && controls.includes(position.turn);
  const color = colorOf(position, position.turn);
  const targetsFor = (from: number | null) =>
    new Set(from === null ? [] : requests.flatMap((request) => (request.kind === 'move' && request.from === from ? [request.to] : [])));
  const targets = targetsFor(selected);
  const lastEntry = game.history.at(-1);
  const lastAction = lastEntry?.action;
  const lastSquares = !lastAction ? [] : lastAction.kind === 'flip' ? [lastAction.square] : [lastAction.from, lastAction.to];
  const justFlippedSquare = lastAction?.kind === 'flip' ? lastAction.square : null;
  const justCapturedSquare = lastAction?.kind === 'move' && lastEntry?.captured ? lastAction.to : null;
  const ply = game.history.length;

  const cellAt = (square: number): DarkCell => position.board[square] ?? null;
  const canFlip = (square: number) => isActive && cellAt(square) === 'hidden';
  const canSelect = (square: number) => {
    const cell = cellAt(square);
    return isActive && cell !== null && cell !== 'hidden' && cell.side === color;
  };
  const isProposed = (request: DarkRequest) => proposed !== null && formatDarkRequest(proposed) === formatDarkRequest(request);
  const blockedSquares = new Set(
    position.board.flatMap((_, square) => (canSelect(square) || canFlip(square) ? [square] : [])),
  );

  const select = (square: number | null) => {
    setProposal(null);
    setSelection(square === null ? null : { square, position });
    if (square !== null) onSelect?.();
  };
  const submit = (request: DarkRequest) => {
    if (confirmMoves && !isProposed(request)) setProposal({ request, position });
    else onRequest(request);
  };
  const choose = (square: number) => {
    if (selected !== null && targets.has(square)) return submit({ kind: 'move', from: selected, to: square });
    if (!canFlip(square)) return select(canSelect(square) && square !== selected ? square : null);
    setSelection(null);
    submit({ kind: 'flip', square });
  };

  const { dragged, startPress, isClickSuppressed } = usePieceDrag({
    svgRef,
    viewWidth: width,
    viewHeight: height,
    pointToSquare: (point) => pointToDarkSquare(point, portrait),
    resolveDrop: (from, point, exactSquare) =>
      resolveTargetSquare({
        point,
        exactSquare,
        targets: targetsFor(from),
        blockedSquares,
        centerOf,
        cellSize: CELL,
        snapFactor: SNAP_FACTOR,
      }),
    canDrag: canSelect,
    onDragStart: (square) => {
      setPressedSquare(null);
      if (square !== selected) select(square);
    },
    onDrop: (from, to) => {
      setPressedSquare(null);
      if (to !== null && targetsFor(from).has(to)) submit({ kind: 'move', from, to });
    },
  });

  const handleClick = (event: MouseEvent, square: number) => {
    setPressedSquare(null);
    if (isClickSuppressed()) return;
    if (selected !== null) {
      const point = clientToSvgPoint(svgRef.current, event.clientX, event.clientY, width, height);
      const resolved = resolveTargetSquare({
        point,
        exactSquare: square,
        targets,
        blockedSquares,
        centerOf,
        cellSize: CELL,
        snapFactor: SNAP_FACTOR,
      });
      if (resolved !== null) {
        submit({ kind: 'move', from: selected, to: resolved });
        return;
      }
    }
    choose(square);
  };

  const handleKeyDown = (event: KeyboardEvent, square: number) => {
    if (event.key === 'Escape') select(null);
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    choose(square);
  };

  const describe = (square: number): string | undefined => {
    const cell = cellAt(square);
    if (targets.has(square) && selected !== null) {
      const prefix = isProposed({ kind: 'move', from: selected, to: square }) ? '確認' : '';
      return `${prefix}走到 ${formatDarkSquare(square)}${cell && cell !== 'hidden' ? `，吃${pieceName(cell)}` : ''}`;
    }
    return isProposed({ kind: 'flip', square }) ? `確認翻開 ${formatDarkSquare(square)}` : describeCell(cell, square);
  };

  const drawOrder = dragged
    ? pieces.toSorted((a, b) => Number(a.square === dragged.from) - Number(b.square === dragged.from))
    : pieces;
  const bottomCaptor: Side = bottomColor ?? 'red';
  const topCaptor = opponentOf(bottomCaptor);

  return (
    <div className={`board-arena board-arena-dark${portrait ? ' is-portrait' : ''}`}>
      <CapturedTray captor={topCaptor} pieces={captured[topCaptor]} slot="top" />
      <svg
        ref={svgRef}
        className={`board${justCapturedSquare !== null ? ' is-capturing' : ''}`}
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label="棋盤"
      >
        <PieceDefs />
        <WoodSurface
          width={width}
          height={height}
          grid={grid}
          frame={{ x: MARGIN, y: MARGIN, width: frameWidth, height: frameHeight }}
        />

        {lastSquares.map((square) => {
          const { x, y } = centerOf(square);
          return <path key={square} className="last-move" d={cornerBracketsPath(x, y, CELL * 0.88)} />;
        })}

        {[...targets].filter((square) => proposed?.kind !== 'move' || square !== proposed.to).map((square) => {
          const { x, y } = centerOf(square);
          const isDropTarget = dragged?.target === square;
          const zoneOffset = HINT_ZONE_SIZE / 2;
          return cellAt(square) ? (
            <rect
              key={`zone-${square}`}
              className={isDropTarget ? 'hint-capture-zone is-drop-target' : 'hint-capture-zone'}
              x={x - zoneOffset}
              y={y - zoneOffset}
              width={HINT_ZONE_SIZE}
              height={HINT_ZONE_SIZE}
              rx={8}
            />
          ) : (
            <rect
              key={`zone-${square}`}
              className={isDropTarget ? 'hint-zone is-drop-target' : 'hint-zone'}
              x={x - zoneOffset}
              y={y - zoneOffset}
              width={HINT_ZONE_SIZE}
              height={HINT_ZONE_SIZE}
              rx={8}
            />
          );
        })}

        {selected !== null && !dragged && (
          <circle
            className="selection-halo"
            cx={centerOf(selected).x}
            cy={centerOf(selected).y}
            r={PIECE_RADIUS + 4}
            aria-hidden="true"
          />
        )}

        {drawOrder.map(({ id, cell, square }) => {
          const isDragged = dragged?.from === square;
          const isMoving = square === selected && proposed?.kind === 'move';
          const basePoint = isDragged
            ? {
                x: dragged.point.x,
                y: dragged.isTouch ? Math.max(MARGIN + PIECE_RADIUS * 0.5, dragged.point.y - TOUCH_DRAG_LIFT) : dragged.point.y,
              }
            : centerOf(isMoving ? proposed.to : square);
          const isPending = isMoving || isProposed({ kind: 'flip', square });
          const isJustFlipped = square === justFlippedSquare;
          const isPressed = !isDragged && pressedSquare === square && (canFlip(square) || canSelect(square));
          const state = [
            isDragged ? 'is-dragged' : isPending ? 'is-proposed' : square === selected ? 'is-selected' : '',
            isJustFlipped ? 'is-just-flipped' : '',
            isPressed ? 'is-pressed' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <g
              key={id}
              className={`piece piece-${cell === 'hidden' ? 'hidden' : cell.side}${state ? ` ${state}` : ''}`}
              style={{ transform: `translate(${basePoint.x}px, ${basePoint.y}px)` }}
              aria-hidden="true"
            >
              <WoodPiece radius={PIECE_RADIUS} {...(cell !== 'hidden' && { glyph: pieceName(cell) })} />
            </g>
          );
        })}

        {justFlippedSquare !== null && (
          <circle
            key={`flip-ring-${ply}`}
            className="flip-ring"
            cx={centerOf(justFlippedSquare).x}
            cy={centerOf(justFlippedSquare).y}
            r={PIECE_RADIUS + 3}
            aria-hidden="true"
          />
        )}

        {justCapturedSquare !== null && (
          <g key={`capture-burst-${ply}`} className="capture-burst" aria-hidden="true">
            <circle
              className="capture-ring"
              cx={centerOf(justCapturedSquare).x}
              cy={centerOf(justCapturedSquare).y}
              r={PIECE_RADIUS}
            />
            <circle
              className="capture-ring-inner"
              cx={centerOf(justCapturedSquare).x}
              cy={centerOf(justCapturedSquare).y}
              r={PIECE_RADIUS * 0.68}
            />
          </g>
        )}

        {[...targets].filter((square) => proposed?.kind !== 'move' || square !== proposed.to).map((square) => {
          const { x, y } = centerOf(square);
          return cellAt(square) ? (
            <circle key={square} className="hint-capture" cx={x} cy={y} r={PIECE_RADIUS + 3} />
          ) : (
            <circle key={square} className="hint" cx={x} cy={y} r={CELL * 0.15} />
          );
        })}

        {announcement && (
          <text className="river announcement" x={width / 2} y={height / 2} aria-hidden="true">{announcement}</text>
        )}

        {position.board.map((_, square) => {
          const { x, y } = centerOf(square);
          const label = describe(square);
          const isActionable = targets.has(square) || canFlip(square) || canSelect(square);
          return (
            <rect
              key={square}
              className={isActionable ? 'hit is-actionable' : 'hit'}
              x={x - CELL / 2}
              y={y - CELL / 2}
              width={CELL}
              height={CELL}
              rx={6}
              role={isActionable ? 'button' : label && 'img'}
              aria-label={label}
              aria-pressed={canSelect(square) ? square === selected : undefined}
              // Every square stays focusable, so focus survives the move that was just played.
              tabIndex={isActionable ? 0 : -1}
              onClick={(event) => handleClick(event, square)}
              onPointerDown={(event) => {
                if (canFlip(square) || canSelect(square)) setPressedSquare(square);
                startPress(event, square);
              }}
              onPointerUp={() => setPressedSquare(null)}
              onPointerCancel={() => setPressedSquare(null)}
              onPointerLeave={() => setPressedSquare(null)}
              onKeyDown={(event) => handleKeyDown(event, square)}
            />
          );
        })}
      </svg>
      <CapturedTray captor={bottomCaptor} pieces={captured[bottomCaptor]} slot="bottom" />
    </div>
  );
}
