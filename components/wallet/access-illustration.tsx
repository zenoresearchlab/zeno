import { useId, type ReactNode } from "react";
import styles from "./access-illustration.module.css";

const plate = "M114 171 119 165 249 100 263 100 381 159 381 166 247 233 233 233 119 176Z";
const frontEdge = "M114 171 119 176 233 233 247 233 381 166V178L247 245H233L119 188 114 183Z";
const leftEdge = "M114 171 119 176 233 233V245L119 188 114 183Z";
const face = "matrix(.86 .43 -.86 .43 256 100)";
const incoming = "M-7 286h63l51-26h31l26-13";
const outgoing = "m342 191 42-21h31l44-22h48";

function Plate({ top, front, side, edge, children }: {
  top: string; front: string; side: string; edge: string; children: ReactNode;
}) {
  return <g>
    <path d={frontEdge} fill={front} stroke="#171a16" />
    <path d={leftEdge} fill={side} stroke="#24271f" />
    <path d={plate} fill={top} stroke={edge} />
    <path d="m120 177 113 56h14l132-66" stroke={edge} strokeWidth=".7" opacity=".72" />
    {children}
  </g>;
}

export function AccessIllustration({ networkName, chainId }: { networkName?: string; chainId?: number }) {
  const id = useId();
  const material = (name: string) => `url(#${id}-${name})`;
  return (
    <figure className={styles.panel}>
      <div className={styles.drawing} aria-hidden="true">
        <svg className={styles.stack} viewBox="0 0 500 377" fill="none" strokeLinejoin="round" strokeLinecap="round" focusable="false">
          <defs>
            <linearGradient id={id + "-alloy"} x1="0" y1="0" x2="1" y2=".8">
              <stop stopColor="#f5f5e8" /><stop offset=".34" stopColor="#dce0cf" />
              <stop offset=".57" stopColor="#c5c9b7" /><stop offset=".71" stopColor="#e3e6d9" />
              <stop offset="1" stopColor="#b1b6a5" />
            </linearGradient>
            <linearGradient id={id + "-edge"}>
              <stop stopColor="#697161" /><stop offset=".48" stopColor="#909884" /><stop offset=".53" stopColor="#737c69" /><stop offset="1" stopColor="#454b41" />
            </linearGradient>
            <linearGradient id={id + "-gold"} x2=".9" y2="1">
              <stop stopColor="#fff096" /><stop offset=".36" stopColor="#ffe44a" /><stop offset="1" stopColor="#d6b332" />
            </linearGradient>
            <linearGradient id={id + "-graphite"} x2="1" y2=".65">
              <stop stopColor="#83907a" /><stop offset=".45" stopColor="#5d6957" /><stop offset="1" stopColor="#414b3f" />
            </linearGradient>
            <pattern id={id + "-pins"} width="4.5" height="10" patternUnits="userSpaceOnUse">
              <path d="M1 3v4" stroke="#bbc4a7" strokeWidth="1.3" />
            </pattern>
            <radialGradient id={id + "-shadow"}>
              <stop stopColor="#080a07" stopOpacity=".9" /><stop offset="1" stopColor="#080a07" stopOpacity="0" />
            </radialGradient>
          </defs>
          <g stroke="#818d70" opacity=".36" strokeWidth=".8">
            <path d={incoming} /><path d="M-6 294h65l51-26h32l27-14" />
            <path d={outgoing} /><path d="m343 199 43-22h32l44-22h44" />
            <path d="M42 85h28l31 15m322 174 22 11h63" />
            <circle cx="42" cy="85" r="2.8" /><circle cx="423" cy="274" r="2.8" />
          </g>
          <g className={styles.signal} stroke="#e6d25b" strokeWidth="1.3" strokeDasharray="7 194">
            <path d={incoming} pathLength="201" /><path d={outgoing} pathLength="201" />
          </g>
          <g transform="translate(-47 -33) scale(1.2)">
            <ellipse cx="250" cy="314" rx="125" ry="30" fill={material("shadow")} />
            <g stroke="#c7cead" strokeWidth=".7" strokeDasharray="2 5" opacity=".5">
              <path d="M118 122v136m136-202v141m126-86v136m-140-40v107" />
            </g>
            <g transform="translate(0 70)">
              <Plate top={material("graphite")} front="#3d463b" side="#545f4d" edge="#a0aa92">
                <g transform={face} stroke="#929d86" strokeWidth=".9">
                  <rect x="6" y="6" width="134" height="150" rx="4" />
                  <rect x="12" y="12" width="122" height="138" rx="3" strokeDasharray="3 3" />
                  <path d="M16 118h23l11 11h27m15-8h22l9 9m-85 7h36" />
                </g>
                <path d="m261 232 95-47" stroke="#20271f" strokeWidth="4" />
                <path d="m264 230 10-5m4-2 10-5m4-2 10-5m4-2 10-5m4-2 10-5m4-2 10-5" stroke="#8d9783" strokeWidth="1.6" />
              </Plate>
            </g>
            <g className={styles.core}>
              <Plate top={material("gold")} front="#a48723" side="#ceaa2c" edge="#fff296">
                <g transform={face} stroke="#a48a31" strokeWidth="1.1">
                  <rect x="6" y="6" width="134" height="150" rx="4" />
                  <rect x="10" y="10" width="126" height="142" rx="3" strokeWidth=".6" />
                  <path d="M16 32h34l12 12h18m38 64h-19l-12-12H64m-45 32h21l15-15h18" />
                  <circle cx="80" cy="44" r="2" /><circle cx="64" cy="96" r="2" />
                  <rect x="78" y="139" width="37" height="5" rx="1.5" fill="#b69a32" stroke="none" />
                </g>
                <path d="m265 231 8-4m5-2.5 8-4m5-2.5 8-4m5-2.5 8-4m5-2.5 8-4" stroke="#58491b" strokeWidth="3.1" />
              </Plate>
            </g>
            <g className={styles.lid}>
              <Plate top={material("alloy")} front={material("edge")} side="#9aa28e" edge="#eaf0d9">
                <g transform={face}>
                  <rect x="6" y="6" width="134" height="150" rx="5" stroke="#747e6c" strokeWidth="1.2" />
                  <rect x="8.5" y="8.5" width="129" height="145" rx="4" stroke="#f1f4e6" strokeWidth=".85" />
                  <g stroke="#808b75" strokeWidth="1.1">
                    <path d="M15 38h15l12 12v10h13M15 44h13l9 9v12h18M15 50h10l7 7v13h22" />
                    <path d="M91 89h17l10 10h14m-40-4h14l10 10h16m-40-4h11l10 10h19" />
                    <path d="M60 57V39l-9-9V19m15 38V35l-9-9v-7m19 85v16l11 11v12m-17-39v19l11 11v9" />
                    <path d="M100 34h21m-19 5h19m-17 5h17" strokeWidth="2.6" />
                  </g>
                  <g fill="#aab19f" stroke="#75806e">
                    <circle cx="15" cy="15" r="2.5" /><circle cx="131" cy="15" r="2.5" />
                    <circle cx="15" cy="147" r="2.5" /><circle cx="131" cy="147" r="2.5" />
                  </g>
                  <rect x="43" y="51" width="63" height="62" rx="7" fill={material("edge")} stroke="#62705d" />
                  <rect x="46" y="54" width="57" height="56" rx="5" fill="#cbd2be" />
                  <rect x="49" y="57" width="51" height="50" rx="4" fill="#252d24" stroke="#394136" />
                  <path d="M1 3h26v5L8 24h19v5H1v-5L20 8H1V3Z" transform="translate(60 65) scale(1.03)" fill="#ffe147" />
                </g>
                <g transform="matrix(.86 .43 0 1 126 179)">
                  <rect width="73" height="9" rx="1" fill="#40493e" />
                  <rect x="2" width="69" height="9" fill={material("pins")} />
                </g>
                <path d="m324 199 17-8.5" stroke="#424a3e" strokeWidth="2.8" />
              </Plate>
            </g>
          </g>
        </svg>
      </div>
      <figcaption className={styles.caption}>
        {networkName && <span className={styles.network}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <path d="m10 2.5 7 4v7l-7 4-7-4v-7Zm0 8 7-4m-7 4-7-4m7 4v7" strokeLinejoin="round" />
          </svg>
          {networkName}
        </span>}
        {chainId !== undefined && <span className={styles.chain}>Chain ID {chainId}</span>}
      </figcaption>
    </figure>
  );
}
