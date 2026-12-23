# Design review and design system

Stage 1 was written against the site as it stood at commit `bb156c2`, from rendered pages at 375, 768 and 1440px.
The [design system](#proposed-visual-direction-the-design-system) section is the reference for future changes.

## Overall assessment

The foundations are better than most hobby archives. The data model is rich, the site is fast once loaded, the brackets are
excellent, deep links work, and someone has thought about sticky filters, keyboard focus and incomplete data. The slash mark,
navy and lime are the beginnings of an identity.

It reads as a well-kept database rather than a designed product. Every section has the same weight (heavy rule, capitals
heading, full-width table), so nothing tells you where to look first. Colour is almost absent below the navy header, and where
it appears it means too many things. The right half of most desktop headers is empty while the tables beneath are stretched so
wide that rows are hard to follow. On phones the content fits, but the pages are extremely long.

## The five biggest problems

1. **Search exists only on the home page.** "How did my team do?" is the main job. From any other page it means going home
   first, and even there search ignores teams: only clubs and tournaments are found.
2. **Lists are dumped, not organised.** On a 375px phone the Tournaments page is **87,725px** tall (about 108 screens) and Clubs
   is 22,997px. Clubs silently stops at 500 rows and reports "500 clubs", while the home page says 970.
3. **The most important fact is rarely the most prominent.** A season page opens with four accordions, then filters, then a medal
   chart, then a 40-row table. The tournaments and who won them come last. A tournament's team and its W–L sit about 1,000px apart.
4. **The filter bar outweighs the content.** Up to nine boxed or underlined controls in three styles, wrapping raggedly. On home,
   six filters sit above five rows.
5. **The same fact is repeated, and colour has no fixed meaning.** One tournament row can say "2026-27" twice and "Mixed" three
   times. Green and red mean won/lost, but green also means "Mixed" in charts, and in a head to head the opponent's wins are red.

## Specific clutter, hierarchy and consistency faults

| Where | Fault |
|---|---|
| Tournament | A stray `MIXED` tag floats against the header, attached to nothing; the champion badge repeats it |
| Head to head | The W/L letters in the form chips are invisible (green on green, red on red) |
| Head to head | Season labels in the margin chart overprint ("22-2324-2525-26"); the unstyled opponent picker sits below two charts |
| Club, team | The right-hand chart axis floats about 400px from the chart it measures |
| Club, team, h2h, footer | Some rules start 20px outside the content column |
| Bracket | Every name and score is underlined in black, so winners don't stand out |
| Pools | "Read across…" is repeated under every pool; each has three nested views |
| Club history (phone) | Place and record drift right under an indented team name; three lines per event |
| Stats | Leaderboards have no rank numbers and leave 40% of a desktop empty; "Best win rate" shows the same list twice |
| Clubs | Ranked by win % by default, so a pick-up team with 17 games outranks clubs with decades of history |
| About | Coverage chart uses two y-axes |
| Everywhere | Names in capitals lose their real spelling (SMASH'D, LeedsLeedsLeeds) |
| Everywhere | Secondary text is 4.4:1 on the background and 4.1:1 on hover, below WCAG AA |
| Everywhere | An unknown address shows the home page; empty states offer no way out |

## Recommendations by page type

- **Navigation.** Search on every page (`/` on a keyboard) covering clubs, teams, tournaments and seasons. On phones, move the
  main sections and search to a bottom bar within thumb reach. Breadcrumbs on every detail page.
- **Home.** Make the archive itself the hero: every season as a bar you can tap. Then latest results, then most titles.
- **Tournaments.** Group by season. Recent seasons open, older ones folded to a line with a count. Any filter or search opens the matches.
- **Tournament.** Podium in the header. Standings beside bracket and pools on desktop; section jump links on phones.
  Link to the same event in other years and to the other divisions that season. For standings-only events, say so plainly.
  Show the last few winners directly under the header, with a link to the event's own page. That is the only list of winners on the page.
  A title carries one season, never a calendar year as well.
  In the bracket, the final keeps its heading and champion box even when a play-off for 2nd place came after it; that game sits in a last "Play-offs" column.
- **Event over the years.** One page per event that happens each year: every winner, each club's wins, finals, top-three
  finishes and seasons entered, lower divisions, and the
  same event for other divisions and regions. Reached from search, from the Tournaments page ("By event / By season"; By event is where the menu leads, and one-off events are under By season) and from each
  tournament. A lower division's winner never stands in for a missing top division: say "No winner recorded".
  Years are linked by the data's series id, not by name. If an event ran more than once in a season, list each one with its month or pool.
- **Season.** Season timeline to move between years; when the tournaments are folded, the senior national champions sit above them; tournaments and winners next, medals beside them, club table below.
- **Clubs.** Default to titles, correct the count, reveal in steps, keep every sort and filter.
- **Club / team.** All-time honours in the header, filtered record beneath (finishes only when a filter changes them), place first in the history list.
- **Head to head.** One colour per side everywhere; opponent picker at the top.
- **Stats.** One leaderboard component with rank, bar and figures, using the full width. The Clubs / Teams switch sits
  directly above the list, under the tabs. Two-sided bars need no colour key in words.
  A ranked list in two columns shows its rank numbers and reads down the first column, then the second.

## Proposed visual direction (the design system)

**Idea: the slash.** The slanted lime mark in the logo becomes the one recurring device: active states, tags, podium steps and
section markers all share its angle (−14°). Nothing else is decorative.

**Colour has jobs.** If a colour appears, it means one of these:

| Job | Tokens | Rule |
|---|---|---|
| Brand / structure | `--navy` `--ink` `--paper` | Headers, active controls, text |
| Winning / "you are here" | `--lime` | Champions, wins, current item. A fill with navy text, never text on a light ground |
| Division | `--open` blue, `--women` orange, `--mixed` teal | Always with its word. Passed the colour-blindness check on all pairs |
| Placing | `--gold` `--silver` `--bronze` | 1st, 2nd, 3rd only |
| Won / lost | navy / pale blue-grey | No red or green, so no clash with divisions and nothing lost to colour-blind readers |

**Type.** Barlow Condensed for headings and figures, in natural case so names keep their spelling. Inter for everything else.
Six sizes: 12, 13, 15, 18, 24 and display (32–60). Nothing below 12px; capitals only in the logo.

**Space and layout.** 4px base: 4, 8, 12, 16, 24, 40, 64. One 1280px column with 24px gutters (16px on phones). Detail pages use a
main column plus a side column from 1000px. Sections are separated by space and a single hairline, not boxes.

**Components.** One control height (36px, 44px on phones). Long lists fold into named groups (seasons on Tournaments,
categories on a season). A range of seasons is always picked with the two-ended slider.
Filter chips are one choice at a time; picking the chosen one again goes back to All.
On head to head, the side colours win over lime-means-won: form chips are navy for the first side's wins, lime for the
second's. Tables: the row links to the thing it names; any *other* link in it is
underlined. Numbers right-aligned and tabular.
A long list split into columns is still one list: one filter above it, one sort across it, one header on phones.
A chart that scrolls sideways keeps its y axis in place. Where the archive has nothing for an event between its first and
last season, say so in one quiet row per run of seasons; where the event is there but the winner is not, say "No winner recorded".
Head to head names the two sides once, in the title, each linked to its team page.
Back returns to a page as it was left, including which groups were open. A control keeps keyboard focus after it redraws the page. Bars are thin and always carry their number.

**Breakpoints.** 640px (phone layout, bottom bar) and 1000px (two columns).

### Other names

A club has one name on the site. Its nicknames and old names help you find it and confirm it is the right one, and each appears in one place:

- **Club page:** a line under the title ("Also known as", "Formerly", "Played student events as").
- **Search and the Clubs list:** small text under a result, only when that name is why it matched. An exact club name comes first.
- **Team page:** a line under the title that says whose names they are: "Leeds University is also known as Jedi".
- **Event standings:** "Entered as Jedi 1" under our name, only when the original schedule used one of the club's other names. Spelling differences are not shown.
- **Team page, last:** a closed "Names on original schedules" list, last on the page, with every different name and its events. This is for checking sources.
- **Wording:** say "original schedule", not "sheet" or "source", for the published file an event came from.

Never put a nickname in a bracket, score table, picker or chart.

## Priorities

**High impact:** global search; bottom bar on phones; grouped tournaments; season timeline; tournament page layout; season page
order; filter bar; colour semantics; clubs count and default order; related events.

**Polish:** form chips; chart axes and labels; breadcrumbs; not-found and empty states; loading bar; contrast; bracket underlines;
name capitalisation; duplicate season text; focus and hover states.

**Data, not design (not changed here):** some published places are impossible for the field shown, such as 101st and 102nd in
Masters Open Outdoor Nationals 2024-25 (2 teams) and up to 107th in Uni Mixed Indoor Regionals (East, London & SE) 2026-27.
About 18 events are affected. They need fixing in the data pipeline.
