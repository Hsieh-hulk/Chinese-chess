import {
  colorOf, DARK_FILES, DARK_RANKS, DARK_SQUARES, darkRequests, formatDarkRequest, formatDarkSquare, pieceName, type DarkCell,
  type DarkGame, type DarkRequest, type Side,
} from '@xiangqi/rules';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { StoneSurface } from '../board/BoardSurface.tsx';
import { CELL } from '../board/geometry.ts';
import { SIDE_NAMES } from '../labels.ts';

const MARGIN = 8;
/** Room on the left and at the bottom for the names of the squares. */
const LABEL_MARGIN = 22;
const WIDTH = DARK_FILES * CELL + LABEL_MARGIN + MARGIN;
const HEIGHT = DARK_RANKS * CELL + MARGIN + LABEL_MARGIN;
const BOTTOM = HEIGHT - LABEL_MARGIN;
const PIECE_RADIUS = CELL * 0.44;
const RING_RADIUS = CELL * 0.345;

const lines = (count: number, start: number) => Array.from({ length: count + 1 }, (_, i) => start + i * CELL);
/** Pieces stand inside the squares of half a board, not on its crossings. */
const GRID = [
  ...lines(DARK_FILES, LABEL_MARGIN).map((x) => `M${x} ${MARGIN}V${BOTTOM}`),
  ...lines(DARK_RANKS, MARGIN).map((y) => `M${LABEL_MARGIN} ${y}H${WIDTH - MARGIN}`),
].join('');

const centerOf = (square: number) => ({
  x: LABEL_MARGIN + ((square % DARK_FILES) + 0.5) * CELL,
  y: MARGIN + (DARK_RANKS - Math.floor(square / DARK_FILES) - 0.5) * CELL,
});

const SQUARE_NAMES = [
  ...Array.from({ length: DARK_FILES }, (_, file) => ({
    text: formatDarkSquare(file).charAt(0), x: centerOf(file).x, y: BOTTOM + LABEL_MARGIN / 2,
  })),
  ...Array.from({ length: DARK_RANKS }, (_, rank) => ({
    text: String(rank), x: LABEL_MARGIN / 2, y: centerOf(rank * DARK_FILES).y,
  })),
];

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
  /** Shown across the board once the game is over. */
  readonly announcement: string | null;
  /** Asks for a second tap before a piece is turned up or moved. */
  readonly confirmMoves?: boolean;
  readonly onRequest: (request: DarkRequest) => void;
}

/** Half a board of 32 squares. A tap turns a piece up; a choice and a target move one. */
export function DarkBoard({ game, controls, announcement, confirmMoves = false, onRequest }: DarkBoardProps) {
  const { position } = game;
  const [selection, setSelection] = useState<{ square: number; position: DarkGame['position'] } | null>(null);
  const [proposal, setProposal] = useState<{ request: DarkRequest; position: DarkGame['position'] } | null>(null);
  // Both belong to the position they were made in.
  const selected = selection?.position === position ? selection.square : null;
  const proposed = proposal?.position === position ? proposal.request : null;

  const requests = useMemo(() => darkRequests(position), [position]);
  const pieces = useMemo(() => trackCells(game), [game]);
  const isActive = !game.result && controls.includes(position.turn);
  const color = colorOf(position, position.turn);
  const targets = new Set(requests.flatMap((request) => (request.kind === 'move' && request.from === selected ? [request.to] : [])));
  const lastAction = game.history.at(-1)?.action;
  const lastSquares = !lastAction ? [] : lastAction.kind === 'flip' ? [lastAction.square] : [lastAction.from, lastAction.to];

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

  return (
    <svg className="board" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label="棋盤">
      <StoneSurface grid={GRID} />
      <g className="square-names" aria-hidden="true">
        {SQUARE_NAMES.map(({ text, x, y }) => <text key={text} x={x} y={y}>{text}</text>)}
      </g>

      {lastSquares.map((square) => {
        const { x, y } = centerOf(square);
        const size = CELL * 0.94;
        return <rect key={square} className="last-move" x={x - size / 2} y={y - size / 2} width={size} height={size} rx={6} />;
      })}

      {pieces.map(({ id, cell, square }) => {
        const isMoving = square === selected && proposed?.kind === 'move';
        const { x, y } = centerOf(isMoving ? proposed.to : square);
        const isPending = isMoving || isProposed({ kind: 'flip', square });
        const state = isPending ? ' is-proposed' : square === selected ? ' is-selected' : '';
        return (
          <g
            key={id}
            className={`piece piece-${cell === 'hidden' ? 'hidden' : cell.side}${state}`}
            style={{ transform: `translate(${x}px, ${y}px)` }}
            aria-hidden="true"
          >
            <circle className="piece-shadow" r={PIECE_RADIUS} cy={3.5} />
            <circle className="piece-body" r={PIECE_RADIUS} />
            <circle className="piece-ring" r={RING_RADIUS} />
            {cell !== 'hidden' && <text className="piece-glyph">{pieceName(cell)}</text>}
          </g>
        );
      })}

      {[...targets].filter((square) => proposed?.kind !== 'move' || square !== proposed.to).map((square) => {
        const { x, y } = centerOf(square);
        return cellAt(square) ? (
          <circle key={square} className="hint-capture" cx={x} cy={y} r={PIECE_RADIUS + 3} />
        ) : (
          <circle key={square} className="hint" cx={x} cy={y} r={CELL * 0.13} />
        );
      })}

      {announcement && (
        <text className="river announcement" x={WIDTH / 2} y={HEIGHT / 2} aria-hidden="true">{announcement}</text>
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
            onClick={() => choose(square)}
            onKeyDown={(event) => handleKeyDown(event, square)}
          />
        );
      })}
    </svg>
  );
}
