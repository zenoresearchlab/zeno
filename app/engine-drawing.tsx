import type { ReactNode } from "react";
import type { EngineLayer } from "./engine-mesh";
import styles from "./engine-stack.module.css";

type Point = [number, number];
type Finish = "ceramic" | "socket" | "gold";

const finishes = {
  ceramic: ["#fffef9", "#e7e8db", "#f3f3e9", "#777c6d"],
  socket: ["#e1e4d6", "#737b6a", "#9fa593", "#626958"],
  gold: ["#ffe359", "#d3ab20", "#f1ca34", "#8d792f"],
} as const;

// All three stations use the same oblique projection so the routed contacts
// and engravings sit on the surface of each physical part.
const plane = "matrix(.96 -.24 .49 .55 0 0)";

function project([x, y]: Point): Point {
  return [.96 * x + .49 * y, -.24 * x + .55 * y];
}

function corners(width: number, length: number, bevel: number): Point[] {
  const x = width / 2, y = length / 2;
  return [
    [-x + bevel, -y], [x - bevel, -y], [x, -y + bevel], [x, y - bevel],
    [x - bevel, y], [-x + bevel, y], [-x, y - bevel], [-x, -y + bevel],
  ];
}

function Plate({ width, length, bevel, depth, finish = "ceramic", children }: {
  width: number; length: number; bevel: number; depth: number; finish?: Finish; children?: ReactNode;
}) {
  const points = corners(width, length, bevel).map(project);
  const [top, side, front, outline] = finishes[finish];
  return <g stroke={outline} strokeWidth="1.2" strokeLinejoin="round">
    {points.map(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length];
      if (bx >= ax) return null;
      return <polygon key={i} points={`${ax},${ay} ${bx},${by} ${bx},${by + depth} ${ax},${ay + depth}`} fill={by > ay ? side : front} />;
    })}
    <polygon points={points.join(" ")} fill={top} />
    <g transform={plane} fill="none" strokeLinecap="round">{children}</g>
  </g>;
}

function Tracks({ d, selected }: { d: string; selected: boolean }) {
  return <g fill="none" strokeLinejoin="round" strokeLinecap="round">
    <path d={d} transform="translate(0 4)" stroke="#d5d7c9" strokeWidth="13" />
    <path d={d} stroke="#939986" strokeWidth="13" />
    <path d={d} stroke="#f8f8ec" strokeWidth="11" />
    <path d={d} stroke={selected ? "#ae9218" : "#b8bca9"} strokeWidth="2" />
    <g className={styles.packet} strokeDasharray="5 95">
      <path d={d} pathLength="100" stroke="#827025" strokeWidth="6.5" />
      <path d={d} pathLength="100" stroke="#ffdb35" strokeWidth="4.6" />
    </g>
  </g>;
}

function Terminal({ kind, active }: { kind: "input" | "output"; active: boolean }) {
  const source = kind === "input";
  const disclosed = kind === "output" && active;
  return <g data-kind={kind} data-selected={active}>
    <Plate width={93} length={83} bevel={10} depth={6}>
      <polygon points={corners(83, 73, 8).join(" ")} stroke="#b7bcab" />
    </Plate>
    <g transform="translate(0 -9)">
      <Plate width={81} length={72} bevel={8} depth={7} finish="socket" />
    </g>
    <g transform="translate(0 -17)">
      <Plate width={86} length={75} bevel={8} depth={5} finish={active ? "gold" : "ceramic"} />
    </g>
    <g transform="translate(0 -26)">
      <Plate width={81} length={71} bevel={8} depth={6} finish={disclosed ? "gold" : "ceramic"}>
        <polygon points={corners(71, 61, 7).join(" ")} stroke={disclosed ? "#b19732" : "#acb29f"} />
        {source ? <>
          <rect x="-20" y="-11" width="36" height="25" rx="3" stroke="#575e4e" fill="#e7eadd" strokeWidth="1.8" />
          <path d="m-18-8 12 9m18-9L0 0" stroke="#7e8672" strokeWidth="2" />
          <rect x="0" y="6" width="17" height="13" rx="2" fill={active ? "#ffdd38" : "#d9dccb"} stroke="#62694f" strokeWidth="1.8" />
          <path d="M4 6V3a4.5 4.5 0 0 1 9 0v3m-4.5 5v3" stroke="#61674f" strokeWidth="2.3" />
        </> : disclosed ? (
          <text x="0" y="15" textAnchor="middle" fontFamily="Helvetica, Arial, sans-serif" fontSize="42" fontWeight="700" fill="#32382b" stroke="none">42</text>
        ) : <>
          <rect x="-21" y="-17" width="35" height="29" rx="3" fill="#e7eadd" stroke="#737c66" strokeWidth="1.8" />
          <path d="M-15-9H6m-21 7h11" stroke="#8d9581" strokeWidth="2" />
          <circle cx="9" cy="10" r="10" fill="#edeedd" stroke="#697156" strokeWidth="1.8" />
          <path d="m4.5 10 3 3 6-7" stroke="#505844" strokeWidth="2.6" />
        </>}
        {[-1, 1].map(direction => <g key={direction} stroke="#a9af9d">
          <path d={`M${direction * 23} -25h${direction * 6}m-5 49h5`} />
        </g>)}
      </Plate>
    </g>
  </g>;
}

function ComputeDie({ active }: { active: boolean }) {
  return <g data-kind="policy" data-selected={active}>
    <g transform="translate(322 302)">
      <Plate width={172} length={140} bevel={20} depth={9}>
        <polygon points={corners(157, 126, 18).join(" ")} stroke="#a9b19d" />
        <polygon points={corners(123, 93, 13).join(" ")} stroke="#9ea691" />
        {[-1, 1].map(sign => <g key={sign} transform={`scale(${sign} 1)`} stroke="#8c967c">
          {[0, 1, 2, 3].map(i => <path key={i} d={`M38 ${18 + i * 6}h${10 + i * 4}l7 7h10`} />)}
          <circle cx="70" cy="39" r="2" /><circle cx="70" cy="-39" r="2" />
        </g>)}
      </Plate>
    </g>
    <g transform="translate(322 290)">
      <Plate width={125} length={99} bevel={13} depth={8} finish="socket">
        <polygon points={corners(109, 82, 12).join(" ")} stroke="#8a9480" />
        <rect x="-29" y="-22" width="58" height="44" rx="5" stroke="#a1ab94" />
        {[-1, 1].map(sign => <g key={sign} transform={`scale(${sign} 1)`} stroke="#9da790">
          {[-15, -5, 5, 15].map(y => <path key={y} d={`M29 ${y}h7l5 5h9`} />)}
        </g>)}
      </Plate>
    </g>
    <g stroke="#afb49e" strokeWidth="1" strokeDasharray="2 5">
      <path d="M259 266v-74m112 44v-73m-17 132v-57" />
    </g>
    <g className={styles.suspension}>
      <g transform="translate(322 238)">
        <Plate width={135} length={103} bevel={16} depth={8} finish="socket" />
      </g>
      <g transform="translate(322 222)">
        <Plate width={153} length={119} bevel={17} depth={12} finish="gold">
          <polygon points={corners(136, 102, 14).join(" ")} stroke="#ab8d26" />
          <polygon points={corners(66, 51, 8).join(" ")} stroke="#b29322" />
          {[-1, 1].map(sign => <g key={sign} transform={`scale(${sign} 1)`} stroke="#b59728" strokeWidth=".85">
            {[-19, -9, 1, 11, 21].map(y => <path key={y} d={`M33 ${y}h8l7 7h11`} />)}
            <path d="M8 26v6l6 7h35" /><circle cx="52" cy="39" r="2" />
          </g>)}
          {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M${-51 + i * 9} 48v7`} stroke="#8c7526" strokeWidth="2" />)}
        </Plate>
      </g>
      <g transform="translate(322 163)">
        <Plate width={158} length={127} bevel={19} depth={18}>
          <polygon points={corners(145, 114, 15).join(" ")} stroke="#9ba48e" />
          <polygon points={corners(128, 98, 13).join(" ")} stroke="#c8cdbb" />
          <polygon points={corners(86, 73, 9).join(" ")} stroke="#858e79" fill={active ? "#ffdf49" : "#eceee2"} />
          <polygon points={corners(78, 65, 7).join(" ")} stroke="#a4ac96" />
          <path d="M-24-18h47v7L-8 10h30v8h-46v-7L7-10h-31Z" fill="#323a2d" stroke="#323a2d" strokeWidth="1.2" />
          {Array.from({ length: 6 }, (_, i) => <g key={i} stroke="#97a088">
            <path d={`M-62 ${-18 + i * 7}h11m101 -2h10`} />
            <path d={`M${-22 + i * 8} -44v-4m0 94v4`} />
          </g>)}
          {[[-60, -42], [59, -42], [-61, 42], [61, 42]].map(([x, y]) =>
            <g key={`${x}/${y}`} transform={`translate(${x} ${y})`} stroke="#828b76"><circle r="2.7" /><path d="m-1 1 2-2" /></g>
          )}
        </Plate>
      </g>
    </g>
  </g>;
}

export function EngineDrawing({ activeLayer }: { activeLayer: EngineLayer }) {
  return (
    <div className={styles.stage}>
      <svg className={styles.drawing} viewBox="0 0 640 500" role="img" aria-label="The illustration links the source client, the suspended ZENO Engine, and the recipient who decrypts the registered result.">
        <g strokeLinecap="round" strokeLinejoin="round">
          <g stroke="#d6dacb" fill="none" strokeWidth=".9">
            <path d="m71 355 110-28 24 15 45-12m135-37 28-8 10-18 88-22" />
            <path d="m135 316 27-6 22-21 49-13m167-4 45-13 8-15 65-17" strokeDasharray="3 5" />
          </g>
          <Tracks d="M120 336 180 321 199 333 252 319 266 299 323 285" selected={activeLayer === "input"} />
          <Tracks d="M321 301 402 280 416 256 453 246 472 250 526 236" selected={activeLayer === "output"} />
          <g transform="translate(526 236)"><Terminal kind="output" active={activeLayer === "output"} /></g>
          <ComputeDie active={activeLayer === "policy"} />
          <g transform="translate(120 336)"><Terminal kind="input" active={activeLayer === "input"} /></g>
        </g>
      </svg>
    </div>
  );
}
