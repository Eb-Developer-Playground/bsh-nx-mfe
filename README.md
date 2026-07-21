# BSH Nx MFE — Angular Shell + React Micro-Frontend

Nx monorepo with an **Angular 22** shell hosting a **React 19** remote micro-frontend via [Native Federation](https://github.com/angular-architects/native-federation).

```
┌─────────────────────────────────────┐
│  Angular Shell                      │
│  localhost:4200                     │
│  ┌───────────────────────────────┐  │
│  │ /react-app                    │  │
│  │ ┌─────────────────────────┐   │  │
│  │ │  React Remote           │   │  │
│  │ │  (loaded via federation)│   │  │
│  │ └─────────────────────────┘   │  │
│  └───────────────────────────────┘  │
└─────────────────────────────────────┘
```

## Prerequisites

- **Node.js** >= 20
- **npm** >= 10
- **Git**

## Quick Start

### 1. Start the React remote

The remote lives in a separate project at `/Users/owen_adirah/WebstormProjects/react-mf1`.

```bash
# Terminal 1: Build the remote (first time or after changes)
cd /Users/owen_adirah/WebstormProjects/react-mf1
npm install
npm run build:dev

# Start the CORS asset server
node serve-cors.mjs
```

The remote is now available at **http://localhost:4201**.

> The CORS server serves the built `dist/` directory with `Access-Control-Allow-Origin: *` headers. It also falls back to `public/` for assets like `icons.svg`.

### 2. Start the Angular shell

```bash
# Terminal 2
cd /Users/owen_adirah/WebstormProjects/bsh-nx-mfe
npm install
npx nx run shell:serve
```

The shell starts at **http://localhost:4200**.

### 3. Open the app

- **Home**: http://localhost:4200
- **React MFE**: http://localhost:4200/react-app

## Development

### Shell (Angular)

```bash
# Serve with HMR
npx nx run shell:serve

# Production build
npx nx run shell:build --configuration=production

# Lint
npx nx run shell:lint

# Test
npx nx run shell:test
```

### Remote (React)

```bash
# Standalone dev (Vite — runs outside of shell)
npm run dev

# MFE build (esbuild + Native Federation)
npm run build:dev

# Start CORS server (required for shell to load the remote)
node serve-cors.mjs
```

### Watching for changes

For active development, run the remote build in watch mode:

```bash
# Terminal 1: build + watch
cd react-mf1
node build.mjs --dev

# Terminal 2: CORS server (restart only when serve-cors.mjs changes)
node serve-cors.mjs

# Terminal 3: Angular shell
npx nx run shell:serve
```

Changes to `src/` files trigger an automatic rebuild. Refresh the shell browser to see updates.

> **Note**: The `--dev` flag leaves the esbuild builder running and watching for file changes.

## Project Structure

```
bsh-nx-mfe/                              # Nx monorepo
├── apps/shell/                          # Angular host
│   ├── public/federation.manifest.json  # Remote registry
│   ├── src/
│   │   ├── app/react-remote/            # Angular → React bridge component
│   │   ├── main.ts                      # initFederation → bootstrap
│   │   └── bootstrap.ts                 # Angular bootstrap
│   └── federation.config.mjs            # Shell federation config
├── nx.json                              # Nx workspace config
└── package.json

react-mf1/                               # React 19 remote (separate project)
├── src/
│   ├── bootstrap.tsx                    # MFE entry → exports mount()
│   ├── main.tsx                         # Standalone entry (custom element)
│   └── App.tsx                          # React app
├── build.mjs                            # esbuild + federation builder
├── serve-cors.mjs                       # CORS asset server
├── federation.config.js                 # Remote federation config
└── package.json
```

## Architecture

See [docs/architecture.md](./docs/architecture.md) for full details on:

- Micro-frontend architecture and data flow
- Native Federation setup and dependency sharing
- CSS injection strategy (remote styles in Angular shell)
- Asset serving (CORS server, SVG fallback)
- Key architecture decisions and rationale

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `TypeError: m is not a function` | CJS/ESM interop issue with ReactDOM | Run `node build.mjs --dev` (fileReplacements handle this) |
| Remote renders without styles | CSS not injected by Native Federation runtime | `ReactRemoteComponent` fetches `remoteEntry.json` and injects CSS |
| `icons.svg` 404 | SVG not in `dist/` (esbuild doesn't copy `public/`) | `serve-cors.mjs` falls back to `public/` directory |
| CORS errors in console | Missing CORS headers on asset server | Use `serve-cors.mjs` instead of Vite dev server |
| Angular DevTools warning | Cross-origin dev tools extension | Safe to ignore in development |
