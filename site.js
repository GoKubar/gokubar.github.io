import {
  FIELD, PERIOD, DEFAULT_SPOT, SPOT_LIMITS, buildRoutine, poseAt, frameAt,
} from "./routine.js?v=2";

const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";
const still = matchMedia("(prefers-reduced-motion: reduce)");

/* The field */
{
  const field = $("field");
  const spotEl = $("spot");
  const robot = $("robot");
  const pods = [...robot.querySelectorAll(".pod")];
  const arrows = $("velocities");
  const gate = $("gate");
  const layer = $("balls");
  const routes = $("routes");
  const play = $("play");
  const scrub = $("scrub");
  const reset = $("reset");
  const verdict = $("verdict");

  let routine = buildRoutine();
  let t = 0;
  let playing = false;
  let last = 0;
  let wanted = !still.matches; // runs on arrival unless the visitor asked for less motion

  const balls = routine.frames[0].balls.map(({ colour }) => {
    const c = document.createElementNS(SVG, "circle");
    c.setAttribute("class", colour);
    layer.append(c);
    return c;
  });

  /** An arrow from a wheel along its velocity. Full speed is about 13 in long on the field. */
  function arrow({ x, y, vx, vy }) {
    const speed = Math.hypot(vx, vy);
    if (speed < 2) return "";
    const [ux, uy] = [vx / speed, vy / speed];
    const [tx, ty] = [x + vx * 0.15, y + vy * 0.15];
    const at = (back, side) => `${(tx - ux * back - uy * side).toFixed(2)} ${-(ty - uy * back + ux * side).toFixed(2)}`;
    return `M${x} ${-y}L${at(0, 0)}M${at(2, 1.4)}L${at(0, 0)}L${at(2, -1.4)}`;
  }

  // A corner of the 18 in robot has to reach one of the two taped launch zones.
  const legal = ({ x, y }) => {
    const side = Math.abs(x - 72);
    return Math.min(72 + side - y, y + side - 24) / Math.SQRT2 < 12.7;
  };

  function draw() {
    const pose = poseAt(routine, t);
    const deg = (pose.heading * 180) / Math.PI;
    const place = `translate(${pose.x} ${FIELD - pose.y}) rotate(${-deg})`;
    robot.setAttribute("transform", place);
    arrows.setAttribute("transform", place);
    const frame = frameAt(routine, t);
    frame.wheels.forEach((w, i) => {
      pods[i].setAttribute("transform", `translate(${w.x} ${-w.y}) rotate(${(-w.angle * 180) / Math.PI})`);
    });
    arrows.setAttribute("d", frame.wheels.map(arrow).join(""));
    gate.setAttribute("class", frame.open ? "open" : "");
    frame.balls.forEach((ball, i) => {
      let { x, y } = ball;
      if (ball.state === "robot") {
        x = pose.x + ball.x * Math.cos(pose.heading);
        y = pose.y + ball.x * Math.sin(pose.heading);
      }
      balls[i].setAttribute("cx", x);
      balls[i].setAttribute("cy", FIELD - y);
      balls[i].setAttribute("r", ball.state === "robot" ? 2.1 : 2.5 * (1 + 0.5 * ball.lift));
    });
    scrub.value = t;
    scrub.style.setProperty("--at", t / scrub.max);
    scrub.setAttribute("aria-valuetext", `${t.toFixed(1)} seconds`);
  }

  function report() {
    const total = routine.duration;
    const fits = total <= PERIOD;
    const ok = legal(routine.spot);
    verdict.textContent = !ok
      ? `${total.toFixed(1)} s, but outside the taped launch zones.`
      : fits
        ? `${total.toFixed(1)} s of the 30 s allowed.`
        : `${total.toFixed(1)} s, which is over the 30 s allowed.`;
    verdict.classList.toggle("over", !fits || !ok);
  }

  function replan(spot) {
    const share = t / routine.end;
    const clampTo = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
    routine = buildRoutine({ x: clampTo(spot.x, SPOT_LIMITS.x), y: clampTo(spot.y, SPOT_LIMITS.y) });
    t = share * routine.end;
    routes.setAttribute("d", routine.d);
    spotEl.setAttribute("transform", `translate(${routine.spot.x} ${FIELD - routine.spot.y})`);
    scrub.max = Math.max(PERIOD, routine.end).toFixed(2);
    scrub.style.setProperty("--done", Math.min(1, routine.duration / scrub.max));
    reset.hidden = routine.spot.x === DEFAULT_SPOT.x && routine.spot.y === DEFAULT_SPOT.y;
    report();
    draw();
  }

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
    play.dataset.on = on;
    play.setAttribute("aria-label", on ? "Pause the robot" : "Run the robot");
    if (on) {
      if (t >= routine.end) t = 0;
      last = performance.now();
      requestAnimationFrame(tick);
    }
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
  });
  spotEl.addEventListener("pointermove", (e) => {
    if (!grab) return;
    const p = toField(e);
    replan({ x: p.x + grab.x, y: p.y + grab.y });
  });
  for (const type of ["pointerup", "pointercancel"]) spotEl.addEventListener(type, () => (grab = null));
  spotEl.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
  field.addEventListener("click", (e) => !spotEl.contains(e.target) && replan(toField(e)));
  spotEl.addEventListener("keydown", (e) => {
    const by = e.shiftKey ? 6 : 2;
    const move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key];
    if (!move) return;
    e.preventDefault();
    replan({ x: routine.spot.x + move[0], y: routine.spot.y + move[1] });
  });

  play.addEventListener("click", () => setPlaying(!playing));
  scrub.addEventListener("input", () => {
    setPlaying(false);
    t = Math.min(+scrub.value, routine.end);
    draw();
  });
  scrub.addEventListener("keydown", (e) => {
    const by = { ArrowLeft: -0.5, ArrowDown: -0.5, ArrowRight: 0.5, ArrowUp: 0.5 }[e.key];
    if (!by) return;
    e.preventDefault();
    scrub.value = +scrub.value + by;
    scrub.dispatchEvent(new Event("input"));
  });
  reset.addEventListener("click", () => {
    replan(DEFAULT_SPOT);
    spotEl.focus({ preventScroll: true });
  });

  $("controls").hidden = false;
  $("hint").hidden = false;
  t = 2.9; // mid-pickup, so the still frame already shows the robot at work
  replan(DEFAULT_SPOT);

  // Rest while the field is off screen.
  play.addEventListener("click", () => (wanted = playing));
  scrub.addEventListener("input", () => (wanted = false));
  new IntersectionObserver(([entry]) => setPlaying(entry.isIntersecting && wanted), { threshold: 0.2 }).observe(field);
}

/* The race: both bars at their measured speed, in real time */
{
  const race = $("race");
  const run = $("run-race");
  const clock = $("clock");
  const done = $("clock-done");
  const FULL = 12.1;
  let raf = 0;
  run.hidden = false;
  run.addEventListener("click", () => {
    cancelAnimationFrame(raf);
    let start;
    done.textContent = "";
    run.textContent = "Run it again";
    const step = (now) => {
      start ??= now;
      const s = Math.min(FULL, (now - start) / 1000);
      race.style.setProperty("--pdf", s / FULL);
      race.style.setProperty("--flash", Math.min(1, s / 0.0196));
      if (s < FULL) {
        clock.textContent = `${s.toFixed(1)} s`;
        raf = requestAnimationFrame(step);
      } else {
        clock.textContent = done.textContent = `pdfLaTeX finished in ${FULL} s.`;
      }
    };
    raf = requestAnimationFrame(step);
  });
}
