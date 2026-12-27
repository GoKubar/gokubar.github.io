// The autonomous routine drawn at the top of the page, as plain math with no DOM.
//
// The poses, control points, headings and waits are from the code our swerve robot ran at Worlds in
// spring 2026 (the version of Auto.java at commit cd3fc8d):
//   github.com/MOEbo-Sapiens/moebo-sapiens-decode, TeamCode/.../opmodes/Auto.java
// The wheel offsets and top speed are from PedroConstants.java in the same commit, and the shots aim
// at BLUE_GOAL_POSE from Constants.java.
// The timing is a trapezoidal motion profile like the one in MOEtion's planner:
//   github.com/GoKubar/MOEtion, path-visualizer/src/lib/sim.ts
// The wheel velocities use the same formula as computePodPowers in Pedro Pathing's Swerve.java.
// The field, the balls and where they start are from sections 9 and 10.3 of the DECODE manual.
// The balls are simulated: they roll, slow down on the foam, and bump into walls, each other and the robot.
// Units are inches, seconds and radians. The field is 144 in square with the origin at the bottom left.

export const FIELD = 144;
export const PERIOD = 30; // the autonomous period of an FTC match
export const ROUND = 21; // how many balls the routine is meant to shoot
export const DEFAULT_SPOT = { x: 53.99, y: 78.86 };
export const SPOT_LIMITS = { x: [26, 78], y: [12, 112] };
const HALF = 8.3; // half the robot's width, an estimate (the rules allow up to 9)
export const RADIUS = 2.5; // of a ball

const VMAX = 85.758; // the robot's measured top speed
const AMAX = 80; // close to its measured braking rate
const SHOT_TIME = 0.3; // shootTime in Auto.java
const TURN_TIME = 0.5; // to turn 32 degrees, an estimate
const POD = { x: 276.948 / 25.4 / 2, y: 346 / 25.4 / 2 }; // each wheel's distance from the robot's centre
const POD_TURN_RATE = 4 * Math.PI; // how fast a wheel can swing round, an estimate
const TURRET = 0.57; // ahead of the robot's centre

const START = { x: 17.735, y: 110.63 };
const PRELOAD_OFFSET = { x: 58 - 53.99, y: 86 - 78.86 }; // the first shot is taken slightly nearer the goal
const PARK = { x: 56.99, y: 102.86 };
const GATE_PICKUP = { x: 11.5, y: 56 };

// Balls that score land on a ramp along the wall and queue behind a gate. The ramp holds nine, and any
// more ride over the top. The robot pushes the gate open with its corner, and what rolls out carries on
// down the wall unless the robot collects it.
const GOAL = { x: 3, y: 133.5 };
const RAMP = { x: 3.1, side: 7.2, top: 117, gate: 69.5, end: 67, holds: 9 };
const GATE_CLOSING = 0.6; // the manual only says that it varies
const G = 386;
const RAMP_PULL = 55; // rolling acceleration, for a slope of about 20 degrees less some friction, an estimate
const FOAM_DRAG = 4.5; // how fast the foam tiles slow a rolling ball, an estimate
const BOUNCE = { ball: 0.55, wall: 0.5, robot: 0.25, floor: 0.4 }; // estimates for a hollow plastic ball

const rad = (deg) => (deg * Math.PI) / 180;

// Listed from the wall towards the middle of the field.
const ROWS = [
  { y: 84, colours: ["green", "purple", "purple"] },
  { y: 60, colours: ["purple", "green", "purple"] },
  { y: 36, colours: ["purple", "purple", "green"] },
].map((row) => ({ ...row, xs: [19, 24, 29] }));
// The robot's own three balls, then the rows on its side, then the same rows mirrored on the other side.
const LAID = [...ROWS, ...ROWS.map((row) => ({ ...row, xs: row.xs.map((x) => FIELD - x) }))];
export const COLOURS = ["purple", "green", "purple", ...LAID.flatMap((row) => row.colours)];

export function wrap(angle) {
  const a = (angle + Math.PI) % (2 * Math.PI);
  return (a < 0 ? a + 2 * Math.PI : a) - Math.PI;
}
const mix = (a, b, t) => a + (b - a) * t;
export const mixAngle = (a, b, t) => wrap(a + wrap(b - a) * t);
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
export function curve(points) {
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
      let lo = 1;
      let hi = N;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < s) lo = mid + 1;
        else hi = mid;
      }
      return at((lo - 1 + clamp((s - cum[lo - 1]) / Math.max(1e-9, cum[lo] - cum[lo - 1]), 0, 1)) / N);
    },
  };
}
/** Field coordinates (y up) to drawing coordinates (y down). */
const xy = (p) => `${+p.x.toFixed(2)} ${+(FIELD - p.y).toFixed(2)}`;

/**
 * The cycles in the routine, in the order we ran them. Each one is a line of createAutoCommands in Auto.java.
 * All but the last end at the shooting spot, where they all start, so they work in any order. The last one parks.
 * The off times are how long the intake stays on during the drive back, in seconds.
 */
const CYCLES = {
  middle: { pickup: "pickupMiddle", shoot: "shootMiddle", path: [{ x: 58.09, y: 46.21 }, { x: 13.99, y: 53.21 }], off: 0.6 },
  gate1: { gate: 0.75 },
  gate2: { gate: 1.5 },
  close: { pickup: "pickupClose", shoot: "shootClose", path: [{ x: 20.59, y: 81.86 }], off: 0.5 },
  gate3: { gate: 1 },
  far: { pickup: "pickupFar", shoot: "shootFarAndPark", path: [{ x: 71.09, y: 18.21 }, { x: 11.59, y: 33.21 }], off: 0.75, extra: 0.125, park: true },
};
const LAST = "far";
export const ORDER = Object.keys(CYCLES).filter((key) => key !== LAST);
const SHOOTING = 0.8; // how long shootMotif in Robot.java keeps feeding balls, which goes on while the robot drives off

export function buildRoutine(spot = DEFAULT_SPOT, order = ORDER) {
  const steps = [];
  const shots = [];
  const gates = [];
  const lines = []; // for each command in the routine, when it runs and what runs inside it
  let time = 0;
  let at = START;
  let heading = Math.PI;

  // Every path in this routine holds one heading, so the robot mostly drives sideways and diagonally.
  const drive = (points, degrees) => {
    const path = curve([at, ...points]);
    const motion = profile(path.length);
    const step = { path, motion, from: heading, to: rad(degrees), start: time, end: time + motion.duration };
    steps.push(step);
    time += motion.duration;
    at = points.at(-1);
    heading = rad(degrees);
    return step;
  };
  const shoot = (extra = 0) => {
    shots.push(time);
    time += SHOT_TIME + extra;
  };
  /** Runs one command and notes what each part of the robot does during it. */
  const command = (run) => {
    const line = { start: time, parts: [] };
    const part = (lane, label, start, end) => line.parts.push({ lane, label, start, end });
    run(part);
    line.end = time;
    line.parts.unshift({ lane: "shooter", label: "updateShooter", start: line.start, end: time });
    lines.push(line);
  };
  const follow = (part, name, step) => part("drive", `follow(${name})`, step.start, step.end);

  command((part) => {
    follow(part, "shootPreloads", drive([{ x: spot.x + PRELOAD_OFFSET.x, y: spot.y + PRELOAD_OFFSET.y }], 180));
  });
  for (const key of [...order, LAST]) {
    const { pickup, shoot: back, path, off, extra, park, gate } = CYCLES[key];
    command((part) => {
      const start = time;
      part("shooter", "shootMotif()", start, start + SHOOTING);
      shoot(extra);
      part("drive", `waitMs(${Math.round((time - start) * 1000)})`, start, time);
      if (gate) {
        follow(part, "pickupGate", drive([{ x: 56.09, y: 59.21 }, GATE_PICKUP], 148));
        gates.push({ start: time - 0.05, end: time + gate });
        part("drive", `waitMs(${gate * 1000})`, time, time + gate);
        time += gate;
        const home = drive([spot], 148);
        follow(part, "shootGate", home);
        part("intake", "on", start, home.start + 1);
      } else {
        follow(part, pickup, drive(path, 180));
        const home = drive([park ? PARK : spot], 180);
        follow(part, back, home);
        part("intake", "on", start, home.start + off);
      }
    });
  }
  command((part) => {
    const start = time;
    shoot();
    time = start + 0.5;
    for (const [lane, label] of [["drive", "waitMs(500)"], ["intake", "on"], ["shooter", "shootMotif()"]]) part(lane, label, start, time);
  });
  time = shots.at(-1) + SHOT_TIME;

  const routine = { spot, order, steps, shots, gates, lines, duration: time, end: Math.max(PERIOD, time + 1.5) };
  routine.d = steps.map((s) => s.path.d).join("");
  routine.legal = shots.every((t) => touchesLaunchZone(poseAt(routine, t)));
  simulate(routine);
  return routine;
}

/** The leg the robot is on at time t. */
export function stepAt(routine, t) {
  let step = routine.steps[0];
  for (const s of routine.steps) if (t >= s.start) step = s;
  return step;
}

export function poseAt(routine, t) {
  const step = stepAt(routine, t);
  const local = clamp(t - step.start, 0, step.motion.duration);
  const p = step.path.at(step.motion.at(local));
  return { x: p.x, y: p.y, heading: mixAngle(step.from, step.to, ease(clamp((t - step.start) / TURN_TIME, 0, 1))) };
}

/** The robot may only shoot while some part of it is in one of the two taped launch zones. */
function touchesLaunchZone({ x, y, heading }) {
  const c = HALF * Math.cos(heading);
  const s = HALF * Math.sin(heading);
  const corners = [[c - s, s + c], [-c - s, -s + c], [-c + s, -s - c], [c + s, s - c]].map(([a, b]) => [x + a, y + b]);
  // The zones come to a point at x = 72, so also test where the robot's edges cross that line.
  const crossings = corners.flatMap(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % 4];
    return (ax - 72) * (bx - 72) < 0 ? [[72, ay + ((72 - ax) / (bx - ax)) * (by - ay)]] : [];
  });
  return [...corners, ...crossings].some(([a, b]) => b >= 72 + Math.abs(a - 72) || b <= 24 - Math.abs(a - 72));
}

/** Swerve kinematics: each wheel's velocity is the robot's own velocity plus its share of the turn. */
export function wheelVelocities(vx, vy, turn) {
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => {
    const x = i * POD.x;
    const y = j * POD.y;
    return { x, y, vx: vx - turn * y, vy: vy + turn * x };
  });
}

const HELD = 0;
const FLOOR = 1;
const AIR = 2;
const ON_RAMP = 3;

const STEP = 1 / 120;
const EVERY = 2; // keep every second step
const PASSES = 8; // how many times to push overlapping balls apart in one step
const FRAME = STEP * EVERY;
const PER_BALL = 3; // state, x, y
const PER_WHEEL = 3; // vx, vy, angle
const N = COLOURS.length;

/** A repeatable pseudo-random number from -1 to 1, so a given spot always plays out the same way. */
const chance = (seed) => {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return 2 * (s - Math.floor(s)) - 1;
};

/** Runs the whole routine once and keeps where every wheel and ball is, so the page can jump to any time. */
function simulate(routine) {
  const starts = [START, START, START, ...LAID.flatMap((r) => r.xs.map((x) => ({ x, y: r.y })))];
  const balls = starts.map((p, i) => ({
    id: i, state: i < 3 ? HELD : FLOOR, x: p.x, y: p.y, z: 0, vx: 0, vy: 0, vz: 0,
    px: p.x, py: p.y, ux: 0, uy: 0, // where it was and how fast it went before this step
    ahead: 4.9 * i - 4.9, side: 0, // its place in the robot
    lands: 0, over: false, pushed: 0, curl: 0, rolled: 0,
  }));
  const held = balls.slice(0, 3);

  const steps = Math.ceil(routine.end / STEP) + EVERY;
  const count = Math.floor(steps / EVERY) + 1;
  const ballFrames = new Float32Array(count * N * PER_BALL);
  const wheelFrames = new Float32Array(count * 4 * PER_WHEEL);
  const gateFrames = new Float32Array(count);
  const poses = Array.from({ length: steps + 2 }, (_, n) => poseAt(routine, n * STEP));
  const launched = []; // when each ball leaves the robot
  const wheels = [0, 0, 0, 0];
  let volley = -1; // when the last volley started, and how many it has fired
  let fired = 0;
  let gate = 0; // 0 is shut and 1 is open

  for (let n = 0; n <= steps; n++) {
    const t = n * STEP;
    const { x, y, heading } = poses[n];
    const [before, after] = [poses[Math.max(0, n - 1)], poses[n + 1]];
    const span = (n ? 2 : 1) * STEP;
    const robot = {
      x, y, c: Math.cos(heading), s: Math.sin(heading),
      vx: (after.x - before.x) / span, vy: (after.y - before.y) / span, turn: wrap(after.heading - before.heading) / span,
    };
    const { c, s } = robot;

    // Wheels swing to the commanded direction the short way round, running backwards if that is closer.
    const commanded = wheelVelocities(robot.vx * c + robot.vy * s, robot.vy * c - robot.vx * s, robot.turn);
    commanded.forEach((w, i) => {
      if (Math.hypot(w.vx, w.vy) < 1.5) return;
      let turn = wrap(Math.atan2(w.vy, w.vx) - wheels[i]);
      if (Math.abs(turn) > Math.PI / 2) turn = wrap(turn + Math.PI);
      wheels[i] = wrap(wheels[i] + clamp(turn, -POD_TURN_RATE * STEP, POD_TURN_RATE * STEP));
    });

    // The robot's corner pushes the gate open, and it falls shut a little after the robot leaves.
    const pushed = routine.gates.some((g) => t >= g.start && t < g.end + GATE_CLOSING);
    if (!pushed && gate === 1) knockOut(balls);
    gate = clamp(gate + (pushed ? 9 : -6) * STEP, 0, 1);

    // Shoot the balls the robot holds, one after another.
    const shot = routine.shots.findLast((at) => t >= at);
    const shooting = shot !== undefined && t < shot + SHOT_TIME;
    if (shooting && shot !== volley) [volley, fired] = [shot, 0];
    if (shooting && held.length && fired < 3 && t >= shot + fired * 0.1) {
      // The ball under the turret goes first, then the one behind it, then the one in front.
      const [b] = held.splice(held.length === 3 ? 1 : 0, 1);
      launch(b, robot, t, launched.length);
      launched.push(t);
      fired++;
    }

    if (!shooting) collect(balls, held, robot);
    carry(held, robot, shooting);
    roam(balls, robot, gate, t);

    if (n % EVERY) continue;
    const f = n / EVERY;
    gateFrames[f] = gate;
    commanded.forEach((w, i) => wheelFrames.set([w.vx, w.vy, wheels[i]], (f * 4 + i) * PER_WHEEL));
    for (const b of balls) record(ballFrames, (f * N + b.id) * PER_BALL, b);
  }
  Object.assign(routine, { ballFrames, wheelFrames, gateFrames, launched, frameCount: count });
}

function record(frames, o, b) {
  frames[o] = b.state;
  frames[o + 1] = b.x;
  frames[o + 2] = b.y;
}

/** Throws a ball in an arc from the turret into the top of the goal. */
function launch(b, robot, t, seed) {
  b.x = robot.x + TURRET * robot.c;
  b.y = robot.y + TURRET * robot.s;
  b.z = 14;
  const dx = GOAL.x + 1.6 + 1.6 * chance(seed) - b.x;
  const dy = GOAL.y + 2.2 * chance(seed + 9) - b.y;
  // Launched at 55 degrees from 14 in up, it drops through the top of the goal, 40 in up.
  const time = Math.sqrt(Math.max(30, 1.43 * Math.hypot(dx, dy) - 26) / (G / 2));
  b.vx = dx / time;
  b.vy = dy / time;
  b.vz = 26 / time + (G / 2) * time;
  b.lands = t + time;
  b.state = AIR;
}

/** Takes in whatever reaches the intake at the front of the robot, up to three balls. */
function collect(balls, held, { x, y, c, s }) {
  for (const b of balls) {
    if (held.length === 3) return;
    if (b.state !== FLOOR) continue;
    const ahead = (b.x - x) * c + (b.y - y) * s;
    const side = (b.y - y) * c - (b.x - x) * s;
    if (ahead < 0 || ahead > HALF + RADIUS + 0.4 || Math.abs(side) > HALF - 1) continue;
    if (held.length && ahead < held.at(-1).ahead + 4.8) continue; // no room until the last one has moved back
    b.state = HELD;
    b.ahead = ahead;
    b.side = side;
    b.z = 0;
    held.push(b);
  }
}

/** Feeds the balls the robot holds into line, back to front, and moves them with the robot. */
function carry(held, { x, y, c, s }, shooting) {
  const first = shooting && held.length < 3 ? TURRET : -4.9; // where the ball at the back belongs
  const fastest = (shooting ? 110 : 75) * STEP;
  held.forEach((b, slot) => {
    let dx = clamp((first + 4.95 * slot - b.ahead) * 0.2, -fastest, fastest);
    const dy = -b.side * 0.13;
    // Balls line up behind each other, so none can pass the one in front of it.
    if (slot) dx = Math.max(dx, held[slot - 1].ahead + 4.95 - b.ahead);
    b.ahead += dx;
    b.side += dy;
    b.x = x + b.ahead * c - b.side * s;
    b.y = y + b.ahead * s + b.side * c;
  });
}

/** As the gate drops shut, it knocks away any ball still in the doorway. How hard is an estimate. */
function knockOut(balls) {
  for (const b of balls) {
    if (b.state !== FLOOR || b.x > 10 || b.y < RAMP.end - 7 || b.y > RAMP.gate) continue;
    b.vy = Math.min(b.vy, -26 - 4 * chance(b.id + b.rolled));
  }
}

/** Moves every ball the robot doesn't hold by one step: through the air, down the ramp or across the floor. */
function roam(balls, robot, gate, t) {
  const loose = [];
  let queued = 0;
  for (const b of balls) {
    if (b.state === AIR) fly(b, t);
    if (b.state === ON_RAMP) {
      if (!b.over && ++queued > RAMP.holds) b.over = true;
      slide(b);
    } else if (b.state === FLOOR) coast(b);
    else continue;
    loose.push(b);
    b.px = b.x;
    b.py = b.y;
    b.ux = b.vx;
    b.uy = b.vy;
    b.x += b.vx * STEP;
    b.y += b.vy * STEP;
  }

  // Push apart whatever overlaps, remembering what touched so that it can bounce.
  const contacts = [];
  for (let pass = 0; pass < PASSES; pass++) {
    const moved = separate(loose, pass ? null : contacts);
    for (const b of loose) {
      if (b.state === FLOOR) keepOut(b, robot, pass ? null : contacts);
      else keepOnRamp(b, gate);
    }
    if (!moved) break;
  }
  for (const b of loose) {
    b.vx = (b.x - b.px) / STEP;
    b.vy = (b.y - b.py) / STEP;
    const speed = Math.hypot(b.vx, b.vy);
    // A ball that the robot knocks away slides before it rolls, and the spin it gains takes 2/5 of its speed.
    const kept = Math.min(1, 120 / speed) * (b.pushed === 2 ? 0.6 : 1);
    b.pushed = b.pushed === 1 ? 2 : 0;
    b.vx *= kept;
    b.vy *= kept;
  }
  for (const hit of contacts) bounce(hit);
  for (const b of loose) {
    if (b.state !== ON_RAMP || b.y > RAMP.end) continue;
    // Off the end of the ramp and onto the foam. No ball is perfectly round, so each one wanders a little.
    const seed = b.id * 7 + ++b.rolled * 3;
    b.state = FLOOR;
    b.over = false;
    b.vx = 2.5 + 2.5 * chance(seed);
    b.vz = -10;
    b.curl = 0.05 + 0.16 * chance(seed + 1);
  }
}

function fly(b, t) {
  b.x += b.vx * STEP;
  b.y += b.vy * STEP;
  b.z += b.vz * STEP;
  b.vz -= G * STEP;
  if (t < b.lands) return;
  b.state = ON_RAMP;
  b.vx *= 0.15;
  b.vy = -18;
  b.vz = 0;
}

function slide(b) {
  b.vy -= RAMP_PULL * STEP;
  // The inside of the goal funnels balls onto the ramp.
  if (b.y > RAMP.top) b.vx += ((RAMP.x - b.x) * 120 - b.vx * 14) * STEP;
  const surface = 5 + ((b.y - RAMP.gate) * 21) / 64 + (b.over ? 4 : 0);
  b.z += (surface - b.z) * 0.14;
}

function coast(b) {
  const speed = Math.hypot(b.vx, b.vy);
  if (speed) {
    const slower = Math.max(0, speed - FOAM_DRAG * STEP) / speed;
    const curl = b.curl * STEP;
    const { vx, vy } = b;
    b.vx = (vx - vy * curl) * slower;
    b.vy = (vy + vx * curl) * slower;
  }
  if (b.z <= 0 && b.vz <= 0) return;
  b.vz -= G * STEP;
  b.z += b.vz * STEP;
  if (b.z > 0) return;
  b.z = 0;
  b.vz = b.vz < -20 ? -b.vz * BOUNCE.floor : 0;
}

/** Moves overlapping balls apart, half each, and says whether any did overlap. */
function separate(loose, contacts) {
  let moved = false;
  for (let i = 0; i < loose.length; i++) {
    const a = loose[i];
    for (let j = i + 1; j < loose.length; j++) {
      const b = loose[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const gap = dx * dx + dy * dy;
      if (gap >= 4 * RADIUS * RADIUS || a.over !== b.over) continue;
      const d = Math.sqrt(gap) || 1e-6;
      const nx = dx / d;
      const ny = dy / d;
      // Balls dropping onto each other in the goal part gently instead of springing apart.
      const inGoal = a.state === ON_RAMP && Math.max(a.y, b.y) > RAMP.top;
      const push = inGoal ? Math.min(0.03, RADIUS - d / 2) : RADIUS - d / 2;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
      moved = true;
      contacts?.push({ b, a, nx, ny, vx: 0, vy: 0, e: BOUNCE.ball });
    }
  }
  return moved;
}

/** Keeps a ball on the floor out of the robot, the walls and the ramp. */
function keepOut(b, robot, contacts) {
  const { c, s } = robot;
  // The robot's square, seen from the ball
  const ahead = (b.x - robot.x) * c + (b.y - robot.y) * s;
  const side = (b.y - robot.y) * c - (b.x - robot.x) * s;
  const ex = ahead - clamp(ahead, -HALF, HALF);
  const ey = side - clamp(side, -HALF, HALF);
  const gap = ex * ex + ey * ey;
  if (gap < RADIUS * RADIUS) {
    const d = Math.sqrt(gap);
    let fx = ex / (d || 1);
    let fy = ey / (d || 1);
    let depth = RADIUS - d;
    if (d === 0) {
      // The ball's centre is inside, so push it out through the nearest side.
      const gx = HALF - Math.abs(ahead);
      const gy = HALF - Math.abs(side);
      if (gx < gy) fx = Math.sign(ahead) || 1;
      else fy = Math.sign(side) || 1;
      depth = Math.min(gx, gy) + RADIUS;
    }
    const nx = fx * c - fy * s;
    const ny = fx * s + fy * c;
    b.x += nx * depth;
    b.y += ny * depth;
    b.pushed = 1;
    contacts?.push({ b, a: null, nx, ny, vx: robot.vx, vy: robot.vy, e: BOUNCE.robot });
  }
  const x = clamp(b.x, RADIUS, FIELD - RADIUS);
  const y = clamp(b.y, RADIUS, FIELD - RADIUS);
  if (x !== b.x) contacts?.push({ b, a: null, nx: Math.sign(x - b.x), ny: 0, vx: 0, vy: 0, e: BOUNCE.wall });
  if (y !== b.y) contacts?.push({ b, a: null, nx: 0, ny: Math.sign(y - b.y), vx: 0, vy: 0, e: BOUNCE.wall });
  b.x = x;
  b.y = y;
  // From the floor, the ramp is solid.
  if (b.y > RAMP.end && b.x < RAMP.side + RADIUS) {
    if (b.px >= RAMP.side + RADIUS - 0.1) b.x = RAMP.side + RADIUS;
    else b.y = RAMP.end;
  }
}

function keepOnRamp(b, gate) {
  b.x = clamp(b.x, RAMP.x, Math.max(RAMP.x, 3.9 + (b.y - 119.7) * 0.71)); // the front of the goal is slanted
  b.y = Math.min(b.y, FIELD - RADIUS);
  const behindGate = b.py >= RAMP.gate + RADIUS - 0.6;
  if (gate < 0.6 && !b.over && behindGate) b.y = Math.max(b.y, RAMP.gate + RADIUS);
}

/** Bounces ball b off ball a, or off something that moves at (vx, vy) and doesn't give way. */
function bounce({ b, a, nx, ny, vx, vy, e }) {
  const before = (b.ux - (a ? a.ux : vx)) * nx + (b.uy - (a ? a.uy : vy)) * ny;
  if (before > -5) return; // resting against each other
  const now = (b.vx - (a ? a.vx : vx)) * nx + (b.vy - (a ? a.vy : vy)) * ny;
  const kick = Math.max(0, -e * before - now) * (a ? 0.5 : 1);
  b.vx += nx * kick;
  b.vy += ny * kick;
  if (!a) return;
  a.vx -= nx * kick;
  a.vy -= ny * kick;
}

/** Wheels, gate and balls at time t, all in field coordinates except the wheels, which are the robot's. */
export function frameAt(routine, t) {
  const { ballFrames: B, wheelFrames: W, gateFrames: O, frameCount, launched } = routine;
  const k = clamp(t / FRAME, 0, frameCount - 1.001);
  const f = Math.floor(k);
  const u = k - f;
  const balls = COLOURS.map((_, i) => {
    const a = (f * N + i) * PER_BALL;
    const b = a + N * PER_BALL;
    return { state: B[a], x: mix(B[a + 1], B[b + 1], u), y: mix(B[a + 2], B[b + 2], u) };
  });
  const wheels = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j], w) => {
    const a = (f * 4 + w) * PER_WHEEL;
    const b = a + 4 * PER_WHEEL;
    return { x: i * POD.x, y: j * POD.y, vx: mix(W[a], W[b], u), vy: mix(W[a + 1], W[b + 1], u), angle: mixAngle(W[a + 2], W[b + 2], u) };
  });
  return { balls, wheels, gate: mix(O[f], O[f + 1], u), shot: launched.filter((at) => at <= t).length };
}
