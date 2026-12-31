import { useMemo } from 'react';

interface TicketQRCodeProps {
  value: string;
  size?: number;
}

/**
 * Deterministic crisp SVG QR-code-style visual identifier generated directly from ticket ID.
 * Zero external image/API dependencies.
 */
export function TicketQRCode({ value, size = 128 }: TicketQRCodeProps) {
  const grid = useMemo(() => {
    const N = 21;
    const cells: boolean[][] = Array.from({ length: N }, () => Array(N).fill(false));

    const drawFinder = (ox: number, oy: number) => {
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const border = x === 0 || x === 6 || y === 0 || y === 6;
          const center = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          cells[oy + y][ox + x] = border || center;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(N - 7, 0);
    drawFinder(0, N - 7);

    // Timing patterns
    for (let i = 8; i < N - 8; i++) {
      cells[6][i] = i % 2 === 0;
      cells[i][6] = i % 2 === 0;
    }

    // Seed hash from ticket ID string
    let seed = 2166136261 >>> 0;
    for (let i = 0; i < value.length; i++) {
      seed ^= value.charCodeAt(i);
      seed = Math.imul(seed, 16777619) >>> 0;
    }

    const nextBit = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return ((seed >>> 0) % 100) < 48;
    };

    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const inTL = x < 8 && y < 8;
        const inTR = x >= N - 8 && y < 8;
        const inBL = x < 8 && y >= N - 8;
        const onTiming = x === 6 || y === 6;
        if (inTL || inTR || inBL || onTiming) continue;
        cells[y][x] = nextBit();
      }
    }

    return cells;
  }, [value]);

  const N = grid.length;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${N + 2} ${N + 2}`}
      role="img"
      aria-label={`Ticket QR code for ${value}`}
      className="block shrink-0 bg-[#FAF7F2]"
    >
      <rect x="0" y="0" width={N + 2} height={N + 2} fill="#FAF7F2" />
      {grid.map((row, y) =>
        row.map((filled, x) =>
          filled ? (
            <rect key={`${x}-${y}`} x={x + 1} y={y + 1} width="1" height="1" fill="#171512" />
          ) : null
        )
      )}
    </svg>
  );
}
