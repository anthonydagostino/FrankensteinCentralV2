# Dashboard design

Why the dashboard is laid out the way it is, with the research each choice rests on. The point of the page is
efficiency: Anthony should find any reading in one glance, understand every part without a legend, and never have
to hunt. Nothing here is decoration.

## The shape

One page, five sections, a labeled sidebar on the left that doubles as a strip of instruments.

```
+------------+--------------------------------------------------+
| F Franken  | Good morning, Anthony          9:13 AM  (eye)(out)|
|            +--------------------------------------------------+
| THIS PAGE  |  (sun) Today   What needs attention, ...          |
| | Today 58°|  [attention strip]                                |
|   Money $566  [Brief            ] [Weather   ]                 |
|   Body   81|  [Calendar         ] [Subway    ]                 |
|   Life    4|                                                   |
|   Home  9 up  (bank) Money  Where the month stands, ...        |
|            |  [Finances         ] [Amex cards]                 |
| PAGES      |  [Recurring        ] [Benefits  ]                 |
|   Benefits |                                                   |
|   Fitness  |  (heart) Body ...                                 |
|   Chat     |                                                   |
|   Settings |                                                   |
| APPS       |                                                   |
|   Plex     |                                                   |
| [Glance]   |                                                   |
+------------+--------------------------------------------------+
```

- **Today**: the attention strip, the brief, the calendar, the weather, the subway.
- **Money**: finances, recurring charges, the Amex cards, their benefits.
- **Body**: Lock-In training, the Oura ring, the Withings scale, the muscle map.
- **Life**: places visited (the globe), the bucket list, Plex.
- **Home**: containers, Vaultwarden, service health.

Under the large breakpoint the sidebar is gone and the same five entries sit in a row under the top bar; the cards
stack in reading order (left column, then right).

## The choices and what backs them

**A sidebar with visible labels, never an icon rail or a hamburger.** Nielsen Norman Group measured hidden
navigation across 179 participants on six sites: discoverability was cut almost in half, tasks took longer, and
the effect was worse on desktop than on phones ([NN/g, hamburger menus](https://www.nngroup.com/articles/hamburger-menus/),
[NN/g, desktop hidden navigation](https://www.nngroup.com/articles/find-navigation-desktop-not-hamburger/)). NN/g's
icon guidance is that labels must be visible at all times, not on hover ([NN/g, icon usability](https://www.nngroup.com/articles/icon-usability/));
UserTesting's study of 190 icons found people predicted an icon's meaning 88 percent of the time with a label and 60
percent without ([UserTesting](https://www.usertesting.com/blog/user-friendly-ui-icons/)). A left column also scans
faster than a top row: one eye tracking summary counts six items read in the left navigation against three in a top
bar within the same fixations ([UX Movement](https://uxmovement.com/navigation/top-navigation-vs-left-navigation-which-works-better/)).
So the sidebar never collapses, and on a phone it becomes a labeled row, not a menu.

**Five sections, fixed order.** Hick's law says decision time grows with the number of choices, and Miller's seven
plus or minus two is about working memory, not menus; the practical lever is chunking, grouping items so fewer are
weighed at once, and broad and shallow beats deep ([IxDF, Hick-Hyman](https://ixdf.org/literature/article/the-hick-hyman-law-an-argument-against-complexity-in-user-interface-design),
[Hick's law](https://en.wikipedia.org/wiki/Hick%27s_law)). The order never changes because spatial memory only forms
when things stay put: NN/g finds people learn where things are by repeated use and remember an approximate
"neighborhood", and adaptive layouts that rearrange themselves break that ([NN/g, spatial memory](https://www.nngroup.com/articles/spatial-memory/)).

**Sections on one page, not tabs or sub pages.** Baymard's testing found content hidden in horizontal tabs was
overlooked, and that tabs disappear once the page scrolls so the user has to scroll back up to pick the next one
([Baymard, avoid horizontal tabs](https://baymard.com/blog/avoid-horizontal-tabs)); a sticky table of contents beats
them. NN/g says in-page links are most valuable on long pages and show the page's contents better than headings do
because they sit together in one place ([NN/g, in-page links](https://www.nngroup.com/articles/in-page-links-content-navigation/)).
The sidebar is that table of contents. The sticky top bar is thin and each section has a scroll margin so a jump never
lands a heading under the bar, which NN/g lists as the one thing sticky elements get wrong.

**"You are here."** NN/g's wayfinding guidance is that a site should always answer where the visitor is, usually by
marking the navigation entry ([NN/g, navigation: you are here](https://www.nngroup.com/articles/navigation-you-are-here/)).
The current section carries a short accent bar on its left and `aria-current="location"`, kept in step with the
scroll by one listener (the section whose heading last passed a third of the way down the window).

**The sidebar carries a reading per section.** This is the one idea here that is ours. A dashboard is for the
quick read, and Stephen Few's definition is "a single screen display of the most important information people need
to do a job" ([Few, Why most dashboards fail](https://blogs.ischool.berkeley.edu/i247s13/files/2013/02/WhyMostDashboardsFail.pdf)).
This page cannot be a single screen (it has sixteen cards), so the sidebar is: the temperature or the count of
alerts, what is left to spend, readiness, pins on the globe, containers up. Each entry answers the question its
section exists for before it is opened. The readings come from the same queries the cards use, so they cost no
requests. Tufte's small multiples are the model: several readouts in a compact, consistent form ([Tufte, executive dashboards](https://www.edwardtufte.com/notebook/executive-dashboards/)).

**Color is spent on trouble only.** Preattentive attributes (color, position, length) are seen before attention is
paid, which makes them powerful and easy to waste ([NN/g, preattentive processing](https://www.nngroup.com/articles/dashboards-preattentive/)).
Few and the Esri dashboard guide both name "too much color" as the common failure. A reading is grey until something
is wrong (red) or wants a nudge (amber); a green dot means healthy and nothing else; the attention strip keeps its
per-source hues because there the color is the label.

**Grouping by space.** NN/g calls proximity the strongest Gestalt cue, able to overpower color and shape
([NN/g, proximity](https://www.nngroup.com/articles/gestalt-proximity/)). Cards inside a section sit 16px apart;
sections sit 40px apart with a heading and a one line blurb, so the five groups read as groups before any word is read.

**Less ink.** Tufte's data-ink ratio: erase what does not carry data ([Tufte, data-ink](https://jtr13.github.io/cc19/tuftes-principles-of-data-ink.html)).
Sixteen cards each saying "Updated just now" said nothing; the footer now appears only when the data is stale,
older than ten minutes, or not configured, and the age is always in the status dot's tooltip. Figures use tabular
numerals so columns line up and a refreshing value does not jitter ([Vaadin typography](https://vaadin.com/docs/latest/designing-apps/typography)).

**Dark, not black.** Pure white on pure black makes halation worse for people with astigmatism, and readability
research favors moderate contrast in dark interfaces ([TidBITS, the dark side of dark mode](https://tidbits.com/2019/05/31/the-dark-side-of-dark-mode/),
[accessibilitychecker.org](https://www.accessibilitychecker.org/blog/dark-mode-accessibility/)). Text is off-white
(#cfd2d7) on charcoal; the true black backdrop stays a choice in Settings for an OLED in a dark room.

**Keys 1 to 5 jump between sections.** Fitts's law makes the keyboard the fastest target of all; the hint is the
small number at the right of each section heading and in each sidebar entry's tooltip. Typing in a field never
triggers it.

## What was left alone

- The glance view and the kiosk are a different job (one fixed screen, no scrolling) and keep their own layout.
- Widgets are unchanged inside; this is the frame around them.
- The theme (charcoal, silver accent, green for healthy only) is from the earlier redesign and stays.
