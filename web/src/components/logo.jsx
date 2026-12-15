import { useId } from 'preact/hooks';

export const TAGLINE = 'Har Garage Ka Digital Saathi';

/**
 * The Garage Saathi symbol: a garage with a car in it and a spanner across the corner.
 * The windscreen, lights and the gap around the spanner are real holes, so it sits on any
 * background. Colours come from the theme (see --logo-* in styles.css).
 */
export function LogoMark({ size = 40 }) {
  const id = useId();
  const gap = `${id}-gap`;
  const jaw = `${id}-jaw`;
  const spanner = 'translate(384 446) rotate(36) scale(.5) translate(-256 -256)';
  const car = 'translate(256 316) scale(.7) translate(-256 -311)';
  return (
    <svg class="logomark" viewBox="0 0 512 512" width={size} height={size} aria-hidden="true">
      <defs>
        <mask id={gap}>
          <rect width="512" height="512" fill="#fff" />
          <g fill="#000" transform={car}>
            <path d="M184 296L204 252Q210 240 228 240H284Q302 240 308 252L328 296Z" />
            <path d="M138 324Q170 312 210 322L204 342Q168 338 142 348Z" />
            <path d="M374 324Q342 312 302 322L308 342Q344 338 370 348Z" />
            <rect x="230" y="354" width="52" height="16" rx="8" />
            <rect x="196" y="376" width="120" height="9" rx="4.5" />
          </g>
          <g transform={spanner} fill="#000" stroke="#000" stroke-width="44" stroke-linejoin="round">
            <circle cx="256" cy="150" r="78" />
            <rect x="234" y="170" width="44" height="180" rx="22" />
          </g>
        </mask>
        <mask id={jaw}>
          <rect width="512" height="512" fill="#fff" />
          <rect x="222" y="58" width="68" height="92" rx="12" fill="#000" />
        </mask>
      </defs>
      <path class="lm-roof" d="M52 252L256 76L460 252" />
      <g mask={`url(#${gap})`}>
        <path class="lm-wall" d="M122 258V366M390 258V366" />
        <path class="lm-base" d="M122 362V420Q122 452 154 452H358Q390 452 390 420V362" />
        <g class="lm-car" transform={car}>
          <path d="M160 300L190 244Q202 224 228 224H284Q310 224 322 244L352 300Z" />
          <rect x="120" y="292" width="272" height="106" rx="36" />
          <rect x="100" y="302" width="32" height="22" rx="9" />
          <rect x="380" y="302" width="32" height="22" rx="9" />
        </g>
      </g>
      <g transform={spanner}>
        <g mask={`url(#${jaw})`} class="lm-wrench">
          <circle cx="256" cy="150" r="78" />
          <rect x="234" y="170" width="44" height="180" rx="22" />
        </g>
      </g>
    </svg>
  );
}

/** The symbol with the name beside it, and the tagline under it when asked. */
export function Logo({ size = 40, tagline = false }) {
  return (
    <span class="lockup">
      <LogoMark size={size} />
      <span class="lockup-text">
        <span class="logotype">Garage<span>Saathi</span></span>
        {tagline && <span class="tagline">{TAGLINE}</span>}
      </span>
    </span>
  );
}
