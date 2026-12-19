import type { CSSProperties } from "react";

const PARTICLES = [
  { left: "8%", duration: "22s", delay: "0s", dx: "60px" },
  { left: "24%", duration: "34s", delay: "-8s", dx: "-40px" },
  { left: "41%", duration: "27s", delay: "-15s", dx: "80px" },
  { left: "58%", duration: "40s", delay: "-4s", dx: "-70px" },
  { left: "74%", duration: "20s", delay: "-11s", dx: "30px" },
  { left: "90%", duration: "31s", delay: "-20s", dx: "-50px" },
];

/** Quality-mode decoration: pulsing glow (6s) and six drifting particles (20–40s). */
export function Ambient() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div
        className="lc-glow absolute -left-24 top-1/3 h-[480px] w-[480px] rounded-full"
        style={{
          background: "radial-gradient(circle, color-mix(in srgb, var(--user-accent) 24%, transparent) 0%, transparent 70%)",
        }}
      />
      {PARTICLES.map((p) => (
        <span
          key={p.left}
          className="lc-particle absolute bottom-0 h-1.5 w-1.5 rounded-full bg-accent-text"
          style={
            {
              left: p.left,
              "--lc-duration": p.duration,
              "--lc-delay": p.delay,
              "--lc-dx": p.dx,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
