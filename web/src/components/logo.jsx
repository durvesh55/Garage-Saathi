import { LOGO, TAGLINE_TEXT } from './logo-paths.js';

export const TAGLINE = TAGLINE_TEXT;

/** The Garage Saathi symbol: a garage with a car in it and a spanner across the front. */
export function LogoMark({ size = 40 }) {
  return (
    <svg
      class="logomark" viewBox={`0 0 ${LOGO.width} ${LOGO.height}`} height={size}
      width={(size * LOGO.width) / LOGO.height} aria-hidden="true"
    >
      <path class="lm-orange" fill-rule="evenodd" d={LOGO.orange} />
      <path class="lm-blue" fill-rule="evenodd" d={LOGO.blue} />
      <path class="lm-car" fill-rule="evenodd" d={LOGO.car} />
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
