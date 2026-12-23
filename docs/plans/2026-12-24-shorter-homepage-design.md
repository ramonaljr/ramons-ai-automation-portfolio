# Shorter homepage

Approved by Ramon on 2026-12-24: "Trim the repeats", except that Portfolio keeps showing every workflow.

**Changed the same day:** Ramon asked for the full Process section back on the homepage, between Services and Working
together. It stays on /services too. Lines below that say it moves are superseded.

## Goal

Booking sat 25 screens down on desktop and 35 on phone, on a page of 28 and 40. Remove what is said twice, keep the
story and personality, and move detail one click away. Lengths below are screens on a 1440 × 900 desktop.

| Section                    | Before | Target | Change                                                                    |
| -------------------------- | ------ | ------ | ------------------------------------------------------------------------- |
| Hero, key facts            | 1.1    | 1.1    | None                                                                      |
| Work strip                 | 0.3    | 0      | Removed: Portfolio shows the same projects                                |
| Evening story              | 3.2    | 2.2    | Shorter pinned travel, same three acts                                    |
| Before/after               | 1.1    | 1.1    | None                                                                      |
| Calculator                 | 1.0    | 1.0    | Moves up, beside before/after                                             |
| Portfolio                  | 4.7    | ~4     | Every workflow stays in the rail and the grid; the rail scrolls less      |
| About                      | 2.9    | 1.6    | Six detailed roles and "How I work" open on click                         |
| Services                   | 2.8    | 1.3    | Seven services and one line per platform; tool diagrams stay on /services |
| Process                    | 4.4    | 0      | Moves in full to /services, `#process`                                    |
| Working together           | 1.8    | 1.8    | The one place that explains audit, build, retainer; links to the process  |
| Articles                   | 1.1    | 0.5    | Three plain links instead of picture cards                                |
| Questions, booking, footer | 3.3    | 3.3    | None                                                                      |

## Order

Hero, key facts, story, before/after, calculator, portfolio, about, services, working together, (testimonials),
articles, questions, booking.

## Links

- Menu "How I work" and footer "How it works" go to `/services#process`.
- An old `/#process` link is sent on to `/services#process` in the browser, because a hash never reaches the server.
- `#experience` still lands on the career history, and opens it.
- Sheet numbers become 01 / 02 and 02 / 02, since Process leaves the page.

## Checks

Types, lint, build, menu tests, browser tests for each moved link, and the page measured and looked at on desktop,
tablet and phone. Nothing goes live without Ramon's yes.
