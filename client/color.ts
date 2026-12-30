// The colour of a project's icon, which tints the project's block in the sidebar. Paseo draws
// either the project's own image or, without one, a letter on a coloured square.

/** Below this spread between its channels a pixel is black, white or grey. */
const MIN_CHROMA = 40;
/** An icon with less colour than this is tinted by its greys. */
const MIN_COLOURFUL = 0.05;
const SIZE = 32;

/** The most common colour in RGBA pixels, a real colour over black, white and grey. */
export function dominantColor(pixels: ArrayLike<number>): string | null {
  const buckets = new Map<number, { count: number; sum: number[]; colourful: boolean }>();
  let opaque = 0;
  let colourful = 0;
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    if (pixels[at + 3] < 128) continue;
    const rgb = [pixels[at], pixels[at + 1], pixels[at + 2]];
    const vivid = Math.max(...rgb) - Math.min(...rgb) >= MIN_CHROMA;
    const key = ((rgb[0] >> 5) << 7) | ((rgb[1] >> 5) << 4) | ((rgb[2] >> 5) << 1) | Number(vivid);
    const bucket = buckets.get(key) ?? { count: 0, sum: [0, 0, 0], colourful: vivid };
    bucket.count++;
    rgb.forEach((value, channel) => (bucket.sum[channel] += value));
    buckets.set(key, bucket);
    opaque++;
    if (vivid) colourful++;
  }
  const onlyVivid = colourful > 0 && colourful >= opaque * MIN_COLOURFUL;
  const [best] = [...buckets.values()]
    .filter((bucket) => !onlyVivid || bucket.colourful)
    .sort((a, b) => b.count - a.count);
  return best ? `rgb(${best.sum.map((value) => Math.round(value / best.count)).join(", ")})` : null;
}

/** An `rgb()` colour as the faint fill of a project's block, on any background. */
export function blockTint(color: string) {
  const channels = (color.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
  if (channels.length < 3) return undefined;
  return `rgba(${channels.map((value) => Math.round(value * 0.8)).join(", ")}, 0.08)`;
}

const TRANSPARENT = /^(transparent|rgba\(.*,\s*0\))$/;

/**
 * Reads icon colours. An image has to load first: `onRead` says when to ask again.
 */
export function iconColors(doc: Document, onRead: () => void) {
  const images = new Map<string, string | null>();

  function read(source: string) {
    images.set(source, null);
    const image = doc.createElement("img");
    image.addEventListener("load", () => {
      const canvas = doc.createElement("canvas");
      canvas.width = canvas.height = SIZE;
      const context = canvas.getContext?.("2d");
      if (!context) return;
      try {
        context.drawImage(image, 0, 0, SIZE, SIZE);
        images.set(source, dominantColor(context.getImageData(0, 0, SIZE, SIZE).data));
      } catch {
        return; // An image from another origin keeps its pixels to itself.
      }
      onRead();
    });
    image.src = source;
  }

  return function colorOf(icon: Element): string | null {
    const source = icon.querySelector("img")?.getAttribute("src");
    if (source) {
      if (!images.has(source)) read(source);
      return images.get(source) ?? null;
    }
    for (const element of [icon, ...icon.querySelectorAll("*")]) {
      const color = doc.defaultView?.getComputedStyle?.(element)?.backgroundColor;
      if (color && !TRANSPARENT.test(color)) return color;
    }
    return null;
  };
}
