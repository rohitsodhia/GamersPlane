# Dice options

What v1's per-game dice rules did, and what v2 still has to decide. "Games" is out of the 530 v1 games that had dice rules; a game can appear in several rows.

## Still to decide

| # | Option | Games | Example | What a rule needs |
|---|---|---|---|---|
| D1 | Color a die face | 393 | d20: 20 green, 1 red | die, faces, color |
| D2 | Text or symbol on a face | about 50–100 | Hit location: 6 shows "Head Hit!" | D1, plus text |
| D3 | Apply only when the reason says something | 53 or more | Only rolls with "Resource" in the reason | a reason filter |
| D4 | Matching dice | 40 | Highlight pairs | its own condition type |
| D5 | Last die | 24 | Treat the last die differently | its own condition type |
| D6 | d100 doubles | about 15 | 11, 22, 33 | its own condition type |
| D7 | Text or color by total | about 45 | 2d10 bands, critical miss tables | conditions on totals (so far, left out of rules) |
| D8 | Hide the total | 83 | Dice pools | a display setting |
| D9 | How exploded dice count successes | — | `6d10!>=8`: a chain of 10 and 9 is compared as one total, so it scores at most one success; many dice pools count each die | a decision on how a chain counts |

312 games need only D1 beyond what is already covered, and 28 need no rules at all. The counts don't separate out The One Ring rules, which its roller now replaces.

## Already covered

| v1 rule | Games | Now handled by |
|---|---|---|
| DC or AC read from the reason | 100 | `1d20+5 vs 15` |
| Counting successes | 42 | `10d10>=8` |
| 2d6 result bands | 31 | PbtA roller |
| d100 roll-under, with the target in the reason | up to 43 | `1d100<=45` (shows a success count, not "Success" or "Failed") |
| Sort the dice | 14 | `6d10s` or `6d10sd` (no click back to rolled order, unlike v1) |
