/**
 * SVG icons from the local whitelist (config ICONS). Built with DOM APIs.
 */
import { DEFAULT_ICON, ICONS } from '../config/defaults.js';

const NS = 'http://www.w3.org/2000/svg';

export function svgIcon(key, { color = 'currentColor', size = 20, title } = {}) {
  const def = ICONS[key] ?? ICONS[DEFAULT_ICON];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', title ? 'false' : 'true');
  svg.classList.add('icon');
  if (title) {
    const t = document.createElementNS(NS, 'title');
    t.textContent = title;
    svg.append(t);
  }
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', def.path);
  path.setAttribute('fill', color);
  svg.append(path);
  return svg;
}
