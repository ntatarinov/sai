# M2POL — code design: one banner key and the password minimum 12 (REQ-111 criterion 2, REQ-114 criterion 1)

Run `M2POL-20261129-01`, WF-02 step 1 (CODE-DESIGNER, handoff `handoffs/M2POL-20261129-01/step-03-code-designer.json`).
Contract: the two amended blocks of `docs/requirements.yaml` (commit fd211e5; gate PASS in step-02) and `decisions/0139`
items 5 and 6. Base of the run: tag `base/M2POL-20261129-01`; `app/` at HEAD equals the base (`git diff --stat
base/M2POL-20261129-01 HEAD -- app` is empty). Decisions that bind it: 0138 Addition 5 (the split that item 5 undoes),
0137 (Additions N2a, N2b: the password rules and the common list), 0110/0127/0129 (no test run on this PC). This file
holds shapes, tables and closed lists, no implementation code. Owners: **B** BACKEND-DEV, **F** FRONTEND-DEV,
**T** the test role (TEST-DESIGNER writes, TEST-FIXER may repair). Nothing but this file and the handoff's `result`
was written by this step.

## 0. Summary

Two small changes, no new module, no new route, no migration, no stored-data change.

1. **Banner.** The key `test_mode` takes the three values that `test_mode_m2` holds now; the key `test_mode_m2` is
   removed; all 19 pages that show the banner (every page but `gate.html`) use `data-t="test_mode"`; the static fallback
   text of the 5 pages of M1 becomes the new ru sentence.
2. **Password.** `MIN_LENGTH` of `app/server/auth/password.js` goes 10 → 12; the common-password module keeps only its
   entries of 12 or more characters (decisions/0139 Addition 1 О1); the hint text (3 languages) and the static hint of 3
   pages say 12; the 9-character test cases move to 11.

Files change: 2 server files (`password.js`, `common-passwords.js`), 1 texts module, 19 pages, 7 test files and 1 fixture
comment. New tests: 3 (TX-13, PW-5, PW-6); 9 existing tests change (TX-4, PP-4, PP-7, PW-3, PW-4 of `auth-password.test.js`
in two assertions, PW-4 of `auth-session.test.js`, RS-2, SU-5 and the invites case; section 7). Open questions: 2
(section 9; the third, the list, is closed by 0139 Addition 1 О1), none settled by a guess.

## 1. Checked facts (command, output, 2026-11-29)

All commands run from the repository root; Node 22 first on PATH; sketches in `<scratch>` (outside the project); no test
suite was run (decisions/0110, 0127, 0129).

| # | Fact | Command and output |
| --- | --- | --- |
| F1 | `test_mode_m2` stands in 14 pages (`data-t`), `app/public/shared/i18n/texts.js` and 2 tests (`texts.test.js`, `public-pages.test.js`); nowhere else in `app/` | `grep -rl test_mode_m2 app`: 14 `.html`, `texts.js`, 2 tests; `grep -c 'data-t="test_mode_m2"' app/public/*.html`: 14 pages with 1 each |
| F2 | The 5 pages of M1 (`404`, `demo`, `examples`, `how`, `index`) hold `data-t="test_mode"` and the old ru sentence as static text (two lines each, `index.html:51-53`); `gate.html` has no banner | `grep -c 'data-t="test_mode"' app/public/*.html`: the 5 pages, 1 each; `grep -rn "Sai работает в тестовом режиме" app`: 5 pages, `texts.js:29`, `public-pages.test.js:21`, `texts.test.js:280` |
| F3 | The two values of the banner are the same in ru/en as the amendment says; kk of `test_mode_m2` is `Sai жабық сынақта: кіру тек шақыру бойынша, ақылы тапсырыстарды әзірге қабылдамаймыз.` (a draft, no native speaker has read it: ISS-0127, ISS-0153 (a)) | `sed -n 28,37p app/public/shared/i18n/texts.js` |
| F4 | The e2e LD-1 reads the banner through the key (`say("test_mode", lang)`, `landing.test.js:728`, `:2874`); it holds no literal sentence | `grep -rn "работает в тестовом\|закрытом тесте" app/test/e2e`: no line |
| F5 | The banner strip is one CSS rule shared by all pages (`site.css:247`, `display: flex`, text wraps); the 14 M2 pages already show the new sentence | `grep -n "testmode" app/public/css/site.css` |
| F6 | The minimum length lives in one place: `MIN_LENGTH = 10` (`password.js:18`), read once in `rules()` (`:83`); no body schema holds a minimum (`auth.js:178` NEW_PASSWORD `max: 1024`, `:179` PASSWORD `max: 128`, `invites.js:70` `max: 1024`); no page script checks a length; no `minlength` attribute | `grep -rn "MIN_LENGTH\|minlength" app`; `grep -rnE "length\s*[<>]=?\s*(9\|10\|11\|12)" app/public/js`: only `password.js` |
| F7 | `rules()` is called at 4 places, all for a new or changed password: setup (`auth.js:450`), change (`:526`), reset (`:659`), invite accept (`orgs.js:210`). Login and re-auth (`PASSWORD` schema) do not call it, so a stored password of 10 or 11 characters still signs in | `grep -rn "rules(" app/server` |
| F8 | The page hint names the length in 3 places of `texts.js` (`auth_hint_password` ru, kk, en, lines 949-951) and in 3 pages as static text (`setup.html:122`, `reset.html:104`, `invite.html:136`); `account.html` has no hint; no test reads the hint or its static copy | `grep -rn "auth_hint_password\|Не короче\|At least 10\|Кемінде 10" app` |
| F9 | The common list has 2311 entries: 1384 of 10, 444 of 11 and 483 of 12 or more code points; at minimum 12 the 1828 entries of 10-11 can never be reached (length is refused first). Filtered from itself by a one-off script, the module keeps 483 entries, first `000000000000`, last `zxcvbnmzxcvbnm`, the line form `  "<entry>",` unchanged; `cd tools && npm run -s traces` on a fresh clone with the filtered file in place: files checked 3220, traces 0, skipped 75 | `<scratch>/pol-03/count.mjs` (counts by length); `<scratch>/pol-03/filter.mjs` (the filter), then `npm run -s traces` in the clone |
| F10 | At `MIN_LENGTH = 12` (a copy of `password.js` in `<scratch>/pol-03/sk`) lengths 9, 10, 11 are `password_rules` and 12, 128 are ok, 129 is `password_rules`, for ASCII, Cyrillic and astral characters | `node <scratch>/pol-03/sk/run.mjs` |
| F11 | **A trap.** With the list check removed from the copy, every list pick of the old tests (`COMMON_PASSWORDS[0]`, the last entry, `password123`, `PASSWORD123`, `QwErTyUiOp`, `Password123`, `1234567890`, `QWERTYUIOP`, `123456789`) is still refused: all are 9-11 characters. The old picks stop proving the list. With picks of 12 or more characters (`password1234`, `PASSWORD1234`, `QwErTyUiOp12`, `qwerty123456`, `1234567890123`, all in the list) the same removal makes them `ok`, so the tests catch it | same `run.mjs`, lines "old picks" and "new picks" |
| F12 | No test or fixture accepts a password of 10 or 11 characters: the fixture passwords are 16-19 characters; a scan of string literals of 9-12 characters near the word pass/pw found only refusal cases | `<scratch>/pol-03/lits.mjs`, plus `app/test/fixtures/auth.js:47,51`, `m23.js:93` |
| F13 | `docs/program/public-v1/ARCHITECTURE.md:250` says «length 10–128» (a frozen file, decisions/0091) | `grep -rn "10–128" docs` |

## 2. Banner (F)

**Texts module** `app/public/shared/i18n/texts.js` (F): the key `test_mode` keeps its name and gets these values
(frozen object of three strings, same shape as now):

| lang | value |
| --- | --- |
| ru | `Sai в закрытом тесте: вход только по приглашению, платные заказы пока не принимаем.` |
| en | `Sai is in a closed test: sign-in by invitation only; we do not take paid orders yet.` |
| kk | `Sai жабық сынақта: кіру тек шақыру бойынша, ақылы тапсырыстарды әзірге қабылдамаймыз.` |

The key `test_mode_m2` is deleted. The old three values of `test_mode` are gone (nothing else uses them, F2).

**The kk clause of criterion 2 (validator F1).** No command can check a meaning, so the design does not claim it. The
kk value is **the value taken over unchanged from the existing key `test_mode_m2`**, a draft that no native speaker has
read (ISS-0127; ISS-0153 (a)); kk is built and tested but not served on production (G9). What the test checks: TX-4 pins
the kk string byte for byte (the string of the table above), and the public text rules apply to it as to every value
(`valueFindings` of TX-6, run for the key `test_mode` in the three languages). What stays open: a native speaker's
reading, already tracked by ISS-0127; this run adds no new defect for it. The step-9 reader checks kk by comparing it
with the table above, not by translating.

**Pages** (F): every page that has `#test-mode` (19: all of `PAGES` but `gate.html`) holds exactly one
`data-t="test_mode"` inside `#test-mode`.
- The 14 M2 pages (`account`, `admin-audit`, `admin-deletions`, `admin-invites`, `admin-request`, `admin-totp`,
  `admin`, `invite`, `login`, `project-new`, `project`, `projects`, `reset`, `setup`): only the attribute value changes,
  `test_mode_m2` → `test_mode`; the static text already is the new ru sentence.
- The 5 M1 pages (`404`, `demo`, `examples`, `how`, `index`): the attribute stays; the two static text lines change to the
  two lines the M2 pages hold (copy lines 51-53 of `login.html` byte for byte, including the wrap after «пока» and the
  closing `</span`), so the formatter (prettier) is satisfied and the fallback equals the ru value.
- `gate.html` is untouched (its sha256 is pinned by PP-1/PP-7).

**Layout.** The longer sentence wraps inside the existing flex strip (F5); nothing in CSS changes. The M1 pages' geometry
(no scroll, no cut text, the stage under the strip) is read by the existing LD-1 over 3 windows, 2 themes and 3
languages; LD-1 holds no literal (F4) and needs no edit. If LD-1 is red on geometry it is a finding for this run, not
a reason to edit the check. The owner's look on the final screens is ORCH's gate (open question O2).

## 3. Password minimum (B, F)

**B, `app/server/auth/password.js`:** `export const MIN_LENGTH = 12;` and the comment of `rules()` reads «12 to 128 code
points» (it names the length in prose). `MAX_LENGTH`, `rules()` logic, the order «length first, then the list», the
return values (`"ok"` or `"password_rules"`), the error code, the HTTP status 400 and every caller are unchanged. Length is
counted in code points after no normalisation (as now), so 11 astral characters are refused and 12 are accepted.

**Where the minimum lives (F6):** only here. No body schema, no page script, no HTML attribute holds it; none is added
(adding a `min` to the schema would give a second source of truth and a different error code).

**Login and re-auth are not changed (F7):** an account whose stored password has 10 or 11 characters still signs in, and
may keep it until it changes it; the new minimum applies to the new password only (setup, change, reset, invite accept).
This is tested by PW-6.

**F, hint text and pages (the owner's «every page and rule that names 10»):**

| place | was | becomes |
| --- | --- | --- |
| `texts.js` `auth_hint_password` ru | `Не короче 10 символов. Простые и известные пароли не подходят.` | `Не короче 12 символов. Простые и известные пароли не подходят.` |
| same, kk | `Кемінде 10 таңба. Қарапайым және белгілі құпиясөздер жарамайды.` | `Кемінде 12 таңба. Қарапайым және белгілі құпиясөздер жарамайды.` |
| same, en | `At least 10 characters. Common or easy-to-guess passwords are not allowed.` | `At least 12 characters. Common or easy-to-guess passwords are not allowed.` |
| `setup.html`, `reset.html`, `invite.html` static text of `data-t="auth_hint_password"` | the ru text with 10 | the ru text with 12 (the line breaks do not change: both numbers have two digits) |

`auth_err_password_rules` names no number and stays. `account.html` has no hint and gets none (not in the requirement).

**The common list: filtered to 12 or more characters (B; decisions/0139 Addition 1 О1).** The module
`app/server/auth/common-passwords.js` keeps only the entries of 12 to 128 code points, because an entry of 10 or 11 can
never be reached at the minimum 12. The result:

| Part | Rule |
| --- | --- |
| Export | still exactly one, `COMMON_PASSWORDS`, a frozen array of strings; the line form `  "<entry>",`, one per line, is kept |
| Entries | the entries of the current file of 12 to 128 code points, in the same order, **no new source and no download** (filtered once from itself): 483 entries (2311 − 1828), first `000000000000`, last `zxcvbnmzxcvbnm`; still lower case, printable ASCII, no double quote, single quote or backslash, unique, sorted by code unit (a subset keeps all of it) |
| Header | the source (SecLists file and commit) and the full MIT notice stay word for word (PW-4 reads them). In «How it was generated» the words «of 10 to 128 code points» become «of 12 to 128 code points»; one sentence is added: the entries of 10 and 11 code points that the first version held were dropped once by decisions/0139 Addition 1, because the minimum password length is 12 and they could never be reached; the file was filtered from itself |
| How | a one-off script outside the project (the sketch of F9); it is not committed; the file is «committed as generated» as before |
| Traces | at the end of build step 1 (section 8) `cd tools && npm run -s traces` is run over the filtered file and must give 0 traces (measured on the sketch, F9) |

`rules()` is unchanged: length first, then the list. No test needs its own filter: every list entry has 12 or more
characters, so `COMMON_PASSWORDS[0]` and the last entry stay valid picks. The trap F11 stays as a rule for literal picks:
a literal of 11 or fewer characters proves nothing about the list.

## 4. Order of work and files by owner

Order: the shared values first (texts module, `MIN_LENGTH`), then the pages, then the tests. No two roles write one file.

| Owner | Files |
| --- | --- |
| B | `app/server/auth/password.js`; `app/server/auth/common-passwords.js` (filtered, header changed) |
| F | `app/public/shared/i18n/texts.js`; the 19 pages with a banner (`data-t` of 14, static text of 5); `setup.html`, `reset.html`, `invite.html` (hint static text; three of the 19 pages, one edit per page in the same pass) |
| T | `app/test/unit/texts.test.js` (TX-4 changed, TX-13 new); `app/test/unit/public-pages.test.js`; `app/test/unit/auth-password.test.js` (PW-3, PW-4 changed, PW-5 new); `app/test/int/auth-reset.test.js`; `app/test/int/auth-session.test.js` (PW-4 changed, PW-6 new); `app/test/int/auth-setup.test.js`; `app/test/int/invites.test.js`; `app/test/fixtures/auth.js` (a comment only: «ten-plus» → «twelve-plus») |

`app/test/e2e/landing.test.js` is not touched (F4).

## 5. Failure paths (Q10, Q5)

| Input | Result | What stays unchanged |
| --- | --- | --- |
| a new password of 11 or fewer, or 129 or more code points | `400 {"error":"password_rules"}` (same code and text as now) | every row (users, sessions, resets, invites, audit, rate rows) as before; no scrypt run for a refused body where it did not run before |
| a new password of the list of 12 or more characters, any case | same | same |
| login with a stored 10-11 character password | `200`, signed in | the stored hash |
| a page whose key is missing from the texts module | cannot occur after the change: no `data-t="test_mode_m2"` is left; TX-13 and PP-4 are red if one is | — |

## 6. Criterion → test

REQ-111 criterion 2 (banner part) and REQ-114 criterion 1 (length part) are the only criteria that change; every other
criterion of both blocks keeps its test and is read as a regression by the replacement table (section 7).

| Criterion / rule | Design element | Test (file, id) — fails when violated |
| --- | --- | --- |
| REQ-111 c2: ru value of `test_mode` is the new sentence | section 2 table | `app/test/unit/texts.test.js` TX-4 (ru list, key `test_mode`) |
| REQ-111 c2: en value | same | TX-4 (en pin of `test_mode`) |
| REQ-111 c2: kk value = the value taken over (O3, validator F1) | section 2, kk clause | TX-4 (kk pinned byte for byte) and TX-6 `valueFindings("test_mode", lang, …)` for ru, kk, en |
| REQ-111 c2: one key `test_mode` for every page but the gate, no other key | 19 pages | `public-pages.test.js` PP-4 (`keysIn(#test-mode)` equals `["test_mode"]` for each of the 19 pages) |
| REQ-111 c2: the static text equals the ru value (the 5 M1 pages included) | 5 pages | PP-4 (`textOf(#test-mode)` equals the constant `TEST_MODE`) and PP-7 (the same on the built public set; `TEXTS.test_mode.ru` equals `TEST_MODE`) |
| REQ-111 c2: a search of `app/` for `test_mode_m2` finds nothing | key deleted; 14 pages; 2 tests cleaned | `texts.test.js` **TX-13 (new)**: reads every text file under `app/` except `node_modules` (extensions `.js .mjs .html .css .json .md .yml .yaml .sql .txt`, the file list counted > 100 so an empty walk is red) and finds no occurrence of the key; the key is built in the test from two parts (`"test_mode"` + `"_m2"`), so the test file does not hold it |
| REQ-111 c12 (regression): no cut text, the two lines visible on the M1 pages | CSS unchanged | e2e LD-1, unchanged (reads the key) |
| REQ-114 c1: lengths 11 and 129 refused, 12 and 128 accepted | section 3 | `auth-password.test.js` PW-3 (table rows below), for ASCII, Cyrillic, astral |
| REQ-114 c1: a list password refused, also in upper case, a long random one accepted | `rules()` unchanged; the filtered module | `auth-password.test.js` PW-4 (picks over the whole list, all of 12 or more characters) |
| decisions/0139 Addition 1 О1: the list holds only entries of 12 to 128 characters, 483 of them, header and licence kept | section 3 table | PW-4: `list.length === 483`; every entry `n >= 12 && n <= 128`; lower case, ASCII, no quote or backslash, unique, sorted (as now); the source, the commit and the MIT notice in the header (as now) |
| REQ-114 c1: the same refusals with unchanged rows at setup, change, reset, invite accept | the 4 callers | `auth-setup.test.js` SU-5, `auth-session.test.js` PW-4, `auth-reset.test.js` RS-2, `invites.test.js` (the 11-character case) |
| decision 0139 item 6: every page and text that names the length says the minimum | section 3 table | `auth-password.test.js` **PW-5 (new)**: `MIN_LENGTH` is imported from `password.js`; each of the three values of `auth_hint_password` holds the number `MIN_LENGTH` as a whole word and no other number; the text of the element `data-t="auth_hint_password"` of `setup.html`, `reset.html`, `invite.html` (white space folded) equals the ru value; no file of `app/public` holds `10 символов`, `10 таңба` or `10 characters`, and none holds a `minlength` attribute (none is there now, F6; the minimum lives only in `rules()`); the three pages are found (count 3) |
| a stored 10-11 character password still signs in and can be changed to 12 (section 5) | login untouched | `auth-session.test.js` **PW-6 (new)**: a user made by `h.addUser({ password: "eleven-char" })` (11 characters) signs in (`200`, session cookie) and changes it to a password of 12 characters (`200`); the change to another 11-character password is `400 password_rules` with the rows unchanged |

## 7. Replacement table of earlier guard tests (AP-068, AP-112, AP-113)

The prohibition is never weakened: each row keeps what it forbids and moves the number or the key. «Counts» says what
the test counts.

| # | File and place (at HEAD) | Was | Becomes | Counts |
| --- | --- | --- | --- | --- |
| R1 | `texts.test.js` TX-4, ru list, line 279-280 | `["test_mode", "Sai работает в тестовом режиме: …не принимаются."]` | `["test_mode", "Sai в закрытом тесте: вход только по приглашению, платные заказы пока не принимаем."]` | a list of ~30 pairs, one row changes |
| R2 | TX-4, lines 320-329 (comment and pins of `T.test_mode.kk`, `.en`) | the old kk and en strings; comment about two keys (0138 Addition 5) | the new kk and en strings (section 2); the comment says one key, the kk a draft taken over | 2 assertions |
| R3 | TX-4, lines 330-347 (`T.test_mode_m2` ru, en, non-empty kk, `valueFindings("test_mode_m2", …)`) | asserts on key `test_mode_m2` | removed; replaced by `valueFindings("test_mode", lang, T.test_mode[lang])` for ru, kk, en (empty array), so the public text rules still bind the banner | 3 languages |
| R4 | `texts.test.js` TX-4 title | «…the exact values fixed by records…» | unchanged | — |
| R5 | `public-pages.test.js` lines 20-25 | `TEST_MODE` (old sentence) and `TEST_MODE_M2` with the comment «never to change» | one constant `TEST_MODE` = the new ru sentence; `TEST_MODE_M2` and the comment removed | 1 constant |
| R6 | same, lines 56-68 (`M1_PAGES`, `bannerOf`) | the pair by page group | `bannerOf` removed; the three uses (`:363`, `:487`, `:500`) read `TEST_MODE` and `"test_mode"`; `M1_PAGES` is used only there (searched), so it is removed (an unused constant is a lint error) | the 19 pages of PP-4 |
| R7 | same, lines 891-895 (`builtFindings`) | `M1_PAGES.includes(f) ? TEXTS.test_mode : TEXTS.test_mode_m2` | `mod.TEXTS.test_mode.ru` for every page but the gate | the built public set |
| R8 | same, lines 911-912 (PP-7) | `test_mode.ru == TEST_MODE` and `test_mode_m2.ru == TEST_MODE_M2` | only the first (with the new constant) | 1 assertion |
| R9 | `auth-password.test.js` PW-3, lines 133-146 | title «lengths 9 and 129 …, 10 and 128 → ok»; rows `[9 refused] [10 ok] [11 ok]` | title «lengths 11 and 129 …, 12 and 128 → ok»; rows `0, 1, 10, 11` refused, `12, 13, 64, 127, 128` ok, `129, 400` refused | table of 11 rows × 3 alphabets |
| R10 | `auth-password.test.js` PW-4, the comment (line 184), `list.length > 1000` (line 189), `n >= 10 && n <= 128` (line 196) | «every entry 10-128 code points»; `list.length > 1000`; `n >= 10` | «every entry 12-128 code points»; `list.length === 483` (the list is generated, so the exact count is stricter than the old bound, is red for a truncated, emptied or unfiltered list, and the old bound 1000 cannot hold at 483 entries); `n >= 12 && n <= 128`. The picks block (lines 205-210: `list[0]`, the last entry, 40 random) stays as it is: every entry is 12+ now | 1 comment, 2 assertions |
| R11 | `auth-reset.test.js` RS-2, lines 113, 128, 133-135 | title «a password of 9 characters…»; `"123456789"` (9); list picks `COMMON_PASSWORDS[0]`, last, `password123`, `PASSWORD123`, `QwErTyUiOp` | title «11 characters»; `"eleven-char"` (11); `COMMON_PASSWORDS[0]` and the last entry stay (12+ now); `password1234`, `PASSWORD1234`, `QwErTyUiOp12` replace the three literals of 10-11 characters | 2 + 5 refusals |
| R12 | `auth-session.test.js` PW-4, lines 291-303 | title «…one of 9 or 129 characters»; `listed = [list[0], last, "password123"]`; `"nine-char"` | title «11 or 129»; `listed = [list[0], last, "password1234"]`; `"eleven-char"` | 3 listed, their upper case, 2 lengths |
| R13 | `auth-setup.test.js` SU-5, lines 213-221 | `"1234567890"`, `"QWERTYUIOP"`, `"Password123"`, `"123456789"`, 129 × `x` | `"1234567890123"`, `"QWERTYUIOP12"`, `"Password1234"`, `"eleven-char"`, 129 × `x` (the first three are list entries of 12+ characters) | 5 refusals; the same assertions on the rows and on `hasher.count() === 0` |
| R14 | `invites.test.js` lines 632-633 | `"a password of 9 characters"`, `"abcdef123"` | `"a password of 11 characters"`, `"abcdef12345"`; one added case `"a password of the common list"` with `"password1234"` | 2 refusals |
| R15 | `fixtures/auth.js` line 50 | comment «The ten-plus character password…» | «twelve-plus» | a comment |
| R16 | e2e LD-1 (`landing.test.js:728`, `:2874`) | reads the key `test_mode` | unchanged: it now reads the new values through the key | — |
| R17 | `texts.test.js` examples shell set (line 497, `"test_mode"`) | key in the set | unchanged (the key keeps its name) | — |

Tests that name 10 and are **not** changed (searched, F12): `auth-totp` (10 recovery codes), `rate-limit` (10 logins), the 10-length arrays of `m2-race-pg`.

## 8. Build sub-steps

Each sub-step ends with the targeted tests; the full check runs on GitHub only (decisions/0110, 0129).

| Step | Who | What | Tests red until the next step (found by the sketch of F10/F11 and by reading) |
| --- | --- | --- | --- |
| 1 | B | `MIN_LENGTH = 12` and the comment; the filtered `common-passwords.js` with its header (both in one step: with the minimum 12 alone the 10-11 character entries are dead weight, with the filter alone they would be accepted again); then `cd tools && npm run -s traces` over the filtered file, 0 traces | PW-3 (rows 10, 11 expect `ok`); PW-4 (`list.length > 1000`). Nothing else turns red: every other password case is a refusal that stays a refusal (`COMMON_PASSWORDS[0]` and the last entry are in the filtered list; `password123` and the like are refused by length) or an accepted password of 12+ characters (F12) |
| 2 | T | R9-R15 (R10 included), the new PW-5 (red until step 3), PW-6 | PW-5 red until step 3 |
| 3 | F | hint texts and the 3 pages' hint | none after it |
| 4 | F | `texts.js` banner values, delete `test_mode_m2`, the 19 pages together (one pass, so no page points at a missing key) | TX-4, PP-4, PP-7 red until step 5 |
| 5 | T | R1-R8, TX-13 (new) | none |

Steps 1-2 and 3-5 touch different files; B and F work in parallel, T after each.

## 9. Open questions (for ORCH before the design gate)

- **O1 (closed).** The list: decided by decisions/0139 Addition 1 О1 (filter to 12 or more, no new source). The design follows it (section 3); the earlier proposal D1 (keep the short entries) is withdrawn.
- **O2 (G21).** The five released public pages get a longer banner; decisions/0138 says a released public text changes
  by its requirement and the owner's G21. The owner's answer covers the text; LD-1 reads the geometry; ORCH decides
  whether he sees the final screens.
- **O3 (kk).** The banner kk is the old M2 draft, not read by a native speaker (ISS-0127, ISS-0153 (a)); section 2 states
  how the criterion's kk clause is checked. If the owner wants the clause read as a meaning check, it waits for a native reader.

## 10. Quality bar (all 17 items)

| Item | Applicable? How it is met |
| --- | --- |
| Q1 | Applicable: REQ-111 c2 and REQ-114 c1 (amended by 0139); each row of section 6 names its test. |
| Q2 | Applicable: CODE-DESIGN-VALIDATOR re-checks F1-F13 by its own run; the code is checked by SECURITY-REVIEWER and REVIEWER, the tests by TEST-DESIGN-VALIDATOR. |
| Q3 | Applicable: every fact of section 1 has a command; the tests are not run on this PC, their record is read from GitHub (0110). |
| Q4 | Applicable: the product check command `cd app && npm run check` (decisions/0001) covers all changed tests; it runs on GitHub only. |
| Q5 | Applicable: section 6; the refusal cases assert unchanged rows (section 5); the tests do not depend on each other. |
| Q6 | Applicable: no test is deleted, skipped or weakened; R1-R17 keep every prohibition; the 9-character cases move to the stronger 11. |
| Q7 | Applicable: no secret; the test passwords are invented. The list file keeps its licence header. |
| Q8 | Not applicable: no customer data or space is touched; the rule runs before any data access. |
| Q9 | Not applicable: no SQL is added or changed. |
| Q10 | Applicable: bad input (a short, long or listed password) is `400 password_rules` with the rows unchanged (section 5); no crash path is added. |
| Q11 | Not applicable: no address is set or called. |
| Q12 | Applicable: the change is the owner's decision 0139; the design follows decisions/0139 Addition 1 О1 (the list filtered to 12 or more, no new source); it does not differ from 0137 (the rule form; the list stays a frozen module with its source and licence in the header) or 0138 Addition 5 (undone by 0139 item 5). |
| Q13 | Applicable: the trap F11 (old list picks stop proving the list at 12) is a new process error; the code run's DOC-UPDATER records it as an AP entry if the readers confirm it. |
| Q14 | Applicable: statuses of REQ-111 and REQ-114 are `in_progress` (ORCH step 0); DOC-UPDATER sets `done` after the RELEASE-VALIDATOR PASS; section 11. |
| R1 | Applicable: the merge waits for the owner's confirmation. |
| R2 | Not applicable: no Pixel Office event is written or invented by this change. |
| R3 | Not applicable: the product was dropped by decision 0033; no photo of a person is touched. |

## 11. Mutants (intentional breakages, applied in a throwaway clone)

| # | Breakage | Test that is red |
| --- | --- | --- |
| M1 | `MIN_LENGTH = 10` again | PW-3 (rows 10 and 11), SU-5, RS-2, PW-4 (change) and the invites case that now accept 11 |
| M2 | `MIN_LENGTH = 11` | PW-3 (row 11), the 11-character refusals of R11-R14 |
| M3 | `MIN_LENGTH = 13` | PW-3 (row 12), PW-6 (the change to 12 characters) |
| M4 | `length <= MIN_LENGTH` instead of `<` | PW-3 (row 12) |
| M5 | the list check removed from `rules()` | PW-4 (the picks `list[0]`, the last entry and the random ones are 12+ now), RS-2, PW-4 of auth-session, SU-5, the invites list case (F11: a literal of 11 or fewer characters would miss it) |
| M17 | an entry shorter than 12 left in the list (for example `password123` re-added in its sorted place, or the unfiltered file) | PW-4 (`list.length === 483` and the entry rule `n >= 12`) |
| M18 | the list truncated (the last entry cut) or emptied | PW-4 (`list.length === 483`) |
| M19 | the header of the filtered module loses the commit or the MIT notice | PW-4 (the header checks, as now) |
| M6 | `rules()` also called at login | PW-6 (the 11-character account no longer signs in) |
| M7 | the ru value of `test_mode` is the old sentence | TX-4, PP-4, PP-7 |
| M8 | the en value differs from the table | TX-4 |
| M9 | the kk value of `test_mode` differs by one letter | TX-4 (byte pin) |
| M10 | one M2 page keeps `data-t="test_mode_m2"` | PP-4 (key list) and TX-13 (search) |
| M11 | the key `test_mode_m2` is left as an alias in `texts.js` | TX-13 |
| M12 | the static text of one M1 page (`how.html`) keeps the old sentence | PP-4 (static text) |
| M13 | the kk hint of `auth_hint_password` keeps 10 | PW-5 |
| M14 | the static hint of `reset.html` keeps 10 | PW-5 |
| M15 | a page gets `minlength="10"` (or 11) or the text `10 символов` | PW-5 (the `minlength` search and the text search of `app/public`) |

## 12. What becomes outdated outside the project's code (for DOC-UPDATER)

- `docs/requirements.yaml` REQ-114 status comment: «ASVS 2.1.1 ten, not twelve, characters» is met now (validator F4): a
  line in the release record; the old text stays as history. REQ-111 and REQ-114 statuses: `done` after the PASS.
- `docs/program/public-v1/ARCHITECTURE.md:250` «length 10–128» (a frozen file): a dated row in the table «Plan
  amendments» of `docs/program/public-v1/PROGRESS.md` (decisions/0091, items 4 and 8).
- `docs/issues/ISS-0153-…md` item (b) («the banner is not changed by this run») is outdated; item (a) stays (kk draft).
- The old ru sentence stays as history in `docs/design/REQ-108-109-app-skeleton.md`, `REQ-111-112-public-landing.md`,
  `V1-public-look.md`, `docs/program/public-v1/PLAN.md`, `docs/uat/REQ-111.md`, `REQ-113.md`, `M2PROJ-20261124-01.md` and
  `decisions/0138` Addition 5 (the split is undone by 0139 item 5); the REQ-113 history line in `requirements.yaml` is a
  statement about that run's base (validator step-02) — not edited.
- `docs/design/M2AUTH-accounts-tenancy-backup.md:550` (how the list was generated, «the source's entries of 10 to 128 code points») is outdated by decisions/0139 Addition 1 О1: the module now holds the entries of 12 to 128 (483); the line stays as the history of the first version, and DOC-UPDATER adds a pointer to this design.
