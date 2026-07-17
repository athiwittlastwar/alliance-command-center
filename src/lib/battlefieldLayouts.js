// Battlefield structure layouts, keyed by the exact `event_type` string
// used on event_sessions (matches what's typed into the New event session
// modal, e.g. "Desert Storm Battlefield").
//
// Desert Storm: 11 uniform positions, one building each, capacity 1 per
// role (main/switch/sub) per position, plus roaming Free slots.
//
// Canyon Storm: positions are grouped into named buildings that can hold
// more than one position number each — the building is just a visual
// grouping, each position number is still its own assignable slot.
//
// Coordinate system (both maps use the same method, not eyeballed):
// - MARGIN is the same distance in from all 4 edges.
// - Everything is placed as a symmetric offset from the center (50, 50).
// - Desert Storm: 3 rows (top/middle/bottom) mirrored top-to-bottom,
//   3 columns (left/center/right) mirrored left-to-right.
// - Canyon Storm: 4 evenly-spaced rows, 3 columns on the middle two rows,
//   mirrored left-to-right throughout.
//
// `icon` points to a static image under src/assets/battlefield/ — save
// a cropped icon for each building there with the exact filename listed
// below. If an icon file is missing, the map component falls back to a
// plain box with a short label so a missing asset never breaks the page.

const MARGIN = 12 // % from each edge — still used by Canyon Storm below

export const BATTLEFIELD_LAYOUTS = {
  'Desert Storm Battlefield': {
    type: 'uniform',
    // Real map screenshot as background — already includes building
    // labels and the blue/red flags, so the map component skips its
    // own name labels, icon boxes, and flag overlays when this is set,
    // and only draws small semi-transparent number badges on top.
    backgroundImage: 'desert-storm-map.png',
    backgroundAspect: '1080 / 763',
    positions: [
      { no: 1, name: 'Info Center', x: 35, y: 21, icon: 'info-center.png' },
      { no: 9, name: 'Arsenal', x: 51, y: 15, icon: 'arsenal.png' },
      { no: 8, name: 'Field Hospital 4', x: 69, y: 20, icon: 'field-hospital.png' },
      { no: 2, name: 'Oil Refinery 1', x: 22, y: 33, icon: 'oil-refinery.png' },
      { no: 7, name: 'Field Hospital 2', x: 81, y: 32, icon: 'field-hospital.png' },
      { no: 11, name: 'Nuclear Silo', x: 51, y: 47, isCenter: true, icon: 'nuclear-silo.png' },
      { no: 3, name: 'Field Hospital 1', x: 22, y: 62, icon: 'field-hospital.png' },
      { no: 6, name: 'Oil Refinery 2', x: 80, y: 61, icon: 'oil-refinery.png' },
      { no: 4, name: 'Field Hospital 3', x: 30, y: 78, icon: 'field-hospital.png' },
      { no: 10, name: 'Mercenary Factory', x: 51, y: 74, icon: 'mercenary-factory.png' },
      { no: 5, name: 'Science Hub', x: 71, y: 78, icon: 'science-hub.png' },
    ],
    flags: {
      blue: { x: 9, y: 48 },
      red: { x: 93, y: 48 },
    },
  },

  'Canyon Storm Battlefield': {
    // 9 building groups — still used for the fallback icon-box display
    // when no background image is set.
    type: 'buildings',
    backgroundImage: 'canyon-storm-map.png',
    backgroundAspect: '1197 / 1314',
    // Individual coordinates per position number, matching where each
    // number actually sits on the real grid image — unlike the abstract
    // diagram, positions sharing a building (e.g. 8 and 9) aren't at the
    // same point, they're two spots inside that cell.
    positionCoords: {
      1: { x: 50, y: 5 },
      2: { x: 50, y: 12 },
      8: { x: 7, y: 37 },
      9: { x: 17, y: 37 },
      5: { x: 40, y: 30 },
      6: { x: 49, y: 30 },
      7: { x: 58, y: 30 },
      18: { x: 83, y: 37 },
      19: { x: 93, y: 37 },
      10: { x: 7, y: 66 },
      11: { x: 17, y: 66 },
      3: { x: 40, y: 59 },
      4: { x: 49, y: 59 },
      20: { x: 60, y: 59 },
      16: { x: 83, y: 66 },
      17: { x: 93, y: 66 },
      12: { x: 26, y: 84 },
      13: { x: 26, y: 92 },
      14: { x: 75, y: 84 },
      15: { x: 75, y: 92 },
    },
    buildings: [
      { name: 'Data center', positions: [1, 2], productionPerSec: 20, iconCount: 2, x: 50, y: MARGIN, icon: 'data-center.png' },
      { name: 'Defense system', positions: [8, 9], productionPerSec: 20, iconCount: 1, x: MARGIN + 6, y: MARGIN + 26, icon: 'defense-system.png' },
      { name: 'Power tower', positions: [5, 6, 7], productionPerSec: 50, iconCount: 1, x: 50, y: MARGIN + 26, icon: 'power-tower.png' },
      { name: 'Serum factory', positions: [18, 19], productionPerSec: 20, iconCount: 1, x: 100 - MARGIN - 6, y: MARGIN + 26, icon: 'serum-factory.png' },
      { name: 'Serum factory', positions: [10, 11], productionPerSec: 20, iconCount: 1, x: MARGIN + 6, y: 100 - MARGIN - 26, icon: 'serum-factory.png' },
      { name: 'Virus lab', positions: [3, 4, 20], productionPerSec: 120, iconCount: 1, x: 50, y: 100 - MARGIN - 26, icon: 'virus-lab.png' },
      { name: 'Defense system', positions: [16, 17], productionPerSec: 20, iconCount: 1, x: 100 - MARGIN - 6, y: 100 - MARGIN - 26, icon: 'defense-system.png' },
      { name: 'Sample warehouse', positions: [12, 13], productionPerSec: 15, iconCount: 2, x: 30, y: 100 - MARGIN, icon: 'sample-warehouse.png' },
      { name: 'Sample warehouse', positions: [14, 15], productionPerSec: 15, iconCount: 2, x: 70, y: 100 - MARGIN, icon: 'sample-warehouse.png' },
    ],
  },
}

// Base path for building icons — files must live under /public/battlefield/
// (not /src/assets/), since Vite only serves src/ paths like this during
// local dev — in a production build that path 404s silently and the map
// falls back to plain circles. Files in /public are served as-is at the
// root URL in both dev and production.
export const BATTLEFIELD_ICON_BASE = '/battlefield/'

// Returns the layout for a session's event type, or null if no layout
// is configured yet for that event type (Battlefield page should show
// a friendly "layout not set up yet" state rather than crashing).
export function getBattlefieldLayout(eventType) {
  return BATTLEFIELD_LAYOUTS[eventType] || null
}

// Flat list of all position numbers for a layout, regardless of type —
// used to initialize empty assignment slots.
export function getAllPositionNumbers(layout) {
  if (!layout) return []
  if (layout.type === 'uniform') return layout.positions.map((p) => p.no)
  if (layout.type === 'buildings') return layout.buildings.flatMap((b) => b.positions)
  return []
}