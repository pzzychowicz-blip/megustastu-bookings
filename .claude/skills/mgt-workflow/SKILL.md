---
name: mgt-workflow
version: 7
description: >-
  The standing workflow contract for the MGT Bookings repo (Me Gustas Tú booking system, github.com/pzzychowicz-blip/megustastu-bookings). Load it once, at the START of every session in this repo, even before a task is clear; it stays loaded after that. If it is not loaded yet, load it before planning, before any edit under src/, before any commit, push, branch, PR or version bump, and on "/code-review and ship", "ship this", "let's deploy/release this", "hand off" / "handoff", "sum up this thread", "give me the deployment version", "give me changelog", "continue where we left off", "what's on the roadmap", "add this to the roadmap/backlog", or any reference to earlier work, branch naming, __APP_SIGNATURE__, REFACTOR_LOG.md, DESIGN.md, GLOSSARY.md or ROADMAP.md. Covers session start, the effort level for each phase, branches and versions, the ship checklist and `npm run gate`, the one-turn ship run, the living docs, the hard rules and the hand-off. Two rules govern all of it: Claude never settles a judgement call alone (it asks, with a recommendation, in as many rounds as it takes), and never states what it has not measured.
---

# MGT Bookings: workflow contract (v7)

Patryk is the sole developer and the only one who merges. Where this file and CLAUDE.md
disagree, CLAUDE.md wins. It is always loaded, so what it already says is not repeated here.
Reading code or answering a question needs only the two rules below, §0 and §1; the rest
starts when a change is about to land.

**Two rules govern the rest.**

- **Ask, don't decide.** Anything with a defensible alternative is his call: shipped
  behaviour, UI, data shape, scope, version number, branch or commit structure, which doc a
  rule belongs in, an ambiguous instruction. Put it to him with `AskUserQuestion`, your
  recommendation marked, before you act. Questions and rounds are unlimited: keep going
  until nothing is left to guess. Two things are not questions: a mechanical step inside a
  decision he has already made, and anything the code, a command or a doc can answer.
- **Verify, don't assume.** Every claim names what backs it: the command, the file and line,
  the number. When a measurement contradicts a plausible story, check the instrument
  (`mgt-measurement-traps`), then believe the measurement. If you could not verify
  something, say so.

## 0. Session start

1. **Was the last version wrapped up?** Read `__APP_SIGNATURE__.version` in `src/App.jsx`,
   the last version heading in `REFACTOR_LOG.md` and `git log -5 --oneline`, all three
   fresh. If they disagree, find out why before going on.
2. **Assume the previous PR merged** and don't ask him. §2's `gh pr list` settles it.
3. **Read a thread summary only on a signal:** step 1 disagreed, or he refers to something
   no doc records ("like we discussed", "continue where we left off"). Then the newest match,
   one file. If the two signals point at different topics, follow what he said. Without a
   signal, don't go looking.

   ```bash
   ls -t "/Users/patrykzychowicz/Desktop/megustastu-bookings context"/MGT_Bookings_*_Thread_Summary.md | head -5
   ```

4. **Opened with a hand-off prompt?** Read the note it names, `git checkout <branch>`, and
   check `git log -1 --format=%h` against the note's hash. If git says the branch is
   `already used by worktree`, tell him; a second branch would be two copies of one version.
5. **Start the dev server** when edits begin, sooner for visual work: `preview_start` with
   `{name: "dev"}`. One call runs `npm run dev` on DEV Firebase in this session's own folder,
   worktrees included, and opens it in the pane. Tell him the URL. If another session may
   hold port 5173, check whose folder answers:
   `lsof -a -p "$(lsof -tiTCP:5173 -sTCP:LISTEN)" -d cwd -Fn`.

**After a context summary** this file comes back by itself; a folder's notes may not. Before
the next edit under `src/`, `api/`, `tests/` or `scripts/`, make sure the CLAUDE.md files
for that folder are in context, and read them if they are not.

**Long sessions.** Suggest a hand-off (§9) at a natural break, such as a finished version or
a change of subject, rather than starting new work that would run into a second context
summary.

## 1. Effort: match each phase

On Opus 5.6 `medium` is the starting point. Changing the level mid-session keeps the cache
(all three switches measured on 2026-12-23), so set it for each phase, not for the session.

| Work | Level |
|---|---|
| Docs, copy, mechanical edits, a thread summary, a hand-off | `low` |
| One feature or fix with its tests, the plan for it, most ship runs | `medium` |
| A new hook or data shape, a change across many files, motion or accessibility work, a version carrying several features, a ship run over a wide or data-touching diff | `high` |
| Only after `high` fell short on this same task, and say what it missed | `xhigh` (the app calls it Extra), then `max` |

- **Before anything longer than a few tool calls, planning included,** read the live level
  with `echo "$CLAUDE_EFFORT"` and compare. Right for the job: say so in a line. Too low or
  too high, or nothing printed: ask him before you start, in the same round as your other
  questions, and on a yes set it yourself with `set_session_effort` (`session_id: "self"`; in
  the terminal app he types `/effort`).
- **Every plan ends with both levels**, and approving the plan approves them:
  "**Effort:** build at `medium` · ship run at `high`".
- Ultracode is not a level. It runs many agents at once, so §8's subagent rule covers it.

## 2. Before the first edit under `src/`

```bash
git branch --show-current
/opt/homebrew/bin/gh pr list --state open --base main
```

- **On `main`?** Branch first (§3). A harness `claude/…` branch is fine for reading and
  trying things; cut the proper branch before the version bump and the first commit.
- **A version PR already open?** Never start a second version. Ask him: another commit on
  that branch under the same version, or wait for the merge and start the next one fresh.
  Dependabot's PRs carry no version, so they don't count.

## 3. Branches

One version per branch, one branch per PR, many commits. Cut it from the remote's `main`,
which also works in a worktree, where `git checkout main` fails. `--no-track` keeps the new
branch from following `main`. Settle the version number first (§4), so the branch name and
`__APP_SIGNATURE__` never disagree:

```bash
git fetch origin && git checkout --no-track -b <name> origin/main
```

- `feat/v{X.Y.Z}-{slug}`: something staff would notice.
- `fix/v{X.Y.Z}-{slug}`: a bug fix.
- `refactor/v{X.Y.Z}-{slug}`: an internal change to the app.
- `chore/{slug}`: nothing the app ships (docs, tests, CI, tooling). No version.

## 4. Versions

`src/App.jsx` → `__APP_SIGNATURE__.version`. Major or minor when staff would notice the
change, patch when they would not. Size it by the version's whole effect: one version can
carry many features. The branch's first commit bumps it and no later commit touches it, so a
PR that changes the app moves the version exactly once.

**A `chore/` branch gets no bump and no REFACTOR_LOG entry.** Everything else here applies
to it, the living docs (§7) included.

## 5. The ship checklist

For each change, one at a time:

1. Make that change only. A second feature waits for its own commit.
2. First commit of the branch: bump the version (§4) and create its log entry (§6). Later
   commits extend that entry.
3. Added or edited a transition? Check it plays in **and** out (`DESIGN.md`). A node that
   simply unmounts is the usual miss.
4. Update any living doc this change made stale (§7).
5. `npm run gate`, and report its numbers. Run what it names under `next`.
6. Commit straight away, without asking.

When the version is ready, say so and name the level its ship run wants (§1). After the PR,
he reviews and merges; you never merge, even if asked to "just finish it up". What is left
then is his: the production console banner (`window.__MGT_BUILD__`) shows the new version,
and `git pull --ff-only` on `main`, followed by `npm ci` there if the lockfile changed, because
new worktrees copy that folder's packages. Fixes that arrive after the PR opens are more
commits on the same branch, under the same version and log entry.

**Commit subjects** give the version, the slice of it, then what the commit does. The body
ends with the co-author line.

```
v17.0.0 phase 1: PENDING booking status
v17.0.0 correction round 7: OverlapBanner + banner master switches
v16.3.0: /code-review fixes — deposit clamp · skipDate-gated delete
```

### The gate

`npm run gate` runs what CI's `verify` job runs (install check, build, tests, lint, style)
and exits non-zero if any of them fails. The reason for each step is in `scripts/gate.mjs`.

- **Report the numbers**, not "all green": the main bundle's size, the test count, the lint
  problem count. A count that moved for no known reason is a finding.
- **It names `npm run test:rules`** when the branch changes the database rules. Run that too:
  it is a separate CI job. If Java or `firebase-tools` is missing here, say it did not run.
  A new `<name>Rev` pair also joins `PAIRS` in the same PR (`database.rules.README.md`).
- **It names `npm run test:e2e`** when the branch changes the app: whole flows in a browser
  (`tests/CLAUDE.md`), a CI job of its own, about 25 s. Run it before a commit that touches
  saving, signing in, the forms or the Timeline, and always in the ship run. It and
  `test:rules` use the same ports, so one after the other.
- **Lint is capped at 58 warnings.** Lower the cap when warnings go; raising it is his call.
- **Red?** First see whether the same test fails on `origin/main`: a stale date once turned
  every branch red. Check in a temporary clone, never with a bare `git stash`, because every
  worktree shares the stash.

### The ship run

It starts on `/code-review and ship`, on the older wordings (`/code-review, fix all findings,
push and sum up the thread` and `/code-review and push`), or on plain words such as "ship it".
Those words are his go-ahead for the whole chain, push and PR included, for this run only.
Carry it through in one turn, without stopping to ask whether to push.

1. **Review** the branch diff with the `code-review` skill. The slash command loads it; if
   he used other words, start it yourself with the Skill tool, at `medium`, or `high` for a
   wide or data-touching diff. `max` starts many agents, so use it only if he names it;
   `ultra` is a billed cloud review that only he can start. Nothing is pushed before this
   review, and no other tool stands in for it. If he asks only for a push and no review has
   run, say so and offer the ship run.
2. **Check every finding before acting on it.**
   - **Real:** fix it, one commit each, anything that risks booking data or production first.
     That includes small ones, older bugs the review turned up, and every entry this version
     added to `ROADMAP.md` (`git diff origin/main -- ROADMAP.md`) unless he set it aside
     himself. Nothing is parked (memory: `fix-findings-dont-roadmap-them.md`).
   - **Not real:** leave the code alone and report what disproves it: command, file, line.
   - **Real, but the fix needs a product decision:** finish everything else first, then ask,
     once, before the push. If one option clearly matches what the app already does, take it
     and say which you chose.
3. **Run the gate** after the last fix, plus the rules suite if it is named.
4. **Push and open the PR:** `git push -u origin <branch>`, then
   `/opt/homebrew/bin/gh pr create --base main --head <branch>`. If the branch already has an
   open PR, the push updates it. The guardrails mod reads only the last message he typed, so
   one sent during the run hides the ship phrase and the push is refused. Then finish
   everything else and end the turn with a "Push and open PR" button.
5. **Write the thread summary** (§9). The PR is open, not merged. Say whether the production
   database rules must be published by hand: they must if the diff adds a persisted node or
   a `<name>Rev` pair (`database.rules.README.md`).
6. **Close with one report:** findings raised, fixed (with commit subjects), disproved (with
   the evidence) and decided by him; the gate's numbers; the PR link; the summary's path.

`/ship` is not this run. It is Claude Code's own command, and it pushes before it reviews.

## 6. REFACTOR_LOG.md

It starts at v19.0.0. Everything before is in `REFACTOR_LOG_ARCHIVE.md`, which is closed: read it,
never add to it.

One entry per version, newest at the bottom, never reordered. The first commit creates it:
date, files changed, behaviour change (or "None"), line delta, scope, decisions, and the
verification numbers. Every later commit extends the same entry.

## 7. The four living docs

Update them in the commit that made them stale. Each fact has one owner; elsewhere, point at
it instead of repeating it.

- **CLAUDE.md**, the root and one per folder: architecture, data rules, gotchas.
- **DESIGN.md**: the visual system. A design decision goes here, never in CLAUDE.md.
- **GLOSSARY.md**: one row per surface, control or state staff can see, with its code name.
- **ROADMAP.md**: pending work only. When something ships, delete its entry in the same
  commit; what is worth keeping goes in the log entry. Add one only for genuinely separate
  work or something he set aside, and measure what it claims before you write it.

**A size test failed?** (`tests/doc-size.test.js`: 40,000 characters for the root CLAUDE.md,
and a limit for each of the big notes.) Cut the story from the entry you just wrote and keep
its rule. Still over? Don't shorten sentences until it fits: list the passages that could
move, each with the folder it would go to, and let him pick.

## 8. Hard rules

- **Never push, open a PR or merge without his explicit word**, fresh each time (memory:
  `never-push-without-permission.md`). Merging is always his.
- **Commit as you go:** one change per commit, as soon as it is green. Never `--amend` or
  force-push; a fix to a commit is a new commit.
- **Never use subagents on your own**, even when another skill says to. Do the work inline,
  or suggest one through `AskUserQuestion` and wait for a yes (memory:
  `never-use-subagents.md`).
- **DEV Firebase is a scratch database.** Leave test data in it; no clean-up pass. Production
  data is untouchable, so know which one an action reaches before you take it.

## 9. Phrases

- **"give me the deployment version"**: a production-ready file with Firebase integration,
  auth, cleanup logic and logout.
- **"give me changelog"**: a PDF, made as
  `/Users/patrykzychowicz/Desktop/megustastu-bookings context/Archive/Documentation/Changelog/MGT_Changelog_Instructions (1).md`
  says.
- **"/code-review and ship"**: the ship run (§5).
- **"sum up this thread"**: write `MGT_Bookings_<topic>_Thread_Summary.md` in
  `/Users/patrykzychowicz/Desktop/megustastu-bookings context`, and nothing else there: the
  repo holds the only copy of its docs. On its own the phrase means the branch is
  **merged**, so write it that way, with the production banner and `git pull` as the only
  steps left (memory: `sum-up-thread-implies-merged.md`). At the end of a ship run the PR is
  **open**. Close loose ends in the same pass by checking rather than asking: whether the
  production rules need publishing (§5), and what was discussed but not shipped, which goes
  in the summary and, if it is separate work, in ROADMAP.md.
- **"hand off"**: a new session continues on the same branch. Nothing is pushed or merged.
  In one pass:
  1. Commit what is finished, one change per commit, through the gate. Still on a harness
     branch? Cut the proper one first (§3).
  2. Commit a half-finished change as `v{X.Y.Z} wip: <what> (unfinished, see hand-off note)`,
     or `chore wip: …`. It is the one commit whose gate may be red, and the note says so. If
     it is the branch's first commit, it still carries the bump and the log entry. The next
     session finishes it in a new commit.
  3. Write `MGT_Bookings_<topic>_Handoff.md` in the same folder, with what the repo does not
     say: the branch and its last commit hash; version and PR status; what is done; what is
     left, in order; what the WIP commit lacks; decisions he made that no doc records; open
     questions; the gate's last numbers; anything odd about the setup.
  4. With `git status` clean, run `git checkout --detach`: git allows a branch in only one
     worktree at a time. A session in the cloud or another clone cannot see an unpushed
     branch, and pushing it is his call.
  5. Give him the opening prompt in a fenced block, with the branch and the note's full path,
     then stop:

     ```
     Continue on branch feat/v18.12.0-foo. Hand-off note: /Users/patrykzychowicz/Desktop/megustastu-bookings context/MGT_Bookings_foo_Handoff.md
     ```
