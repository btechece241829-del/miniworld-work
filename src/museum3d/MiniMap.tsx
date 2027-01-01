import { useEffect, useState } from 'react';
import { Map as MapIcon } from 'lucide-react';

interface MiniMapProps {
  playerPosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
}

const MAP = { minX: -60, maxX: 60, minZ: -35, maxZ: 112 } as const;
const W = 240;
const H = 150;

function point(x: number, z: number) {
  return {
    x: ((x - MAP.minX) / (MAP.maxX - MAP.minX)) * W,
    y: ((MAP.maxZ - z) / (MAP.maxZ - MAP.minZ)) * H,
  };
}

const places = [
  { label: 'Atrium', x: 0, z: 0, color: '#E6BA8A' },
  { label: 'Wing I', x: -17, z: 0, color: '#B3AA9C' },
  { label: 'Wing II', x: 0, z: -21, color: '#B3AA9C' },
  { label: 'Wing III', x: 17, z: 0, color: '#B3AA9C' },
  { label: 'Gate', x: 0, z: 12, color: '#F4D06F' },
  { label: 'DJ Stage', x: 44, z: 48, color: '#E88B96' },
  { label: 'Dance Floor', x: 44, z: 57, color: '#E88B96' },
  { label: 'Wheel', x: -44, z: 62, color: '#D4A373' },
  { label: 'Ticket Pavilion', x: -7, z: 86, color: '#F4D06F' },
  { label: 'Parking', x: 8, z: 101, color: '#8FB3C9' },
];

export function MiniMap({ playerPosRef }: MiniMapProps) {
  const [player, setPlayer] = useState(() => ({ ...playerPosRef.current }));

  useEffect(() => {
    const timer = window.setInterval(() => setPlayer({ ...playerPosRef.current }), 120);
    return () => window.clearInterval(timer);
  }, [playerPosRef]);

  const current = point(player.x, player.z);

  return (
    <section
      aria-label="Campus minimap"
      className="pointer-events-none fixed bottom-4 left-4 z-20 w-[min(240px,calc(100vw-2rem))] overflow-hidden rounded-md border border-[#F5F1E8]/25 bg-[#12100E]/58 p-2 text-[#F5F1E8] shadow-lg backdrop-blur-sm"
    >
      <div className="mb-1.5 flex items-center gap-1.5 px-1 font-mono text-[9px] uppercase tracking-[0.16em] text-[#E6BA8A]">
        <MapIcon className="h-3 w-3" aria-hidden="true" />
        Campus map
        <span className="ml-auto text-[8px] tracking-[0.08em] text-[#B3AA9C]">LIVE</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Whole campus map">
        <rect width={W} height={H} rx="4" fill="rgba(8, 13, 18, 0.72)" />
        <path d="M0 112H240M0 30H240M120 0V150" stroke="rgba(245,241,232,.08)" strokeWidth="1" />

        {/* Museum footprint and connected wings */}
        <rect {...point(-8, 9)} width="32" height="18" fill="rgba(230,186,138,.16)" stroke="#E6BA8A" strokeWidth="1" />
        <rect {...point(-24, 8)} width="13" height="16" fill="rgba(245,241,232,.08)" stroke="#B3AA9C" strokeWidth="1" />
        <rect {...point(-10, -14)} width="20" height="14" fill="rgba(245,241,232,.08)" stroke="#B3AA9C" strokeWidth="1" />
        <rect {...point(11, 8)} width="13" height="16" fill="rgba(245,241,232,.08)" stroke="#B3AA9C" strokeWidth="1" />

        {/* New outdoor attractions */}
        <rect {...point(35, 62)} width="18" height="22" fill="rgba(232,139,150,.13)" stroke="#E88B96" strokeWidth="1" />
        <circle {...point(-44, 62)} r="8" fill="none" stroke="#D4A373" strokeWidth="1.4" />
        <rect {...point(-16, 108)} width="32" height="24" fill="rgba(143,179,201,.1)" stroke="#8FB3C9" strokeWidth="1" />

        {places.map((place) => {
          const p = point(place.x, place.z);
          return (
            <g key={place.label}>
              <circle cx={p.x} cy={p.y} r="2.4" fill={place.color} />
              <text x={p.x + 4} y={p.y + 2.5} fill="#F5F1E8" fontSize="5.2" fontFamily="DM Sans, sans-serif" opacity=".86">
                {place.label}
              </text>
            </g>
          );
        })}

        <g transform={`translate(${current.x} ${current.y}) rotate(${-player.yaw * 57.2958})`}>
          <circle r="4.2" fill="#00D9FF" opacity=".22" />
          <path d="M0 -4.8L3.2 3.8L0 2.2L-3.2 3.8Z" fill="#00D9FF" stroke="#F5F1E8" strokeWidth=".8" />
        </g>
      </svg>
    </section>
  );
}
