// Brand configuration. The official Asian Footwears logo is NOT recreated here.
// To use the official logo, drop the supplied file at public/brand/logo.png (or logo.svg);
// every screen that shows the brand will pick it up automatically. Until then the brand
// name is shown as plain text.
export const BRAND = {
  name: 'Asian Footwears',
  game: 'SOLE FIGHTERS',
  logoCandidates: ['/brand/logo.svg', '/brand/logo.png', '/brand/logo.webp'],
};

let logoUrl;
export async function findLogo() {
  if (logoUrl !== undefined) return logoUrl;
  for (const url of BRAND.logoCandidates) {
    const ok = await new Promise((res) => { const img = new Image(); img.onload = () => res(true); img.onerror = () => res(false); img.src = url; });
    if (ok) { logoUrl = url; return url; }
  }
  logoUrl = null;
  return null;
}

// Wordmark HTML: official logo image if supplied, otherwise plain text (no invented logo).
export function brandMark(cls = '') {
  if (logoUrl) return `<img class="brand-logo ${cls}" src="${logoUrl}" alt="${BRAND.name}">`;
  return `<span class="brand-text ${cls}">${BRAND.name.toUpperCase()}</span>`;
}
