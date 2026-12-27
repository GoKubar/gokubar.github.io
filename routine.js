// The autonomous routine drawn at the top of the page, as plain math with no DOM.
//
// The poses, control points, headings and waits are from the code our swerve robot ran at Worlds in
// spring 2026 (the version of Auto.java at commit cd3fc8d):
//   github.com/MOEbo-Sapiens/moebo-sapiens-decode, TeamCode/.../opmodes/Auto.java
// The wheel offsets and top speed are from PedroConstants.java in the same commit.
// The timing is a trapezoidal motion profile like the one in MOEtion's planner:
//   github.com/GoKubar/MOEtion, path-visualizer/src/lib/sim.ts
// The wheel velocities use the same formula as computePodPowers in Pedro Pathing's Swerve.java.
// Field dimensions are from section 9 of the DECODE competition manual.
// Units are inches, seconds and radians. The field is 144 in square with the origin at the bottom left.

export const FIELD = 144;
export const PERIOD = 30; // the autonomous period of an FTC match
export const DEFAULT_SPOT = { x: 53.99, y: 78.86 };
export const SPOT_LIMITS = { x: [26, 78], y: [12, 112] };

const VMAX = 85.758; // the robot's measured top speed
const AMAX = 80; // close to its measured braking rate
const SHOT_TIME = 0.3; // shootTime in Auto.java
const TURN_TIME = 0.35;
const POD = { x: 276.948 / 25.4 / 2, y: 346 / 25.4 / 2 }; // each wheel's distance from the robot's centre
const POD_TURN_RATE = 4 * Math.PI; // how fast a wheel can swing round, an estimate

const START = { x: 17.735, y: 110.63 };
const PRELOAD_OFFSET = { x: 58 - 53.99, y: 86 - 78.86 }; // the first shot is taken slightly nearer the goal
const PARK = { x: 56.99, y: 102.86 };
const GATE_PICKUP = { x: 11.5, y: 56 };

// Balls that score roll down a ramp along the wall and queue behind a gate. Our robot opens the gate
// with its corner and collects what rolls out.
const GOAL = { x: 3.1, y: 133.5 };
const RAMP_X = 3.1;
const GATE_Y = 69.5;
const BALL = 5;
const FLIGHT = 0.45;
const RAMP_PULL = 70; // rolling acceleration down the ramp, an estimate
const FOAM_DRAG = 14; // rolling resistance on the foam, an estimate
const rad = (deg) => (deg * Math.PI) / 180;

const ROWS = [
  { y: 84, colours: ["purple", "purple", "green"] },
  { y: 60, colours: ["purple", "green", "purple"] },
  { y: 36, colours: ["green", "purple", "purple"] },
].map((row) => ({ ...row, xs: [17, 22, 27] }));

export function wrap(angle) {
  const a = (angle + Math.PI) % (2 * Math.PI);
  return (a < 0 ? a + 2 * Math.PI : a) - Math.PI;
}
const mix = (a, b, t) => a + (b - a) * t;
const mixAngle = (a, b, t) => wrap(a + wrap(b - a) * t);
const mixPoint = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });
const ease = (t) => t * t * (3 - 2 * t);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Distance along a path at time t, starting and ending at rest. */
export function profile(length, vmax = VMAX, amax = AMAX) {
  const ramp = vmax / amax;
  const cruise = (length - amax * ramp * ramp) / vmax;
  // Too short to reach full speed: accelerate for half the distance, then brake.
  const up = cruise > 0 ? ramp : Math.sqrt(length / amax);
  const hold = Math.max(0, cruise);
  const top = amax * up;
  const duration = 2 * up + hold;
  return {
    duration,
    at(t) {
      if (t <= 0) return 0;
      if (t >= duration) return length;
      if (t < up) return 0.5 * amax * t * t;
      if (t < up + hold) return 0.5 * top * up + top * (t - up);
      const left = duration - t;
      return length - 0.5 * amax * left * left;
    },
  };
}

/** A straight line (two points) or a quadratic Bezier (three), sampled by arc length. */
function curve(points) {
  const [a, b, c] = points.length === 3 ? points : [points[0], mixPoint(points[0], points[1], 0.5), points[1]];
  const N = 48;
  const at = (u) => mixPoint(mixPoint(a, b, u), mixPoint(b, c, u), u);
  const cum = [0];
  let prev = a;
  for (let i = 1; i <= N; i++) {
    const p = at(i / N);
    cum.push(cum[i - 1] + Math.hypot(p.x - prev.x, p.y - prev.y));
    prev = p;
  }
  const length = cum[N];
  return {
    length,
    d: points.length === 3 ? `M${xy(a)}Q${xy(b)} ${xy(c)}` : `M${xy(a)}L${xy(c)}`,
    at(s) {
      let i = 1;
      while (i < N && cum[i] < s) i++;
      const u = (i - 1 + clamp((s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]), 0, 1)) / N;
      const from = mixPoint(a, b, u);
      const to = mixPoint(b, c, u);
      return { ...mixPoint(from, to, u), tangent: Math.atan2(to.y - from.y, to.x - from.x) };
    },
  };
}
/** Field coordinates (y up) to drawing coordinates (y down). */
const xy = (p) => `${+p.x.toFixed(2)} ${+(FIELD - p.y).toFixed(2)}`;

export function buildRoutine(spot = DEFAULT_SPOT) {
  const steps = [];
  const shots = [];
  const gates = [];
  let time = 0;
  let at = START;
  let heading = Math.PI;

  // Every path in this routine holds one heading, so the robot mostly drives sideways and diagonally.
  const drive = (points, degrees) => {
    const path = curve([at, ...points]);
    const motion = profile(path.length);
    steps.push({ path, motion, from: heading, to: rad(degrees), start: time, end: time + motion.duration });
    time += motion.duration;
    at = points.at(-1);
    heading = rad(degrees);
  };
  const shoot = (extra = 0) => {
    shots.push(time);
    time += SHOT_TIME + extra;
  };
  const row = (points) => {
    drive(points, 180);
    drive([spot], 180);
  };
  const gate = (seconds) => {
    drive([{ x: 56.09, y: 59.21 }, GATE_PICKUP], 148);
    gates.push({ start: time - 0.3, end: time + seconds });
    time += seconds;
    drive([spot], 148);
  };

  drive([{ x: spot.x + PRELOAD_OFFSET.x, y: spot.y + PRELOAD_OFFSET.y }], 180);
  shoot();
  row([{ x: 58.09, y: 46.21 }, { x: 13.99, y: 53.21 }]);
  shoot();
  gate(0.75);
  shoot();
  gate(1.5);
  shoot();
  row([{ x: 20.59, y: 81.86 }]);
  shoot();
  gate(1);
  shoot(0.125);
  drive([{ x: 71.09, y: 18.21 }, { x: 11.59, y: 33.21 }], 180);
  drive([PARK], 180);
  shoot();

  const routine = { spot, steps, shots, gates, duration: time, end: time + 2 };
  routine.d = steps.map((s) => s.path.d).join("");
  routine.frames = simulate(routine);
  return routine;
}

export function poseAt(routine, t) {
  let step = routine.steps[0];
  for (const s of routine.steps) if (t >= s.start) step = s;
  const local = clamp(t - step.start, 0, step.motion.duration);
  const p = step.path.at(step.motion.at(local));
  return { x: p.x, y: p.y, heading: mixAngle(step.from, step.to, ease(clamp(local / TURN_TIME, 0, 1))) };
}

/** Swerve kinematics: each wheel's velocity is the robot's own velocity plus its share of the turn. */
export function wheelVelocities(vx, vy, turn) {
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => {
    const x = i * POD.x;
    const y = j * POD.y;
    return { x, y, vx: vx - turn * y, vy: vy + turn * x };
  });
}

/** The robot's velocity at time t, in its own frame. */
function velocityAt(routine, t) {
  const h = 0.004;
  const a = poseAt(routine, t - h);
  const b = poseAt(routine, t + h);
  const vx = (b.x - a.x) / (2 * h);
  const vy = (b.y - a.y) / (2 * h);
  const { heading } = poseAt(routine, t);
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return [vx * c + vy * s, vy * c - vx * s, wrap(b.heading - a.heading) / (2 * h)];
}

const STEP = 1 / 120;
const EVERY = 2; // keep every second step

/** Runs the whole routine once and keeps where every wheel and ball is, so the page can jump to any time. */
function simulate(routine) {
  const balls = [];
  const ball = (colour, state, x, y) => balls.push({ colour, state, x, y, v: 0, since: 0 });
  for (const colour of ["purple", "green", "purple"]) ball(colour, "robot", 0, 0);
  for (const r of ROWS) r.xs.forEach((x, j) => ball(r.colours[j], "mat", x, r.y));
  const carried = balls.slice(0, 3);
  const queue = []; // balls on the ramp or past the gate, the lowest first
  const wheels = wheelVelocities(1, 0, 0).map(() => 0);
  const frames = [];
  let fired = 0;

  for (let n = 0; n * STEP <= routine.end + STEP; n++) {
    const t = n * STEP;
    const pose = poseAt(routine, t);
    const c = Math.cos(pose.heading);
    const s = Math.sin(pose.heading);
    const local = (p) => {
      const dx = p.x - pose.x;
      const dy = p.y - pose.y;
      return { ahead: dx * c + dy * s, side: dy * c - dx * s };
    };

    // Wheels swing to the commanded direction the short way round, running backwards if that is closer.
    const commanded = wheelVelocities(...velocityAt(routine, t));
    commanded.forEach((w, i) => {
      if (Math.hypot(w.vx, w.vy) < 1.5) return;
      let turn = wrap(Math.atan2(w.vy, w.vx) - wheels[i]);
      if (Math.abs(turn) > Math.PI / 2) turn = wrap(turn + Math.PI);
      wheels[i] = wrap(wheels[i] + clamp(turn, -POD_TURN_RATE * STEP, POD_TURN_RATE * STEP));
    });

    // Shoot the balls the robot holds, one after another.
    const shot = routine.shots.findLast((at) => t >= at);
    if (shot !== undefined && carried.length && t < shot + SHOT_TIME && t >= Math.max(shot, fired + 0.09)) {
      const b = carried.shift();
      Object.assign(b, { state: "air", since: t, from: { x: pose.x, y: pose.y } });
      fired = t;
    }

    // Collect whatever reaches the intake at the front of the robot.
    const reach = (b) => {
      const p = local(b);
      return p.ahead > 0 && p.ahead < 9 + BALL / 2 && Math.abs(p.side) < 8;
    };
    for (const b of balls) {
      if (carried.length === 3) break;
      const loose = b.state === "mat" || (b.state === "ramp" && b.y < GATE_Y - 1);
      if (!loose || !reach(b)) continue;
      if (b.state === "ramp") queue.splice(queue.indexOf(b), 1);
      b.state = "robot";
      carried.push(b);
    }

    const open = routine.gates.some((g) => t >= g.start && t < g.end);
    for (const b of queue) {
      b.v = b.y > GATE_Y ? b.v + RAMP_PULL * STEP : Math.max(0, b.v - FOAM_DRAG * STEP);
    }
    // Balls that touch push each other along.
    for (let pass = 0; pass < 4; pass++) {
      for (let i = queue.length - 1; i > 0; i--) {
        const [low, high] = [queue[i - 1], queue[i]];
        if (high.y - low.y <= BALL + 0.01 && high.v > low.v) low.v = high.v = (low.v + high.v) / 2;
      }
    }
    queue.forEach((b, i) => {
      let floor = i ? queue[i - 1].y + BALL : BALL / 2;
      if (!open && b.y >= GATE_Y + BALL / 2) floor = Math.max(floor, GATE_Y + BALL / 2);
      if (carried.length === 3 && b.y < GATE_Y && reach(b)) floor = Math.max(floor, b.y);
      const y = b.y - b.v * STEP;
      if (y <= floor) b.v = i ? Math.min(b.v, queue[i - 1].v) : 0;
      b.y = Math.min(b.y, Math.max(y, floor));
    });

    for (const b of balls) {
      if (b.state !== "air") continue;
      const u = (t - b.since) / FLIGHT;
      Object.assign(b, mixPoint(b.from, GOAL, Math.min(1, u)));
      if (u >= 1) {
        Object.assign(b, { state: "ramp", x: RAMP_X, v: 25 });
        queue.push(b);
      }
    }

    if (n % EVERY) continue;
    frames.push({
      open,
      wheels: commanded.map((w, i) => ({ ...w, angle: wheels[i] })),
      balls: balls.map((b) => {
        const slot = carried.indexOf(b);
        if (slot >= 0) return { colour: b.colour, state: "robot", x: 4.8 - slot * 4.8, y: 0 };
        const lift = b.state === "air" ? Math.sin((Math.PI * (t - b.since)) / FLIGHT) : 0;
        return { colour: b.colour, state: b.state, x: b.x, y: b.y, lift };
      }),
    });
  }
  return frames;
}

/** Wheels, gate and balls at time t. Balls the robot holds are given in the robot's frame. */
export function frameAt(routine, t) {
  const k = clamp(t / (STEP * EVERY), 0, routine.frames.length - 1.001);
  const i = Math.floor(k);
  const now = routine.frames[i];
  const next = routine.frames[i + 1];
  return {
    ...now,
    balls: now.balls.map((b, n) => (next.balls[n].state === b.state ? { ...b, ...mixPoint(b, next.balls[n], k - i) } : b)),
  };
}
