# omnifocus-mcp

A personal, opinionated MCP server: OmniFocus for GTD task and project management now, a DEVONthink proxy (PARA-filed supporting documents) as a later backend, served from an always-on Mac mini to other devices on the network.

## Testing

- Every behaviour ships with a test; a change is done when `npm run typecheck` and both test suites pass.
- Prefer real collaborators to test doubles, because a double tests the double. When a real dependency cannot exist where a test runs, that test stays out of that environment instead of running against a fake.
- Two suites, split by what they need:
  - `npm test` runs anywhere, GitHub Actions included: a real MCP client against the real server process for everything that stops short of OmniFocus (tool list, schemas, input validation), plus logic that needs no app.
  - `npm run test:omnifocus` runs only on a Mac with OmniFocus open: the same client and server, with real `osascript` calls into the real OmniFocus.
- Every test must be able to fail. Assert both sides of a filter: what it returns and what it leaves out. A loop of assertions over a result that may be empty proves nothing.
- OmniFocus holds live data, so the OmniFocus suite builds its own fixture (a marked folder, projects, tasks and a tag), asserts exact results against it, and deletes it afterwards, even when tests fail. Tests write only to objects carrying the fixture marker.
- Writing to DEVONthink from a test needs the owner's go-ahead first.

## Design

- Follow SOLID, DRY, KISS and YAGNI. Build what the current round needs; leave a seam for known future work and build that work when its round comes.
- Use the foundational design patterns (catalogue: https://refactoring.guru/design-patterns/catalog) where the problem calls for one, and name the pattern in the code.
- Before adding or changing functionality, read `docs/design.md`: the decisions already made and why. Record new decisions there.

## Subagents

- The main session designs, writes the spec, and reviews the result against this file before reporting it done. Reviewing tests means reading each one and asking what broken implementation it would still pass; a green run alone is not a review.
- Delegate the build to a Sonnet subagent with a spec that carries the verified API facts, so it starts warm.
- Use a Haiku subagent for bulk mechanical work: wide lookups, repetitive checks, long test runs.
- Keep small jobs in one agent; each hand-off costs a brief and a cold start.
