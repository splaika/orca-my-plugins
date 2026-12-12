# Build plan

How the plugin gets built: what each phase delivers, what it leaves out, where its code lives,
what it promises the rest, how it is proven, and what has to be answered first. This file
describes the current plan only; when the plan changes, the text changes with it.

What is built is what `main` holds; this file is the plan for the rest. When a request becomes
phases here first, and who reads and approves them before any worker is sent, is in
`.claude/rules/orchestration.md`.

## 1. Ground rules

1. The plugin is written in this repository. It ships no executables, no code from other tool
   repositories and no runtime npm dependencies: the fonts, the rasteriser and the diagrams are
   the plugin's own. What comes from workbench is not the plugin's: the version workflows
   (`.claude/rules/git-workflow.md`, *Versions*) and the base of `assets/draw-images.ps1`
   (`CLAUDE.md`, *Structure*).
2. The plugin reads the vaults the person added and writes nothing to them. Its only writes are
   the vault list and what the panel remembers (the persisted atoms of `src/panel/state.ts`),
   in the plugin's own storage, and, in a development folder only, the pictures of its own
   `cache/` folder: an installed copy writes nothing there.
3. Nothing leaves the machine and nothing is downloaded: a README badge is drawn from its
   address, never fetched.
4. The repository is public and holds nothing of any vault it is used on: no note names, paths
   or contents, in code, tests, fixtures, commits, pull requests or a capture attached to one.
   Every fixture is invented.
5. One plugin, one panel (`notes`) and one worker. The access list is `storage:own`; a phase
   that needs more stops and asks.
6. Every text the panel shows is in every language of `src/panel/i18n.ts`.
7. No phase writes the version: who does, and what the catalog does with a released one, is in
   `.claude/rules/git-workflow.md` (*Versions* and *This repo*).
8. Git as `CLAUDE.md` says.

## 2. What the host allows

Facts about Orca the design is built on. A phase that finds one of them wrong, or a new one,
corrects this list in its pull request. A fact `CLAUDE.md` already tells is linked here, not
told again.

- A panel imports only `orca` and relative files; there is no bundler and no Node. What that
  leaves to the worker is in `CLAUDE.md`, *Structure* (`src/protocol.ts`).
- A components panel has no DOM and no CSS: a view is built from Orca's components only.
- What Orca's `Image` and `Markdown` show, and what `Markdown` does with images, links, task
  lines and line breaks, is in `CLAUDE.md`, *Structure*. Besides, `Image` never shows a web
  address, and `Markdown` refuses a text over 16 KiB.
- Orca's tones are four: a color of its own is a picture the worker draws.
- What Orca does with a plugin loaded as a development folder, on a write inside it and past
  its limit of entries, is in `CLAUDE.md`, *Where the plugin runs from*.
- Loading a plugin that runs code needs the owner's approval (`CLAUDE.md`, *Loading the
  plugin*), and so does every later change to its access list. Unit tests, `plugin check` and
  `plugin validate` need none.
- `orca plugin shot --scenario` draws inside Orca's window: what it needs of it is in
  `CLAUDE.md`, *Captures*.

## 3. Shape of the plugin

Where the code lives, module by module, is in `CLAUDE.md`, *Structure*. This section holds what
a plan adds to it: how phases stay out of each other's files, and the promises they may not
break.

**How phases stay out of each other's files.** A phase adds files and adds lines; it rewrites
none of another's.

| What a phase adds | Its own files | The lines it adds elsewhere |
| --- | --- | --- |
| A kind of segment | a reader in `src/markdown/`, a drawer in `src/panel/segments/` | its member of `Segment` (`src/markdown/types.ts`), its line in `src/markdown/segments.ts` and in `src/panel/segments/segment.tsx` |
| A view | `src/panel/views/<view>.tsx`, `src/panel/actions/<view>.ts` | its atoms in `src/panel/state.ts`, its segment of the band in `src/panel/panel.tsx` |
| A request | a module in `src/worker/` | its entry in `src/protocol.ts`, its handler in `src/worker/worker.ts` |
| A text | | its key in every table of `src/panel/i18n.ts` |

Two phases that land in a row conflict only in those added lines, and the conflict is resolved
by keeping both. A phase that has to rewrite a shared module (the shell, `state.ts`, the loop of
`segments.ts`) says so in its **Files**, and no other phase runs beside it.

### Contracts every module relies on

What `CLAUDE.md`, *Structure*, says of a module is a promise too: that `src/markdown/` is pure
and `noteSegments` the one way a note becomes segments, what `src/panel/state.ts` and
`src/panel/actions/` hold and import, how a view renders, and when `src/worker/cache.ts` writes.
The table adds what it does not say.

| Module | Promise |
| --- | --- |
| `src/protocol.ts` | The only contract between panel and worker: request names start with `vaults.` or `notes.`, and the panel words a worker error from its code (`WORKER_ERRORS`). |
| `src/markdown/` | A segment carries data, never a component. |
| `src/panel/segments/` | A drawer renders as a view does, and takes its segment and, to color a heading, the index of its section: nothing else of the note. |
| `src/worker/vault-list.ts` | The only reader of the vault list, and the guard of what the panel may reach. |
| `src/worker/vault-index.ts` | A vault's tree and files, kept while a watcher says when the disk changes; without a watcher, read on every request. |
| `src/worker/cache.ts` | The only writer of `cache/`. |

## 4. How a phase is proven and merged

The roles, what a phase is and what waits for the owner are in `.claude/rules/orchestration.md`.
In this repo:

**Done** means, besides the independent review the rule asks for, all of:

1. `npm run typecheck`, `npm test`, `npm run check` and `npm run validate` pass. The job
   `checks` runs the first three on the pull request; the output of the fourth goes in it.
2. A capture from `orca plugin shot`, looked at by whoever took it: the tests can pass with a
   blank panel.
3. A real run on a vault, where the phase changes what a note shows or how a vault is read:
   the plugin loaded from a clean copy of the branch (`CLAUDE.md`, *Where the plugin runs
   from*), by the owner or with the owner there.

**Where the plugin runs while a plan is built.** Before the first worker is sent, the
coordinator moves the owner's plugin from the repository's checkout to a clean copy of `main`
outside the repository; after each merge it extracts `main` into that copy again; and when the
last phase is merged and its worktrees are removed, the plugin goes back to the checkout. The
why and the steps are in `CLAUDE.md`, *Where the plugin runs from*. Each move is the owner's to
approve.

**Live checks run one at a time.** Unit tests, `check`, `validate` and scenario captures run in
any worktree with no approval. A branch is loaded into Orca one at a time, after the review,
from that clean copy with the branch extracted into it, by the coordinator.
Why only one is in `CLAUDE.md`, *Loading the plugin*.

**What waits for the owner here**, beyond the common rule.

- Approving the plugin in Orca, with its access list shown (`CLAUDE.md`, *Loading the plugin*).
  A phase that needs more than `storage:own` stops.
- A pull request that releases a version reaches the catalog (rule 7 of section 1).

**On real vaults.** A live run reads the owner's vault and writes nothing to it. Note names,
paths and contents never reach the repository, a commit, a pull request or a capture attached
to one: captures for a pull request come from the scenarios of `src/panel/panel.check.ts`,
whose vaults are invented.

## 5. Spikes

A spike delivers yes or no with the proof, and what changes if the answer is no. Spike code is
thrown away; an answered spike moves to the second table with what follows from it.

### Open

| Id | Question | Before | If no |
| --- | --- | --- | --- |

None is open.

### Answered

| Id | Question | Answer | What follows |
| --- | --- | --- | --- |

None yet.

## 6. Phases

### Phase 0. Modules

**Scope.** The three files that held almost everything (`src/panel/panel.tsx`,
`src/panel/markdown.ts`, `src/worker/worker.ts`) split into the modules of `CLAUDE.md`, *Structure*,
with no change to what the plugin does; this file; and the checks and the live-check procedure
of `CLAUDE.md`.

**Out.** Any feature. Any change to a request, a text, a persisted key or the manifest.

**Files.** `src/markdown/*`, `src/panel/{panel.tsx,state.ts,ui.tsx,actions/*,views/*,segments/*}`,
`src/worker/{worker,vault-list,vault-index,cache,scenes,notes,open}.ts`, `package.json`,
`docs/plan.md`, `CLAUDE.md`, `.claude/rules/git-workflow.md`.

**Contract.** Section 3.

**Accepted when.**
- The four checks pass with the tests that passed before, moved beside their modules and none
  rewritten.
- A test fails when a module of `src/markdown/` imports anything but the files beside it.
- The owner's panel reads a vault as it did.

**Spikes.** None.

**Risks.** A refactor of this size hides a dropped line; the code was moved by line ranges, not
retyped, and the panel's tests mount every view.

### Next

No phase is planned. A request too large for one pull request becomes phases here first.

## 7. Task graph

```mermaid
graph TD
  PLAN[Plan approved] --> P0[0 Modules]
```

Every phase node stands for the same chain: implementer, reviewer, fixer until the reviewer
approves, live check, merge, report.

| Wave | In parallel (at most four workers) | Waits for the owner |
| --- | --- | --- |
| Now | 0 | the panel read on a real vault |

At the end of each phase the owner gets: what went in, the proof (check output and capture),
what was not verified, the problems found and what comes next.
