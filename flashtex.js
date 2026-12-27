// The FlashTeX demo: types an edit and replays what FlashTeX and pdfLaTeX show while it happens.
// The pages are real pdfLaTeX output (see demo/make.py).
import pages from "./flashtex-pages.js?v=1";

const $ = (id) => document.getElementById(id);
const COMPILE = 0.54; // seconds pdfLaTeX takes on a three-page homework, from the FlashTeX benchmarks
const quiet = matchMedia("(prefers-reduced-motion: reduce)");

const button = $("demo-run");
const typed = $("demo-typed");
const flashPage = $("flash-page");
const pdfPage = $("pdf-page");
const pdfState = $("pdf-state");
const news = $("demo-news");
const source = $("demo-before").parentElement;
const LINES = [78.3, 109, 134.8]; // where the last line of the page sits, before the edit and after each line it adds

/** Draws one typeset page and makes its box as tall as the text. Each item is a glyph and where it sits, or a rule. */
function show(page, n) {
  if (page.shown === n) return;
  page.shown = n;
  const last = Math.max(...pages.frames[n].split(";").filter((item) => item[0] !== "r").map((item) => item.split(" ")[2]));
  page.style.aspectRatio = `230 / ${LINES.find((line) => line >= last) + 9.2}`;
  page.innerHTML = pages.frames[n].split(";").map((item) => {
    const [what, x, y, w, h] = item.split(" ");
    return what === "r" ? `<path d="M${x} ${y}h${w}v${h}h-${w}z"/>` : `<path transform="translate(${x} ${y})" d="${pages.glyphs[what]}"/>`;
  }).join("");
}

/** When each keystroke lands. With reduced motion the edit arrives a line at a time. */
function schedule() {
  let at = 0.3;
  return pages.typed.map((key, i) => {
    const newline = key.startsWith("\n");
    if (quiet.matches) return newline ? (at += 1.5) : at;
    return (at += newline ? 0.35 : 0.05 + ((i * 37) % 60) / 1000);
  });
}

/** Puts the first keystrokes in the source, and makes its box as tall as the code. */
function type(count) {
  typed.textContent = pages.typed.slice(0, count).join("");
  source.style.setProperty("--rows", source.textContent.split("\n").length);
}

let keys = [];
let start = 0;
let stage = "ready"; // then typing and compiling

function enter(next, label, message) {
  stage = next;
  button.textContent = label;
  news.textContent = message;
}

function tick(now) {
  const t = (now - start) / 1000;
  const pressed = keys.filter((at) => at <= t).length;
  if (pressed && stage === "typing" && !pdfPage.matches(".stale")) {
    pdfPage.style.minHeight = `${pdfPage.getBoundingClientRect().height}px`; // it keeps its size until it compiles
    pdfPage.classList.add("stale");
    pdfState.textContent = "out of date";
  }
  type(pressed);
  show(flashPage, pages.shown[pressed]); // in time for the next frame, as in the app
  if (pressed === keys.length && stage === "typing") {
    enter("compiling", button.textContent, "The edit is typed, and FlashTeX's page already shows it. pdfLaTeX is compiling.");
    pdfState.textContent = "compiling";
  }
  if (t >= keys.at(-1) + COMPILE) {
    show(pdfPage, pages.shown.at(-1));
    pdfPage.classList.remove("stale");
    pdfPage.style.minHeight = "";
    pdfState.textContent = "up to date";
    return enter("ready", "Type it again", "pdfLaTeX's page shows the edit too.");
  }
  requestAnimationFrame(tick);
}

function reset() {
  type(0);
  show(flashPage, 0);
  show(pdfPage, 0);
  pdfState.textContent = "up to date";
}

button.addEventListener("click", () => {
  if (stage === "typing") start = Math.min(start, performance.now() - keys.at(-1) * 1000);
  if (stage !== "ready") return;
  reset();
  keys = schedule();
  start = performance.now();
  enter("typing", "Skip the typing", "Typing an edit. FlashTeX's page changes as it's typed.");
  requestAnimationFrame(tick);
});

$("demo-before").textContent = pages.before;
$("demo-after").textContent = pages.after;
reset();
$("demo").hidden = false;
