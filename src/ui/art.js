// Illustrated SVG art: enamel sneaker pins and colourway sneaker drawings (original designs).
const METALS = {
  bronze: ['#f0b27a', '#a0522d', '#5e2c0c'],
  silver: ['#ffffff', '#b8c2cc', '#5f6b76'],
  gold: ['#fff1a8', '#e0a82e', '#7a5200'],
  diamond: ['#e8fdff', '#7fe6ff', '#2b6cff'],
};

const ICONS = {
  sneaker: '<path d="M14 40 L16 26 Q18 22 24 23 L30 25 Q34 30 40 31 L50 34 Q54 36 54 40 Z" fill="currentColor"/><rect x="13" y="40" width="42" height="5" rx="2.5" fill="#fff" opacity=".9"/><path d="M22 28 l3 -2 M26 29 l3 -2 M30 30 l3 -2" stroke="#fff" stroke-width="1.6"/>',
  lace: '<path d="M18 22 C30 30, 34 18, 46 26 S 30 46, 18 42" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><circle cx="18" cy="22" r="3" fill="currentColor"/><circle cx="18" cy="42" r="3" fill="currentColor"/>',
  sole: '<ellipse cx="32" cy="32" rx="12" ry="20" fill="currentColor"/><path d="M24 22 h16 M23 28 h18 M23 34 h18 M24 40 h16" stroke="#fff" stroke-width="2" opacity=".8"/>',
  trophy: '<path d="M22 16 h20 v8 q0 12 -10 14 q-10 -2 -10 -14 Z" fill="currentColor"/><path d="M22 19 h-6 q0 9 8 10 M42 19 h6 q0 9 -8 10" fill="none" stroke="currentColor" stroke-width="3"/><rect x="29" y="38" width="6" height="6" fill="currentColor"/><rect x="23" y="44" width="18" height="5" rx="1" fill="currentColor"/>',
  crown: '<path d="M14 44 L16 22 L25 32 L32 18 L39 32 L48 22 L50 44 Z" fill="currentColor"/><rect x="14" y="44" width="36" height="5" fill="currentColor"/>',
  bolt: '<path d="M35 12 L20 35 H30 L27 52 L44 27 H33 Z" fill="currentColor"/>',
  star: '<path d="M32 12 L38 26 L53 27 L41 37 L45 52 L32 43 L19 52 L23 37 L11 27 L26 26 Z" fill="currentColor"/>',
  flame: '<path d="M32 12 C40 24 46 28 44 40 C42 50 22 52 20 40 C19 32 26 30 26 22 C30 26 30 30 32 32 C34 26 30 18 32 12 Z" fill="currentColor"/>',
  shield: '<path d="M32 12 L48 18 V32 Q48 46 32 52 Q16 46 16 32 V18 Z" fill="currentColor"/>',
  globe: '<circle cx="32" cy="32" r="17" fill="none" stroke="currentColor" stroke-width="4"/><ellipse cx="32" cy="32" rx="7" ry="17" fill="none" stroke="currentColor" stroke-width="3"/><path d="M15 32 h34" stroke="currentColor" stroke-width="3"/>',
  calendar: '<rect x="16" y="18" width="32" height="30" rx="3" fill="currentColor"/><rect x="16" y="18" width="32" height="8" fill="#fff" opacity=".5"/><path d="M24 14 v8 M40 14 v8" stroke="currentColor" stroke-width="4"/>',
  roster: '<circle cx="24" cy="26" r="6" fill="currentColor"/><circle cx="40" cy="26" r="6" fill="currentColor"/><path d="M14 46 q10 -14 20 0 M30 46 q10 -14 20 0" fill="currentColor"/>',
  box: '<path d="M14 26 L32 18 L50 26 L50 44 L32 52 L14 44 Z" fill="currentColor"/><path d="M14 26 L32 34 L50 26 M32 34 V52" stroke="#fff" stroke-width="2" opacity=".7" fill="none"/>',
};

export function pinSVG(pin, unlocked = true, size = 96) {
  const [a, b, c] = METALS[pin.metal] || METALS.gold;
  const id = 'g' + pin.id;
  const grey = unlocked ? '' : 'filter="url(#gr' + pin.id + ')"';
  return `<svg class="pin-svg ${unlocked ? '' : 'locked'}" width="${size}" height="${size}" viewBox="0 0 64 64" aria-label="${pin.name}">
    <defs>
      <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>
      <radialGradient id="${id}e" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#2a2a33"/><stop offset="1" stop-color="#0e0e12"/></radialGradient>
      <filter id="gr${pin.id}"><feColorMatrix type="saturate" values="0"/></filter>
    </defs>
    <g ${grey}>
      <path d="M32 2 L56 12 L62 36 L46 58 L18 58 L2 36 L8 12 Z" fill="url(#${id})"/>
      <path d="M32 7 L52 15 L57 35 L43 53 L21 53 L7 35 L12 15 Z" fill="url(#${id}e)"/>
      <g color="${b}" transform="translate(4 2) scale(.875)">${ICONS[pin.icon] || ICONS.sneaker}</g>
      <path d="M14 14 L30 8" stroke="#fff" stroke-width="2" opacity=".5" stroke-linecap="round"/>
    </g>
  </svg>`;
}

// Side-profile sneaker illustration in a given colourway.
export function sneakerSVG(c, style = 'low', w = 160) {
  const high = style === 'high';
  const chunky = style === 'chunky';
  const runner = style === 'runner';
  const soleY = chunky ? 58 : 62;
  const soleH = chunky ? 16 : runner ? 10 : 11;
  const top = high ? 14 : runner ? 30 : 26;
  return `<svg class="sneaker-svg" width="${w}" height="${w * 0.55}" viewBox="0 0 160 88">
    <ellipse cx="80" cy="82" rx="66" ry="4" fill="#000" opacity=".35"/>
    <path d="M12 ${soleY} Q10 ${soleY + soleH} 22 ${soleY + soleH} L142 ${soleY + soleH} Q154 ${soleY + soleH} 152 ${soleY} Z" fill="${c.sole}"/>
    <rect x="12" y="${soleY + soleH - 4}" width="140" height="4" rx="2" fill="#1a1a1a"/>
    <rect x="14" y="${soleY + 2}" width="136" height="2.5" fill="${c.glow}"/>
    <path d="M16 ${soleY} L20 ${top + 8} Q22 ${top} 34 ${top} L54 ${top + 2} Q62 ${top + 20} 82 ${top + 24} L128 ${soleY - 18} Q150 ${soleY - 14} 152 ${soleY} Z" fill="${c.upper}"/>
    <path d="M118 ${soleY - 16} Q146 ${soleY - 14} 152 ${soleY} L112 ${soleY} Z" fill="${c.accent}"/>
    <path d="M16 ${soleY} L19 ${top + 16} L34 ${top + 18} L36 ${soleY} Z" fill="${c.accent}"/>
    <path d="M50 ${soleY - 4} L92 ${soleY - 26} L100 ${soleY - 26} L60 ${soleY - 4} Z" fill="${c.accent}"/>
    <path d="M66 ${soleY - 4} L104 ${soleY - 22} L112 ${soleY - 22} L76 ${soleY - 4} Z" fill="${c.accent}"/>
    <g stroke="${c.lace}" stroke-width="3" stroke-linecap="round">
      <path d="M60 ${top + 18} l8 -6"/><path d="M70 ${top + 22} l8 -6"/><path d="M80 ${top + 26} l8 -6"/><path d="M90 ${top + 29} l8 -5"/>
    </g>
    ${high ? `<path d="M20 ${top + 8} Q22 ${top - 2} 36 ${top - 2} L52 ${top} L54 ${top + 6} L22 ${top + 12} Z" fill="${c.accent}"/>` : ''}
  </svg>`;
}
