# gtd

An MCP server for running Getting Things Done from Claude, or any MCP client. Today it works with your OmniFocus database on a Mac; other systems will join it, which is why it is named for the method and its tools are prefixed by system (`omnifocus_*`). Omni Group does not ship one, so this fills the gap.

It is personal and opinionated: the tools are shaped around Getting Things Done (inbox, next actions, contexts, weekly review) and not around mirroring OmniFocus's whole scripting API.

## Actions

"Read" tools change nothing. "Write" tools change OmniFocus and answer with the object as OmniFocus reports it afterwards.

### Tasks

| Tool | Access | What it does |
| --- | --- | --- |
| `omnifocus_list_tasks` | read | Lists tasks. Defaults to next actions (tasks you can act on now). Filters: `availability`, `inbox`, `flagged`, `projectId`, `tagId`, `dueBefore`, `search`, `limit`. |
| `omnifocus_get_task` | read | Returns one task with its note, estimate, completion date, parent and subtasks. |
| `omnifocus_create_task` | write | Captures a task. With no destination it lands in the inbox; otherwise in a project or under a parent task. Sets note, flag, due and defer dates, estimate and tags. |
| `omnifocus_update_task` | write | Changes name, note, flag, dates or estimate, and adds or removes tags. Only the fields supplied change; `null` clears a date or the estimate. |
| `omnifocus_complete_task` | write | Marks a task done. |
| `omnifocus_drop_task` | write | Drops a task that will not be done. It stays in history. |
| `omnifocus_reopen_task` | write | Returns a completed or dropped task to active. |
| `omnifocus_move_task` | write | Moves a task into a project, under another task, or back to the inbox. Subtasks move with it. |

`availability` selects which tasks count:

| Value | Meaning |
| --- | --- |
| `available` (default) | Next actions: not blocked, not deferred, not done |
| `remaining` | Everything not completed or dropped, including blocked and deferred |
| `completed`, `dropped` | History |
| `any` | All of the above |

A task that has subtasks is reported as blocked, so next actions show the subtasks and not the parent.

### Projects

| Tool | Access | What it does |
| --- | --- | --- |
| `omnifocus_list_projects` | read | Lists projects with folder path, type, review date and task counts. Filters: `status`, `reviewDue`, `stalled`, `limit`. |
| `omnifocus_get_project` | read | Returns one project with its note, defer date and review dates. |
| `omnifocus_create_project` | write | Creates a project, at the top level or in a folder, with a type, note and dates. |
| `omnifocus_update_project` | write | Changes name, note, status, type, folder or dates, and marks the project reviewed. |

- **Status** is `active`, `onHold`, `done` or `dropped`.
- **Type** is `parallel` (any task can be done next), `sequential` (tasks in order) or `singleActions` (a list of unrelated actions).
- **Stalled** means active with no available task: the project needs a next action.

### Weekly review

Each project carries a next review date. The review worklist comes from existing tools:

| Step | Call |
| --- | --- |
| Projects due for review | `omnifocus_list_projects` with `reviewDue: true` |
| Stalled projects | `omnifocus_list_projects` with `stalled: true` |
| Inbox to clear | `omnifocus_list_tasks` with `inbox: true` |
| Mark a project reviewed | `omnifocus_update_project` with `markReviewed: true`, which moves its next review date on by the project's own review interval |

### Folders

| Tool | Access | What it does |
| --- | --- | --- |
| `omnifocus_list_folders` | read | Lists every folder with its full path from the top. |
| `omnifocus_get_folder` | read | Returns one folder. |
| `omnifocus_create_folder` | write | Creates a folder, at the top level or inside another. |
| `omnifocus_update_folder` | write | Renames a folder, or moves it into another folder or to the top level. Its contents move with it. |

### Tags

| Tool | Access | What it does |
| --- | --- | --- |
| `omnifocus_list_tags` | read | Lists every tag (GTD contexts) with its status, parent and how many available tasks it holds. |
| `omnifocus_get_tag` | read | Returns one tag. |
| `omnifocus_create_tag` | write | Creates a tag, at the top level or nested under another. |
| `omnifocus_update_tag` | write | Renames a tag, nests it or moves it to the top level, or sets its status to `active`, `onHold` or `dropped`. |

### Maintenance

| Tool | Access | What it does |
| --- | --- | --- |
| `omnifocus_remove_test_fixtures` | write | Deletes what an interrupted run of this project's test suite left behind: objects whose names start with `omnifocus-mcp-fixture`. It deletes nothing else. |

## Things you can ask

- "What's in my OmniFocus inbox?"
- "Add 'Call the plumber about the leak' to my inbox, flagged."
- "Move that into the Kitchen project and tag it Calls."
- "Show my flagged next actions due before Friday."
- "Which projects are due for review? Mark the first one reviewed."
- "Which active projects are stalled?"
- "Put the Garden project on hold and make it sequential."

## How it behaves

- **Nothing is permanently deleted.** Tasks, projects and tags are dropped, which keeps them in history, and a dropped task can be reopened. The one exception is the maintenance tool, which only removes test fixtures.
- **Writes are checked before they change anything.** An unknown id, or a move that would put something inside itself, fails with nothing changed.
- **Unknown fields are rejected, not ignored**, so a misspelt field cannot silently do nothing.
- **Bounded results.** List tools return at most `limit` rows (default 50, maximum 500) and a `total` of how many matched, so a large database cannot flood the conversation.
- **Stable ids.** Every row carries an `id` that follow-up calls use, so nothing is addressed by name.
- **One call at a time.** OmniFocus handles scripting requests on a single thread, so the server queues calls. Expect roughly a second per call on a few hundred tasks.
- **Clear errors.** An unknown id fails with a message naming it, such as `Task not found: abc123`.

## Requirements

- macOS with OmniFocus 4, running
- [Homebrew](https://brew.sh), which brings Node.js with it

## Install

```sh
brew tap tonylea/tap
brew install gtd-mcp
```

This installs the gtd MCP server. Register it with your client below, and the client starts it when needed. Each release updates the formula, so `brew upgrade gtd-mcp` picks up new versions.

Register it with Claude Code:

```sh
claude mcp add --scope user gtd -- gtd
```

Or with Claude Desktop, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "gtd": {
      "command": "gtd"
    }
  }
}
```

The first call makes macOS ask whether the host app (your terminal, or Claude) may control OmniFocus. Allow it; the setting lives under System Settings > Privacy & Security > Automation.

## Development

Developing needs Node.js 24 or later. Node runs the TypeScript sources directly, so there is no build step while developing.

To run a local checkout as the `gtd` command in place of the Homebrew one, run `brew unlink gtd-mcp`, then `npm run build` and `npm install -g .`. The global install links to the checkout, so after pulling changes `npm run build` is all that is needed. `brew link gtd-mcp` switches back.

| Command | What it does |
| --- | --- |
| `npm start` | Runs the server over stdio from source |
| `npm run typecheck` | Type-checks sources and tests |
| `npm test` | Tests that need no OmniFocus, safe for CI |
| `npm run test:omnifocus` | Tests against the real OmniFocus on this Mac |
| `npm run build` | Compiles to `dist/`, which is what the installed command runs |
| `npm run test:build` | Builds, then runs the CI-safe tests against the built server |

The OmniFocus suite creates a small fixture in your database (a folder of projects and tasks, an inbox task and tags, all named `omnifocus-mcp-fixture-…`), tests against it, and deletes it afterwards. It syncs to your other devices while the suite runs. If a run is interrupted, the next run clears the leftovers, or call `omnifocus_remove_test_fixtures` from any connected client.

The rules for working in this repo are in [`CLAUDE.md`](CLAUDE.md), and the decisions behind the design, with their reasons, are in [`docs/design.md`](docs/design.md).
