# How the five reference tools were used

| Tool | Used? | How |
|---|---|---|
| **ui-ux-pro-max** | Yes | Ran its design-system search for "sports auction game dark stadium cinematic". Took its accessibility checklist (contrast, 44px targets, visible focus, reduced motion, 375/768/1024/1440 widths, SVG not emoji). Rejected its generic "operations landing" pattern and Inter-only type, since the spec asks for a game arena, not a dashboard. Vendored in `.claude/skills/ui-ux-pro-max`. |
| **hallmark** | Guidance only | Anti-"AI slop" principles informed the select screen (no eyebrow-over-every-heading, no sign-up form, real action first). Its themes/linter target marketing pages, so the full build/lint flow was not run. Vendored in `.claude/skills/hallmark`. |
| **scrapling** | Not run | Web scraping library. Reserved for Phase 0 data collection, only where source terms permit. Vendored skill in `.claude/skills/scrapling`; `pip install scrapling` when needed. |
| **ponytail** | Not installed | A coding-agent behaviour plugin. Install with `scripts/setup-skills.ps1`. |
| **rea** | Not installed | Reverse-engineers apps and binaries. Not needed to build this game, and you asked not to copy the reference game, so it was left out. |
