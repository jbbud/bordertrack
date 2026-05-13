# BorderTrack

BorderTrack is a mobile-first React/TypeScript travel logging app. It records border crossings and manual travel adjustments, calculates time spent in each location, stores everything locally in IndexedDB, and includes a mapping workflow for visualizing travel routes over time.

## Features

- Log current border crossings and retroactive manual entries.
- Track current location, elapsed time, and location totals.
- Browse and edit travel history.
- Import and export a JSON backup of travel entries, map prep metadata, and year metadata.
- Select U.S. states and countries from searchable location lists.
- Prepare routes by year with travel method, airport codes, coordinates, and homebase points.
- Visualize travel routes on an interactive Leaflet map with animation.
- Render rough draft routes from state/country centroids when detailed prep is missing.
- Add inferred connector routes between homebases, airports, and prepped route endpoints.

## Mapping Model

The travel log is the source of truth. The map derives route segments from the chronological `TravelEntry` table:

- Each segment represents travel from the previous logged location to the current logged location.
- Missing prep data falls back to rough centroid lines so entries are still visible.
- Map Prep upgrades rough segments with flight, drive, or other travel details.
- Flight routes use airport coordinates and Turf great-circle geometry.
- Drive routes use OSRM when available, with straight-line fallback.
- Same-day drive-through and errand stops avoid inferred centroid connectors unless an explicit anchor exists, such as a homebase or airport.
- Overnight detection requires crossing local midnight and remaining at least four hours after midnight.

## Technology Stack

- React 18
- TypeScript
- Vite
- Tailwind CSS
- Dexie.js / IndexedDB
- Leaflet and React Leaflet
- Turf.js
- Vite PWA plugin

## Getting Started

### Prerequisites

- Node.js 18 or newer
- npm

### Install Dependencies

```bash
npm install
```

### Development

```bash
npm run dev
```

Open the local development URL shown in the terminal.

### Type Check

```bash
npm run type-check
```

### Production Build

```bash
npm run build
```

### Preview Build

```bash
npm run preview
```

## Project Structure

- `src/App.tsx` - Main layout, modals, and tab navigation.
- `src/components/ui` - Shared UI primitives and PWA/offline components.
- `src/components/modals` - Initial setup, border crossing, log history, and import/export dialogs.
- `src/components/log` - Journey log display.
- `src/components/stats` - Current state card and aggregated location statistics.
- `src/components/map` - Map prep, map generation, and Leaflet visualization.
- `src/context` - Travel context and data refresh/mutation helpers.
- `src/db/schema.ts` - Dexie database schema and persistence helpers.
- `src/hooks` - Travel calculation hook.
- `src/types/travel.ts` - Travel, mapping metadata, and route segment types.
- `src/utils/routeSegments.ts` - Derived route segment pipeline.
- `src/utils/centroids.ts` - U.S. state and country centroid fallbacks.
- `src/utils/geocoding.ts` - Airport and Nominatim geocoding helpers.
- `src/utils/timeCalc.ts` - Duration, display, and overnight-stay logic.
- `src/utils/locations.ts` - U.S. state and country lists.

## Data and Backup Notes

- App data is stored locally in the browser with IndexedDB.
- Clearing browser storage will remove local travel data.
- JSON export/import is intended to preserve travel entries and mapping prep work.
- Public Nominatim and OSRM endpoints are used for geocoding/routing where needed, so detailed route generation depends on network availability.
- Rough centroid rendering does not require manual map prep and keeps unprepared data visible.

## License

This project does not include a license by default. Add a license file if you plan to publish it publicly.
