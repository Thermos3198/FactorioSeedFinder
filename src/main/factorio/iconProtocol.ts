import fs from 'node:fs';
import path from 'node:path';
import { nativeImage, protocol } from 'electron';

const FALLBACK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="8" fill="#292927" stroke="#d9821b" stroke-width="3"/>
  <circle cx="32" cy="32" r="16" fill="none" stroke="#ffc45d" stroke-width="3"/>
  <circle cx="32" cy="32" r="5" fill="#d9821b"/>
</svg>`;

export function registerFactorioIconProtocol(getDataPath: () => string): void {
  protocol.handle('factorio-icon', (request) => {
    try {
      const url = new URL(request.url);
      // factorio-icon://planet/nauvis or factorio-icon://starmap/vulcanus or factorio-icon://item/crude-oil
      const scope = url.hostname;
      const name = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const dataPath = getDataPath();

      const candidates: string[] = [];
      if (dataPath) {
        if (scope === 'starmap') {
          candidates.push(
            path.join(dataPath, 'space-age', 'graphics', 'icons', `starmap-planet-${name}.png`),
            path.join(dataPath, 'base', 'graphics', 'icons', `starmap-planet-${name}.png`),
            path.join(dataPath, 'space-age', 'graphics', 'icons', `${name}.png`),
            path.join(dataPath, 'base', 'graphics', 'icons', `${name}.png`)
          );
        } else {
          candidates.push(
            path.join(dataPath, 'space-age', 'graphics', 'icons', `${name}.png`),
            path.join(dataPath, 'base', 'graphics', 'icons', `${name}.png`),
            path.join(dataPath, 'core', 'graphics', 'icons', `${name}.png`)
          );
        }
      }

      const hit = candidates.find((p) => fs.existsSync(p));
      if (hit) {
        let img = nativeImage.createFromPath(hit);
        if (!img.isEmpty()) {
          const size = img.getSize();
          // Factorio 2.1 icons are horizontal mipmap strips (e.g. 120x64); crop mipmap-0 square
          if (size.width > size.height && size.height > 0) {
            img = img.crop({ x: 0, y: 0, width: size.height, height: size.height });
          }
          const png = img.toPNG();
          return new Response(new Uint8Array(png), {
            headers: {
              'content-type': 'image/png',
              'cache-control': 'public, max-age=86400'
            }
          });
        }
      }
    } catch {
      // fall through to SVG fallback
    }

    return new Response(FALLBACK_SVG, {
      headers: { 'content-type': 'image/svg+xml' }
    });
  });
}
