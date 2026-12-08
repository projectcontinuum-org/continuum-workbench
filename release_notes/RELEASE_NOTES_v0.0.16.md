# continuum-workbench v0.0.16

Changes since `release/0.0.14` (the last documented release). This bundles the work shipped in `release/0.0.15` and the 0.0.16 version bump on `main` that had no notes file, plus this branch's CONTNM-167 changes. Image: `docker.io/projectcontinuum/continuum-workbench:0.0.16`.

> Note: `release/0.0.15` (CONTNM-159) and the 0.0.16 security bump (CONTNM-161) shipped without a notes file. The two are summarized below so nothing since `release/0.0.14` is lost; the CONTNM-167 highlights are the new work on this branch.

## Highlights

### The workbench is an installable web app and loads faster on repeat visits

The full IDE (`continuum-workbench/`) now ships a web app manifest, icons and a service worker, so browsers offer to install it as an app and keep its static build files (the application bundle, chunks, fonts, workers) in the browser cache.

- After the first visit, the files of the build are served from the cache without a network round trip; only the page itself, the backend services (JSON-RPC/WebSocket) and the user's files still go to the server. Pages are never served from the cache, because the backend sets its connection-token cookie when it serves them.
- Each build has its own cache. When a new image is deployed, the first page load after it installs the new worker, which takes over, deletes the old build's cache and reloads the page once, so the page and its lazily loaded files always come from the same build.
- A service worker and the install prompt need a secure context: serve the workbench over HTTPS (`http://localhost` also works).
- The files are produced by `yarn build`/`build:prd` (new `build:pwa` step, `continuum-workbench/pwa/`). `yarn watch` does not run it, so a watch build is not cached.
- `continuum-workbench-thin` is unchanged.

### Workflow canvas, nodes and dialogs follow the Theia theme

The workflow editor, run viewer, node cards, loop boxes, edges, zoom controls, the node explorer, the workflow runs list and the node, schedule and output dialogs now take their colours from the active Theia colour theme instead of fixed Material blue and lilac. Before, only the canvas background followed the theme; the accent colours stayed at MUI defaults (`#90caf9` / `#ce93d8`) whichever theme was active, and the canvas background was read once when a tab opened.

- Switching the colour theme (Continuum Dark/Light, a built-in or high-contrast theme, any installed theme) recolours every open editor, viewer and side panel at once, with no reload.
- One mapping decides which Theia colour feeds which MUI role (`src/common/TheiaPaletteMapping.ts`: accent from `focusBorder`, node border from `contrastBorder` / `panel.border`, status colours from the editor error, warning and info colours and the green chart colour, text from `foreground`, canvas from `editor.background`, panels from `panel.background`). A token the theme does not define falls back to the next token and then to the MUI default of the theme's light/dark mode; text that would be unreadable on the canvas, a border that would vanish into it and run-state colours that collide are replaced, so the states stay distinguishable.
- Edges, handles, loop boxes and controls read `--mui-palette-*` only (no `--theia-*` colours and no hard-coded fallbacks). The loop-condition CEL editor's invalid-condition border uses the palette error colour and the info alert uses the palette info colour. The dead `src/browser/theme.ts` is removed.
- The Theia accent stays the border and fill colour, but wherever an accent is drawn as text or an icon (selected dialog tab, text and outlined buttons, links, focused field labels, checked checkboxes/radios, progress spinners, the loop caption and icon, the node `#id` chip) a lighter or darker shade of the same hue is used so it reaches a 4.5:1 contrast against the surface (`primary.readable` / `secondary.readable`, `src/common/ReadableAccent.ts`). The loop caption, icon and member badge keep 4.5:1 at every nesting level, because the shade is chosen against the loop tints stacked over each other (`src/common/LoopStackSurfaces.ts`); in the high-contrast and Continuum Dark themes this makes that text a lighter, less saturated shade of the accent. Secondary text is shifted the same way when a theme leaves it just under 4.5:1. In light themes a pale grey node border is darkened to at least 3:1 against the canvas; dark themes keep their border colours.
- The `--mui-palette-*` variables no longer depend on the browser's `prefers-color-scheme` or a stored MUI colour mode: the Theia theme decides.
- Node shape and layout are unchanged (radius, border width, blur, sizes).

### A workflow that cannot be drawn shows an error instead of a blank page

When the workflow editor throws while drawing a workflow file (for example a node whose `parentId` names a loop that is not in the file, which React Flow rejects with `Parent node … not found`), the editor tab now shows an error message with the reason instead of going blank. The error is also logged to the browser console. Fixing the file on disk reloads the editor and clears the message.

### Version control (git) in the workbench (CONTNM-167)

The full IDE now ships with Source Control. The workbench runs the VS Code `git` and `git-base` extensions on Theia's plugin host (`@theia/plugin-ext`, `@theia/plugin-ext-vscode`), and `@theia/scm` + `@theia/scm-extra` provide the Source Control view — the same setup the official Theia IDE (Blueprint) uses. There is no `@theia/git`.

- The `git` and `git-base` extensions are declared as `theiaPlugins` in `continuum-workbench/package.json`, fetched from the Eclipse-built `eclipse-theia/vscode-builtin-extensions` 1.108.2 release assets, and downloaded into `continuum-workbench/plugins/` by the new `yarn download:plugins` script (`--rate-limit=15 --parallel=false`).
- The Dockerfile runs `yarn download:plugins` in the builder stage, and the production `CMD` loads them with `--plugins=local-dir:/app/plugins`. The plugins directory is git-ignored.
- Use the Eclipse builds, not the older open-vsx ones: open-vsx `vscode.git` 1.88 implements an older SCM history API and fails to open repositories (`provider.onDidChangeCurrentHistoryItemRefs is not a function`).

### Welcome page links to docs and opens Keyboard Shortcuts (CONTNM-167)

The Welcome widget's **Help** section now has working links instead of inert text.

- **Documentation** opens `https://docs.projectcontinuum.org` and **Node Development** opens the create-new-nodes guide (`https://docs.projectcontinuum.org/docs/contributing/create-new-nodes`) — both open in a new tab.
- **Keyboard Shortcuts** opens Theia's built-in keybindings reference. This adds `@theia/keymaps` (`1.74.1`, pinned to match the VCS packages) as a workbench dependency; the `keymaps:open` command is wired to the link, so it opens the keymaps widget inside the IDE.

### Workflow Runs tree shows scheduled runs under their schedule (CONTNM-167)

Scheduled runs now nest under a per-schedule node in the Workflow Runs tree, instead of all runs piling under the workflow node.

- A schedule is stored under its own label: the label is the schedule's `name` (an alphanumeric-only PascalCase name from the new `src/common/XkcdNameGenerator.ts`, e.g. `GreenOtter37`) and the workflow's real path is the snapshot's `name`, which becomes the scheduled run's `workflowUri` (see "Schedules are stored under their own label and the workflow's real path" below).
- Expanding a workflow node loads a `ScheduleNode` tier — one node per schedule plus a node for runs without a schedule — and each schedule node paginates its own runs with a trailing "Load more". Runs without a schedule and schedules get distinct icons (`codicon-play` vs `fa-stopwatch`).
- A new right-click context menu on workflow nodes (`WorkflowRunsContextMenu` / commands in `WorkflowRunsCommandContribution`): **Open in Editor**, **Run Workflow**, **Schedule Workflow…**, **Manage Schedules…**, **Pause / Resume All Schedules**, **Cancel Active Runs**, **Refresh Runs**, and **Copy Workflow Path**. Schedule and Run actions open the editor and chain a one-shot `pendingAction` onto the open (the editor applies it after the file loads, and fires it only once).
- The **Schedule Workflow** dialog gained a "Schedule name" field (pre-filled with a generated xkcd name, with a refresh button). User edits are sanitized to letters and digits; the field's helper text says "Letters and digits only". The **Manage Schedules** tab fetches all owner schedules and keeps the ones that run this workflow (`src/common/ScheduleOwnership.ts`), because the API has no per-workflow query.

### Schedules are stored under their own label and the workflow's real path (CONTNM-191)

The workbench no longer encodes a schedule into the workflow path (`<workflow path>/<label>.schedule`) and re-parses it; it uses the fields the API already returns.

- **Create:** the Schedule dialog sends the label as the schedule's `name` and the workflow's real path as the stored snapshot's `name` (`src/common/ScheduleRequest.ts`), so a scheduled run's `workflowUri` is the workflow's path like a manual run's. The "Stored as: …" helper text is gone. The label keeps its rule: letters and digits only (`src/common/ScheduleLabel.ts`).
- **Find a workflow's schedules:** the Manage Schedules tab and **Pause / Resume All Schedules** list the schedules whose workflow name (`continuumWorkflowModel.name`, now `IWorkflowSchedule.workflowName` in `@continuum/core`) equals the workflow path: plain equality, one shared predicate (`src/common/ScheduleOwnership.ts`). The Name column shows only the label. The old fallback for schedules named like the workflow is removed.
- **Workflow Runs tree:** a workflow node has one group per schedule, captioned with the schedule's name, plus one group of runs without a schedule, captioned **(manual / deleted schedules)** (it was `(manual)`). Runs are grouped by the `scheduleId` each run carries (`IWorkflowRunItem.scheduleId`, new): `src/common/RunGroups.ts` holds the groups and their RSQL filters (`scheduleId=="<id>"`; `scheduleId=isnull=true` for runs without a schedule, never `==null`, which the api-server refuses), `src/common/RunGroupLoading.ts` loads them. Manual and scheduled runs of one workflow sit under one workflow node; "Load more" pages one group only; a group with no runs in the selected time range is hidden. Schedules of KNIME workflows (schedule name = workflow name) are grouped like any other.
- **"Load more…" redraws the tree:** clicking it (inside a group, or on the workflow list) used to fetch the next page but leave the rows unchanged, so a second click asked for the same page again and workflows beyond the first page were unreachable. The new rows are now handed to the tree through Theia's `setChildren` (page merging in `src/common/PageAppend.ts`, which also skips a run that is already shown).
- **The time range cannot widen a group query:** the toolbar's time fragment is sent in parentheses after the workflow and group clauses.
- **A deleted schedule:** the platform clears the schedule link on its runs when it deletes the schedule, so those runs show in **(manual / deleted schedules)** with the manual runs.
- **If the schedule list cannot be loaded** (the platform fails the whole list when one stored schedule is gone from the scheduler), the error is logged and the workflow shows its runs without a schedule plus one **(scheduled runs)** group; no run is hidden.
- Removed: `splitScheduleUri`, `SCHEDULE_SUFFIX`, `MANUAL_SCHEDULE_NAME`, `WorkflowNode.sourceUris`, `ScheduleNode.sourceUri` / `scheduleName` / `isManual`, `WorkflowRunsService.getRunsByWorkflowUri` (replaced by `getRunsByGroup`).
- The api-server client in `src/generated/api-server` is regenerated from the corrected platform spec: only description text changed (the schedule `name` no longer mentions the `<workflow path>/<schedule>.schedule` convention; the run-list `filter` text now documents `scheduleId`).
- **Upgrade:** schedules and runs created by an earlier workbench are not recognised and nothing is migrated (see Upgrade notes).

### Hidden widgets: Debug, Testing, Outline (CONTNM-167)

Adding `@theia/plugin-ext` for git support transitively re-introduces `@theia/debug` and `@theia/test` (and `@theia/monaco` brings `@theia/outline-view`). The packages are kept — monaco is the editor, plugin-ext runs the git extension — but `HideUnwantedWidgetsContribution` now unregisters their toggle commands on startup and closes the views after layout init, so the Debug, Testing and Outline widgets no longer appear in the palette or View menu. The same commit also drops `@theia/ai-ide` (the AI chat window and Ollama provider remain available via `@theia/ai-chat-ui` / `@theia/ai-ollama` and `@theia/ai-core`'s default `AIActivationService`).

### Platform calls go through generated typescript-axios clients (CONTNM-177)

`workflow-editor-extension` no longer calls the platform with hand-written `fetch` code. Its services use typescript-axios clients generated from the OpenAPI specs that continuum-platform-core commits in `docs/api/` (`continuum-api-server.openapi.yaml`, `continuum-credentials-server.openapi.yaml`), so request paths, parameters and models come from the spec and cannot drift from the API.

- The clients live in `workflow-editor-extension/src/generated/` and are regenerated with `yarn generate:api` (`scripts/generate-api-clients.sh`, which uses the `@openapitools/openapi-generator-cli` devDependency pinned to generator 7.27.0 in `openapitools.json`; needs Java 11+). Do not edit them by hand. `ApiClients.ts` creates them once on the existing `API_SERVER_BASE` / `CREDENTIALS_MANAGER_BASE`.
- `axios` (`^1.7.4`, a range `yarn.lock` already resolves) is a new dependency of `workflow-editor-extension`.
- Behavior is unchanged: starting a workflow still rejects with a `StartWorkflowError` unless the server returned a workflow id, a node-output 404 is still "Output not available", and path values are still refused when empty, `.` or `..`. A new `HttpReply` helper lets those helpers read an axios response the way they read a `fetch` one.
- Credentials: the client receives the decrypted secret values from `GET /api/v1/credentials`; `CredentialsService` drops them so they never reach UI state. A credential error now shows the problem-detail `detail` first, then the deprecated `error`.
- `buildApiUrl` is removed from `SafeEncoding.ts` (the generated client builds URLs); `requirePathSegment` replaces its dot-segment check.
- Fix: Cancel and Terminate in the workflow run viewer (and pause, resume, run now and delete for schedules) no longer fail with `406 Not Acceptable`. The generated client asks for `application/problem+json` on these bodyless operations, but the api-server only produces `application/json`; the workbench now sends `Accept: application/json` for them (`NO_CONTENT_REQUEST_OPTIONS` in `ApiClients.ts`).

### Space and Backspace work in node dialog code editors (CONTNM-145)

You can now type a space in the node dialog's code editors (any `format: "code"` property, e.g. CreateTable's FreeMarker **JSON Array**). Before, React Flow's page-wide Space key (pan the canvas) blocked it. Backspace in an editor also no longer deletes the selected canvas nodes behind the dialog.

### Loop member nodes display icon and nesting-level background colors

Nodes that are members of a Loop construct now display a small loop icon in the top-left corner with the parent Loop's ID, and inherit a visually distinct background color based on their parent Loop's nesting level. This makes nested loop structures easier to understand at a glance, and helps color-blind users identify loop membership.

- **Loop icon with parent ID**: Each loop member displays a single pill-shaped badge containing the loop icon with the parent Loop ID (e.g., `#loop-1`, monospace) to its right.
- **Parent ID tooltip**: Hovering over the ID shows "Parent loop: #loop-id" for additional context.
- **Responsive Loop header**: When a Loop box is narrowed, its header drops items instead of overlapping: first the condition, then `max`, then the `LOOP` label (the node ID stays), and finally the Collapse button becomes an icon.
- **Accessibility**: The icon and ID combination helps users with color vision deficiency identify loop membership and parent relationships.
- Background colors use distinct theme palette colors for each nesting depth, in this order of accents: `secondary`, `primary`, `info`, `success` (10% tint on the member node). A theme that gives two accents the same colour (Continuum Dark uses one purple for `primary` and `secondary`) skips the repeat, so neighbouring depths never look alike; depths beyond the distinct colours wrap around.
- Each nesting level is now visually distinct and clear at a glance.
- The styling works in both the editor canvas and the run viewer.
- A new React hook `useLoopMembership` detects membership and nesting depth; it is available for use by custom node components.
- Theme-compatible: the icon, ID and background colors render correctly in both light and dark themes.
- **Loop condition box styling:** The condition display in Loop node headers now shrinks to fit content and centers the text. The box uses a subtle badge appearance (12% secondary-color tint background, no border) instead of a text-box style, creating a more cohesive visual theme and better space efficiency.

- `MonacoEditorWrapper` creates the editor with `editContext: false`. Theia's Monaco 1.108 defaults to the native EditContext input, a plain `div.native-edit-context`. React Flow, which only skips inputs, textareas and contenteditable elements, did not recognize it as a text field. With the option off, Monaco uses the classic hidden `textarea`. The wrapper also sets `acceptSuggestionOnCommitCharacter: false`, marks its container `nokey`, and stops `keydown`/`keyup` from bubbling past the editor (no `preventDefault`).
- `WorkflowEditor` turns off React Flow's `panActivationKeyCode` (Space) and `deleteKeyCode` (Backspace) while the node dialog is open.

### Security: shell, SQL, template and header injection (CONTNM-161, #37)

Hardening across the workbench services, landed on `main` with the 0.0.16 bump.

- New `src/common/SafeEncoding.ts` for building request URLs, RSQL values, MQTT topic levels and SVG data URIs; inline SVG is sanitized with `src/common/SvgSanitizer.ts` (the `react-inlinesvg` `preProcessor`). `TableOutputView` and the SVG cell renderer / dialog no longer render unsanitized SVG.
- `WorkflowService.activateWorkflow` now resolves only when the server returned a workflow id, and otherwise rejects with a `StartWorkflowError` (`src/common/StartWorkflowResult.ts`) — a message safe to show, built from the problem-detail `detail`, Spring's `message` or `error`, or a generic one per status. The Run button shows `Could not start the workflow. <reason>` instead of "started successfully". Never treat a response as a started workflow before checking `response.ok`.
- Node-output reads go through `DataService`, which never throws for an HTTP or network failure: it returns a `NodeDataResult` (`page`, `not-found` for a 404, or `error`). `TableOutputView` shows "Output not available" for a 404 (not your run, a run whose outputs are not stored under its workflow id, or a run that is gone — the api-server deliberately does not say which). Response bodies are never read before their status is checked.
- The schedule, runs, execution and tree services were tightened against the same injection classes.

### Node output previews are read by the run's workflow id (CONTNM-182)

Double-clicking a node in a run reads its output table from `GET /api/v1/data/{workflowId}/nodes/{nodeId}/outputs/{outputId}`, where `workflowId` is the id of the run being viewed (the one the Run button and the Workflow Runs tree use). Platform 0.0.23 stores node outputs under the workflow id instead of Temporal's internal run id, and the workbench follows it.

- The workflow id is passed from the run viewer down to the table (`WorkflowViewerWidget` → `WorkflowViewer` → `NodeOutputViewer` → `TableOutputView`). The node id and output (port) id are also passed down explicitly from the run viewer's selected node and selected port; `DataService.getNodeData(workflowId, nodeId, outputId, page, limit)` calls the generated client with those values directly. The pure helper `src/common/NodeOutputAddress.ts` (`isReadableOutputReference`) only confirms a stored output value is a well-formed remote reference before the request is made; it no longer extracts the node or port id from the backend's storage path.
- Previews read outputs stored in a per-execution folder (platform 0.0.23 gives every node execution its own folder, so a reference is `{remote}<run>/<nodeId>/<execution folder>/output.<port>.<ext>`). `NodeOutputAddress.ts` accepts only that shape; the execution folder is not sent, because the api-server finds it from the run record.
- A stored reference that cannot be addressed (an error text, a malformed value) now shows "This output has no readable location" instead of throwing.
- The api-server client in `src/generated/api-server` is regenerated: `getNodeOutputPage` takes `workflowId` instead of `runId`, and `WorkflowRun` no longer has `runId`. The regeneration also picks up node explorer description text already in the committed platform spec (no code change).
- The output table and the "Output not available" message carry `data-testid="node-output-table"` and `data-testid="node-output-unavailable"`.

### Node output previews use the node and port the viewer already holds, not the storage path (CONTNM-191)

The node id and output port id for a node-output read are now threaded down from the run viewer (which already holds them: the selected node and the selected port) through `NodeOutputViewer` → `TableOutputView` → `DataService.getNodeData`, instead of being parsed back out of the backend's stored output reference string. The workbench no longer reverse-engineers the backend's storage-path convention to recover facts the caller already has; the generated client is called with the explicit path parameters directly. A stored output value is still shape-checked with `isReadableOutputReference` (`src/common/NodeOutputAddress.ts`) before the request, so an unreadable value (an error text, a malformed reference) still shows "This output has no readable location" rather than making a request that would fail. No backend change; no visible behaviour change for well-formed outputs.

### The node documentation tab shows the node's display name (CONTNM-191)

Opening a node's documentation from the info icon in the Node Explorer now titles the tab `Docs: <display name>` (for example `Docs: Text Normalizer`) instead of the last part of the node's fully-qualified id (`Docs: TextNormalizerNodeModel`). The Node Explorer passes the display name it already shows for the node, also when the tab is reused for a second node in preview mode. The tab's hover caption stays the full node id. When no display name is given, the title shows the whole node id; the id is never cut apart (`src/common/NodeDocsTitle.ts`). No backend change.

### Workflows carry a format `version` and no client-chosen `id` (CONTNM-191)

The workbench used to compute a workflow id (a SHA-256 of the file path), write it into every `.cwf` file and send it with run, validate and schedule requests. Nothing used it: the server always names a run and a schedule itself. It is gone, and a `version` takes its place, following platform 0.0.23.

- `version` is the workflow file-format version (not an edit counter). The workbench supports a range of versions, `WORKFLOW_SUPPORTED_VERSION_MIN` to `WORKFLOW_SUPPORTED_VERSION_MAX` inclusive (both exported from `@continuum/core`; both `1` today). New `.cwf` files get the maximum. A file keeps its own version when it is saved, and every run, validate and schedule request sends the workflow's own version. The platform refuses a workflow without a version or with one it does not accept.
- A file that lacks `version` (written before the field existed) opens normally and without a message, and is saved with the maximum. A file with a numeric `version` outside the supported range (or a `version` that is not a number) is **not opened**: the editor shows an error naming the file, the version found and the supported range, the file is left unchanged and saving from that tab is blocked, so it can never be overwritten (Ctrl+S on such a tab does nothing, as the tab has no changes to save; the error is shown when the file is opened). The same check applies when the file changes on disk while it is open (the previous content stays, saving is blocked until the file is readable again). Opening never writes to the file: the version, like the name, reaches the file with the next save. An old workflow-level `id` in a file is ignored on load and dropped on the next save.
- Removed: `id` from `IWorkflow` and `Workflow` in `@continuum/core`, `src/browser/service/Sha256.ts` (the SHA-256 helper) and the `createHash` call in the editor widget, the `workflowId` prop of `ScheduleWorkflowDialog`, and `id` from the run, validate and schedule requests. The api-server client in `src/generated/api-server` is regenerated (`ContinuumWorkflowModel` loses `id` and gains a required `version`; the rest of the diff is description text already in the committed platform spec).
- There is no compatibility code for the old `id`: no example or test workflow in this repository carries one.

### The run viewer no longer assumes a run is terminated after Terminate (CONTNM-191)

Terminate in the run viewer used to set the toolbar status to `TERMINATED` by itself, on the assumption that a terminated run never publishes another update. That assumption is wrong: the platform signals the run at once (the run publishes a `TERMINATED` update), and about 5 seconds later terminates it in Temporal and records `TERMINATED` itself, so a stuck run that runs no code is covered too. The viewer therefore no longer decides the status: it shows the status the platform reports, the run's live update first and the run record as the fallback.

- After the platform accepts the request the viewer shows the info message `Termination requested.` and sets no status. The status comes from the live update as before.
- As a fallback for a run that publishes nothing, the viewer reads the run record (`GET /api/v1/workflow-runs/{id}`) every 2 seconds, for up to 30 seconds, until it holds a final status (`FINISHED`, `FAILED`, `CANCELLED` or `TERMINATED`), and shows whatever the platform recorded. The read stops as soon as a live update delivers a final status, the viewer is closed, or a newer Terminate request has been accepted (Cancel and a refused Terminate do not stop it). A failed read is logged and retried; if no final status appears within 30 seconds the viewer leaves the status as it was and shows one warning: `The platform has not reported the final status yet; reopen the run to refresh it.`
- The polling is the pure `awaitFinalStatus` helper in `src/common/AwaitFinalStatus.ts` (with a spec); the list of final statuses now lives there once, instead of twice in the viewer files.
- When Cancel or Terminate is refused (for example a 404 because the run already ended), the error toast now reads `Failed to terminate workflow: 404 Not Found` (or `Failed to cancel workflow: ...`) once; it used to repeat the prefix (`Failed to terminate workflow: Error: Failed to terminate workflow: 404 ...`). The text comes from the pure `failureToastText` in `src/common/FailureToast.ts`.

### Workflow Builder agent is visible to the workbench user (CONTNM-159, #36)

Previously shipped in `release/0.0.15` but un-noted. The `@WorkflowBuilder` chat agent and its Claude Code twin were not reachable from the running container because the image ran as `root` and put agent files under `/root`, while the cluster manager runs the pod as uid 1000.

- The production image now runs as a `continuum` user (the base `node` user renamed and moved to `/home/continuum`), with `sudo` available. Claude Code and the agent definition are installed image-owned under `/opt` (auto-update disabled), because the cluster manager mounts a PVC at `/home/continuum` that hides anything the image ships there.
- A new `entrypoint.sh` seeds the PVC-backed home on every start: creates `~/workspace` and `~/.claude/agents`, copies the `workflow-builder.md` agent, and registers the api-server MCP server for Claude Code at user scope from `CONTINUUM_API_SERVER_MCP_URL` (default `http://continuum-platform-api-server:8080/mcp`), validating it is an `http(s)` URL before use.
- The `workflow-builder.md` agent prompt was updated to always delegate to the agent and to strip a leading `cwf` marker line before the Write hook saves `.cwf` content.

### Flow variables in the Node Outputs dialog

Double-clicking a node in a run opens the Node Outputs dialog. It now has two tabs:

- **Outputs:** the node's data ports and its `$error`, as before. A failed node opens on its error. System keys such as `$variable` are no longer listed as ports. Before this change the dialog offered `$variable` as a port and tried to load it as a table; it also crashed when a node had no outputs at all. Both are fixed.
- **Flow Variables:** a table of every flow variable the node had, with a count on the tab.
  - Each row has its name and value. Objects and arrays open in the JSON viewer.
  - Each row has a source: **Set here**, **Inherited** or **Overrides inherited** (hover to see the inherited value).
  - When two branches brought different values for the same name, a note says which parent's value was used.

The platform stores only what each node set itself (`$variable` in its outputs, from continuum-platform-core 0.0.23). The inherited variables are recomputed in the workbench from the run snapshot by `src/common/FlowVariables.ts`, which follows the orchestrator's `FlowVariableMerger` rules:
- The nearest ancestor wins along a chain.
- Where branches join, the parent on the lower input port wins.

New `FlowVariables` spec. Runs recorded before platform 0.0.23, and workflows that set no flow variables, show an empty Flow Variables tab.

### Removed dead code: Node Repository widget and unused API clients (CONTNM-177)

Nothing visible changes: none of this was bound, imported or called.

- The Node Repository widget (replaced by the Node Explorer) is removed with its factory, view contribution, `NodeRepoExplorer` and `StyledTreeItem`, and the commented-out NodeRepo and Workflow Status bindings in the extension module.
- API clients with no caller are removed: `WorkflowTreeService`, `ExecutionTreeService`, `NodeRepoService`, `WorkflowService.getActiveWorkflows` and `ExecutionService.getActiveExecutionIds`. Their endpoints are removed from the api-server in platform 0.0.23 (or never existed there: `/execution-tree`, `/execution/active`, `/node-repo`).
- `@continuum/core` no longer exports the unused `ITreeItem` and `IExecutionStatus` types.
- `@continuum/core` drops the node-runtime contracts left over from the old in-browser executor, which nothing imported: `AbstractBaseNodeModel`, `AbstractTriggerNodeModel`, `IBaseNodeModel`, `ITriggerNodeModel`, `INodeExecutionContext`, `INodeModelsMap`, `INodePackageExport`, `INodeModelExport`, `IJobData`, `IWorkflowExecutionContext` and `INodeInputs`. It also stops exporting `MimeTypes`, `IPortProps`, `IPorts`, `INodeProgress` and `NodeExplorerItemType`; they stay in the package as parts of `IBaseNodeData`, `IData` and `INodeExplorerTreeItem`. The package now exports only the 20 symbols `workflow-editor-extension` uses. Its own imports no longer go through the package index, and all of them are extensionless. `"type": "module"` is removed from its `package.json` so webpack resolves those paths (in a `"type": "module"` package webpack 5 requires the extension); the compiled `dist` is still ES modules.
- `@continuum/core` is now types only, and its `package.json` lists just what its build needs: `typescript`, `@jsonforms/core` (now `3.7.0`, the version `workflow-editor-extension` uses, instead of a second copy at `3.2.0`) and `reactflow`, all as devDependencies. `reactflow` is imported only for its `Node` and `Edge` types, and `workflow-editor-extension` already depends on it at the same range. Removed: `react`, `react-dom`, `react-icons`, `react-icon`, `crypto`, `@types/node`, `@types/react`, `@types/react-dom`, `copyfile`, `@vitejs/plugin-react`, `typescript-plugin-css-modules`, `eslint`, `@typescript-eslint/parser`, `@typescript-eslint/eslint-plugin`, `eslint-plugin-react-hooks` and `eslint-plugin-react-refresh` (core had no ESLint config and no `lint` script). Its `tsconfig.json` drops the DOM libs and `jsx`.
- `yarn.lock` drops the 87 entries that only those core dependencies pulled in (among them `@jsonforms/core@3.2.0`, `react-icons@4.12.0`, ESLint 8 with `@typescript-eslint` 6, Vite's React plugin with its Babel transforms, and `typescript-plugin-css-modules` with `less`, `sass` and `stylus`), plus the ranges only core requested from entries that stay. No remaining package changes version.
- `@mui/x-tree-view` and `@react-spring/web` are removed from `workflow-editor-extension` (only the deleted widget used them). `yarn.lock` drops them and the packages only they pulled in (`@mui/base@5.0.0-beta.20`, `@mui/utils@6.4.8` and `@react-spring/animated`, `core`, `rafz`, `shared`, `types`); no other package changes version.

## CI

- New `.github/workflows/ci.yml` runs on every pull request and push to `main`: `yarn install --frozen-lockfile --ignore-scripts` then `yarn test` (the specs of `workflow-editor-extension` and `workflow-builder-extension`). `--frozen-lockfile` fails when `package.json` needs an entry `yarn.lock` does not have, so a dependency added without committing the lockfile cannot pass; it does not fail on leftovers, so a removed dependency still passes with its old entries in `yarn.lock`. Image builds and publishing stay in `build-module.yml` and `on-release.yml`.
- `yarn test` also runs the `@continuum/workbench` specs (`continuum-workbench/pwa/*.spec.js`, plain `node --test`, no dependencies).
- Specs run with `node --test` against `tsconfig.test.json` (compiles `src/common` to `.test-out`). `jsdom` is a devDependency because `SvgSanitizer.spec.ts` needs a DOM and fails when jsdom is missing (set `ALLOW_NO_JSDOM=1` to run without it; do not set it in CI). New this release: `SafeEncoding`, `StartWorkflowResult`, `NodeDataResult`, `SvgSanitizer`, `XkcdNameGenerator` and `FlowVariables` specs.

## Upgrade notes

- The workbench is served as a progressive web app: expose it over HTTPS (or `localhost`) for the service worker and install prompt to work. If a reverse proxy sits in front, let `/sw.js`, `/manifest.webmanifest` and `/register-sw.js` through, and make sure the manifest is reachable with the session cookie (it is requested with credentials).
- Pull `projectcontinuum/continuum-workbench:0.0.16`. The image now runs as the `continuum` user; the cluster manager should run the pod as uid 1000 and mount a PVC at `/home/continuum`.
- For the Workflow Builder, ensure an api-server with the MCP endpoint is reachable from the workbench backend and set `CONTINUUM_API_SERVER_MCP_URL` if it is not at `http://continuum-platform-api-server:8080/mcp`.
- The workbench needs continuum-platform-core 0.0.23 or later: the node output endpoint now takes the run's workflow id. Runs whose outputs were stored before platform 0.0.23, or by a feature worker not rebuilt against its worker starter, keep their outputs under the old run id; their node outputs show "Output not available".
- The platform now requires `"version": 1` on every workflow and has no workflow `id`, so this workbench needs the same platform build, and an older workbench no longer works against it. Schedules and runs created before the change cannot be read by the platform: dev and test stacks must delete old schedules and clear old runs, then recreate schedules with this workbench (see the platform release notes). `.cwf` files need no manual edit: opening and saving one in this workbench adds the version (the newest supported, `1` today) and drops the old `id`; a file written by another tool must carry a supported `"version"` (`1` today) or the workbench refuses to open it.
- Dev and test stacks must delete old schedules and clear old runs: schedules and runs created by an earlier workbench stored `<workflow path>/<label>.schedule` as the schedule name and the run's workflow name; they are not matched to their workflow any more (old runs show as a workflow of their own) and nothing is migrated.

## Changes

| PR | Ticket | Summary |
|----|--------|---------|
| #37 | CONTNM-161 | Security: fix shell, SQL, template and header injection; version bump to 0.0.16 |
| #36 | CONTNM-159 | Workflow Builder agent visible to the workbench user; run as `continuum` user |
| #35 | — | Add the v0.0.14 release notes file |
| (this branch) | CONTNM-167 | Add VCS (git) support via Theia plugin host |
| (this branch) | CONTNM-167 | Remove Testing, Debug and Outline widgets |
| (this branch) | CONTNM-167 | Show workflow scheduled runs under scheduled tree nodes |
| (this branch) | CONTNM-177 | Call the platform through typescript-axios clients generated from the OpenAPI specs |
| (this branch) | CONTNM-177 | Remove the unused Node Repository widget, dead API clients, core types and dependencies |
| (this branch) | CONTNM-171 | Node Outputs dialog: Flow Variables tab (own and inherited), system keys no longer listed as ports |
| (this branch) | CONTNM-182 | Node output previews are read by the run's workflow id; api-server client regenerated |
| (this branch) | CONTNM-191 | Thread node id and output id down from the viewer instead of parsing the storage reference |
| (this branch) | CONTNM-191 | Remove the client-chosen workflow `id` (and the SHA-256 helper); write and send the workflow format `version`; api-server client regenerated |
| (this branch) | CONTNM-191 | Node documentation tab title uses the node's display name instead of the id's last segment |
| (this branch) | CONTNM-191 | Double-clicking a preview Node Docs tab pins it again and the preview tab is italic again: the tab selectors use Theia's current `lm-TabBar-*` class names instead of `p-TabBar-*`. The padding rule for the workflow and Node Explorer tab icons (`icons/fa-import.css`) uses the same current class name, so those icons get their padding back. The open options of a docs panel (display name, preview) are built by the pure `src/common/NodeDocsOpen.ts`, so the path from the tree to the tab title is covered by specs |
| (this branch) | CONTNM-191 | The Workflow Runs tree builds a workflow's folders by splitting its name on `/` only (`src/common/WorkflowUriPath.ts`); the dead branch that parsed `s3://`-style URLs is removed. A name with a colon such as `a:b/c.cwf` keeps all its segments instead of its first part being read as a URL scheme, and the Open in Editor, Run and Schedule commands on such a workflow build the file URI from the scheme and the path instead of parsing the name. The folder layout of the tree (collapsed single-child chains, folder ids) is now the pure `src/common/WorkflowFolderTree.ts`; a folder's id comes from its full path, so two top-level folders that each contain a subfolder of the same name no longer share an id (before, one of them showed empty and its workflows could not be reached). "Load more…" on the workflow list now rebuilds the folder tree from all loaded pages, so a folder that the sorted paging split across two pages is one folder again (before, it appeared twice and, with the full-path ids, two rows could share an id); folders and workflows you had expanded stay expanded |
| (this branch) | CONTNM-191 | The run viewer no longer sets `TERMINATED` itself after Terminate: the status comes from the live update, with a read-back of the run record (`src/common/AwaitFinalStatus.ts`) as fallback for a run that publishes nothing |
| (this branch) | — | Display loop iteration counts from structured runtime fields, not progress-message wording; api-server client regenerated |

### Loop nodes in the workflow editor and viewer

The workbench now supports loop nodes — a container that wraps member nodes running repeatedly until their condition evaluates to false. This covers the end-to-end canvas rendering, properties dialog, run display, and builder support for writing conditions visually or as raw CEL.

- **Canvas rendering**: Loop boxes use a dark, translucent, theme-coloured fill and dashed rounded border. Their header shows the title, a bordered condition pill with the full expression on hover, the iteration limit, central status presentation, and an editor settings button. A collapsed loop shows its member count and a larger expand control; an expanded loop shows compact carried-value chips in a horizontally scrollable row when run data and source attribution are available, with member nodes kept below the run summary. Nested loops use a progressively stronger tint of the theme's accent colours, while loop-scope wires use a brighter dashed accent unless central run-status colors apply. Collapsed crossing edges attach to the nearest left or right box edge without changing saved connections.
- **Loop movement and conditions**: Moving a member beyond any box edge unparents it without changing the saved loop size or shifting it away from the mouse drop point, including when it came from nested loops. Explicit resize updates the box live while dragging and continues to enforce member bounds. The selected Loop's subtle corner controls stay visible while larger transparent grab areas ease resizing. The LOOP label uses bold monospace styling, and deeper loop tints increase only gradually. CEL-only expressions have a visible canvas badge. A negated single comparison can open in the builder when the parser preserves its equivalent comparison operator. Validation requests include default editor-only selection, dragging, and absolute-position fields.
- **Loop editing**: Dropping the Loop palette item creates a Loop node. Dropping or moving nodes into and out of expanded boxes updates their parent membership and relative positions; loop boxes cannot be connected as graph endpoints, and cross-boundary cycles are refused. Loop boxes can be resized while keeping their members inside the container, and deleting a loop asks whether to delete or keep its members. Collapse and expand controls update saved loop state, hide members, and reattach crossing edges in the display without changing stored connections.
- **Loop properties dialog**: Double-clicking a loop opens a two-mode editor — CEL text mode (Monaco-based) or a visual query builder for supported comparisons, nested `and`/`or` groups, and group negation over flow variables. Editing in CEL mode stays in that mode; empty conditions remain editable with a required-condition message. CEL-only expressions show why the builder is unavailable, and replacing one requires confirmation.
- **Loop condition builder**: Builder-compatible CEL conditions open in visual mode; other conditions open in CEL. The builder loads on demand with loading and error feedback. Conditions are validated against the current edited workflow (debounced 500 ms), with issues and service availability shown in the dialog.
- **Loop editor interaction and theme**: Native double-clicks open properties for standard nodes and Loop nodes; node dragging starts only after a small pointer movement. The visual condition builder uses Theia theme colours in dark and light mode. Loop resize handles remain visually small while transparent corner and edge hit areas make them easier to grab without covering header actions.
- **Run display**: Loop nodes use the shared node status label, badge, and colour presentation. While running and after completion, iteration counts are displayed from the structured `iterationCount` and effective `maxIterations` runtime fields; the configured maximum remains a separate editor/header setting. Progress messages are retained as explanatory detail and are never parsed to reconstruct counts, so runs without structured counts do not get an inferred count label. Successful completion reads `Finished after N iteration(s)` with correct singular grammar; backend warning and failure details are retained. Expanded loops also show attributed carried values from the current run snapshot. Carried values apply at loop entry members; their available values then propagate to internal children with normal parent precedence. Unrelated loop scopes remain independent.
- **Loop dialog and canvas polish**: The condition editor renders from its JSONForms UI-schema options. Portless Loop boxes expose no user-connectable handles; collapsed edges use invisible display-only anchors, while edges crossing expanded boxes remain visible above the box background and below member nodes. Expanded run-view boxes retain stored dimensions and grow as needed to contain their members.
- **Build fix**: Fixed TypeScript compilation issues in the Loop canvas hook and Flow Variables snapshot typing.
- **Workflow Builder agents**: Both prompt twins (`claude-code/workflow-builder.md` and `WorkflowBuilderPrompt.ts`) now include a loop reference section — nodeId `org.projectcontinuum.core.builtin.Loop`, required properties (condition, maxIterations, onLimit, onNonBooleanResult), CEL semantics, available libraries, limits, examples, and validation rules.
- **Dependency**: Added `react-querybuilder` ^8.28.0 to `workflow-editor-extension/package.json` for the visual condition builder. The common condition adapter uses its CEL parser/formatter; LoopConditionBuilder is the only UI component that imports the builder.
- **History gauge in the workflow viewer**: the top-right corner of a run's viewer shows a circular gauge of `historyEventCount / historyEventLimit` from the orchestrator's live updates (green up to 50 %, yellow above 50 %, red above 80 %; the tooltip shows the numbers). It appears once the first update with these fields arrives; a run opened from the history list before then, or from an older orchestrator, shows no gauge.
- **Not requested node status**: nodes left out of a partial run are shown as "Not requested" (muted, dimmed, no badge icon).

**Full diff:** `release/0.0.14...HEAD` (53 files changed, 2451 insertions, 381 deletions)
