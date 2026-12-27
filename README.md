# gokubar.github.io

Kabir Goyal's personal site. Plain HTML, CSS and JavaScript, with no build step and no dependencies.

- `index.html` and `style.css` are the page.
- `routine.js` is the robot's autonomous routine as plain math: the poses come from the robot's code at Worlds in 2026, the wheels use Pedro Pathing's swerve formula, and the balls roll down the ramp in a small simulation.
- `site.js` draws the routine and runs the FlashTeX timing race.

Preview it with `python3 -m http.server` and open http://localhost:8000. After changing `style.css`, `site.js` or `routine.js`, raise the `?v=` number in `index.html`, `404.html` and the import in `site.js`, because GitHub Pages caches files.

Fonts are Schibsted Grotesk and JetBrains Mono, both under the SIL Open Font License (see `fonts/`).
