# Architecture

## Overview

This project implements a **micro-frontend** architecture using [Native Federation](https://github.com/angular-architects/native-federation) with an Angular shell (host) that loads a React remote application. The workspace is managed by **Nx** as a monorepo.

```
┌─────────────────────────────────────────────────────┐
│                   Nx Workspace                       │
│  ┌──────────────────────┐  ┌──────────────────────┐  │
│  │   shell (Angular)    │  │  react-mf1 (React)   │  │
│  │   ────────────────   │  │  ────────────────    │  │
│  │   Host / Consumer    │  │  Remote / Provider   │  │
│  │   Port 4200          │  │  Port 4201 (CORS)    │  │
│  └────────┬─────────────┘  └──────────┬───────────┘  │
│           │                            │              │
│           │  loadRemoteModule()        │              │
│           └────────────────────────────┘              │
└─────────────────────────────────────────────────────┘
```

- **Shell** (`apps/shell/`): Angular 22 standalone app consuming the remote
- **Remote** (`react-mf1/`): React 19 app built with esbuild + Native Federation — lives outside the Nx workspace as its own project
- **Orchestration**: Native Federation runtime (`@softarc/native-federation-orchestrator`) handles module loading, dependency sharing, and version negotiation

---

## Project Layout

```
bsh-nx-mfe/                          # Nx monorepo (shell host)
├── apps/
│   └── shell/                       # Angular host application
│       ├── public/
│       │   └── federation.manifest.json   # Maps remote names → remoteEntry.json URLs
│       ├── src/
│       │   ├── app/
│       │   │   ├── react-remote/
│       │   │   │   └── react-remote.component.ts   # Angular wrapper loading the remote
│       │   │   ├── app.ts                          # Root component
│       │   │   ├── app.config.ts                   # Angular app config
│       │   │   ├── app.routes.ts                   # Routes (lazy-loads react-remote)
│       │   │   └── app.html                        # Shell template
│       │   ├── main.ts               # initFederation → bootstrap
│       │   ├── bootstrap.ts          # platform-browser bootstrap
│       │   ├── index.html
│       │   └── styles.scss
│       ├── federation.config.mjs     # Native Federation config for shell
│       ├── project.json              # Nx targets (build, serve, etc.)
│       └── tsconfig.*.json
├── packages/                         # Workspace packages (empty)
├── nx.json                           # Nx workspace config
├── package.json                      # Dependencies
└── tsconfig.base.json

react-mf1/                            # React remote (separate project)
├── src/
│   ├── bootstrap.tsx                 # Exposes mount() function
│   ├── main.tsx                      # Standalone entry (custom element)
│   ├── App.tsx                       # React app component
│   ├── App.css
│   ├── index.css
│   └── assets/                       # Images imported via dataurl loader
├── public/
│   └── icons.svg                     # SVG sprite referenced by App.tsx
├── dist/                             # Build output
│   ├── Bootstrap.js                  # Exposed module chunk
│   ├── Bootstrap.css                 # CSS bundle
│   ├── remoteEntry.json              # Generated manifest
│   └── react.*.js, react_dom.*.js    # Shared dependency chunks
├── federation.config.js              # Native Federation config for remote
├── build.mjs                         # esbuild builder script
├── serve-cors.mjs                    # CORS-enabled static asset server
├── vite.config.ts                    # Vite config (standalone dev only)
├── package.json
└── tsconfig.*.json
```

---

## Shell Architecture (Angular Host)

### Initialization Flow

```
main.ts
  │
  ├─ initFederation('federation.manifest.json')
  │    │
  │    ├─ Fetches manifest from <origin>/federation.manifest.json
  │    ├─ Registers "react-mf1" → "http://localhost:4201/remoteEntry.json"
  │    └─ Pre-fetches remoteEntry.json, negotiates shared deps
  │
  └─ import('./bootstrap')
       │
       └─ bootstrapApplication(App, appConfig)
```

### Key Files

| File | Role |
|---|---|
| `main.ts` | Calls `initFederation` with the manifest path, then bootstraps Angular |
| `bootstrap.ts` | Standard Angular standalone bootstrap |
| `app.ts` | Root component with navigation bar and `<router-outlet>` |
| `app.routes.ts` | Defines `/react-app` → lazy-loaded `ReactRemoteComponent` |
| `react-remote.component.ts` | Calls `loadRemoteModule` and injects remote CSS |

### ReactRemoteComponent

The bridge between Angular and React:

1. **Module loading**: Calls `loadRemoteModule({ remoteName: 'react-mf1', exposedModule: './Bootstrap' })` to fetch and execute the remote JS
2. **CSS loading**: Fetches the remote's `remoteEntry.json`, discovers CSS files from `chunks["mapping-or-exposed"]`, and injects `<link>` elements into `<head>`
3. **Rendering**: Calls the remote's `mount()` function with a container `<div>`, which uses React's `createRoot` to render
4. **Cleanup**: Calls the returned `unmount` function and removes injected CSS links on destroy
5. **Instance tracking**: Uses a static counter to load CSS on first mount and remove on last unmount

```typescript
// Simplified flow
async ngAfterViewInit() {
  const { mount } = await loadRemoteModule({ remoteName: 'react-mf1', exposedModule: './Bootstrap' });
  await this.loadRemoteStyles();     // inject <link> for Bootstrap.css
  this.cleanup = mount(container);   // render React app
}
```

---

## Remote Architecture (React 19)

### Dual Entry Points

The remote project has two entry modes:

| Entry | File | Purpose |
|---|---|---|
| **MFE Entry** | `bootstrap.tsx` | Exports `mount()` — used by Angular shell via `loadRemoteModule` |
| **Standalone Entry** | `main.tsx` | Defines a custom element `<react-mf1-app>` for standalone dev with Vite |

### Build Process

`build.mjs` uses `@softarc/native-federation-esbuild` to build the remote:

1. Runs esbuild with Native Federation plugin
2. Generates `remoteEntry.json` with shared dependency metadata
3. Applies `fileReplacements` to use production CJS builds for React/ReactDOM (avoids ESM/CJS interop issues)
4. Exports `./Bootstrap` → `dist/Bootstrap.js`
5. CSS is extracted as a separate file (`Bootstrap.css`) listed under `chunks["mapping-or-exposed"]`

### Asset Serving

`serve-cors.mjs` is a lightweight Node.js HTTP server that:

- Serves files from `dist/` at `http://localhost:4201`
- Sets `Access-Control-Allow-Origin: *` headers (required for cross-origin module loading)
- Falls back to `public/` for assets that esbuild doesn't copy (e.g., `icons.svg`)
- Maps MIME types for `.js`, `.css`, `.json`, `.svg`, `.png`

```
┌────────────┐     loadRemoteModule()     ┌──────────────────┐
│  Angular   │ ──────────────────────────> │  CORS Server     │
│  Shell     │                            │  localhost:4201   │
│  :4200     │ <────────────────────────── │  ┌────────────┐  │
│            │   Bootstrap.js (esbuild)    │  │ dist/      │  │
│            │                            │  │ remoteEntry │  │
│            │   fetch remoteEntry.json    │  │ Bootstrap.* │  │
│            │ ──────────────────────────> │  ├────────────┤  │
│            │ <────────────────────────── │  │ public/    │  │
│            │   CSS chunks list          │  │ icons.svg  │  │
│            │                            │  └────────────┘  │
│            │   inject <link> for CSS     │                  │
│            │   mount(container)          │                  │
└────────────┘                            └──────────────────┘
```

---

## Architecture Decisions

### ADR-1: Native Federation over Module Federation

**Decision**: Use `@angular-architects/native-federation` instead of Webpack 5 Module Federation.

**Rationale**:
- Native Federation is framework-agnostic and works with esbuild (Nx 23/ Angular 22's default bundler)
- Avoids maintaining dual build configs (Webpack for federation, esbuild for Angular)
- Lighter weight — no runtime chunk loading plugins needed
- Supports `denseChunking` for smaller `remoteEntry.json`

### ADR-2: Remote as Separate Project

**Decision**: Keep `react-mf1` as a standalone project outside the Nx workspace.

**Rationale**:
- The remote uses a different build pipeline (esbuild via `@softarc/native-federation-esbuild`)
- Avoids coupling the remote's tooling to Nx's Angular plugin chain
- Enables independent CI/CD and versioning for the remote
- Allows standalone development with Vite (`npm run dev`)

### ADR-3: CSS Injection Over Shadow DOM

**Decision**: Inject remote CSS dynamically via `<link>` elements in the shell, rather than using Shadow DOM.

**Rationale**:
- Shadow DOM would isolate the remote's styles from global CSS but prevents theming and breaks CSS custom properties cascade
- `<link>` injection preserves global CSS inheritance (needed for `:root` variables in `index.css`)
- Native Federation's `loadRemoteModule` only returns JS — CSS must be loaded separately
- The remote's standalone mode (`main.tsx`) uses Shadow DOM but the MFE path (`bootstrap.tsx`) does not

### ADR-4: File Replacements for React/ReactDOM

**Decision**: Configure `fileReplacements` in `build.mjs` to map ESM entry points to CJS production builds.

**File replacements applied**:
```
react/index.js                    → react/cjs/react.production.js
react/jsx-runtime.js              → react/cjs/react-jsx-runtime.production.js
react/jsx-dev-runtime.js          → react/cjs/react-jsx-dev-runtime.production.js
react-dom/index.js                → react-dom/cjs/react-dom.production.js
react-dom/client.js               → react-dom/cjs/react-dom-client.production.js
```

**Rationale**: Without these, the CJS/ESM interop in shared bundles causes `createRoot` to be `undefined`, breaking the remote's render.

### ADR-5: CORS Server for Remote Assets

**Decision**: Use a custom Node.js HTTP server (`serve-cors.mjs`) instead of Vite's dev server for serving MFE assets.

**Rationale**:
- Native Federation needs `Access-Control-Allow-Origin: *` headers for cross-origin module loading
- Vite dev server's CORS configuration conflicts with Native Federation's fetch/import mechanisms
- The CORS server is minimal, single-purpose, and serves the exact same `dist/` output that would be deployed to production

### ADR-6: SVG Assets from Public Dir Fallback

**Decision**: Fall back to `public/` directory when a file is not found in `dist/`.

**Rationale**:
- esbuild only processes imports it can statically analyze — it doesn't copy `public/` contents
- The React remote references `icons.svg` via `<use href="/icons.svg#id">` which is a runtime SVG sprite reference, not a static import
- Rather than hardcoding the SVG URL or coupling the shell to the remote's assets, the CORS server serves both built outputs and static public assets

---

## Component Tree

```
<app-root>                              (Angular)
├── <nav>                               Navigation bar
├── <router-outlet>
│   └── [route: /react-app]
│       └── <app-react-remote>          (Angular wrapper)
│           └── <div #container>        (mount target)
│               └── React app           (React 19)
│                   ├── <section #center>
│                   │   ├── .hero (logos)
│                   │   ├── <h1>, <p>
│                   │   └── <button .counter>
│                   ├── .ticks
│                   ├── <section #next-steps>
│                   │   ├── #docs (icon + links)
│                   │   └── #social (icon + links)
│                   └── <section #spacer>
```

---

## Data Flow

```
1. User navigates to /react-app
         │
2. Angular router lazy-loads ReactRemoteComponent
         │
3. ngAfterViewInit:
         │
         ├── loadRemoteModule('react-mf1', './Bootstrap')
         │     │
         │     ├── Fetches http://localhost:4201/remoteEntry.json
         │     ├── Negotiates shared deps (React, ReactDOM)
         │     ├── Loads Bootstrap.js + shared chunks
         │     └── Returns exported { mount }
         │
         ├── fetch('http://localhost:4201/remoteEntry.json')
         │     │
         │     └── Parses chunks["mapping-or-exposed"] → ["Bootstrap.css"]
         │
         ├── Injects <link> for Bootstrap.css into <head>
         │
         └── mount(container)
               │
               └── createRoot → renders <App />
                     │
                     ├── SVG sprite: href="http://localhost:4201/icons.svg#id"
                     └── Styles: from injected Bootstrap.css
```

---

## Dependency Sharing

Native Federation shares dependencies between shell and remote to avoid loading duplicate bundles:

| Package | Singleton | Strict Version | Bundled As |
|---|---|---|---|
| `@angular/core` | Yes | Yes | Package |
| `@angular/common` | Yes | Yes | Package |
| `@angular/router` | Yes | Yes | Package |
| `react` | Yes | Yes | Browser Shared |
| `react-dom` | Yes | Yes | Browser Shared |
| `react-dom/client` | Yes | Yes | Browser Shared |
| `react/jsx-runtime` | Yes | Yes | Browser Shared |

The shell shares all Angular packages. The remote shares React packages as singleton to ensure a single React instance.
