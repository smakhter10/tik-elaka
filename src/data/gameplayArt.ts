// Bundle the existing gameplay assets absent from public/artworks.
const urls = import.meta.glob<string>([
  "../../artworks/emblems/*.webp",
  "../../artworks/tokens/*.webp",
  "../../artworks/icons/**/*.webp",
  "../../artworks/locations/location-unrevealed.webp",
], { eager: true, query: "?url", import: "default" });

export function gameplayArt(path: string): string | undefined {
  return urls[`../../artworks/${path}`];
}
