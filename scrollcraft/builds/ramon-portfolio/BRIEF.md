# BRIEF — Ramon's AI Automation Portfolio (Scrollcraft Full-Suite Upgrade)

**Status:** Interviewed & approved in conversation (2026-12-21)
**Scope:** Homepage scroll experience + connected Call Brief signature move + dense-GOP scroll-scrubbed walkthroughs on `/case-study/[slug]`

## 1. The Eight Brief Topics

1. **Vibe (3-5 words):** Calm, tactile, editorial, trustworthy. Autumn drafting-room craft over real production workflows.
2. **Scroll journey:** Kept frosted intro handover -> 5-plane dimensional Fuji & founder hero -> Work strip & Proof -> Pinned 3-act Story (the peak) -> Scroll-wiped Before/After -> Lateral scroll-pan Selected Work rail -> Editorial About -> Services index -> Unpinned interactive Process drafting sheet -> Connected Savings Calculator -> Engagement path -> Articles -> FAQ -> Contact with resolved Call Brief & Calendly -> Footer reveal.
3. **Energy curve:** Quiet presence at open -> rises through Tension into System Clarity and Relief at the Story peak -> sharpens in Before/After -> opens sideways for breadth in Selected Work -> settles into calm editorial reading for About, Services, and Process -> engages hands-on in the Savings Calculator -> resolves warmly at Contact and Footer.
4. **Emotion & ONE moment to remember:** Visitors move from recognition ("9:14 PM, work still waiting") to concrete relief ("home by five"), then feel agency as their own task, bookmarked builds, and hours follow them into the booking panel.
5. **Signature move (what no other portfolio does):** A live **Automation Call Brief** ledger floating quietly bottom-left as visitors pick their bottleneck task, bookmark matching systems, and dial their own hours, then docking inside Contact with prefilled `mailto:`, Calendly `a1` context, copy, and a 1-click `.md` download.
6. **Aesthetic distance from premium-minimal:** Editorial cream/terracotta/slate system with Studio Okafor drafting-sheet headers (`Sheet 01 / 03` - `03 / 03`), kept intact by user choice.
7. **One unbroken world or distinct scenes?** Continuous autumn environment (`BlossomStoryBackground` with Mount Fuji and kept `hero-compute.mp4` ambient loop) framing distinct scroll devices per beat.
8. **Supplied assets & explicit keeps:**
   - Kept intact: `IntroAnimation` frosted handover, `hero-compute.mp4` loop, `CustomCursor` + `"Hover to see the blueprint"` pill, `Sheet 01 / 03` - `03 / 03` headers.
   - Real assets: `hero-fuji-autumn-1920.mp4` / poster, `ramon-portrait-cutout.webp`, `ramon-portrait-blueprint.webp`, `autumn-environment-overlay.webp`, 11 real workflow films in `public/films/*.mp4`, real `RUN_LOGS` timings.

## 2. Feeling Curve (One Line per Beat)

1. **Presence & Trust** — 5-plane dimensional Fuji, autumn branches, and founder cutout separating subtly with scroll and fine pointer (after kept intro handover).
2. **Tension -> Clarity -> Relief (THE PEAK)** — Sole pinned narrative act (`StorySection`, `320vh`, overlapping crossfades, scroll-driven Stageshow scenes).
3. **Concrete Proof** — Scroll-wiped (`clip-path`) `BeforeAfterSection` peeling the automated workflow over manual steps, seeding the visitor's Call Brief.
4. **Breadth & Credibility** — Scroll-driven lateral `pan` Selected Work rail (with `Scroll rail | Grid` toggle, platform filters, and `+ Brief` bookmark).
5. **Substance & Confidence** — Calm editorial flow: About (`IntroSection`), Services (`ServicesSection`), and unpinned interactive drafting-sheet `HowItWorksSection`.
6. **Ownership & Agency** — Connected `SavingsCalculatorSection` feeding the Call Brief, followed by `EngagementSection`, `ArticlesSection`, and `FaqSection`.
7. **Resolution & Commitment** — `ContactSection` where the floating Call Brief pill docks into a full downloadable/prefilled brief beside Calendly, closing with `FooterReveal` + `SiteFooter`.

## 3. The Peak

> "The inbox hits 9:14 PM with work piling up, then as you scroll the workflow runs every item through and clears the day to five o'clock before the whole page even moves on."

Lives in: `StorySection` (`320vh` track, sole pinned narrative act on the homepage).

## 4. Tell-Someone Sentence

> "It's the site where Mount Fuji and autumn branches shift around the founder as you scroll, you pick the weekly task eating your team's time, bookmark systems, dial in your own hours, and arrive at the booking calendar with a downloadable automation brief already written for your call."

## 5. Authored Silence & Honesty Rules

- Zero invented stats; untimed `RUN_LOGS` remain untimed dots.
- `BeforeAfterSection` timings stay labelled illustrative; `SavingsCalculatorSection` keeps the 60% planning-assumption disclaimer verbatim.
- `StorySection` holds overlapping fade windows (no blank gap between acts).

## 6. Cold Feel-Check Diff (2026-12-21)

| Beat | Intended Feeling | Observed Cold (from Contact Sheets) | Change Made |
|---|---|---|---|
| Hero | Presence & Trust | Grounded, calm, crisp separation between Fuji, founder cutout, and autumn branch (`far +50.4px`, `subject +17.6px`, `fg -28.8px`); subtle blueprint reveal works live | Kept `IntroAnimation` handover; widened Fuji mask, added pointer depth & mobile lower-right cutout |
| Story Peak | Tension -> Clarity -> Relief | Holds attention cleanly across `320vh`; zero blank frame at handoffs (`maxCopyOp >= 0.84`) | Overlapping `ACT_WINDOWS`, directional `y` motion, `data-sc-verify-state` |
| Before / After | Concrete Proof | Initially clipped mid-wipe on desktop and cropped right edge on mobile | Earlier wipe range `['start 0.98', 'start 0.48']` + mobile `clip-path: none` |
| Selected Work | Breadth & Credibility | First pass deadlocked wrap vs `overflow: 0`; second pass clipped card foot under heading inside `100svh` | Kept rail unwrapped for measurement, moved `SectionIntro` above `.wk-pan-track`, tightened `.wk-card--rail` (`overflow=3712px`, full cards unclipped) |
| About / Services / Process | Substance & Confidence | Unpinned Process drafting sheet (`744px`) keeps calm reading cadence without competing with Story peak | Removed `388svh` sticky track; added Prev/Next & arrow navigation |
| Savings -> Contact | Ownership & Resolution | Resolved Call Brief card sits cleanly beside Calendly, floating pill hides at `#contact`, `.md` download & prefilled `mailto:` work | Added live Call Brief provider, dock, summary, and case-study bookmark toggles |
| Case Studies | Tactile Technical Proof | Both `ai-invoice-processing-approval` and `solar-lead-scoring-follow-up` dense-GOP reels paint and scrub smoothly in sync with `RUN_LOGS` | Encoded 11 silent 10s/18fps `-g 6`/`-g 4` MP4 reels + `CaseStudyScrubChapter` |

