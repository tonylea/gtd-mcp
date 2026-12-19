# Design decisions

Decisions already made, with the reason for each. Change one only with the owner's agreement, and update this file when you do.

## Shape of the server

- **Backends as modules.** Each backend registers its own prefixed tools (`omnifocus_*`, later `devonthink_*`) through the list in `src/server.ts`. Reason: the DEVONthink proxy arrives later as a second entry in that list, and cross-system tools can sit above both.
- **Server construction is separate from transport.** Reason: stdio serves local use now; a Streamable HTTP entry point for the always-on Mac mini is added later against the same `buildServer()`.
- **stdio only for now.** Reason: YAGNI. HTTP, and the token auth it needs, is built in the round that needs it.

## Talking to OmniFocus

- **Omni Automation through `osascript`.** One script per tool call, filtered and serialised inside OmniFocus, returned as JSON. Reason: it is the API Omni maintains, and one round trip per call keeps it fast.
- **Arguments travel as JSON data.** They are never escaped into script source. Reason: other OmniFocus MCP servers that interpolate escaped strings have shipped injection bugs.
- **One call at a time.** OmniFocus answers Apple Events on a single thread; concurrent calls produce `-1712` timeouts.
- **Timeouts belong to AppleScript's `with timeout`.** The Node side never kills a running `osascript`. Reason: a killed call leaves a blocked queue inside OmniFocus that only restarting the app clears.
- **Writes are never retried.** Reason: a timed-out write may have partly applied, so a retry can duplicate it.

## Scale

- **Sized for one caller.** The owner, at most alongside one scheduled Claude Desktop task. The in-process `SerialQueue` is all the concurrency control this needs: no cross-process lock, queue cap or cancellation.

## Tools

- **A small set of task-shaped tools in GTD terms**, with bounded output (default limits, lean fields) and stable ids. Reason: a full database dump overflows a model's context, and ids make follow-up calls unambiguous.
- **`omnifocus_remove_test_fixtures` is not flagged destructive.** It deletes only objects whose names start with the test-fixture marker, which are only ever test resources, so it carries `destructiveHint: false`. Reason: an interrupted test run leaves the fixture in OmniFocus, it syncs to every device, and a device without this repo needs a way to clear it. The marker and the sweep live in `src/omnifocus/testFixtures.ts`; building the fixture stays in test support.

## Build and install

- **Development runs the TypeScript directly; the installed server runs compiled output.** `npm run build` compiles `src/` to `dist/`, and the `omnifocus-mcp` command points at `dist/stdio.js`. Reason: Node does not strip types from files under `node_modules`, and a manual build means the installed server changes only when it is rebuilt, not on every edit.
- **`npm run test:build` runs the contract tests against the built server**, so a broken build is caught before it is installed. Setting `MCP_SERVER_ENTRY` points either suite at any entry file.
- **Distribution will be a Homebrew formula in the owner's own tap**, for install and update. Not built yet. A formula, not a cask, because this is a Node command-line tool and casks are aimed at prebuilt apps and binaries; the firm requirement is that it is the owner's tap. Reason it is recorded now: the server must never depend on running from a repo checkout.

## Writes

- **Commands and queries are separate programs** (`gtdCommands.ts`, `gtdQueries.ts`). A command returns only the id it wrote; the tool reads that object back through the query side, in the same OmniFocus call, and returns it. Reason: the caller sees what OmniFocus saved, and the read shape is defined once.
- **Validate everything, then mutate.** A command resolves every id and checks every rule before its first write, so a failed call changes nothing.
- **No delete tools.** Tasks, projects and tags are dropped, never deleted. Reason: an LLM-driven delete cannot be undone, a drop can. Folder status exists in OmniFocus but is not exposed yet.
- **Project type is one field**, `parallel`, `sequential` or `singleActions`, in reads and writes. Reason: OmniFocus stores two booleans whose both-true combination behaves inconsistently.
- **Schemas are strict.** An unknown field is a validation error. Reason: with the default, a misspelt or retired field was silently dropped and the write went ahead without it.
- **Marking reviewed sets the last review date to now** and lets OmniFocus compute the next one from the project's interval.
- **The CI-safe test suite starts the server with a `PATH` that holds only Node**, so `osascript` cannot be found. Reason: a contract test whose input unexpectedly passed validation once created a real project in the owner's database.
