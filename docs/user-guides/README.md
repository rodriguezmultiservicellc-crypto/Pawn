# User guides — what the assistant knows

Every `*.md` file in this folder (except this one) is a guide the in-app
assistant can read to answer a staff question (CLAUDE.md rule 67). The
assistant answers ONLY from these guides, so a guide that is wrong makes the
assistant wrong. `scripts/build-assistant-kb.mjs` compiles them into
`src/lib/assistant/kb.generated.ts`; `src/lib/assistant/guides.test.ts`
checks them.

## Who reads them

The person at the counter, through the assistant. Write for a clerk who has
never seen the screen: plain words, short numbered steps. English only — the
assistant translates. Never a table name, a patch number, a function name or
a rule number.

## Format

```markdown
<!-- summary: One sentence saying what this guide covers (the assistant picks guides by this line). -->
<!-- keywords: words a person might type, English AND Spanish (empeño, boleta, apartado…) -->
<!-- pages: /pawn/new, /pawn/drafts -->
<!-- module: pawn -->
<!-- permission: pawn.tickets -->
# Title of the guide

## What it is
Two or three sentences.

## How to get there
Side menu: **Pawns** → **New pawn ticket** (`/pawn/new`).

## Take a payment
1. Open the ticket.
2. Press **Record payment**.
…

## Rules to know
- Who can do it, limits, what cannot be undone.

## Common questions
**Can I …?** Yes / No, because …
```

Header lines (HTML comments, before the title):

| Line | Required | Meaning |
|---|---|---|
| `summary` | yes | One sentence, ≤ 200 characters. |
| `keywords` | yes | Comma list, English and Spanish synonyms. |
| `pages` | no | Page addresses this guide is THE guide for (a prefix: `/pawn` covers `/pawn/…`). Loaded automatically when the person asks from that page. |
| `module` | no | `pawn`, `repair`, `retail`, `firearms` or `clienteling`: only stores with that module get the guide. |
| `permission` | no | Comma list of permission keys from `src/lib/permissions/catalog.ts`. A person holding ANY of them (or an owner) gets the guide. Leave out when every staff member may read it. |
| `owner` | no | `true`: owners and chain admins only (general settings, team, billing, integrations). |

## The three rules the test enforces

1. **Bold is only for words on the screen.** `**Record payment**` must be the
   exact text of a button, link, field, tab or menu entry — it must be one of
   the English strings in `src/lib/i18n/en.ts`. Never bold for emphasis; use
   plain words or CAPS. A label with a blank in it (`{n}`) is quoted without
   bold. A bold question in "Common questions" must end with `?`.
2. **Backticks are only for page addresses.** `` `/pos/registers` `` must be a
   real page of the app. For a record's own page write the list page and say
   "open the ticket"; an id placeholder is written `<id>`.
3. **Header lines are valid** — a summary, keywords, known module names and
   permission keys, real pages.

Check one guide while writing it:

```bash
GUIDE=pawn-payments npx vitest run src/lib/assistant/guides.test.ts
```

## Writing a guide

- Read the screen's code and its English strings FIRST. Describe only what
  is there. If you are not sure a button exists, look it up; if you cannot
  find it, leave the step out.
- Say who can do each thing in words ("a manager or the owner — the
  permission 'Void a payment'"), using the permission's name from
  `t.permissions.keys` in `en.ts`.
- Say what the program does on its own (what it refuses, what it records),
  so the person is not surprised.
- State limits and legal rules as the SHOP'S settings, never as numbers
  (rates, holds and grace days come from the store's state and settings).
- A change to a screen changes its guide in the same commit.
