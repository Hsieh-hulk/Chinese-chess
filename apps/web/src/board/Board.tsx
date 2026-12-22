import {
  formatSquare, isPlayable, legalMoves, pieceName, type Game, type Move, type Side,
} from '@xiangqi/rules';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { SIDE_NAMES } from '../labels.ts';
import { BoardSurface } from './BoardSurface.tsx';
import {
  CELL, columnX, rowY, squareToPoint, VIEW_HEIGHT, VIEW_WIDTH,
} from './geometry.ts';
import { trackPieces } from './trackPieces.ts';
import { usePieceDrag } from './usePieceDrag.ts';

const PIECE_RADIUS = CELL * 0.44;
const RING_RADIUS = CELL * 0.345;
export interface BoardProps {
  readonly game: Game;
  readonly flipped: boolean;
  /** Sides this player may move. */
  readonly controls: readonly Side[];
  /** Shown across the river, briefly unless the game is over. */
  readonly announcement: string | null;
  /** Set when the game ended for a reason outside the rules, such as time. */
  readonly isOver?: boolean;
  /** Asks for a second tap on the target before a move is played. */
  readonly confirmMoves?: boolean;
  readonly onMove: (move: Move) => void;
}

const RIVER_Y = (rowY(4) + rowY(5)) / 2;

export function Board({
  game, flipped, controls, announcement, isOver = game.result !== null, confirmMoves = false, onMove,
}: BoardProps) {
  const { position } = game;
  const svgRef = useRef<SVGSVGElement>(null);
  const [selection, setSelection] = useState<{ square: number; position: Game['position'] } | null>(null);

  // A selection belongs to the position it was made in.
  const selected = selection?.position === position ? selection.square : null;
  const [proposal, setProposal] = useState<{ move: Move; position: Game['position'] } | null>(null);
  const proposed = proposal?.position === position && proposal.move.from === selected ? proposal.move.to : null;
  const targets = useMemo(
    () => new Set(selected === null ? [] : legalMoves(position, selected).map((move) => move.to)),
    [position, selected],
  );
  const pieces = useMemo(() => trackPieces(game), [game]);
  const lastMove = game.history.at(-1)?.move;

  const canSelect = (square: number) => controls.includes(position.turn) && isPlayable(game, square);
  const select = (square: number | null) => {
    setProposal(null);
    setSelection(square === null ? null : { square, position });
  };

  const submit = (move: Move) => {
    if (confirmMoves && proposed !== move.to) setProposal({ move, position });
    else onMove(move);
  };

  const { dragged, startPress, isClickSuppressed } = usePieceDrag({
    svgRef,
    flipped,
    canDrag: canSelect,
    // Picking the same piece up again may be the confirmation.
    onDragStart: (square) => {
      if (square !== selected) select(square);
    },
    onDrop: (from, to) => {
      if (to !== null && legalMoves(position, from).some((move) => move.to === to)) submit({ from, to });
    },
  });
  // The held piece is drawn last, above the others.
  const drawOrder = dragged
    ? pieces.toSorted((a, b) => Number(a.square === dragged.from) - Number(b.square === dragged.from))
    : pieces;

  const choose = (square: number) => {
    if (selected !== null && targets.has(square)) submit({ from: selected, to: square });
    else select(canSelect(square) && square !== selected ? square : null);
  };

  const handleClick = (square: number) => {
    if (!isClickSuppressed()) choose(square);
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

  return (
    <svg
      ref={svgRef}
      className="board"
      viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
      role="group"
      aria-label="棋盤"
    >
      <BoardSurface />
      {!isOver && (
        <g className="river" aria-hidden="true">
          <text x={columnX(2)} y={RIVER_Y}>楚河</text>
          <text x={columnX(6)} y={RIVER_Y}>漢界</text>
        </g>
      )}

      {lastMove &&
        [lastMove.from, lastMove.to].map((square) => {
          const { x, y } = squareToPoint(square, flipped);
          const size = CELL * 0.94;
          return (
            <rect
              key={square}
              className="last-move"
              x={x - size / 2}
              y={y - size / 2}
              width={size}
              height={size}
              rx={6}
            />
          );
        })}

      {drawOrder.map(({ id, piece, square }) => {
        const isDragged = dragged?.from === square;
        const isProposed = square === selected && proposed !== null;
        const { x, y } = isDragged ? dragged.point : squareToPoint(isProposed ? proposed : square, flipped);
        const state = isDragged ? ' is-dragged' : isProposed ? ' is-proposed' : square === selected ? ' is-selected' : '';
        return (
          <g
            key={id}
            className={`piece piece-${piece.side}${state}`}
            style={{ transform: `translate(${x}px, ${y}px)` }}
            aria-hidden="true"
          >
            <circle className="piece-shadow" r={PIECE_RADIUS} cy={3.5} />
            <circle className="piece-body" r={PIECE_RADIUS} />
            <circle className="piece-ring" r={RING_RADIUS} />
            <text className="piece-glyph">{pieceName(piece)}</text>
          </g>
        );
      })}

      {[...targets].filter((square) => square !== proposed).map((square) => {
        const { x, y } = squareToPoint(square, flipped);
        return position.board[square] ? (
          <circle key={square} className="hint-capture" cx={x} cy={y} r={PIECE_RADIUS + 3} />
        ) : (
          <circle key={square} className="hint" cx={x} cy={y} r={CELL * 0.13} />
        );
      })}

      {announcement && (
        <text
          key={game.history.length}
          className={isOver ? 'river announcement' : 'river announcement is-brief'}
          x={VIEW_WIDTH / 2}
          y={RIVER_Y}
          aria-hidden="true"
        >
          {announcement}
        </text>
      )}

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
            onClick={() => handleClick(square)}
            onPointerDown={(event) => startPress(event, square)}
            onKeyDown={(event) => handleKeyDown(event, square)}
          />
        );
      })}
    </svg>
  );
}
