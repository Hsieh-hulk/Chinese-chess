import {
  formatSquare, isPlayable, legalMoves, pieceName, type Game, type Move, type Side,
} from '@xiangqi/rules';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { SIDE_NAMES } from '../labels.ts';
import { BoardPiece, pieceTransform } from './BoardPiece.tsx';
import { BoardSurface, cornerBracketsPath, PieceDefs, preloadPieceFonts } from './BoardSurface.tsx';
import { capturedPieces, materialAdvantage } from './captured.ts';
import { CapturedTray } from './CapturedTray.tsx';
import {
  CELL, columnX, pointToSquare, rowY, squareToPoint, VIEW_HEIGHT, VIEW_WIDTH,
} from './geometry.ts';
import { clientToSvgPoint, resolveActionableSquare, resolveTargetSquare } from './touchTarget.ts';
import { trackPieces } from './trackPieces.ts';
import { usePieceDrag } from './usePieceDrag.ts';

const PIECE_RADIUS = CELL * 0.44;
const HINT_ZONE_RADIUS = CELL * 0.36;
const SNAP_FACTOR = 0.72;
const ACTION_SNAP_FACTOR = 0.68;
const TOUCH_DRAG_LIFT = 18;
const DRAG_MIN_Y = rowY(0);

export interface BoardProps {
  readonly game: Game;
  readonly flipped: boolean;
  /** Sides this player may move. */
  readonly controls: readonly Side[];
  /** Briefly highlights a piece the computer is about to move. */
  readonly telegraphedSquare?: number | null;
  /** Highlights suggested squares returned by an AI hint request. */
  readonly hintSquares?: readonly number[];
  /** Shown across the river, briefly unless the game is over. */
  readonly announcement: string | null;
  /** Optional subtitle shown on the end-of-game result card. */
  readonly resultDetail?: string | null;
  /** Set when the game ended for a reason outside the rules, such as time. */
  readonly isOver?: boolean;
  /** Asks for a second tap on the target before a move is played. */
  readonly confirmMoves?: boolean;
  readonly onMove: (move: Move) => void;
  readonly onSelect?: () => void;
}

const RIVER_Y = (rowY(4) + rowY(5)) / 2;

export function Board({
  game,
  flipped,
  controls,
  telegraphedSquare = null,
  hintSquares = [],
  announcement,
  resultDetail = null,
  isOver = game.result !== null,
  confirmMoves = false,
  onMove,
  onSelect,
}: BoardProps) {
  const { position } = game;
  const svgRef = useRef<SVGSVGElement>(null);
  const dragNodeRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{ square: number; position: Game['position'] } | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  useEffect(() => {
    preloadPieceFonts();
  }, []);

  // A selection belongs to the position it was made in.
  const selected = selection?.position === position ? selection.square : null;
  const [proposal, setProposal] = useState<{ move: Move; position: Game['position'] } | null>(null);
  const proposed = proposal?.position === position && proposal.move.from === selected ? proposal.move.to : null;
  const targetsFor = (from: number | null) =>
    new Set(from === null ? [] : legalMoves(position, from).map((move) => move.to));
  const targets = useMemo(
    () => new Set(selected === null ? [] : legalMoves(position, selected).map((move) => move.to)),
    [position, selected],
  );
  const pieces = useMemo(() => trackPieces(game), [game]);
  const captured = useMemo(() => capturedPieces(game.history), [game.history]);
  const advantage = useMemo(() => materialAdvantage(captured), [captured]);
  const lastEntry = game.history.at(-1);
  const lastMove = lastEntry?.move;
  const justCapturedSquare = lastEntry?.captured && lastMove ? lastMove.to : null;
  const justCapturedCenter = justCapturedSquare !== null ? squareToPoint(justCapturedSquare, flipped) : null;
  const checkedKingSquare = !isOver && lastEntry?.check === true
    ? position.board.findIndex((piece) => piece?.side === position.turn && piece.type === 'king')
    : -1;
  const resultKey = isOver && announcement ? `${game.initialFen}|${game.history.length}|${announcement}` : null;
  const showResultCard = resultKey !== null && dismissedKey !== resultKey;
  const isActive = !isOver && controls.includes(position.turn);

  const canSelect = (square: number) => isActive && isPlayable(game, square);
  const selectableSquares = new Set(
    position.board.flatMap((_, square) => (isActive && isPlayable(game, square) ? [square] : [])),
  );
  const centerOf = (square: number) => squareToPoint(square, flipped);
  const select = (square: number | null) => {
    setProposal(null);
    setSelection(square === null ? null : { square, position });
    if (square !== null) onSelect?.();
  };

  const submit = (move: Move) => {
    if (confirmMoves && proposed !== move.to) setProposal({ move, position });
    else onMove(move);
  };

  const { dragged, startPress, markPointerHandled, clearSuppressedClick, consumeSuppressedClick } = usePieceDrag({
    svgRef,
    viewWidth: VIEW_WIDTH,
    viewHeight: VIEW_HEIGHT,
    pointToSquare: (point) => pointToSquare(point, flipped),
    resolveDrop: (from, point, exactSquare) =>
      resolveTargetSquare({
        point,
        exactSquare,
        targets: targetsFor(from),
        blockedSquares: selectableSquares,
        centerOf,
        cellSize: CELL,
        snapFactor: SNAP_FACTOR,
      }),
    canDrag: canSelect,
    touchLift: TOUCH_DRAG_LIFT,
    minY: DRAG_MIN_Y,
    dragNodeRef,
    formatDragTransform: (point) => pieceTransform(point, CELL),
    // Picking the same piece up again may be the confirmation.
    onDragStart: (square) => {
      if (square !== selected) select(square);
    },
    onDrop: (from, to) => {
      if (to !== null && legalMoves(position, from).some((move) => move.to === to)) submit({ from, to });
    },
    onTapRelease: (_, wasAlreadySelected) => {
      if (wasAlreadySelected) select(null);
    },
  });
  const liftedSquare = selected ?? telegraphedSquare;

  const choose = (square: number) => {
    if (selected !== null && targets.has(square)) submit({ from: selected, to: square });
    else select(canSelect(square) && square !== selected ? square : null);
  };

  const handlePointerDown = (event: ReactPointerEvent, square: number) => {
    if (!event.isPrimary || event.button !== 0 || !isActive) return;
    clearSuppressedClick();
    const point = clientToSvgPoint(svgRef.current, event.clientX, event.clientY, VIEW_WIDTH, VIEW_HEIGHT);
    if (selected !== null) {
      const resolved = resolveTargetSquare({
        point,
        exactSquare: square,
        targets,
        blockedSquares: selectableSquares,
        centerOf,
        cellSize: CELL,
        snapFactor: SNAP_FACTOR,
      });
      if (resolved !== null) {
        markPointerHandled(event.pointerType);
        submit({ from: selected, to: resolved });
        return;
      }
    }
    const actionSquare = resolveActionableSquare({
      point,
      exactSquare: square,
      actionableSquares: selectableSquares,
      centerOf,
      cellSize: CELL,
      snapFactor: ACTION_SNAP_FACTOR,
    });
    if (actionSquare === null) {
      markPointerHandled(event.pointerType);
      select(null);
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
    const point = clientToSvgPoint(svgRef.current, event.clientX, event.clientY, VIEW_WIDTH, VIEW_HEIGHT);
    if (selected !== null) {
      const resolved = resolveTargetSquare({
        point,
        exactSquare: square,
        targets,
        blockedSquares: selectableSquares,
        centerOf,
        cellSize: CELL,
        snapFactor: SNAP_FACTOR,
      });
      if (resolved !== null) {
        submit({ from: selected, to: resolved });
        return;
      }
    }
    const actionSquare = resolveActionableSquare({
      point,
      exactSquare: square,
      actionableSquares: selectableSquares,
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
    const piece = position.board[square];
    if (targets.has(square)) {
      return `${square === proposed ? '確認' : ''}走到 ${formatSquare(square)}${piece ? `，吃${pieceName(piece)}` : ''}`;
    }
    return piece ? `${SIDE_NAMES[piece.side]}${pieceName(piece)} ${formatSquare(square)}` : undefined;
  };

  const topCaptor: Side = flipped ? 'red' : 'black';
  const bottomCaptor: Side = flipped ? 'black' : 'red';

  return (
    <div className="board-arena board-arena-xiangqi">
      <CapturedTray captor={topCaptor} pieces={captured[topCaptor]} advantage={advantage[topCaptor]} slot="top" />
      <div className="board-stage">
        <svg
          ref={svgRef}
          className="board"
          viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
          role="group"
          aria-label="棋盤"
        >
        <PieceDefs />
        <BoardSurface />
        {!isOver && (
          <g className="river" aria-hidden="true">
            <text x={columnX(2)} y={RIVER_Y}>楚河</text>
            <text x={columnX(6)} y={RIVER_Y} transform={`rotate(180 ${columnX(6)} ${RIVER_Y})`}>漢界</text>
          </g>
        )}

        {lastMove && (
          <g aria-hidden="true">
            {[lastMove.from, lastMove.to].map((square) => {
              const { x, y } = squareToPoint(square, flipped);
              return <path key={square} className="last-move" d={cornerBracketsPath(x, y, CELL * 0.88)} />;
            })}
            <circle
              className="last-move-origin"
              cx={squareToPoint(lastMove.from, flipped).x}
              cy={squareToPoint(lastMove.from, flipped).y}
              r={CELL * 0.13}
            />
          </g>
        )}

        {hintSquares.map((sq) => {
          const { x, y } = squareToPoint(sq, flipped);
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

        {checkedKingSquare >= 0 && (
          <circle
            className="check-king-halo"
            cx={squareToPoint(checkedKingSquare, flipped).x}
            cy={squareToPoint(checkedKingSquare, flipped).y}
            r={PIECE_RADIUS + 6}
            aria-hidden="true"
          />
        )}

        {[...targets].filter((square) => square !== proposed).map((square) => {
          const { x, y } = squareToPoint(square, flipped);
          const isDropTarget = dragged?.target === square;
          return position.board[square] ? (
            <circle
              key={`zone-${square}`}
              className={isDropTarget ? 'hint-capture-zone is-drop-target' : 'hint-capture-zone'}
              cx={x}
              cy={y}
              r={PIECE_RADIUS + 4}
            />
          ) : (
            <circle
              key={`zone-${square}`}
              className={isDropTarget ? 'hint-zone is-drop-target' : 'hint-zone'}
              cx={x}
              cy={y}
              r={HINT_ZONE_RADIUS}
            />
          );
        })}

        {liftedSquare !== null && !dragged && (
          <circle
            className="selection-halo"
            cx={squareToPoint(liftedSquare, flipped).x}
            cy={squareToPoint(liftedSquare, flipped).y}
            r={PIECE_RADIUS + 4}
            aria-hidden="true"
          />
        )}

        {[...targets].filter((square) => square !== proposed).map((square) => {
          const { x, y } = squareToPoint(square, flipped);
          return position.board[square] ? (
            <circle key={square} className="hint-capture" cx={x} cy={y} r={PIECE_RADIUS + 3} />
          ) : (
            <circle key={square} className="hint" cx={x} cy={y} r={CELL * 0.14} />
          );
        })}

        {position.board.map((_, square) => {
          const { x, y } = squareToPoint(square, flipped);
          const label = describe(square);
          const isActionable = targets.has(square) || canSelect(square);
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
          {pieces.map(({ id, piece, square }) => {
            const isDragged = dragged?.from === square;
            const isProposed = square === selected && proposed !== null;
            const point = isDragged
              ? dragged.point
              : squareToPoint(isProposed ? proposed : square, flipped);
            const isLastMoved = lastMove?.to === square;
            const state = [
              isDragged ? 'is-dragged' : isProposed ? 'is-proposed' : square === liftedSquare ? 'is-selected' : '',
              isLastMoved ? 'is-last-moved' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <div
                key={id}
                ref={isDragged ? dragNodeRef : undefined}
                className={`piece piece-${piece.side}${state ? ` ${state}` : ''}`}
                style={{
                  width: `${(CELL / VIEW_WIDTH) * 100}%`,
                  height: `${(CELL / VIEW_HEIGHT) * 100}%`,
                  transform: pieceTransform(point, CELL),
                }}
              >
                <BoardPiece glyph={pieceName(piece)} />
              </div>
            );
          })}
        </div>
        {(justCapturedCenter !== null || (!isOver && announcement)) && (
          <div className="board-fx-layer" aria-hidden="true">
            {justCapturedCenter !== null && (
              <div
                key={`capture-burst-${game.history.length}`}
                className="capture-burst"
                style={{
                  left: `${(justCapturedCenter.x / VIEW_WIDTH) * 100}%`,
                  top: `${(justCapturedCenter.y / VIEW_HEIGHT) * 100}%`,
                  width: `${((PIECE_RADIUS * 2) / VIEW_WIDTH) * 100}%`,
                  height: `${((PIECE_RADIUS * 2) / VIEW_HEIGHT) * 100}%`,
                }}
              >
                <span className="capture-ring" />
                <span className="capture-ring-inner" />
              </div>
            )}
            {!isOver && announcement && (
              <div
                key={game.history.length}
                className="board-announcement announcement is-brief"
              >
                {announcement}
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
      <CapturedTray captor={bottomCaptor} pieces={captured[bottomCaptor]} advantage={advantage[bottomCaptor]} slot="bottom" />
    </div>
  );
}
