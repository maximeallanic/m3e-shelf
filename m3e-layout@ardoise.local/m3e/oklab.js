// Colour mixing in Oklab, like Compose's ColorVectorConverter (animateColorAsState): sRGB → linear →
// Oklab, linear interpolation of the components and of the alpha (not premultiplied), back to clamped sRGB.
// Björn Ottosson's formulas (https://bottosson.github.io/posts/oklab/), the ones Compose uses (ColorSpaces.Oklab).
// No GI import: usable under gjs -m and by every extension that carries the motion base.

const versLineaire = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const versSrgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function oklab({red, green, blue}) {
    const [r, g, b] = [red, green, blue].map(v => versLineaire(v / 255));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ];
}

function srgb([L, A, B]) {
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ].map(v => Math.round(255 * Math.min(1, Math.max(0, versSrgb(Math.max(0, v))))));
}

// Colour at progress p (0: de, 1: vers; clamped to [0, 1]) as plain 0–255 components. No GI import: usable under
// gjs -m (the Cairo drawing of the status-bar battery) as well as in the Shell.
export function melangeComposantes(de, vers, p) {
    const q = Math.min(1, Math.max(0, p));
    const a = oklab(de), b = oklab(vers);
    const [red, green, blue] = srgb(a.map((v, i) => v + (b[i] - v) * q));
    return {red, green, blue, alpha: Math.round(de.alpha + (vers.alpha - de.alpha) * q)};
}
