import {
  colorOf, DARK_FILES, DARK_RANKS, DARK_SQUARES, darkRequests, formatDarkRequest, formatDarkSquare, opponentOf, pieceName,
  type DarkCell, type DarkGame, type DarkRequest, type Side,
} from '@xiangqi/rules';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { BoardPiece, pieceTransform } from '../board/BoardPiece.tsx';
import { cornerBracketsPath, PieceDefs, preloadPieceFonts, WoodSurface } from '../board/BoardSurface.tsx';
import { capturedPieces } from '../board/captured.ts';
import { CapturedTray } from '../board/CapturedTray.tsx';
import { CELL, type Point } from '../board/geometry.ts';
import { clientToSvgPoint, resolveActionableSquare, resolveTargetSquare } from '../board/touchTarget.ts';
import { usePieceDrag } from '../board/usePieceDrag.ts';
import { SIDE_NAMES } from '../labels.ts';

const MARGIN = 12;
const WIDTH = DARK_FILES * CELL + MARGIN * 2;
const HEIGHT = DARK_RANKS * CELL + MARGIN * 2;
const BOTTOM = HEIGHT - MARGIN;
const RIGHT = WIDTH - MARGIN;
const PIECE_RADIUS = CELL * 0.44;
const HINT_ZONE_SIZE = CELL * 0.92;
const SNAP_FACTOR = 0.72;
const ACTION_SNAP_FACTOR = 0.68;
const TOUCH_DRAG_LIFT = 18;
const DRAG_MIN_Y = MARGIN + CELL * 0.5;
const BOARD_FRAME = { x: MARGIN, y: MARGIN, width: DARK_FILES * CELL, height: DARK_RANKS * CELL } as const;

const lines = (count: number, start: number) => Array.from({ length: count + 1 }, (_, i) => start + i * CELL);

/** Landscape 8x4 grid with classic center diagonal X. */
const GRID = [
  ...lines(DARK_FILES, MARGIN).map((x) => `M${x} ${MARGIN}V${BOTTOM}`),
  ...lines(DARK_RANKS, MARGIN).map((y) => `M${MARGIN} ${y}H${RIGHT}`),
  `M${MARGIN + 3 * CELL} ${MARGIN + CELL}L${MARGIN + 5 * CELL} ${MARGIN + 3 * CELL}`,
  `M${MARGIN + 5 * CELL} ${MARGIN + CELL}L${MARGIN + 3 * CELL} ${MARGIN + 3 * CELL}`,
].join('');

const centerOf = (square: number): Point => ({
  x: MARGIN + ((square % DARK_FILES) + 0.5) * CELL,
  y: MARGIN + (DARK_RANKS - Math.floor(square / DARK_FILES) - 0.5) * CELL,
});

/** Maps a point in dark-board SVG units to its square index, or null outside the grid. */
export function pointToDarkSquare({ x, y }: Point): number | null {
  if (x < MARGIN || x >= RIGHT || y < MARGIN || y >= BOTTOM) return null;
  const file = Math.floor((x - MARGIN) / CELL);
  const rank = DARK_RANKS - 1 - Math.floor((y - MARGIN) / CELL);
  return rank * DARK_FILES + file;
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
  /** Colour played by the left-side player in the flanking-tray HUD. */
  readonly leftColor?: Side | null;
  /** Briefly highlights a piece the computer is about to move. */
  readonly telegraphedSquare?: number | null;
  /** Highlights suggested squares returned by an AI hint request. */
  readonly hintSquares?: readonly number[];
  /** Shown across the board once the game is over. */
  readonly announcement: string | null;
  /** Optional subtitle shown on the end-of-game result card. */
  readonly resultDetail?: string | null;
  /** Set when the game ended for a reason outside the rules, such as time. */
  readonly isOver?: boolean;
  /** Asks for a second tap before a piece is turned up or moved. */
  readonly confirmMoves?: boolean;
  readonly onRequest: (request: DarkRequest) => void;
  /** Optional tactile callback when a player selects a face-up piece. */
  readonly onSelect?: () => void;
}

/** Half a board of 32 squares laid out horizontally (8x4) for landscape play. */
export function DarkBoard({
  game,
  controls,
  bottomColor = null,
  leftColor = null,
  telegraphedSquare = null,
  hintSquares = [],
  announcement,
  resultDetail = null,
  isOver = game.result !== null,
  confirmMoves = false,
  onRequest,
  onSelect,
}: DarkBoardProps) {
  const { position } = game;

  const svgRef = useRef<SVGSVGElement>(null);
  const dragNodeRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{ square: number; position: DarkGame['position'] } | null>(null);
  const [proposal, setProposal] = useState<{ request: DarkRequest; position: DarkGame['position'] } | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  // Both belong to the position they were made in.
  const selected = selection?.position === position ? selection.square : null;
  const proposed = proposal?.position === position ? proposal.request : null;

  useEffect(() => {
    preloadPieceFonts();
  }, []);

  const requests = useMemo(() => darkRequests(position), [position]);
  const pieces = useMemo(() => trackCells(game), [game]);
  const captured = useMemo(() => capturedPieces(game.history), [game.history]);
  const isActive = !isOver && controls.includes(position.turn);
  const color = colorOf(position, position.turn);
  const blockedSquares = useMemo(
    () =>
      new Set(
        position.board.flatMap((cell, square) =>
          isActive && (cell === 'hidden' || (cell !== null && cell.side === color)) ? [square] : [],
        ),
      ),
    [position, isActive, color],
  );
  const targetsFor = (from: number | null) =>
    new Set(from === null ? [] : requests.flatMap((request) => (request.kind === 'move' && request.from === from ? [request.to] : [])));
  const targets = targetsFor(selected);
  const lastEntry = game.history.at(-1);
  const lastAction = lastEntry?.action;
  const lastSquares = !lastAction ? [] : lastAction.kind === 'flip' ? [lastAction.square] : [lastAction.from, lastAction.to];
  const justFlippedSquare = lastAction?.kind === 'flip' ? lastAction.square : null;
  const lastMovedSquare = lastAction?.kind === 'move' ? lastAction.to : null;
  const justCapturedSquare = lastAction?.kind === 'move' && lastEntry?.captured ? lastAction.to : null;
  const ply = game.history.length;

  const cellAt = (square: number): DarkCell => position.board[square] ?? null;
  const canFlip = (square: number) => isActive && cellAt(square) === 'hidden';
  const canSelect = (square: number) => {
    const cell = cellAt(square);
    return isActive && cell !== null && cell !== 'hidden' && cell.side === color;
  };
  const isProposed = (request: DarkRequest) => proposed !== null && formatDarkRequest(proposed) === formatDarkRequest(request);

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

  const { dragged, startPress, markPointerHandled, clearSuppressedClick, consumeSuppressedClick } = usePieceDrag({
    svgRef,
    viewWidth: WIDTH,
    viewHeight: HEIGHT,
    pointToSquare: pointToDarkSquare,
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
    touchLift: TOUCH_DRAG_LIFT,
    minY: DRAG_MIN_Y,
    dragNodeRef,
    formatDragTransform: (point) => pieceTransform(point, CELL),
    onDragStart: (square) => {
      if (square !== selected) select(square);
    },
    onDrop: (from, to) => {
      if (to !== null && targetsFor(from).has(to)) submit({ kind: 'move', from, to });
    },
    onTapRelease: (_, wasAlreadySelected) => {
      if (wasAlreadySelected) select(null);
    },
  });

  const handlePointerDown = (event: ReactPointerEvent, square: number) => {
    if (!event.isPrimary || event.button !== 0 || !isActive) return;
    clearSuppressedClick();
    const point = clientToSvgPoint(svgRef.current, event.clientX, event.clientY, WIDTH, HEIGHT);
    if (selected !== null) {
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
        markPointerHandled(event.pointerType);
        submit({ kind: 'move', from: selected, to: resolved });
        return;
      }
    }
    const actionSquare = resolveActionableSquare({
      point,
      exactSquare: square,
      actionableSquares: blockedSquares,
      centerOf,
      cellSize: CELL,
      snapFactor: ACTION_SNAP_FACTOR,
    });
    if (actionSquare === null) {
      markPointerHandled(event.pointerType);
      select(null);
      return;
    }
    if (canFlip(actionSquare)) {
      markPointerHandled(event.pointerType);
      setSelection(null);
      submit({ kind: 'flip', square: actionSquare });
      return;
    }
    if (canSelect(actionSquare)) {
      const wasAlreadySelected = actionSquare === selected;
      if (!wasAlreadySelected) select(actionSquare);
      startPress(event, actionSquare, wasAlreadySelected);
    }
  };

  const handleClick = (event: MouseEvent, square: number) => {
    if (consumeSuppressedClick()) return;
    const point = clientToSvgPoint(svgRef.current, event.clientX, event.clientY, WIDTH, HEIGHT);
    if (selected !== null) {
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
    const actionSquare = resolveActionableSquare({
      point,
      exactSquare: square,
      actionableSquares: blockedSquares,
      centerOf,
      cellSize: CELL,
      snapFactor: ACTION_SNAP_FACTOR,
    });
    choose(actionSquare ?? square);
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

  const liftedSquare = selected ?? telegraphedSquare;
  const justFlippedCenter = justFlippedSquare !== null ? centerOf(justFlippedSquare) : null;
  const justCapturedCenter = justCapturedSquare !== null ? centerOf(justCapturedSquare) : null;
  const resultKey = isOver && announcement ? `${game.history.length}|${announcement}` : null;
  const showResultCard = resultKey !== null && dismissedKey !== resultKey;
  const leftCaptor: Side = leftColor ?? bottomColor ?? 'red';
  const rightCaptor = opponentOf(leftCaptor);

  return (
    <div className="board-arena board-arena-dark">
      <CapturedTray captor={leftCaptor} pieces={captured[leftCaptor]} slot="left" />
      <div className="board-stage">
        <svg
          ref={svgRef}
          className="board"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="group"
          aria-label="棋盤"
        >
          <PieceDefs />
          <WoodSurface
            width={WIDTH}
            height={HEIGHT}
            grid={GRID}
            frame={BOARD_FRAME}
          />

        {lastSquares.map((square) => {
          const { x, y } = centerOf(square);
          return <path key={square} className="last-move" d={cornerBracketsPath(x, y, CELL * 0.88)} />;
        })}

        {lastAction?.kind === 'move' && (
          <circle
            className="last-move-origin"
            cx={centerOf(lastAction.from).x}
            cy={centerOf(lastAction.from).y}
            r={CELL * 0.13}
            aria-hidden="true"
          />
        )}

        {hintSquares.map((sq) => {
          const { x, y } = centerOf(sq);
          return (
            <circle
              key={`hint-sq-${sq}`}
              className="hint-suggestion"
              cx={x}
              cy={y}
              r={PIECE_RADIUS + 5}
              aria-hidden="true"
            />
          );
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

        {liftedSquare !== null && !dragged && (
          <circle
            className="selection-halo"
            cx={centerOf(liftedSquare).x}
            cy={centerOf(liftedSquare).y}
            r={PIECE_RADIUS + 4}
            aria-hidden="true"
          />
        )}

        {[...targets].filter((square) => proposed?.kind !== 'move' || square !== proposed.to).map((square) => {
          const { x, y } = centerOf(square);
          return cellAt(square) ? (
            <circle key={square} className="hint-capture" cx={x} cy={y} r={PIECE_RADIUS + 3} />
          ) : (
            <circle key={square} className="hint" cx={x} cy={y} r={CELL * 0.15} />
          );
        })}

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
              onPointerDown={(event) => handlePointerDown(event, square)}
              onKeyDown={(event) => handleKeyDown(event, square)}
            />
          );
        })}
        </svg>
        <div className="pieces-layer" aria-hidden="true">
          {pieces.map(({ id, cell, square }) => {
            const isHidden = cell === 'hidden';
            const isDragged = dragged?.from === square;
            const isMoving = square === selected && proposed?.kind === 'move';
            const basePoint = isDragged
              ? dragged.point
              : centerOf(isMoving ? proposed.to : square);
            const isPending = isMoving || isProposed({ kind: 'flip', square });
            const isJustFlipped = square === justFlippedSquare;
            const isFlipAnimating = isJustFlipped && !isDragged && square !== liftedSquare;
            const isLastMoved = square === lastMovedSquare;
            const state = [
              isDragged ? 'is-dragged' : isPending ? 'is-proposed' : square === liftedSquare ? 'is-selected' : '',
              isJustFlipped ? 'is-just-flipped' : '',
              isFlipAnimating ? 'is-flip-animating' : '',
              isLastMoved ? 'is-last-moved' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <div
                key={id}
                ref={isDragged ? dragNodeRef : undefined}
                className={`piece piece-${isHidden ? 'hidden' : cell.side}${state ? ` ${state}` : ''}`}
                style={{
                  width: `${(CELL / WIDTH) * 100}%`,
                  height: `${(CELL / HEIGHT) * 100}%`,
                  transform: pieceTransform(basePoint, CELL),
                }}
              >
                <BoardPiece
                  {...(!isHidden && { glyph: pieceName(cell) })}
                  showBack={isHidden || isJustFlipped}
                />
              </div>
            );
          })}
        </div>
        {(justFlippedCenter !== null || justCapturedCenter !== null) && (
          <div className="board-fx-layer" aria-hidden="true">
            {justFlippedCenter !== null && (
              <span
                key={`flip-ring-${ply}`}
                className="flip-ring"
                style={{
                  left: `${(justFlippedCenter.x / WIDTH) * 100}%`,
                  top: `${(justFlippedCenter.y / HEIGHT) * 100}%`,
                  width: `${(((PIECE_RADIUS + 3) * 2) / WIDTH) * 100}%`,
                  height: `${(((PIECE_RADIUS + 3) * 2) / HEIGHT) * 100}%`,
                }}
              />
            )}
            {justCapturedCenter !== null && (
              <div
                key={`capture-burst-${ply}`}
                className="capture-burst"
                style={{
                  left: `${(justCapturedCenter.x / WIDTH) * 100}%`,
                  top: `${(justCapturedCenter.y / HEIGHT) * 100}%`,
                  width: `${((PIECE_RADIUS * 2) / WIDTH) * 100}%`,
                  height: `${((PIECE_RADIUS * 2) / HEIGHT) * 100}%`,
                }}
              >
                <span className="capture-ring" />
                <span className="capture-ring-inner" />
              </div>
            )}
          </div>
        )}
        {showResultCard && (
          <div className="match-result-overlay">
            <div className="match-result-card">
              <p className="match-result-title">{announcement}</p>
              {resultDetail && <p className="match-result-detail">{resultDetail}</p>}
              <button
                type="button"
                className="match-result-dismiss"
                onClick={() => setDismissedKey(resultKey)}
              >
                查看棋盤
              </button>
            </div>
          </div>
        )}
      </div>
      <CapturedTray captor={rightCaptor} pieces={captured[rightCaptor]} slot="right" />
    </div>
  );
}
