<div align="center">
  <h1>Continuum Workbench</h1>
  <strong>Browser-native IDE for building visual workflows in <a href="https://github.com/projectcontinuum-org/continuum-platform-core">Project Continuum</a></strong>
</div>

<div align="center">
  <img src="https://img.shields.io/badge/React-18-61dafb?logo=react&logoColor=white" alt="React 18">
  <img src="https://img.shields.io/badge/TypeScript-5-blue?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Eclipse_Theia-IDE-1a237e?logo=eclipse&logoColor=white" alt="Eclipse Theia">
  <img src="https://img.shields.io/badge/React_Flow-11-ff0072?logo=react&logoColor=white" alt="React Flow">
  <img src="https://img.shields.io/badge/Turborepo-Build-000?logo=turborepo&logoColor=white" alt="Turborepo">
</div>

---

## 🌐 Part of Project Continuum

This is the **frontend** for [Project Continuum](https://github.com/projectcontinuum-org/continuum-platform-core) — a distributed, crash-proof workflow execution platform. The workbench gives you a full IDE experience in the browser for designing, configuring, and monitoring data processing workflows.

---

## 🔥 What Is This

A Turborepo monorepo containing the browser-based workflow editor and IDE for Project Continuum:

- **Drag-and-drop workflow canvas** powered by React Flow — connect nodes visually to build DAGs
- **Loop containers** — group and repeat workflow nodes in dashed purple boxes with compact collapsed and expanded views, edit CEL conditions visually or as text, resize containers live while dragging, preserve member drop positions when moving nodes out (including nested loops), choose member behavior on deletion, and inspect iteration progress and carried values during runs
- **Full IDE experience** built on Eclipse Theia — file explorer, editors, terminals, extensions
- **Real-time execution monitoring** — watch workflows execute step-by-step via MQTT over WebSockets
- **Dynamic node configuration** — configure any node's properties through auto-generated forms (JSONForms)
- **Two variants** — full-featured Theia workbench and a lightweight thin workbench

---

## 🧩 Workspaces

| Workspace | Package | Description |
|-----------|---------|-------------|
| `continuum-core` | `@continuum/core` | Types-only shared library — workflow model, node and run types, status enums |
| `workflow-editor-extension` | `@continuum/workflow-editor-extension` | Eclipse Theia extension — workflow editor, node explorer, execution viewer; canvas, nodes and dialogs take their colours from the active Theia colour theme |
| `workflow-builder-extension` | `@continuum/workflow-builder-extension` | Theia AI chat agent that builds workflows from a prompt (see its README) |
| `continuum-workbench` | `@continuum/workbench` | Full Theia IDE application (browser target) |
| `continuum-workbench-thin` | `@continuum/workbench-thin` | Lightweight Theia application (browser-only) |

---

## ✨ Tech Stack

| Layer | Technology |
|-------|-----------|
| **IDE Framework** | Eclipse Theia (latest) |
| **Workflow Canvas** | React Flow 11 |
| **UI Framework** | React 18 + TypeScript 5 |
| **Form Rendering** | JSONForms 3 |
| **Real-time Events** | MQTT.js (WebSocket) |
| **Build System** | Yarn Workspaces + Turborepo |
| **Node.js** | >= 20 |

---

## 🚀 Quick Start

### Prerequisites

- **Node.js >= 20**
- **Yarn 1.22+**
- **Backend services running** — see the [Continuum](https://github.com/projectcontinuum-org/continuum-platform-core) repo for Docker Compose setup

### Development

```bash
git clone https://github.com/projectcontinuum-org/continuum-workbench.git
cd continuum-workbench

# Install dependencies
yarn install

# Build all workspaces
yarn build

# Start the full workbench
yarn start:workbench
```

Open [http://localhost:3002](http://localhost:3002) and start building workflows.

### Scripts

| Script | Description |
|--------|-------------|
| `yarn build` | Build all workspaces (Turborepo) |
| `yarn rebuild` | Force rebuild all workspaces (no cache) |
| `yarn dev` | Development mode with watch |
| `yarn start:workbench` | Start full Theia workbench |
| `yarn start:workbench-thin` | Start lightweight workbench |
| `yarn build:workbench` | Build only the full workbench |
| `yarn build:workbench-thin` | Build only the thin workbench |
| `yarn lint` | Lint all workspaces |
| `yarn format` | Format all TypeScript/Markdown files |
| `yarn generate:api` | Regenerate the typescript-axios API clients in `workflow-editor-extension/src/generated/` from the OpenAPI specs in a sibling `continuum-platform-core` checkout (uses the `@openapitools/openapi-generator-cli` devDependency, pinned to generator 7.27.0 in `openapitools.json`; needs Java 11+; set `CONTINUUM_API_SPEC_DIR` for another location) |

### Installable web app (PWA)

**Partial run (Play on a node).** In the workflow editor, hover or select a node and click Play to run the workflow up to that node, reusing results from earlier runs in the same editor session. Play works on any node: the platform runs the earlier nodes that have no result in the same run, so nothing has to be played first (a full Run does not provide results). A loop in front of the target is reused as a whole when every node inside it has a result that is still valid; otherwise it is run again, and the nodes after it are run again with it. The canvas shows the last run's statuses together with every node that still has a reusable result, so what you see is what the next Play reuses. While a run is active the editor is locked (Stop, Terminate and, when the final status cannot be confirmed, "Status unknown - unlock" are in the top-right panel), node statuses stay on the canvas until the next Play or a Reset, and a node's outputs can be opened from its table icon or the right-click menu. A reused node keeps showing the stage progress it had when it ran. A node that holds a result has a read-only settings dialog ("Reset the node to change settings") with a **Reset node** button that resets it in place; nodes that were not part of a run look like normal nodes. The loop condition builder suggests the flow variables known from earlier results (and the built-in `iteration`); any name can be typed. Play is shown on a node only while all its input ports are connected (a node without inputs always shows it). **Reset.** Reset clears everything a run left on the node and on every node after it (a loop with its members counts as one): the stored result, the status, stage progress, messages and durations, a loop's iteration counters and run message, and any such field held in the workflow data and in the last run's snapshot. The node then looks exactly like one that never ran, its Play button and an editable settings dialog return, and the saved file no longer holds its result or run fields. The edges follow: an edge leaving a reset node loses its delivered/broken look and animation, and an edge that only ends in a reset node loses its animation (an edge from a node that keeps its result keeps its delivered/broken look, which depends only on that node). Only the definition (title, icon, ports, properties, position, size, collapsed state) is kept.

**Node definitions and availability.** A workflow opens and reloads at once with the definitions it was saved with, so the editor is never held blank by the network. Right after the first render, in the background, the editor asks the API server for the current registered definition of each node type (description, icon, ports and settings schema) and updates the nodes with it as the answers arrive; the same lookup runs before every full Run and node Play. Your property values, retry options, titles, results and layout are untouched, and results are kept only for nodes whose ports still match (a result badge can show for a moment before a changed definition removes it). The lookups go through one queue per open editor that runs at most 4 at a time (`DEFINITION_LOOKUP_CONCURRENCY`), one request per node type however many nodes use it; Run and Play lookups are served before the background ones and join a lookup that is already running instead of asking again. On open/reload a lookup that fails or takes longer than 5 s (counted from when it starts, not from when it waits in the queue) keeps the saved definition and shows a warning when its answer arrives. Before a Run or Play the start is refused, with an error and no change, when the API server cannot be reached, does not answer within 5 s, or refuses the lookup. While those lookups are loading, edits you make are kept (the refreshed definitions are applied to the nodes as they are then, and the run is sent exactly that graph), unless a node of a type that was not part of the lookups was added meanwhile: the start is then refused with "The workflow changed while it was being prepared. Try again." (the next attempt looks the new type up). A second click on Run or Play is ignored until the first start has been settled, so one click never becomes two runs; an unexpected error while preparing or starting is shown as the usual "Could not start ..." message. A node type that is not registered cannot run (the platform would wait for it): a full Run is refused while any node of the workflow is unregistered (a node type whose id cannot be looked up at all, such as `..`, counts as not registered), and a Play is refused only when an unregistered node is among the nodes it would execute (nodes that are only reused from earlier results, or outside the Play, do not matter); the message names the nodes, which must be registered again. Expired nodes are still registered and are never refused. A refresh by itself never marks the file edited or writes it: the refreshed definitions are saved with your next normal edit and save. A reload of a file changed on disk shows its content straight away and asks the usual "changed on disk" question when you have unsaved edits, without waiting for any lookup; the background refresh then never replaces edits you make meanwhile. A warning banner at the top of the editor says that some nodes are not live (expired or not registered) and how many; it appears when the availability answer arrives, "Know more" expands the list (name, id, reason), collapsed by default and reset when the warning clears, and a re-check button repeats the check (a failed re-check keeps the previous result and adds a short hint). Each affected node also shows a warning offline icon in its header with the reason as tooltip. The check runs on open, before Run/Play and when node types change; the check itself never blocks anything, not even showing the workflow. Whatever the editor sends to the platform (Run, Play, validate, schedule, flow variables) first gets the fields the platform requires filled with neutral defaults (for example a node that was dropped from the palette and never selected has no `selected` flag yet), without changing what is on the canvas or in the saved file.

**Selecting edges.** An edge reacts to the mouse in a ~20px band around the line (pointer cursor), gets thicker on hover and, when selected, turns orange and thicker with a glow, readable in light and dark themes. Delivered/broken/loop colours and dashes return after deselecting; Backspace/Delete (or the Delete command) removes the selected edges, alone or together with selected nodes, in one undo step; it is ignored while a run locks the editor, while a node dialog is open or while typing in a field. Deleting an edge resets its target and every node after it exactly like Reset (a loop as one unit): stored results, statuses, progress, loop counters and the run look of the surrounding edges are cleared; several deleted edges reset the union. An edge that disappears only because its node was deleted does not trigger this. Connecting a new edge into a node does the same reset for that node and everything after it.

**Saved results.** A `.cwf` file is `{"nodeToOutputsMap": {...}, "workflow": {...}}`: `workflow` is the workflow model and `nodeToOutputsMap` holds, per node, the stored result (`fingerprint`, `status`, `runId`, `runData`, `outputs`). The editor always writes this form; it still opens the older form where the whole file is the workflow, and ignores other top-level keys. Results are written on every save, and also when a run has ended or a node is reset, provided the workflow has no unsaved edits (those are never saved behind your back; their results go out with your save). On open a result is restored only for a node whose definition (and everything upstream) is unchanged and that still has every ancestor's result; anything else is dropped, and an unreadable `nodeToOutputsMap` is ignored without affecting the workflow. Outputs are read from the stored run, so a result whose run or data has been removed shows as unavailable. Tools that read `.cwf` files must read the `workflow` member of the wrapped form. Pure logic is in `workflow-editor-extension/src/common/` (`PartialRunCache`, `PartialRunScope`, `EditorRunState`, `PartialRunSession`, `WorkflowFileFormat`), wiring in `useEditorRun.ts` and `WorkflowDocument.ts`.

`continuum-workbench` (the full IDE) builds as a progressive web app: browsers offer to install it, and its static build files are cached in the browser so repeat visits load faster. `yarn build` runs `yarn build:pwa` (`continuum-workbench/pwa/build-pwa.js`) after `theia build`, which adds `manifest.webmanifest`, the icons, `register-sw.js` and a build-specific `sw.js` to `lib/frontend` and links them from `index.html`. Needs HTTPS (or `localhost`). Pages and backend calls are never cached; a new build replaces the old cache and reloads the page once. `yarn watch` does not run this step; if a browser kept a worker from an earlier full build, unregister it in DevTools → Application → Service Workers. `yarn workspace @continuum/workbench test` runs its specs.

---

## 📁 Project Structure

```
continuum-workbench/
├── continuum-core/                    # @continuum/core — shared types and models
│   ├── package.json
│   └── src/
├── workflow-editor-extension/         # @continuum/workflow-editor-extension
│   ├── package.json
│   └── src/                           # generated/ = typescript-axios API clients (do not edit; `yarn generate:api`)
├── workflow-builder-extension/        # @continuum/workflow-builder-extension — AI workflow builder agent
│   ├── package.json
│   └── src/
├── continuum-workbench/               # @continuum/workbench — full Theia IDE
│   ├── package.json
│   ├── pwa/                           # manifest, icons, service worker, build-pwa.js (+ specs)
│   └── src-gen/
├── continuum-workbench-thin/          # @continuum/workbench-thin — lightweight
│   ├── package.json
│   └── src-gen/
├── scripts/                           # sync-versions.js, generate-api-clients.sh
├── package.json                       # Root workspace config
├── turbo.json                         # Turborepo pipeline config
├── Dockerfile                         # Container image
└── README.md
```

---

## 🔗 Related Repositories

| Repository | Description |
|-----------|-------------|
| [Continuum](https://github.com/projectcontinuum-org/continuum-platform-core) | Core backend — API server, worker framework, shared libraries |
| **continuum-workbench** (this repo) | Browser IDE — Eclipse Theia + React Flow workflow editor |
| [continuum-feature-base](https://github.com/projectcontinuum-org/continuum-feature-base) | Base analytics nodes — data transforms, REST, scripting, anomaly detection |
| [continuum-feature-ai](https://github.com/projectcontinuum-org/continuum-feature-ai) | AI/ML nodes — LLM fine-tuning with Unsloth + LoRA |
| [continuum-feature-template](https://github.com/projectcontinuum-org/continuum-feature-template) | Template — scaffold your own custom worker with nodes |

## 📄 License

[Apache 2.0](LICENSE)
