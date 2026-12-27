// Draws the field at the top of the page and handles its controls. The maths is in routine.js.
import {
  FIELD, PERIOD, ROUND, DEFAULT_SPOT, SPOT_LIMITS, RADIUS, COLOURS,
  buildRoutine, stepAt, poseAt, frameAt,
} from "./routine.js?v=7";

const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";
const deg = (angle) => ((angle * 180) / Math.PI).toFixed(1);
const n2 = (v) => v.toFixed(2);

const field = $("field");
const scene = $("play-field"); // everything drawn on it, which the Ivy section shows again on small screens
const spotEl = $("spot");
const robot = $("robot");
const pods = [...robot.querySelectorAll(".pod")];
const arrows = $("velocities");
const gate = $("gate");
const routes = $("routes");
const leg = $("leg");
const play = $("play");
const scrub = $("scrub");
const tally = $("tally");
const reset = $("reset");
const hint = $("hint");
const verdict = $("verdict");

const watchers = []; // told about every frame, such as the code beside the field

let routine;
let t = 0;
let playing = false;
let last = 0;
let wanted = !matchMedia("(prefers-reduced-motion: reduce)").matches; // runs on arrival unless the visitor asked for less motion

const balls = COLOURS.map((colour) => {
  const ball = document.createElementNS(SVG, "circle");
  ball.setAttribute("class", colour);
  ball.setAttribute("r", RADIUS);
  $("balls").append(ball);
  return ball;
});

/** An arrow from a wheel along its velocity. Full speed is about 13 in long on the field. */
function arrow({ x, y, vx, vy }) {
  const speed = Math.hypot(vx, vy);
  if (speed < 6) return "";
  const [ux, uy] = [vx / speed, vy / speed];
  const long = speed * 0.15;
  const head = Math.min(2, long / 2);
  const at = (along, side) => `${n2(x + ux * along - uy * side)} ${n2(-(y + uy * along + ux * side))}`;
  return `M${at(0, 0)}L${at(long, 0)}M${at(long - head, head)}L${at(long, 0)}L${at(long - head, -head)}`;
}

function draw() {
  const pose = poseAt(routine, t);
  const frame = frameAt(routine, t);
  const place = `translate(${n2(pose.x)} ${n2(FIELD - pose.y)}) rotate(${deg(-pose.heading)})`;
  robot.setAttribute("transform", place);
  arrows.setAttribute("transform", place);
  frame.wheels.forEach((w, i) => pods[i].setAttribute("transform", `translate(${n2(w.x)} ${n2(-w.y)}) rotate(${deg(-w.angle)})`));
  arrows.setAttribute("d", frame.wheels.map(arrow).join(""));
  gate.setAttribute("d", `M${n2(7 * frame.gate)} 74.5H10`); // it opens by sliding out of the balls' way
  frame.balls.forEach(({ x, y }, i) => {
    balls[i].setAttribute("cx", n2(x));
    balls[i].setAttribute("cy", n2(FIELD - y));
  });

  const step = stepAt(routine, t);
  if (leg.step !== step) {
    leg.step = step;
    leg.setAttribute("d", step.path.d);
  }
  leg.classList.toggle("done", t >= step.end);

  scene.classList.toggle("running", playing || t >= routine.duration);
  scrub.value = t;
  scrub.style.setProperty("--at", t / scrub.max);
  scrub.setAttribute("aria-valuetext", `${t.toFixed(1)} seconds, ${frame.shot} of ${ROUND} balls shot`);
  tally.textContent = `${frame.shot} of ${ROUND} shot`;
  for (const tell of watchers) tell(t, routine, playing);
}

/* Trying other shooting spots */

function report() {
  const { duration, legal, launched } = routine;
  const time = `${duration.toFixed(1)} s`;
  const late = duration > PERIOD;
  const missed = ROUND - launched.length;
  let text = `The routine takes ${time}${late ? ", which is over the 30 s allowed" : " of the 30 s allowed"}.`;
  if (!legal) text = `The robot has to touch a launch zone when it shoots, and from here it doesn't.`;
  else if (missed) text = text.replace(/\.$/, `${late ? "," : ""} and the robot misses ${missed} of the ${ROUND} shots.`);
  verdict.textContent = text;
  verdict.classList.toggle("over", late || !legal || missed > 0);
  scene.classList.toggle("outside", !legal);
}

function replan(spot, order = routine?.order) {
  const keep = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
  const share = routine ? t / routine.duration : 0;
  routine = buildRoutine({ x: keep(spot.x, SPOT_LIMITS.x), y: keep(spot.y, SPOT_LIMITS.y) }, order);
  if (share) t = Math.min(share * routine.duration, routine.end);
  routes.setAttribute("d", routine.d);
  spotEl.setAttribute("transform", `translate(${n2(routine.spot.x)} ${n2(FIELD - routine.spot.y)})`);
  scrub.max = routine.end.toFixed(2);
  scrub.style.setProperty("--done", Math.min(1, routine.duration / scrub.max));
  const moved = routine.spot.x !== DEFAULT_SPOT.x || routine.spot.y !== DEFAULT_SPOT.y;
  reset.hidden = !moved;
  hint.hidden = moved;
  report();
  draw();
}

// Replanning takes a few milliseconds, so do it at most once per frame however fast the pointer moves.
let next = null;
function aim(spot) {
  if (!next) requestAnimationFrame(() => {
    const to = next;
    next = null;
    replan(to);
  });
  next = spot;
}

const toField = (e) => {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(field.getScreenCTM().inverse());
  return { x: p.x, y: FIELD - p.y };
};
let grab = null; // from the pointer to the middle of the ring, so the ring doesn't jump when picked up
spotEl.addEventListener("pointerdown", (e) => {
  const p = toField(e);
  grab = { x: routine.spot.x - p.x, y: routine.spot.y - p.y };
  spotEl.setPointerCapture(e.pointerId);
  e.preventDefault();
  spotEl.focus({ preventScroll: true });
  scene.classList.add("aiming");
});
spotEl.addEventListener("pointermove", (e) => {
  if (!grab) return;
  const p = toField(e);
  aim({ x: p.x + grab.x, y: p.y + grab.y });
});
for (const type of ["pointerup", "pointercancel"]) {
  spotEl.addEventListener(type, () => {
    grab = null;
    scene.classList.remove("aiming");
  });
}
spotEl.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
field.addEventListener("click", (e) => !spotEl.contains(e.target) && aim(toField(e)));
spotEl.addEventListener("keydown", (e) => {
  const by = e.shiftKey ? 6 : 2;
  const move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key];
  if (!move) return;
  e.preventDefault();
  const from = next ?? routine.spot;
  aim({ x: from.x + move[0], y: from.y + move[1] });
});
reset.addEventListener("click", () => {
  replan(DEFAULT_SPOT);
  spotEl.focus({ preventScroll: true });
});

/* Playing it */

function tick(now) {
  if (!playing) return;
  t += Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  if (t >= routine.end) {
    t = routine.end;
    wanted = false;
    setPlaying(false);
  }
  draw();
  requestAnimationFrame(tick);
}
function setPlaying(on) {
  if (on === playing) return;
  playing = on;
  play.textContent = on ? "Pause" : "Run";
  play.setAttribute("aria-label", on ? "Pause the robot" : "Run the robot");
  if (!on) return draw();
  if (t >= routine.end) t = 0;
  draw();
  last = performance.now();
  requestAnimationFrame(tick);
}
/** Stops at time t and shows it. */
function show(time) {
  wanted = false;
  setPlaying(false);
  t = Math.min(time, routine.end);
  draw();
}

export function toggle() {
  setPlaying(!playing);
  wanted = playing;
}
play.addEventListener("click", toggle);
scrub.addEventListener("input", () => show(+scrub.value));
scrub.addEventListener("keydown", (e) => {
  const by = { ArrowLeft: -0.5, ArrowDown: -0.5, ArrowRight: 0.5, ArrowUp: 0.5 }[e.key];
  if (!by) return;
  e.preventDefault();
  show(Math.max(0, t + by));
});
// Partway through a turn, where the four arrows differ the most
$("turn").addEventListener("click", () => {
  show(routine.steps.find((s) => s.from !== s.to).start + 0.25);
  field.scrollIntoView({ block: "center" });
});

/** Calls tell(time, routine, playing) now and whenever the picture changes. */
export function watch(tell) {
  watchers.push(tell);
  tell(t, routine, playing);
}
/** Runs the cycles in another order, from the first line that changed. */
export function reorder(order) {
  const first = order.findIndex((key, i) => key !== routine.order[i]);
  if (first < 0) return;
  replan(routine.spot, order);
  runFrom(routine.lines[first + 1].start);
}
export function runFrom(time) {
  t = time;
  wanted = true;
  setPlaying(true);
  draw();
}

$("controls").hidden = false;
$("turn").disabled = false;
// Without autoplay, show the robot partway through a pickup rather than waiting at the start.
if (!wanted) t = 2.9;
replan(DEFAULT_SPOT);

// Rest while the field is off screen, both here and next to the Ivy code.
const seen = new Set();
const observer = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) seen[isIntersecting ? "add" : "delete"](target);
  setPlaying(seen.size > 0 && wanted);
}, { threshold: 0.2 });
observer.observe(field);
observer.observe($("again"));
