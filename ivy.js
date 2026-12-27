// Connects the Ivy code to the robot on the field. The line that's running lights up, the lanes show what's happening
// inside it, and the lines can be picked to run from there or moved into another order.
import { reorder, runFrom, toggle, watch } from "./field.js?v=8";
import { ORDER, PERIOD, ROUND } from "./routine.js?v=7";
import "./sortable.min.js?v=1"; // github.com/SortableJS/Sortable, which adds window.Sortable

const $ = (id) => document.getElementById(id);
const code = $("routine");
const cycles = $("cycles");
const waiting = [...code.children].find((line) => line.textContent.includes("waitMs(500)")); // runs along with the last line
const tracks = Object.fromEntries([...$("lanes").querySelectorAll("[data-lane]")].map((track) => [track.dataset.lane, track]));
const [first, park, last] = code.querySelectorAll("#routine > .line");
/** The lines of code in the order the robot runs them, which is behind the page's while a line is being dragged. */
const linesOf = (routine) => [first, ...routine.order.map((key) => cycles.querySelector(`[data-cycle="${key}"]:not(.sortable-fallback) .line`)), park, last];

let shown = {}; // the routine and the line that the code and the lanes show
let blocks = [];

/** Fills the lanes with everything that runs inside a line. */
function fill(line) {
  for (const track of Object.values(tracks)) track.replaceChildren();
  const long = line.end - line.start;
  blocks = line.parts.map((part) => {
    const block = document.createElement("i");
    const share = (part.end - part.start) / long;
    block.className = part.label === "shootMotif()" ? "burst" : "";
    block.innerHTML = share < 0.12 ? "" : part.label.replace(/^follow\(|(?<=^wait)Ms.*|(?<=^shoot)Motif.*|(?<=^follow.*)\)$/g, "<b>$&</b>"); // the <b> parts are left out where they do not fit
    block.style.left = `${((part.start - line.start) / long) * 100}%`;
    block.style.width = `${share * 100}%`;
    tracks[part.lane].append(block);
    return { ...part, block };
  });
  fit();
}

/** Shortens the labels that are too long for their block, and leaves out the ones that still are. */
function fit() {
  for (const { block } of blocks) {
    block.classList.remove("tight", "bare");
    for (const shorter of ["tight", "bare"]) if (block.scrollWidth > block.clientWidth) block.classList.add(shorter);
  }
}

watch((t, routine, playing) => {
  $("play-here").textContent = playing ? "Pause" : "Run";
  const now = routine.lines.findIndex((line) => t >= line.start && t < line.end);
  if (routine !== shown.routine) {
    const { launched, duration, order: running } = routine;
    $("score").textContent = `This order shoots ${launched.length} of ${ROUND} balls in ${duration.toFixed(1)} s${duration > PERIOD ? ", over the 30 s allowed" : ""}.`;
    $("undo").hidden = running.every((key, i) => key === ORDER[i]);
  }
  if (routine !== shown.routine || now !== shown.now) {
    linesOf(routine).forEach((line, i) => line.classList.toggle("on", i === now));
    waiting.classList.toggle("on", now === routine.lines.length - 1);
    if (now >= 0) {
      fill(routine.lines[now]);
      $("inside").textContent = linesOf(routine)[now].textContent.trim().replace(/\(.*/, "");
    }
    shown = { routine, now };
  }
  const line = routine.lines[now];
  $("now").style.left = `${line ? ((t - line.start) / (line.end - line.start)) * 100 : 100}%`;
  for (const { block, start, end } of blocks) block.classList.toggle("on", t >= start && t < end);
});

code.addEventListener("click", (e) => {
  const at = linesOf(shown.routine).indexOf(e.target.closest(".line"));
  if (at >= 0) runFrom(shown.routine.lines[at].start);
});
$("play-here").addEventListener("click", toggle);

/* Moving lines */

const moved = () => reorder([...cycles.children].map((item) => item.dataset.cycle));
new Sortable(cycles, { handle: ".grip", animation: 150, forceFallback: true, ghostClass: "gap", onEnd: moved });
cycles.addEventListener("keydown", (e) => {
  const item = e.target.matches(".grip") && e.target.parentElement;
  const next = item && { ArrowUp: item.previousElementSibling, ArrowDown: item.nextElementSibling }[e.key];
  if (!next) return;
  e.preventDefault();
  next[e.key === "ArrowUp" ? "before" : "after"](item);
  e.target.focus();
  moved();
});
$("undo").addEventListener("click", () => {
  cycles.append(...ORDER.map((key) => cycles.querySelector(`[data-cycle="${key}"]`)));
  moved();
});

for (const button of code.querySelectorAll("button")) button.disabled = false;
for (const id of ["result", "lanes"]) $(id).hidden = false;
new ResizeObserver(fit).observe($("lanes")); // also runs once now that they have a size
document.fonts?.ready.then(fit);
