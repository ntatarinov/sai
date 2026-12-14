# Sai principles — knowledge learned from outside practice

This file collects working principles that Sai takes from the practice of mature enterprise
systems (the class of ERP and admin consoles) and from its own audits. It holds ideas, not code,
names, colours or layouts. Each principle is written in Sai's own words and says where Sai
applies it. A principle that is already a rule of `docs/quality-bar.md` or a recorded decision
is marked **(already ours)**: it is here to be kept, not re-argued.

How to use it: a designer or a requirements analyst reads the group that matches the task and
takes a principle into a requirement as an acceptance criterion; a principle is not a
requirement until a requirement block says so. Order of authority is the one of `CLAUDE.md`:
the quality bar and `decisions/` win over this file.

Last extended: 2026-12-15 (run of `decisions/0151`).

## A. How the pipeline checks itself

1. **A producer's «done» is a claim; the checker starts from a clean packet.** The checker is
   given identifiers, paths and its own role file, never the author's summary or the words
   «should pass». **(already ours: quality-bar Q2.)**
2. **Re-derive under the conditions the property is about.** A check that passes where the
   property could not fail proves nothing. The validator builds the adverse case itself: an
   empty ТЗ, a refused answer, a failed build, a lost connection.
3. **Evidence or it did not happen.** Every criterion in a validator report carries a citation:
   file and line, test name, or command and exit code. A bare PASS counts as not run.
4. **Decide by a mechanical checklist; an ambiguous answer means the stricter path.** Lane,
   risk and «may ORCH do this directly» come from yes/no questions about the changed paths.
5. **Never pass a gate by editing what it measures.** No renaming of output tokens, no masked
   exit codes, no deleted error paths. A wrong gate is reported, not bent.
6. **Only a rejection counts as rework; the same failure twice forces a change of approach.**
   A step whose agent merely died is not a failed attempt. At the cap, the escalation note must
   let a fresh session continue without rebuilding the history.
7. **Failure attribution is structural.** «It was already broken» is shown by one of three
   routes: the change cannot touch it, it reproduces at the base, or a measured outside cause.
   Matching an earlier failure count proves nothing. A second failure of the same class is a
   defect, not a flake.
8. **One claim authority and typed ids.** Agents do not pick tasks; defects are filed once, by
   one role, after an overlap check; every id carries a prefix. **(already ours.)**
9. **Rules files change only through the full chain,** even in a «keep going» mode. A long
   unattended run may dispatch work, never rewrite the rules it runs under.
10. **An agent's bookkeeping is checked against the artefact.** Named commits, pushes and
    files are verified by the checker (git status, remote), never taken from the report.

## B. Data, jobs and safety

11. **Side-effecting work is a durable row:** an idempotency key made from declared inputs, a
    lease, a claim token, an attempt cap and a dead-letter state. A stale attempt cannot
    overwrite a newer one; the body runs outside an open transaction. Sai's job queue
    (`REQ-118`) follows this; new job kinds must state each of the six.
12. **Failure reasons are a closed list of codes; stored records hold outcomes, never values.**
    No input, output, URL or header goes into a log, a dead-letter row or an office row. The
    office page is derived from the same events the engine writes, with no second write path.
13. **Every path to the same state runs the same fence.** Approve, rebuild, rollback and
    republish each pass the same gate; a table lists each path as a row, and a test compares
    what the normal path and the cleanup path really checked.
14. **Authority is recorded at approval and re-checked at run time.** An approved ТЗ version is
    immutable (hash stored); at run time the call must match the stored plan, and the approver
    must still hold the right.
15. **Outbound reach is an allow-list, empty by default.** Only the owner opens a new external
    destination; entries are host names, not URLs or personal addresses; checked when
    approved and again at dispatch.
16. **A closed catalogue of what an agent may do.** Unknown names and names declared but not
    built are refused with two different codes; each action declares its side effects.
17. **Every refusal maps to a typed answer.** A generated matrix (each refusal reason × each
    entry surface) proves none of them ends as a 500.
18. **Security probes are derived from the code tree, not from a hand list.** A probe builds the
    inventory of routes, writers, outbound clients and settings on every run, compares it with a
    short reviewed expectation, and fails on anything unclassified. Each probe ships a seeded bad
    case it must catch (non-vacuity). Canary secrets are planted in every input form and
    searched for in every output, including logs at debug level and the test tooling's own files.

## C. The product the owner sees

19. **One shell for «list and record».** One component for every screen that shows a list beside
    a record, with a divider that can always be restored; a source scan fails a screen that
    builds its own.
20. **After saving, the user stays where they were.** Create selects the new item, edit keeps
    the place, delete clears the selection.
21. **The header carries the actions.** Title left, at most one primary action last on the
    right, filters directly under; creation never lives inside the list.
22. **Every state is a named component:** loading skeleton, empty (which doubles as the first-use
    call to action), load error with retry, no permission, «busy, try in N seconds», and a
    version conflict that offers reload, merge or discard instead of a silent overwrite.
23. **The server's raw message never reaches the screen.** A status class maps to one plain
    sentence in the user's language; a test injects an internal code and checks it is absent.
24. **A refusal keeps the reason and the user's input on the screen.** A failed save does not
    close the panel or clear typed values; the missing thing is named in the place of the action.
25. **Never silent.** Every user action ends in exactly one visible line; no dead buttons; a
    disabled button shows its reason as text.
26. **Risky actions get a plain read-back and a rehearsal.** A summary of what will happen, big
    confirm and cancel, and where it fits a «training: nothing is saved» mode.
27. **A leave guard on long forms.** The interview and ТЗ editing ask «stay, discard, save draft»
    on any exit; secondary pages open above the form so Back returns to typed values.
28. **Show names, never ids.** A reusable check fails any screen with UUID-shaped text.
29. **Honest limits.** A list cut at a cap says so with the count; the office page never
    suggests «this is all the work» when it shows the latest N events.
30. **Everything is reachable by a plain name,** and a parity test compares every page route
    with the menu or a short documented exception list. The menu shows only what the person
    may do and hides entries while permissions are loading.
31. **Three languages are data.** Order: URL, saved choice, browser, default; a completeness
    test for every key in every language; machine-drafted words are labelled until a native
    reader has seen them. **(partly ours: ISS-0127.)**
32. **Tokens are generated; themes switch by one root attribute set before first paint; contrast
    is tested in both themes;** a brand colour that fails 4.5:1 is refused; reduced motion
    removes every transition; a status is a word plus a glyph, never colour alone.
33. **Dialogs and landmarks are enforced by a scan,** not by memory: one dialog helper (focus in,
    Tab wrap, Escape, focus back), one `h1` per page, a skip link, a live region that exists
    before its message.

## D. How screens and scenarios are proved

34. **A development-only harness renders any screen from fixtures in every state** (default,
    empty, loading, error) × theme × language, absent from the production bundle (a build test
    greps for it); a screenshot matrix is part of every interface task.
35. **Owner findings become a checklist with a guard per item.** Each finding records the lesson,
    how to check it at desktop and phone width, and the guards still missing.
36. **Scenarios are written in the user's own words,** find elements by what the user sees, wait
    for visible text (no sleeps), take a picture after every step, and end with one failure line:
    step, verb, expected, seen. A scenario that creates data cleans up or declares its residue.
37. **«Has a value» is a different check from «the key exists».** A check that passes on an empty
    value is a defect of the check.
38. **A lane closes only after two clean runs on one build with zero «not run».**
39. **Standard CI is bounded and never silently skipped;** a class of whole-tree checks (route
    inventories, contract shapes, migration impact) is reserved on every change; the extended
    run happens nightly, with one rerun whose passes go to a flake ledger.

## E. Error classes seen in practice, and the workaround

- A fix covers one site while a sibling path with the same flaw stays live → derive the full
  inventory of callers from the tree, write a class test over it, require the design check to list
  siblings.
- A claim inherited from a note, not re-read from source → re-derive every time; mark
  `UNVERIFIED` what was not opened.
- A guard that is correct but whose marker is never written (dead branch); a «warn and skip»
  that repeats forever → test through the real write path; an identical warning in every run is
  a defect signal.
- Secrets in side channels (debug SQL parameters, a seed script's stderr, a test runner's own
  log, dead-letter rows) → canary harness over all outputs; store method and origin only.
- Tests that pin exact response shapes or table lists fail only in the extended run → reserve the
  contract tests for every change to the server.
- Flaky tests from fixed time bounds, shared logs or random data → no timing or randomness in
  assertions; a second failure of the same test is a defect.
- A new refusal reason without a mapping becomes a 500 → the refusal matrix of item 17.
- Migration traps: index names over 63 bytes, two migrations with one version prefix, a stale
  template schema, tests that pin the «last migration» → replay into a fresh schema in tests.
- Localized text arrives as a map of languages and a screen assumes a string → one fallback rule
  in the renderer.
- A click freezes a page through a hidden render loop → reproduce with a real gesture, test each
  guess before fixing, keep a written trail.
- Docs that cite line numbers go stale and park a gate → cite names, not lines.

## F. Deliberately not taken

A pipeline where agents merge with no human gate (Sai's owner approves push, deploy and delete);
a roster of one role per gate; huge always-loaded rule files (keep a short index and per-role
excerpts); the offline and voice machinery of warehouse work; process-canvas and widget
vocabularies; heavy permission machinery far above a small-business owner's needs; dense
sortable-everything tables in the owner's own screens (they stay for the admin console only);
auto-filed «red» commits and gap numbering in commit messages; document volume as such.
