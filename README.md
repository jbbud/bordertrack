# BorderTrack

BorderTrack is a mobile-first travel logging web application built with React and TypeScript. It tracks border crossings and location duration over time, stores data locally with IndexedDB, and offers responsive mobile UI for fast access to travel history and logs.

## Features

- Log border crossings and travel events
- Track current location and elapsed time
- Add manual log entries and retroactive timestamps
- Backup and restore data using import/export
- Searchable location selection for U.S. states and countries
- Mobile-friendly layout with responsive controls and modals

## Technology Stack

- React 18
- TypeScript
- Vite
- Tailwind CSS
- Dexie.js (IndexedDB wrapper)

## Getting Started

### Prerequisites

- Node.js 18+ or compatible version
- npm

### Install dependencies

```bash
npm install
```

### Development

```bash
npm run dev
```

Open the local development URL shown in the terminal.

### Build

```bash
npm run build
```

### Type checking

```bash
npm run type-check
```

## Project Structure

- `src/App.tsx` - Main app layout and top-level UI
- `src/components/ui` - Shared UI primitives (buttons, inputs, modal, cards)
- `src/components/modals` - Modal forms for logging, exporting/importing, and border crossing
- `src/components/log` - Journey log display and history view
- `src/components/stats` - Current state card and aggregated location statistics
- `src/context` - Travel context and data state management
- `src/hooks` - Application-specific hooks for travel logic
- `src/utils` - Location data, time formatting, and helper utilities

## Notes

- Data is stored locally in the browser using IndexedDB, so clearing browser data will remove saved travel logs.
- The app is designed for mobile-first use with responsive controls and guardrails for small-screen interactions.

## License

This project does not include a license by default. Add a license file if you plan to publish it publicly.
