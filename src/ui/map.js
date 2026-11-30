/**
 * Leaflet map view (SPECIFICATION §5). Markers are keyed by stable ids and
 * updated in place. Map/tile failures never block capturing.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MAP_PROVIDER } from '../config/defaults.js';
import { typeDisplay } from '../domain/types.js';
import { NO_TYPE } from '../infrastructure/geojson.js';
import { h } from './dom.js';
import { svgIcon } from './icons.js';

export function createMapView(container, { provider = MAP_PROVIDER, onLightClick, onPendingClick, onFollowChange, onTileStatus }) {
  let map;
  try {
    map = L.map(container, {
      zoomControl: true,
      attributionControl: true,
      center: provider.fallbackCenter,
      zoom: provider.fallbackZoom,
      maxZoom: provider.maxZoom,
      tap: false,
    });
  } catch (err) {
    onTileStatus?.({ ok: false, message: `Karte konnte nicht geladen werden: ${err.message}` });
    return createNullMapView();
  }
  map.attributionControl.setPrefix(false);

  // ---- tiles & error detection ----
  let tileErrors = 0;
  let tileLoads = 0;
  let tileState = null;
  const tiles = L.tileLayer(provider.url, { maxZoom: provider.maxZoom, attribution: provider.attribution, crossOrigin: false });
  const reportTiles = () => {
    const ok = !(tileErrors > 0 && tileLoads === 0) && !(tileErrors >= 4 && tileErrors > tileLoads * 2);
    if (ok !== tileState) {
      tileState = ok;
      onTileStatus?.({ ok, message: ok ? '' : 'Kartenkacheln nicht verfügbar (offline?). Erfassung funktioniert weiter.' });
    }
  };
  tiles.on('tileerror', () => {
    tileErrors += 1;
    reportTiles();
  });
  tiles.on('tileload', () => {
    tileLoads += 1;
    reportTiles();
  });
  tiles.on('loading', () => {
    tileErrors = 0;
    tileLoads = 0;
  });
  tiles.addTo(map);

  // ---- follow mode ----
  let follow = true;
  let hasCentered = false;
  const setFollow = (v) => {
    if (follow === v) return;
    follow = v;
    onFollowChange?.(v);
  };
  map.on('dragstart', () => setFollow(false));

  // ---- own position ----
  const arrowEl = h('div', { class: 'pos-marker' }, h('div', { class: 'pos-dot' }), h('div', { class: 'pos-arrow' }));
  const posMarker = L.marker(provider.fallbackCenter, {
    icon: L.divIcon({ html: arrowEl, className: 'pos-icon', iconSize: [36, 36], iconAnchor: [18, 18] }),
    interactive: false,
    keyboard: false,
    zIndexOffset: 1000,
  });
  const accCircle = L.circle(provider.fallbackCenter, { radius: 1, color: '#2563EB', weight: 1, fillOpacity: 0.12, interactive: false });
  let posVisible = false;

  function setPosition(fix, heading, stale) {
    if (!fix) {
      if (posVisible) {
        posMarker.remove();
        accCircle.remove();
        posVisible = false;
      }
      return;
    }
    const ll = [fix.latitude, fix.longitude];
    posMarker.setLatLng(ll);
    accCircle.setLatLng(ll).setRadius(Math.max(fix.accuracy, 1));
    if (!posVisible) {
      posMarker.addTo(map);
      accCircle.addTo(map);
      posVisible = true;
    }
    arrowEl.classList.toggle('has-heading', Boolean(heading));
    arrowEl.classList.toggle('held', heading?.source === 'held');
    arrowEl.classList.toggle('stale', Boolean(stale));
    if (heading) arrowEl.querySelector('.pos-arrow').style.transform = `rotate(${heading.heading}deg)`;
    if (follow) {
      if (!hasCentered) {
        map.setView(ll, provider.initialZoom, { animate: false });
        hasCentered = true;
      } else {
        map.panTo(ll, { animate: true, duration: 0.25 }); // keeps the user's zoom
      }
    }
  }

  function recenter(fix) {
    setFollow(true);
    if (fix) map.setView([fix.latitude, fix.longitude], hasCentered ? map.getZoom() : provider.initialZoom);
    hasCentered = hasCentered || Boolean(fix);
  }

  // ---- lights ----
  const lightMarkers = new Map(); // id -> {marker, sig}
  const pendingMarkers = new Map();
  let editing = null;

  function lightIcon(display, highlighted, flagged) {
    const el = h(
      'div',
      { class: `lamp-marker${highlighted ? ' highlight' : ''}${flagged ? ' flagged' : ''}`, style: { '--c': display.color } },
      svgIcon(display.icon, { color: '#fff', size: 16 }),
    );
    const size = highlighted ? 34 : 26;
    return L.divIcon({ html: el, className: 'lamp-icon', iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  }

  /**
   * @param {import('../domain/types.js').StreetLight[]} lights
   * @param {{settings:object, highlightId:string|null, filter:Set<string>|null, flagged:Set<string>}} o
   */
  function setLights(lights, { settings, highlightId, filter, flagged }) {
    const seen = new Set();
    for (const light of lights) {
      if (filter && !filter.has(light.typeId ?? NO_TYPE)) continue; // display filter only
      seen.add(light.id);
      const d = typeDisplay(settings, light.typeId);
      const hl = light.id === highlightId;
      const fl = flagged?.has(light.id) ?? false;
      const sig = `${d.color}|${d.icon}|${hl}|${fl}`;
      const ll = [light.position.latitude, light.position.longitude];
      const entry = lightMarkers.get(light.id);
      if (!entry) {
        const marker = L.marker(ll, { icon: lightIcon(d, hl, fl), title: d.name, keyboard: true, zIndexOffset: hl ? 500 : 0 });
        marker.on('click', () => !editing && onLightClick?.(light.id));
        marker.addTo(map);
        lightMarkers.set(light.id, { marker, sig });
      } else {
        if (editing?.id !== light.id) entry.marker.setLatLng(ll);
        if (entry.sig !== sig) {
          entry.marker.setIcon(lightIcon(d, hl, fl));
          entry.marker.setZIndexOffset(hl ? 500 : 0);
          entry.marker.options.title = d.name;
          entry.sig = sig;
        }
      }
    }
    for (const [id, entry] of lightMarkers) {
      if (!seen.has(id) && editing?.id !== id) {
        entry.marker.remove();
        lightMarkers.delete(id);
      }
    }
  }

  function setPending(pending) {
    const seen = new Set();
    for (const m of pending) {
      seen.add(m.id);
      if (pendingMarkers.has(m.id)) continue;
      const el = h('div', { class: 'pending-marker' }, '?');
      const marker = L.marker([m.position.latitude, m.position.longitude], {
        icon: L.divIcon({ html: el, className: 'lamp-icon', iconSize: [28, 28], iconAnchor: [14, 14] }),
        title: 'Offene Erfassung',
        zIndexOffset: 600,
      });
      marker.on('click', () => !editing && onPendingClick?.(m.id));
      marker.addTo(map);
      pendingMarkers.set(m.id, marker);
    }
    for (const [id, marker] of pendingMarkers) {
      if (!seen.has(id)) {
        marker.remove();
        pendingMarkers.delete(id);
      }
    }
  }

  // ---- track (RAM only) ----
  const track = L.polyline([], { color: '#2563EB', weight: 3, opacity: 0.5, interactive: false });
  function setTrack(points) {
    if (!points.length) {
      track.remove();
      return;
    }
    track.setLatLngs(points);
    if (!map.hasLayer(track)) track.addTo(map);
  }

  // ---- edit mode: drag a light marker ----
  function startEdit(id) {
    const entry = lightMarkers.get(id);
    if (!entry) return false;
    editing = { id, original: entry.marker.getLatLng() };
    entry.marker.dragging?.enable();
    entry.marker.getElement()?.classList.add('editing');
    setFollow(false);
    map.setView(entry.marker.getLatLng(), Math.max(map.getZoom(), 18));
    return true;
  }

  function endEdit(save) {
    if (!editing) return null;
    const entry = lightMarkers.get(editing.id);
    const ll = entry?.marker.getLatLng();
    entry?.marker.dragging?.disable();
    entry?.marker.getElement()?.classList.remove('editing');
    if (!save && entry) entry.marker.setLatLng(editing.original);
    editing = null;
    return save && ll ? { latitude: ll.lat, longitude: wrapLng(ll.lng) } : null;
  }

  function focus(positions) {
    if (!positions.length) return;
    setFollow(false);
    if (positions.length === 1) map.setView([positions[0].latitude, positions[0].longitude], Math.max(map.getZoom(), 19));
    else map.fitBounds(L.latLngBounds(positions.map((p) => [p.latitude, p.longitude])).pad(1.5), { maxZoom: 20 });
  }

  return {
    available: true,
    setPosition,
    setLights,
    setPending,
    setTrack,
    recenter,
    startEdit,
    endEdit,
    focus,
    get follow() {
      return follow;
    },
    invalidate: () => map.invalidateSize(),
  };
}

const wrapLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;

/** Fallback when Leaflet cannot initialize – capturing keeps working. */
function createNullMapView() {
  const noop = () => {};
  return {
    available: false,
    setPosition: noop,
    setLights: noop,
    setPending: noop,
    setTrack: noop,
    recenter: noop,
    startEdit: () => false,
    endEdit: () => null,
    focus: noop,
    follow: false,
    invalidate: noop,
  };
}
