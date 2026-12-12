/**
 * THE INSTRUMENT: a generative architectural environment, one WebGL scene
 * behind the whole page. Three systems, each feeding the next:
 *
 *  1. THE WALL.  A brutalist relief wall fills the background: cast
 *     blocks, recesses, deep cut-outs and a few thin fins, lit from the
 *     upper left with real shadows. Every so often it reconfigures: a wave
 *     runs out from the octree, pushing some blocks out and pulling others
 *     back, staggered and eased.
 *  2. THE OCTREE.  One square patch of the wall (the zone) reaches much
 *     further out, and a real sparse voxel octree is built over the faces
 *     of its juts, so the lattice wraps the architecture and is densest
 *     where the geometry is most complex. When the juts move, the old
 *     lattice un-draws and the octree for the new geometry draws in.
 *  3. THE SWARM.  Small amber particles travel the octree's leaf graph,
 *     cell to cell, leaving short trails. When the wall reconfigures they
 *     migrate to the volumes that just extended.
 *
 * The zone's place and size on screen come from a fixed DOM element
 * (`[data-oct-zone]` in Stage.astro), so CSS owns the composition and the
 * wall is placed around it.
 */

import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  EdgesGeometry,
  Euler,
  Fog,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedMesh,
  Layers,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  Object3D,
  OrthographicCamera,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { buildOctree, buildLeafGraph, aStar, chaikin, MAX_LEVEL, ROOT_HALF } from '../lib/octree-build.js';
import {
  BuildWallBlocks,
  BuildWallDepths,
  BuildZoneDepths,
  BuildFins,
  BlockBoxes,
  ZoneSoup,
  WALL,
  ZONE_CENTER,
  ZONE_HALF,
} from '../lib/architecture.js';
import { CreateConcreteCanvas } from './concrete-texture.js';

/* ══════════════════════════════════════════════════════════════
   TUNING: every taste constant lives here.
   ══════════════════════════════════════════════════════════════ */
const T = {
  ground: '#090909',
  copper: '#d96b35',
  ember: '#ff6a20',

  /* fine copper wires: edges on faces turned toward the camera read
     lighter, rear edges darker; the core warms a little toward amber */
  wire: { front: '#efae84', back: '#6a3a24', core: '#ffc08e' },
  backFade: 0.24, // how much of a wire survives when its faces turn away
  depthFade: 0.7, // how far a wire fades from the near to the far side
  occlusion: 0.32, // how dark wires crowded by neighbouring cells get

  /* a moderate lens: enough perspective that the wall recedes */
  fov: 30,
  /* how far in front of the camera the zone sits, in world units */
  dist: 30,

  /* the wall's angle: turned so its left side (behind the name) falls
     away into the fog, and tipped so the juts show their top faces */
  pose: { yaw: -0.52, tilt: 0.3, sway: 0.035, swayFreq: 0.045 },

  /* the zone's drawn size inside its DOM element */
  fit: 0.8,

  bloom: { strength: 0.22, radius: 1.6, scale: 0.5 },

  agent: { speed: 1.5, tintRadius: 0.3, tintLift: 0.28, trailCount: 18, trailLife: 1.2, goalFill: 0.14 },

  lens: { radiusPx: 170, latticeFade: 0.12 },

  load: { delay: 0.3, step: 0.4, dur: 0.6 },

  /* the entrance: the lens narrows while the wall rises out of flat */
  intro: { dur: 2.4, fromFov: 40 },

  /* how far the zone sinks when a phone step's copy covers it */
  dim: 0.8,

  /* the wall reconfigures on its own every `hold` seconds */
  cycle: { layouts: 7, hold: 8 },

  /* one reconfiguration: the zone's juts slide with a stagger while the
     old lattice un-draws; the new lattice draws over the new geometry.
     The scenery follows in a wave that runs out from the zone. */
  morph: { blockDur: 1.6, blockStagger: 0.8, dur: 3.0, sceneryDur: 3.6 },

  /* scroll also scrubs the scenery: one depth set per screen */
  scroll: { sets: 8, ease: 4.5, stagger: 0.55 },

  concrete: {
    texScale: 0.42, // texture repeats per wall cell
    tint: '#81786f', // dark charcoal with a muted brown cast
    metal: 0.2, // dark metal's albedo against concrete's
    edge: 0.42, // how much each block's arrises catch the light
  },

  /* a few translucent amber cells, never a block of solid orange */
  voxels: { count: 12, opacity: 0.3 },

  /* the amber swarm: particles walking the octree's leaf graph */
  swarm: { count: 150, countMobile: 56, speed: 1.15, trail: 9, size: 3.6 },

  /* real shadows from the key light (desktop only) */
  shadow: { mapSize: 2048, span: 22 },

  /* atmosphere, in multiples of `dist` */
  fog: { near: 0.95, far: 2.1 },
  /* in wall cells around the zone; phones see less of the wall */
  focus: { inner: 4, outer: 17, outerMobile: 10, scenery: 0.78 },

  /* restrained amber bounce light at the zone */
  glow: { intensity: 8, reach: 3.2, opacity: 0.16 },

  /* the 404 page's corrupted octree (mode 'lost'): regions of the lattice
     fail and rebuild as a slow field drifts through the zone, cells on the
     failing frontier come loose, and the voxels and a few concrete
     fragments drift off their grid */
  corrupt: {
    threshold: 0.45, // field value above which a cell is missing
    frontier: 0.35, // width of the band of loosened cells before a gap
    shift: 0.11, // how far a frontier cell is pushed out, in zone units
    broken: 0.7, // share of frontier edges drawn with a gap in them
    ramp: 2.6, // seconds for the decay to set in once the lattice has built
    hold: 12, // a slower reconfiguration cycle than the home page's
    voxels: 20,
    voxelOpacity: 0.36,
    voxelDrift: 0.16, // how far a loose voxel floats off its cell
    fragments: 7,
    fragmentsMobile: 5,
    edged: 3, // fragments that carry copper edges
    nodes: 9, // pulsing amber nodes on the lattice
    dust: 110,
    dustMobile: 44,
    swarm: 56,
    swarmMobile: 26,
  },
};

/* Per-chapter state. The architecture never leaves; chapters only change
   how loud it is, and each chapter has its own zone layout so scrolling
   between chapters reconfigures the wall. */
const STATES = {
  hero: { layout: 0, levels: [0.85, 0.34, 0.4, 0.52, 0.7], traverse: false, lens: 1, wall: 1 },
  statement: { layout: 1, levels: [0.55, 0.18, 0.24, 0.34, 0.5], traverse: true, lens: 1, wall: 0.55 },
  shipped: { layout: 2, levels: [0.3, 0.1, 0.14, 0.24, 0.42], traverse: true, lens: 1, wall: 0.42 },
  projects: { layout: 3, levels: [0.24, 0.08, 0.12, 0.2, 0.36], traverse: false, lens: 1, wall: 0.36 },
  jam: { layout: 4, levels: [0.2, 0.06, 0.09, 0.16, 0.3], traverse: false, lens: 1, wall: 0.36 },
  about: { layout: 5, levels: [0.2, 0.06, 0.08, 0.14, 0.28], traverse: false, lens: 1, wall: 0.36 },
  contact: { layout: 6, levels: [0.5, 0.14, 0.18, 0.28, 0.5], traverse: false, lens: 1, wall: 0.7 },
  /* the 404 page: one screen, close to the hero's weight */
  lost: { layout: 0, levels: [0.8, 0.32, 0.4, 0.52, 0.72], traverse: false, lens: 1, wall: 0.9 },
};

/* the twelve edges of a unit cell, as ±1 endpoint pairs */
const CELL_EDGES = [
  [-1, -1, -1, 1, -1, -1], [-1, 1, -1, 1, 1, -1], [-1, -1, 1, 1, -1, 1], [-1, 1, 1, 1, 1, 1],
  [-1, -1, -1, -1, 1, -1], [1, -1, -1, 1, 1, -1], [-1, -1, 1, -1, 1, 1], [1, -1, 1, 1, 1, 1],
  [-1, -1, -1, -1, -1, 1], [1, -1, -1, 1, -1, 1], [-1, 1, -1, -1, 1, 1], [1, 1, -1, 1, 1, 1],
];

const BLOOM_LAYER = 1;

const C_COPPER = new Color(T.copper);
const C_EMBER = new Color(T.ember);

const EASE_OUT = (t) => 1 - Math.pow(1 - t, 3);
const EASE_IN_OUT = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const smooth01 = (x, a, b) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* shared uniforms */
const uLens = { value: new Vector3(-99999, -99999, 1) };
const uLensStrength = { value: 0 };
const uAgent = { value: new Vector3(999, 999, 999) };
const uAgentAmt = { value: 0 };
/* view depth of the zone's centre and its radius, for depth-based fades */
const uDepthC = { value: 30 };
const uDepthR = { value: 4 };
/* the 404 page's corruption: the scene clock and how far the decay has set in */
const uClock = { value: 0 };
const uCorrupt = { value: 0 };

/* The corruption field, in GLSL and in JS. Both must stay identical: the
   shader decides which cells fail, the JS counts them for the readout. */
const FIELD_GLSL = /* glsl */ `
  float CorruptField(vec3 p, float t) {
    return sin(p.x * 2.1 + t * 0.23) * sin(p.y * 1.7 - t * 0.19 + 1.3) * sin(p.z * 2.6 + t * 0.15 + 2.1)
      + 0.45 * sin((p.x - p.y) * 3.3 + p.z * 1.1 - t * 0.31);
  }`;

/**
 * Evaluates the corruption field at a point in zone space and time t. A
 * cell whose centre scores above T.corrupt.threshold is missing; cells a
 * little below it form the loosened frontier of the gap.
 */
function CorruptField(x, y, z, t) {
  return (
    Math.sin(x * 2.1 + t * 0.23) * Math.sin(y * 1.7 - t * 0.19 + 1.3) * Math.sin(z * 2.6 + t * 0.15 + 2.1) +
    0.45 * Math.sin((x - y) * 3.3 + z * 1.1 - t * 0.31)
  );
}

/**
 * Creates the shader material for one octree level's wires.
 *  - Cells draw in with a per-cell stagger (uProgress).
 *  - Each edge borders two faces of its cell (aEdge says which). An edge
 *    whose faces both turn toward the camera is a front edge and reads
 *    brightest; one whose faces both turn away is a rear edge and sinks.
 *  - Wires fade with view depth across the octree, and wires crowded by
 *    neighbouring cells are darkened (aOcc, a line-space occlusion).
 *  - The core warms a little toward amber; the agent warms its path; the
 *    cursor thins the lattice beneath it.
 *  - With `corrupt` set (the 404 page), cells inside the corruption field
 *    collapse and vanish, cells on the gap's frontier are pushed loose and
 *    some of their edges break, and a few wires flash amber now and then.
 *    Without it the shader is exactly the home page's.
 */
function LatticeMaterial(corrupt = false) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    defines: corrupt ? { CORRUPT: 1 } : {},
    uniforms: {
      uClock,
      uCorrupt,
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uFront: { value: new Color(T.wire.front) },
      uBack: { value: new Color(T.wire.back) },
      uCore: { value: new Color(T.wire.core) },
      uEmber: { value: C_EMBER.clone() },
      uAgentGlow: { value: 0 },
      uLens,
      uLensStrength,
      uAgent,
      uAgentAmt,
      uDepthC,
      uDepthR,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      attribute vec3 aEdge;
      attribute float aDelay;
      attribute float aOcc;
      uniform float uProgress;
      uniform vec3 uAgent;
      uniform float uDepthC; uniform float uDepthR;
      varying float vA;
      varying float vNear;
      varying float vCore;
      varying float vFar;
      varying float vFront;
      varying float vOcc;
      #ifdef CORRUPT
        attribute float aSeed;
        attribute float aEnd;
        uniform float uClock; uniform float uCorrupt;
        varying float vMiss;
        varying float vLoose;
        varying float vFlash;
        varying float vEnd;
        varying float vGap;
        ${FIELD_GLSL}
      #endif

      // how squarely the cell face on this axis turns toward the camera
      float Facing(vec3 axis, float on, vec3 toCam) {
        return on * smoothstep(-0.12, 0.12, dot(normalize(normalMatrix * axis), toCam));
      }

      void main() {
        float t = clamp((uProgress - aDelay * 0.55) / 0.45, 0.0, 1.0);
        float e = 1.0 - pow(1.0 - t, 3.0);
        vec3 pos = aCenter + (position - aCenter) * mix(0.86, 1.0, e);
        vA = e;
        #ifdef CORRUPT
          // every vertex of a cell reads the field at the cell's centre, so
          // a cell fails, loosens or rebuilds as one piece
          float f = CorruptField(aCenter, uClock);
          float miss = smoothstep(${T.corrupt.threshold.toFixed(3)}, ${(T.corrupt.threshold + 0.12).toFixed(3)}, f) * uCorrupt;
          float loose = smoothstep(${(T.corrupt.threshold - T.corrupt.frontier).toFixed(3)}, ${T.corrupt.threshold.toFixed(3)}, f) * uCorrupt * (1.0 - miss);
          // a failing cell shrinks toward its centre as it fades
          pos = aCenter + (pos - aCenter) * (1.0 - 0.35 * miss);
          // frontier cells, and a few strays anywhere, are pushed off the grid
          vec3 away = length(aCenter) > 0.01 ? normalize(aCenter) : vec3(0.0);
          float stray = step(0.95, aSeed) * (0.6 + 0.4 * sin(uClock * 0.5 + aSeed * 40.0)) * uCorrupt;
          pos += away * ${T.corrupt.shift.toFixed(3)} * (loose * (0.5 + aSeed) + stray);
          // one edge in a few on the frontier is drawn with a gap in it
          float h = fract(sin(dot(aEdge + aSeed * 7.0, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          vGap = step(h, loose * ${T.corrupt.broken.toFixed(3)} + 0.05 * uCorrupt) * (0.15 + 0.4 * fract(h * 17.0));
          vEnd = aEnd;
          vMiss = miss;
          vLoose = loose;
          // a rare, brief amber flash along one cell's wires
          vFlash = step(0.86, aSeed) * pow(max(0.0, sin(uClock * 0.7 + aSeed * 61.0)), 28.0) * uCorrupt;
        #endif
        vNear = 1.0 - smoothstep(${(T.agent.tintRadius * 0.3).toFixed(3)}, ${T.agent.tintRadius.toFixed(3)}, distance(aCenter, uAgent));
        vCore = 1.0 - smoothstep(0.15, 1.1, length(aCenter));
        vOcc = aOcc;

        vec3 toCam = normalize(-(modelViewMatrix * vec4(aCenter, 1.0)).xyz);
        // aEdge has two non-zero axes: the two faces this edge belongs to
        vFront = 0.5 * (
          Facing(vec3(aEdge.x, 0.0, 0.0), abs(aEdge.x), toCam) +
          Facing(vec3(0.0, aEdge.y, 0.0), abs(aEdge.y), toCam) +
          Facing(vec3(0.0, 0.0, aEdge.z), abs(aEdge.z), toCam));

        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        // 0 at the nearest point of the octree, 1 at the farthest
        vFar = clamp((-mv.z - uDepthC) / (2.0 * uDepthR) + 0.5, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision mediump float;
      uniform vec3 uFront; uniform vec3 uBack; uniform vec3 uCore; uniform vec3 uEmber;
      uniform float uOpacity; uniform float uAgentGlow; uniform float uAgentAmt;
      uniform vec3 uLens; uniform float uLensStrength;
      varying float vA; varying float vNear; varying float vCore; varying float vFar;
      varying float vFront; varying float vOcc;
      #ifdef CORRUPT
        varying float vMiss; varying float vLoose; varying float vFlash; varying float vEnd; varying float vGap;
      #endif
      void main() {
        #ifdef CORRUPT
          if (vGap > 0.0 && vEnd > vGap && vEnd < vGap + 0.38) discard;
        #endif
        float a = vA * uOpacity;
        a *= mix(${T.backFade.toFixed(3)}, 1.0, vFront);
        a *= mix(1.15, ${(1 - T.depthFade).toFixed(3)}, vFar);
        a *= 1.0 - ${T.occlusion.toFixed(3)} * vOcc;
        vec3 col = mix(uBack, uFront, vFront * (1.0 - 0.5 * vFar));
        // restrained internal highlight: only front wires near the core
        col = mix(col, uCore, vCore * vFront * 0.45);

        float d = distance(gl_FragCoord.xy, uLens.xy);
        float inside = 1.0 - smoothstep(uLens.z * 0.35, uLens.z, d);
        a *= mix(1.0, ${T.lens.latticeFade}, inside * uLensStrength);

        float near = vNear * uAgentGlow * uAgentAmt;
        col = mix(col, uEmber, clamp(near, 0.0, 1.0));
        a += near * ${T.agent.tintLift} * vA;
        #ifdef CORRUPT
          a *= 1.0 - vMiss;
          col = mix(col, uEmber, vLoose * 0.35 + vFlash);
          a += vFlash * 0.45 * vA * (1.0 - vMiss);
        #endif
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

/**
 * Works out, for every cell of every level, how crowded its surroundings
 * are: the share of leaf cells lying within reach of its centre, scaled so
 * the most crowded cell scores 1. Wires of crowded cells are darkened,
 * which is what ambient occlusion would do to real geometry there.
 */
function CellOcclusion(levels) {
  const leaf = levels[levels.length - 1].cells;
  const reach = ROOT_HALF * 0.24;
  const r2 = reach * reach;
  const out = levels.map((lv) => lv.cells.map((c) => {
    let n = 0;
    for (const l of leaf) {
      const dx = l.x - c.x;
      const dy = l.y - c.y;
      const dz = l.z - c.z;
      if (dx * dx + dy * dy + dz * dz < r2) n++;
    }
    return n;
  }));
  let max = 1;
  for (const lv of out) for (const n of lv) max = Math.max(max, n);
  return out.map((lv) => lv.map((n) => Math.pow(n / max, 1.3)));
}

/**
 * Builds the LineSegments for one octree level: twelve edges per cell,
 * each vertex tagged with its cell centre, which two faces the edge
 * borders, its cell's occlusion and a draw-in delay. With `corrupt` set,
 * each vertex also carries its cell's random seed and which end of its
 * edge it is, for the 404 page's corruption.
 */
function BuildLevelLines(level, occ, corrupt = false) {
  const { cells, half } = level;
  const pos = new Float32Array(cells.length * 24 * 3);
  const cen = new Float32Array(cells.length * 24 * 3);
  const edg = new Float32Array(cells.length * 24 * 3);
  const del = new Float32Array(cells.length * 24);
  const ocv = new Float32Array(cells.length * 24);
  let p = 0;
  let d = 0;
  cells.forEach((c, i) => {
    const hash = Math.abs(Math.sin(i * 12.9898 + c.ix * 78.233)) % 1;
    const sweep = (c.x + c.y * 0.6 + 3) / 6;
    const delay = Math.min(0.98, sweep * 0.45 + hash * 0.5);
    for (const [ax, ay, az, bx, by, bz] of CELL_EDGES) {
      pos[p] = c.x + ax * half; pos[p + 1] = c.y + ay * half; pos[p + 2] = c.z + az * half;
      pos[p + 3] = c.x + bx * half; pos[p + 4] = c.y + by * half; pos[p + 5] = c.z + bz * half;
      // the edge's offset from the cell centre: zero along its own axis
      const ex = ax === bx ? ax : 0;
      const ey = ay === by ? ay : 0;
      const ez = az === bz ? az : 0;
      for (let k = 0; k < 6; k += 3) {
        cen[p + k] = c.x; cen[p + k + 1] = c.y; cen[p + k + 2] = c.z;
        edg[p + k] = ex; edg[p + k + 1] = ey; edg[p + k + 2] = ez;
      }
      del[d] = delay; del[d + 1] = delay;
      ocv[d] = occ[i]; ocv[d + 1] = occ[i];
      p += 6; d += 2;
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aCenter', new BufferAttribute(cen, 3));
  g.setAttribute('aEdge', new BufferAttribute(edg, 3));
  g.setAttribute('aDelay', new BufferAttribute(del, 1));
  g.setAttribute('aOcc', new BufferAttribute(ocv, 1));
  if (corrupt) {
    const seed = new Float32Array(cells.length * 24);
    const end = new Float32Array(cells.length * 24);
    for (let i = 0; i < cells.length; i++) {
      seed.fill(Math.random(), i * 24, i * 24 + 24);
    }
    for (let v = 1; v < end.length; v += 2) end[v] = 1;
    g.setAttribute('aSeed', new BufferAttribute(seed, 1));
    g.setAttribute('aEnd', new BufferAttribute(end, 1));
  }
  const lines = new LineSegments(g, LatticeMaterial(corrupt));
  lines.renderOrder = 2;
  return lines;
}

/**
 * Creates the material for the translucent amber voxels: thin glass cells
 * shaded by a fixed light from the upper left, so their faces separate
 * (top lightest, the side away from the light darkest). Rear faces show
 * through faintly, and the faces' rims catch a little more, which is what
 * makes a cell read as a volume rather than a flat tint.
 */
function VoxelMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uOpacity: { value: 0 },
      uLit: { value: new Color('#f4a06a') },
      uShade: { value: new Color('#8a3a16') },
      uLight: { value: new Vector3(-0.45, 0.8, 0.4).normalize() },
      uDepthC,
      uDepthR,
    },
    vertexShader: /* glsl */ `
      uniform float uDepthC; uniform float uDepthR;
      varying vec3 vN;
      varying vec3 vV;
      varying float vB;
      varying float vFar;
      void main() {
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vV = normalize(-mv.xyz);
        #ifdef USE_INSTANCING_COLOR
          vB = instanceColor.r;
        #else
          vB = 1.0;
        #endif
        vFar = clamp((-mv.z - uDepthC) / (2.0 * uDepthR) + 0.5, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision mediump float;
      uniform float uOpacity; uniform vec3 uLit; uniform vec3 uShade; uniform vec3 uLight;
      varying vec3 vN; varying vec3 vV; varying float vB; varying float vFar;
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        float lam = 0.5 + 0.5 * dot(n, uLight);
        float rim = pow(1.0 - abs(dot(n, normalize(vV))), 2.0);
        vec3 col = mix(uShade, uLit, lam);
        float a = uOpacity * vB * (0.45 + 0.55 * lam + 0.35 * rim);
        a *= gl_FrontFacing ? 1.0 : 0.4;
        a *= mix(1.1, 0.55, vFar);
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}


/**
 * Creates the material for the wall's instanced boxes. It is a Phong
 * material with these additions:
 *  - Per-instance `aMat` attribute: x is specular strength (matte concrete
 *    near 0, dark metal near 1), y is 1 for blocks inside the octree zone.
 *  - The texture is mapped triplanar in wall space, so a block that
 *    stretches never stretches its texture.
 *  - Contact shadow: each block's sides darken toward the face it grows
 *    out of, a cheap stand-in for ambient occlusion where blocks meet.
 *  - Arrises catch a little light, warmed by the amber source near the zone.
 *  - Brightness falls off away from the zone (uFocus); the scenery stays
 *    quieter than the zone itself so the octree separates from its ground.
 *  - Shadows are pulled toward a neutral charcoal and the left of the
 *    screen, where the name sits, is darkened (uFadeLeft).
 *  - The result is ordered-dithered with a little grain, which breaks up
 *    fog banding and gives the dark ground its texture.
 */
function ConcreteMaterial(texture, tint) {
  const mat = new MeshPhongMaterial({ color: new Color(tint), specular: new Color('#a89a8e'), shininess: 38 });
  const uniforms = {
    uConcrete: { value: texture },
    uTexScale: { value: T.concrete.texScale },
    uEdge: { value: T.concrete.edge },
    uBright: { value: 1 },
    uFadeLeft: { value: 0 },
    uRes: { value: new Vector2(1, 1) },
    uFocus: { value: new Vector3(ZONE_CENTER[0], ZONE_CENTER[1], 0) },
    uFocusR: { value: new Vector2(T.focus.inner, T.focus.outer) },
    uScenery: { value: T.focus.scenery },
    uWarm: { value: C_COPPER.clone() },
    uTime: { value: 0 },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const decl = `
      varying vec3 vTri;
      varying vec3 vBoxN;
      varying vec3 vBoxL;
      varying vec3 vBoxS;
      varying vec2 vMat;`;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 aMat;\n${decl}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTri = (instanceMatrix * vec4(position, 1.0)).xyz;
        vBoxN = normal;
        vBoxL = position;
        vBoxS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vMat = aMat;`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${decl}
        uniform sampler2D uConcrete; uniform float uTexScale; uniform float uEdge;
        uniform float uBright; uniform float uFadeLeft; uniform vec2 uRes;
        uniform vec3 uFocus; uniform vec2 uFocusR; uniform float uScenery;
        uniform vec3 uWarm; uniform float uTime;
        float Bayer4(vec2 p) {
          vec2 q = mod(floor(p), 4.0);
          float i = q.x + q.y * 4.0;
          // 4x4 ordered-dither threshold, unrolled for GLSL ES 1.0
          float m = 0.0;
          if (i < 0.5) m = 0.0; else if (i < 1.5) m = 8.0; else if (i < 2.5) m = 2.0; else if (i < 3.5) m = 10.0;
          else if (i < 4.5) m = 12.0; else if (i < 5.5) m = 4.0; else if (i < 6.5) m = 14.0; else if (i < 7.5) m = 6.0;
          else if (i < 8.5) m = 3.0; else if (i < 9.5) m = 11.0; else if (i < 10.5) m = 1.0; else if (i < 11.5) m = 9.0;
          else if (i < 12.5) m = 15.0; else if (i < 13.5) m = 7.0; else if (i < 14.5) m = 13.0; else m = 5.0;
          return m / 16.0;
        }`
      )
      .replace(
        '#include <map_fragment>',
        `vec3 an = abs(vBoxN);
        vec2 tuv = an.x > 0.5 ? vTri.zy : (an.y > 0.5 ? vTri.xz : vTri.xy);
        vec3 tex = texture2D(uConcrete, tuv * uTexScale).rgb;
        // metal is smoother: the texture barely shows through it
        tex = mix(tex, vec3(0.62), vMat.x * 0.8);
        // distance, in wall cells, from this point to the nearest edge of its face
        vec3 toEdge = (1.0 - abs(vBoxL)) * vBoxS;
        float e = an.x > 0.5 ? min(toEdge.y, toEdge.z) : (an.y > 0.5 ? min(toEdge.x, toEdge.z) : min(toEdge.x, toEdge.y));
        float arris = 1.0 - smoothstep(0.0, 0.035, e);
        // contact shadow: sides darken toward the face the block grows from
        float fromBase = (vBoxL.z + 1.0) * vBoxS.z;
        float contact = an.z > 0.5 ? 1.0 : mix(0.32, 1.0, smoothstep(0.0, 0.7, fromBase));
        float fd = distance(vTri.xy, uFocus.xy);
        float warmNear = 1.0 - smoothstep(1.5, 8.0, fd);
        diffuseColor.rgb *= tex * contact;
        diffuseColor.rgb += arris * uEdge * mix(vec3(0.16), uWarm * 0.55, warmNear) * contact;`
      )
      .replace('#include <specularmap_fragment>', 'float specularStrength = mix(0.04, 1.0, vMat.x);')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        // the zone is the loudest thing; scenery fades away from it
        float focus = mix(0.16, 1.0, 1.0 - smoothstep(uFocusR.x, uFocusR.y, fd));
        focus *= mix(uScenery, 1.0, vMat.y);
        float sx = gl_FragCoord.x / uRes.x;
        float left = mix(1.0, mix(0.18, 1.0, smoothstep(0.12, 0.62, sx)), uFadeLeft);
        vec3 col = gl_FragColor.rgb * uBright * focus * left;
        // shadows go to a neutral charcoal; only lit faces keep their warmth
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(lum * vec3(0.95, 0.95, 0.96), col, smoothstep(0.01, 0.14, lum));
        // ordered dither plus a breath of grain
        float grain = fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
        col += (Bayer4(gl_FragCoord.xy) - 0.47) * (3.0 / 255.0) + (grain - 0.5) * (5.0 / 255.0);
        gl_FragColor.rgb = col;`
      );
  };
  return mat;
}

/**
 * Starts the scene on the given canvas. Falls back to the static poster if
 * WebGL cannot start. Calls onReady once the first build animation ends.
 * `mode` is 'home' for the home page, or 'lost' for the 404 page, where the
 * same wall and octree run in a corrupted state (see T.corrupt).
 */
export function InitOctree({ canvas, posterEl, onReady, concreteUrl, mode = 'home' }) {
  const lost = mode === 'lost';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const desktop = window.matchMedia('(min-width: 64rem)');
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const isDesktop = desktop.matches;

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    if (posterEl) posterEl.hidden = false;
    canvas.hidden = true;
    onReady?.();
    return;
  }
  renderer.setClearColor(0x000000, 0);
  // phones get a lower pixel ratio: the wall is fill-heavy and soft anyway
  const dpr = Math.min(window.devicePixelRatio || 1, isDesktop ? 2 : 1.5);
  renderer.setPixelRatio(dpr);
  // real shadows on desktop; phones rely on the shader's contact shadow
  const shadows = isDesktop;
  if (shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFSoftShadowMap;
    // the shadow map is redrawn only when the wall moves (see Tick)
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }
  let shadowAge = 0;

  const scene = new Scene();
  scene.fog = new Fog(new Color(T.ground), T.dist * T.fog.near, T.dist * T.fog.far);
  const camera = new PerspectiveCamera(T.fov, 1, 0.1, T.dist * 4);
  camera.position.set(0, 0, 0);
  camera.layers.enable(BLOOM_LAYER);

  /* a deliberate setup: a dim neutral fill, a warm-neutral key from the
     upper left that casts the shadows, and a copper rim from behind and
     right of the zone. The amber light at the zone is kept low, so the
     juts stay concrete rather than glowing blocks. */
  scene.add(new HemisphereLight(0x625e5a, 0x080808, 0.55));
  const key = new DirectionalLight(0xe8e1d8, 1.9);
  const keyDir = new Vector3(-2.2, 3.4, 2.6).normalize();
  key.target = new Object3D();
  key.target.position.set(0, 0, -T.dist);
  key.position.copy(key.target.position).addScaledVector(keyDir, 40);
  scene.add(key, key.target);
  if (shadows) {
    key.castShadow = true;
    key.shadow.mapSize.set(T.shadow.mapSize, T.shadow.mapSize);
    const c = key.shadow.camera;
    c.left = -T.shadow.span; c.right = T.shadow.span;
    c.top = T.shadow.span; c.bottom = -T.shadow.span;
    c.near = 1; c.far = 100;
    c.updateProjectionMatrix();
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
  }
  const rim = new DirectionalLight(new Color('#d9733f'), 1.1);
  rim.position.set(4, 1.2, -2.5);
  scene.add(rim);

  /* ── concrete: procedural now, swappable for a generated texture ── */
  const concreteTex = new CanvasTexture(CreateConcreteCanvas(isDesktop ? 512 : 256));
  concreteTex.wrapS = concreteTex.wrapT = RepeatWrapping;
  concreteTex.colorSpace = SRGBColorSpace;
  concreteTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  if (concreteUrl) {
    new TextureLoader().load(concreteUrl, (tex) => {
      tex.wrapS = tex.wrapT = RepeatWrapping;
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = concreteTex.anisotropy;
      wallMat.userData.uniforms.uConcrete.value = tex;
      if (reduced) RenderStatic();
    });
  }

  /* ── the wall ─────────────────────────────────────────────── */
  const blocks = BuildWallBlocks();
  const wallSets = BuildWallDepths(blocks, T.scroll.sets);
  const zoneSets = BuildZoneDepths(blocks, T.cycle.layouts);
  const fins = BuildFins(isDesktop ? 9 : 4);
  const zoneIdx = [];
  blocks.forEach((b, i) => { if (b.zone) zoneIdx.push(i); });

  const wallGroup = new Group();
  scene.add(wallGroup);
  const boxGeo = new BoxGeometry(2, 2, 2); // half-extents == instance scale
  const wallMat = ConcreteMaterial(concreteTex, T.concrete.tint);
  wallMat.userData.uniforms.uFadeLeft.value = isDesktop ? 1 : 0;
  if (!isDesktop) wallMat.userData.uniforms.uFocusR.value.y = T.focus.outerMobile;
  const wallGeo = boxGeo.clone();
  /* per instance: [specular strength, in-zone flag] and an albedo tone,
     so concrete, dark metal and the zone's blocks separate. Blocks come
     first as [base, cap] pairs, then the fins. */
  const finStart = blocks.length * 2;
  const matAttr = new Float32Array((finStart + fins.length) * 2);
  const wall = new InstancedMesh(wallGeo, wallMat, finStart + fins.length);
  const toneColor = new Color();
  blocks.forEach((b, i) => {
    const capMetal = b.metal || b.capMetal;
    matAttr[i * 4] = b.metal ? 1 : 0;
    matAttr[i * 4 + 1] = b.zone ? 1 : 0;
    matAttr[i * 4 + 2] = capMetal ? 1 : 0;
    matAttr[i * 4 + 3] = b.zone ? 1 : 0;
    // zone blocks are a touch darker, so the lattice over them reads first
    const tone = b.zone ? b.tone * 0.82 : b.tone;
    wall.setColorAt(i * 2, toneColor.setScalar(b.metal ? T.concrete.metal : tone));
    wall.setColorAt(i * 2 + 1, toneColor.setScalar(capMetal ? T.concrete.metal : tone * 0.94));
  });
  const tmpM = new Matrix4();
  const tmpP = new Vector3();
  const tmpS = new Vector3();
  const IDQ = new Quaternion();
  const box = new Array(12);
  fins.forEach((f, k) => {
    const i = finStart + k;
    matAttr[i * 2] = 1; // fins are dark metal
    wall.setColorAt(i, toneColor.setScalar(T.concrete.metal * 1.4));
    wall.setMatrixAt(i, tmpM.compose(tmpP.set(f[0], f[1], f[2]), IDQ, tmpS.set(f[3], f[4], f[5])));
  });
  wallGeo.setAttribute('aMat', new InstancedBufferAttribute(matAttr, 2));
  wall.instanceMatrix.setUsage(DynamicDrawUsage);
  wall.frustumCulled = false; // instances span far beyond the base box
  wall.castShadow = shadows;
  wall.receiveShadow = shadows;
  wallGroup.add(wall);

  /* the depths on screen right now, as [base, cap] pairs per block */
  const depthNow = new Float32Array(blocks.length * 2);

  /**
   * Writes one block's base and cap boxes into the instanced mesh.
   */
  function WriteBlock(i) {
    BlockBoxes(blocks[i], depthNow[i * 2], depthNow[i * 2 + 1], box);
    tmpP.set(box[0], box[1], box[2]);
    tmpS.set(box[3], box[4], box[5]);
    wall.setMatrixAt(i * 2, tmpM.compose(tmpP, IDQ, tmpS));
    tmpP.set(box[6], box[7], box[8]);
    tmpS.set(box[9], box[10], box[11]);
    wall.setMatrixAt(i * 2 + 1, tmpM.compose(tmpP, IDQ, tmpS));
  }

  /* ── the zone: one real octree per layout ─────────────────── */
  const zoneGroup = new Group();
  zoneGroup.position.set(ZONE_CENTER[0], ZONE_CENTER[1], ZONE_CENTER[2]);
  zoneGroup.scale.setScalar(ZONE_HALF / ROOT_HALF);
  wallGroup.add(zoneGroup);

  /* translucent amber voxels: a few leaf cells filled in, so the lattice
     reads as volume rather than flat grids */
  const voxelGeo = new BoxGeometry(2, 2, 2);

  /**
   * Builds the filled voxels for one layout's leaf level as an instanced
   * mesh: T.voxels.count cells, weighted toward the zone's core and kept
   * apart from each other so they never merge into a block, each with its
   * own strength.
   */
  function BuildVoxels(leafLevel) {
    const count = lost ? T.corrupt.voxels : T.voxels.count;
    const ranked = leafLevel.cells
      .map((c, i) => ({ i, score: Math.random() * 0.8 + (1 - Math.min(1, Math.hypot(c.x, c.y, c.z) / 1.6)) }))
      .sort((a, b) => b.score - a.score);
    const gap = leafLevel.half * 5;
    const picks = [];
    for (const r of ranked) {
      if (picks.length >= count) break;
      const c = leafLevel.cells[r.i];
      const close = picks.some((p) => {
        const o = leafLevel.cells[p];
        return Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z) < gap;
      });
      if (!close) picks.push(r.i);
    }
    const mesh = new InstancedMesh(voxelGeo, VoxelMaterial(), picks.length);
    const h = leafLevel.half * 0.96;
    const col = new Color();
    picks.forEach((i, k) => {
      const cell = leafLevel.cells[i];
      mesh.setMatrixAt(k, tmpM.compose(tmpP.set(cell.x, cell.y, cell.z), IDQ, tmpS.set(h, h, h)));
      mesh.setColorAt(k, col.setScalar(0.55 + Math.random() * 0.6));
    });
    if (lost) {
      // on the 404 page about half the voxels come loose and drift off
      // their cells, outward from the zone's centre, turning slowly
      const n = picks.length;
      const base = new Float32Array(n * 3);
      const dir = new Float32Array(n * 3);
      const loose = new Float32Array(n);
      const ph = new Float32Array(n);
      picks.forEach((i, k) => {
        const cell = leafLevel.cells[i];
        base.set([cell.x, cell.y, cell.z], k * 3);
        const v = new Vector3(cell.x, cell.y, cell.z + 0.6).normalize();
        v.x += (Math.random() - 0.5) * 0.6;
        v.y += (Math.random() - 0.5) * 0.6;
        v.normalize();
        dir.set([v.x, v.y, v.z], k * 3);
        loose[k] = Math.random() < 0.55 ? 0.5 + Math.random() * 0.5 : 0;
        ph[k] = Math.random() * Math.PI * 2;
      });
      mesh.userData = { base, dir, loose, ph, h };
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    }
    mesh.renderOrder = 1;
    mesh.visible = false;
    return mesh;
  }

  const layouts = zoneSets.map((depths) => {
    const soup = ZoneSoup(blocks, depths);
    const oct = buildOctree(soup.positions, soup.triCount, MAX_LEVEL);
    const occ = CellOcclusion(oct.levels);
    const cum = [];
    oct.levels.reduce((acc, lv) => {
      cum.push(acc + lv.cells.length);
      return acc + lv.cells.length;
    }, 0);
    const leaf = oct.levels[oct.levels.length - 1];
    const lines = oct.levels.map((lv, i) => {
      const l = BuildLevelLines(lv, occ[i], lost);
      l.visible = false;
      zoneGroup.add(l);
      return l;
    });
    lines[MAX_LEVEL].material.uniforms.uAgentGlow.value = 1;
    lines[MAX_LEVEL - 1].material.uniforms.uAgentGlow.value = 0.45;
    const voxels = BuildVoxels(leaf);
    zoneGroup.add(voxels);
    return {
      voxels,
      depths,
      totalNodes: oct.totalNodes,
      levels: oct.levels,
      leaf,
      neighbours: buildLeafGraph(leaf).neighbours,
      cum,
      lines,
      alpha: 0,
      prog: 0,
    };
  });
  let LI = 0;
  let prevLI = -1;
  let layout = layouts[0];
  layout.alpha = 1;
  layout.lines.forEach((l) => (l.visible = true));

  /* zone tween: from the depths on screen to the target layout's */
  const zoneFrom = new Float32Array(blocks.length * 2);
  const zoneDelay = new Float32Array(blocks.length);
  let zoneTarget = layout.depths;
  let blockT = 1;

  /**
   * Starts a staggered tween of every zone block toward the given depths.
   * Blocks start in order of distance from the zone's centre, so each
   * change reads as one deliberate movement rather than scattered noise.
   */
  function TweenZone(depths) {
    const z = WALL.zone;
    for (const i of zoneIdx) {
      const b = blocks[i];
      const u = (b.x + b.w / 2 - z.x) / z.size - 0.5;
      const v = (b.y + b.h / 2 - z.y) / z.size - 0.5;
      zoneFrom[i * 2] = depthNow[i * 2];
      zoneFrom[i * 2 + 1] = depthNow[i * 2 + 1];
      zoneDelay[i] = Math.min(1, Math.hypot(u, v) * 1.4) * T.morph.blockStagger * (0.8 + b.r * 0.4);
    }
    zoneTarget = depths;
    blockT = 0;
  }

  /**
   * Advances the zone tween by dt and rewrites the zone's instances.
   * Returns true when any instance changed.
   */
  function StepZone(dt) {
    if (blockT >= 1) return false;
    const total = T.morph.blockDur + T.morph.blockStagger;
    blockT = Math.min(1, blockT + dt / total);
    const tSec = blockT * total;
    for (const i of zoneIdx) {
      const p = Math.max(0, Math.min(1, (tSec - zoneDelay[i]) / T.morph.blockDur));
      const e = EASE_IN_OUT(p); // heavy: slow to start, a firm stop
      depthNow[i * 2] = zoneFrom[i * 2] + (zoneTarget[i * 2] - zoneFrom[i * 2]) * e;
      depthNow[i * 2 + 1] = zoneFrom[i * 2 + 1] + (zoneTarget[i * 2 + 1] - zoneFrom[i * 2 + 1]) * e;
      WriteBlock(i);
    }
    return true;
  }

  /* scenery: a depth set per scroll screen plus one per reconfiguration,
     each block delayed by its distance from the zone, so every change
     runs out from the octree as a wave */
  const zc = ZONE_CENTER;
  const sceneryDelay = blocks.map((b) => {
    const d = Math.hypot(b.x + b.w / 2 - WALL.cols / 2 - zc[0], b.y + b.h / 2 - WALL.rows / 2 - zc[1]);
    return Math.min(1, d / 26) * T.scroll.stagger;
  });
  let scrollF = 0;
  let scrollTarget = 0;
  let lastWallF = -1;
  let wallStep = 0; // reconfigurations so far
  let wallStepT = 1; // 0 → 1 through the current one
  let rise = reduced ? 1 : 0; // the entrance: the wall rises out of flat

  /**
   * Sets every scenery block's depth for wall position f (in depth sets)
   * and the entrance rise, then rewrites those instances.
   */
  function StepScenery(f) {
    const n = wallSets.length;
    const k = Math.floor(f);
    const t = f - k;
    const A = wallSets[((k % n) + n) % n];
    const B = wallSets[(((k + 1) % n) + n) % n];
    const span = 1 - T.scroll.stagger;
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].zone) continue;
      const p = EASE_IN_OUT(Math.max(0, Math.min(1, (t - sceneryDelay[i]) / span)));
      depthNow[i * 2] = (A[i * 2] + (B[i * 2] - A[i * 2]) * p) * rise + 0.04;
      depthNow[i * 2 + 1] = (A[i * 2 + 1] + (B[i * 2 + 1] - A[i * 2 + 1]) * p) * rise;
      WriteBlock(i);
    }
  }

  // start flat; the entrance raises the wall and the zone
  for (let i = 0; i < blocks.length; i++) {
    depthNow[i * 2] = blocks[i].zone ? 0.06 : 0.04;
    WriteBlock(i);
  }
  wall.instanceMatrix.needsUpdate = true;

  /* ── restrained amber light at the zone ───────────────────── */
  const glowLight = new PointLight(new Color(T.copper), T.glow.intensity, 1, 1.4);
  glowLight.position.set(0.1, 0.0, 0.6);
  zoneGroup.add(glowLight);

  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(240,130,70,1)');
    grd.addColorStop(0.35, 'rgba(217,107,53,0.3)');
    grd.addColorStop(1, 'rgba(217,107,53,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new CanvasTexture(c);
  })();
  const glow = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, fog: false })
  );
  // lies on the wall face behind the juts, so it reads as bounce light
  glow.position.set(0, 0, -ROOT_HALF + 0.05);
  glow.scale.setScalar(ROOT_HALF * 3.6);
  glow.renderOrder = 1;
  zoneGroup.add(glow);

  /* ── the A* agent (on the BLOOM layer) ────────────────────── */
  let leaf = layout.leaf;
  let neighbours = layout.neighbours;
  const leafSize = leaf.half * 2 * 0.92;

  const boid = new Group();
  const cone = new Mesh(
    new ConeGeometry(leafSize * 0.32, leafSize * 1.05, 6),
    new MeshBasicMaterial({ color: C_EMBER, transparent: true, opacity: 0, fog: false })
  );
  cone.layers.enable(BLOOM_LAYER);
  boid.add(cone);
  zoneGroup.add(boid);

  const goalGeo = new BoxGeometry(leafSize, leafSize, leafSize);
  const goal = new Group();
  const goalFill = new Mesh(goalGeo, new MeshBasicMaterial({
    color: C_COPPER, transparent: true, opacity: T.agent.goalFill, depthWrite: false, fog: false,
  }));
  const goalEdge = new LineSegments(new EdgesGeometry(goalGeo),
    new LineBasicMaterial({ color: C_EMBER, transparent: true, opacity: 0.8, fog: false }));
  goalEdge.layers.enable(BLOOM_LAYER);
  goal.add(goalFill, goalEdge);
  goal.visible = false;
  zoneGroup.add(goal);

  const PATH_MAX = 1024;
  /**
   * Creates one path polyline (the dim full route, or the hot travelled part).
   */
  function MakePath(max, bloom) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(PATH_MAX * 3), 3));
    g.setDrawRange(0, 0);
    const l = new Line(g, new LineBasicMaterial({
      color: bloom ? C_EMBER : C_COPPER, transparent: true, opacity: 0, depthTest: false, fog: false,
    }));
    l.renderOrder = 3;
    l.userData.max = max;
    if (bloom) l.layers.enable(BLOOM_LAYER);
    zoneGroup.add(l);
    return l;
  }
  const pathDim = MakePath(0.16, false);
  const pathHot = MakePath(0.75, true);

  const TRAIL_N = T.agent.trailCount;
  const trailGeo = new BufferGeometry();
  trailGeo.setAttribute('position', new BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
  trailGeo.setAttribute('aAge', new BufferAttribute(new Float32Array(TRAIL_N).fill(1), 1));
  const trailMat = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uColor: { value: C_EMBER.clone() }, uOpacity: { value: 0 } },
    vertexShader: `
      attribute float aAge; varying float vAge;
      void main() {
        vAge = aAge;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (7.0 * (1.0 - aAge) + 1.0) * (60.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      precision mediump float; uniform vec3 uColor; uniform float uOpacity; varying float vAge;
      void main() {
        float m = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
        float a = m * uOpacity * (1.0 - vAge) * 0.34;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const trail = new Points(trailGeo, trailMat);
  trail.layers.enable(BLOOM_LAYER);
  zoneGroup.add(trail);
  const trailAge = new Float32Array(TRAIL_N).fill(1);
  let trailHead = 0;
  let trailTimer = 0;

  let path = null;
  let smooth = null;
  let segLen = null;
  let travel = 0;
  let totalLen = 0;
  let cursorCell = Math.floor(leaf.cells.length * 0.31);
  const dirV = new Vector3(0, 1, 0);
  const UP = new Vector3(0, 1, 0);

  /**
   * Copies the first n points of a polyline into a Line's geometry.
   */
  function WriteLine(line, pts, n) {
    const a = line.geometry.getAttribute('position');
    const c = Math.min(n, PATH_MAX);
    for (let i = 0; i < c; i++) a.setXYZ(i, pts[i][0], pts[i][1], pts[i][2]);
    a.needsUpdate = true;
    line.geometry.setDrawRange(0, c);
  }

  /**
   * Picks a new goal leaf and runs A* to it across the current layout's
   * leaf graph, smoothing the route for the agent to follow.
   */
  function NextPath() {
    for (let k = 0; k < 8; k++) {
      const gi = Math.floor(Math.random() * leaf.cells.length);
      const found = aStar(leaf.cells, neighbours, cursorCell, gi);
      if (found && found.length > 6) {
        path = found;
        smooth = chaikin(chaikin(found.map((i) => [leaf.cells[i].x, leaf.cells[i].y, leaf.cells[i].z])));
        segLen = [0];
        for (let i = 1; i < smooth.length; i++) {
          const a = smooth[i - 1];
          const b = smooth[i];
          segLen.push(segLen[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
        }
        totalLen = segLen[segLen.length - 1];
        travel = 0;
        WriteLine(pathDim, smooth, smooth.length);
        WriteLine(pathHot, smooth, 1);
        const g = leaf.cells[gi];
        goal.position.set(g.x, g.y, g.z);
        goal.visible = true;
        cursorCell = gi;
        return;
      }
    }
    path = null;
  }

  /**
   * Moves the agent along its smoothed route and drops trail points.
   */
  function MoveBoid(dt) {
    if (!smooth) return;
    travel = Math.min(travel + T.agent.speed * dt, totalLen);
    let i = 1;
    while (i < segLen.length - 1 && segLen[i] < travel) i++;
    const a = smooth[i - 1];
    const b = smooth[i];
    const span = Math.max(segLen[i] - segLen[i - 1], 1e-5);
    const t = (travel - segLen[i - 1]) / span;
    boid.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    dirV.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    cone.quaternion.setFromUnitVectors(UP, dirV);
    uAgent.value.copy(boid.position);
    WriteLine(pathHot, smooth, i + 1);

    trailTimer += dt;
    if (trailTimer > T.agent.trailLife / TRAIL_N) {
      trailTimer = 0;
      const at = trailGeo.getAttribute('position');
      at.setXYZ(trailHead, boid.position.x, boid.position.y, boid.position.z);
      at.needsUpdate = true;
      trailAge[trailHead] = 0;
      trailHead = (trailHead + 1) % TRAIL_N;
    }
    if (travel >= totalLen) NextPath();
  }


  /* ══ the swarm ══════════════════════════════════════════════
     Amber particles walk the current octree's leaf graph, one cell to a
     face-adjacent cell at a time, so their paths are the lattice's own
     routes through and around the architecture. Each keeps a short trail.
     Most of them carry a goal; after a reconfiguration the goals are the
     volumes that just extended, so the swarm migrates to the new
     geometry. Positions are worked out on the CPU (a few hundred points
     at most) and drawn as points plus fading line trails. */
  const SW_N = lost
    ? (isDesktop ? T.corrupt.swarm : T.corrupt.swarmMobile)
    : (isDesktop ? T.swarm.count : T.swarm.countMobile);
  const SW_K = T.swarm.trail;
  const swarm = [];
  for (let i = 0; i < SW_N; i++) {
    swarm.push({ sx: 0, sy: 0, sz: 0, to: 0, back: -1, t: 1, speed: 0, goal: -1, goalT: 0 });
  }
  const swHist = new Float32Array(SW_N * SW_K * 3);
  let swSample = 0;
  let swGoals = []; // leaf cells the swarm is drawn to

  const swHeadGeo = new BufferGeometry();
  swHeadGeo.setAttribute('position', new BufferAttribute(new Float32Array(SW_N * 3), 3));
  const swHeadMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uColor: { value: new Color('#ffc58a') }, uOpacity: { value: 0 }, uPx: { value: 1 } },
    vertexShader: `
      uniform float uPx;
      void main() {
        gl_PointSize = uPx;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      precision mediump float;
      uniform vec3 uColor; uniform float uOpacity;
      void main() {
        float m = 1.0 - smoothstep(0.2, 0.5, length(gl_PointCoord - 0.5));
        float a = m * uOpacity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
  const swHeads = new Points(swHeadGeo, swHeadMat);
  swHeads.frustumCulled = false;
  swHeads.renderOrder = 5;
  zoneGroup.add(swHeads);

  /* trails: SW_K - 1 segments per particle, fading toward the tail */
  const SEG = SW_K - 1;
  const swTrailGeo = new BufferGeometry();
  swTrailGeo.setAttribute('position', new BufferAttribute(new Float32Array(SW_N * SEG * 6), 3));
  const swFade = new Float32Array(SW_N * SEG * 2);
  for (let i = 0; i < SW_N; i++) {
    for (let j = 0; j < SEG; j++) {
      swFade[(i * SEG + j) * 2] = 1 - j / SEG;
      swFade[(i * SEG + j) * 2 + 1] = 1 - (j + 1) / SEG;
    }
  }
  swTrailGeo.setAttribute('aFade', new BufferAttribute(swFade, 1));
  const swTrailMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { uColor: { value: C_COPPER.clone() }, uOpacity: { value: 0 } },
    vertexShader: `
      attribute float aFade; varying float vF;
      void main() {
        vF = aFade;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      precision mediump float;
      uniform vec3 uColor; uniform float uOpacity; varying float vF;
      void main() {
        float a = vF * vF * uOpacity * 0.8;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
  const swTrails = new LineSegments(swTrailGeo, swTrailMat);
  swTrails.frustumCulled = false;
  swTrails.renderOrder = 4;
  zoneGroup.add(swTrails);

  /**
   * Returns the index of the current leaf cell nearest to a point in zone
   * space.
   */
  function NearestLeaf(x, y, z) {
    let best = 0;
    let bd = Infinity;
    const cells = layout.leaf.cells;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const d = (c.x - x) ** 2 + (c.y - y) ** 2 + (c.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /**
   * Gives a particle a goal: usually one of the swarm's current goal
   * cells, otherwise none, so it wanders.
   */
  function SwarmGoal(p) {
    p.goal = swGoals.length && Math.random() < 0.8 ? swGoals[(Math.random() * swGoals.length) | 0] : -1;
    p.goalT = 0;
  }

  /**
   * Chooses the next cell for a particle that has just arrived: the
   * neighbour that brings it closest to its goal most of the time, a
   * random one otherwise, and never straight back unless it must.
   */
  function SwarmStep(p) {
    const cells = layout.leaf.cells;
    const here = p.to;
    const nb = layout.neighbours[here];
    const c = cells[here];
    p.sx = c.x; p.sy = c.y; p.sz = c.z;
    if (!nb || !nb.length) {
      p.to = (Math.random() * cells.length) | 0; // an island: hop elsewhere
      p.back = -1;
      p.t = 1;
      const n = cells[p.to];
      p.sx = n.x; p.sy = n.y; p.sz = n.z;
      return;
    }
    let pick = -1;
    if (p.goal >= 0 && Math.random() < 0.8) {
      const g = cells[p.goal];
      let bd = Infinity;
      for (const n of nb) {
        if (n === p.back && nb.length > 1) continue;
        const o = cells[n];
        const d = (o.x - g.x) ** 2 + (o.y - g.y) ** 2 + (o.z - g.z) ** 2;
        if (d < bd) { bd = d; pick = n; }
      }
    }
    if (pick < 0) {
      const options = nb.length > 1 ? nb.filter((n) => n !== p.back) : nb;
      pick = options[(Math.random() * options.length) | 0];
    }
    p.back = here;
    p.to = pick;
    p.t = 0;
  }

  /**
   * Moves the swarm onto the current layout: each particle heads from
   * where it is to the nearest cell of the new lattice, and the goals
   * become the volumes that just extended (blocks that grew by more than
   * half a cell), so the swarm migrates to the new geometry.
   */
  function SwarmRemap(oldDepths, newDepths) {
    const k = ROOT_HALF / ZONE_HALF;
    const goals = [];
    for (const i of zoneIdx) {
      const grow = newDepths[i * 2] + newDepths[i * 2 + 1] - (oldDepths[i * 2] + oldDepths[i * 2 + 1]);
      if (grow < 0.5) continue;
      const b = blocks[i];
      // the extended block's outer face, in zone space
      const fx = (b.x + b.w / 2 - WALL.cols / 2 - ZONE_CENTER[0]) * k;
      const fy = (b.y + b.h / 2 - WALL.rows / 2 - ZONE_CENTER[1]) * k;
      const fz = (newDepths[i * 2] + newDepths[i * 2 + 1] - ZONE_CENTER[2]) * k;
      goals.push(NearestLeaf(fx, fy, fz));
    }
    swGoals = goals;
    const at = swHeadGeo.getAttribute('position').array;
    for (let i = 0; i < SW_N; i++) {
      const p = swarm[i];
      p.sx = at[i * 3]; p.sy = at[i * 3 + 1]; p.sz = at[i * 3 + 2];
      p.to = NearestLeaf(p.sx, p.sy, p.sz);
      p.back = -1;
      p.t = 0;
      // stagger the departures so the migration is a flow, not a jump
      p.speed = T.swarm.speed * (0.55 + Math.random() * 0.7);
      SwarmGoal(p);
    }
  }

  /**
   * Scatters the swarm over the current lattice: used at start-up.
   */
  function SwarmSeed() {
    const cells = layout.leaf.cells;
    for (let i = 0; i < SW_N; i++) {
      const p = swarm[i];
      p.to = (Math.random() * cells.length) | 0;
      const c = cells[p.to];
      p.sx = c.x; p.sy = c.y; p.sz = c.z;
      p.t = 1;
      p.back = -1;
      p.speed = T.swarm.speed * (0.55 + Math.random() * 0.7);
      for (let j = 0; j < SW_K; j++) swHist.set([c.x, c.y, c.z], (i * SW_K + j) * 3);
      SwarmGoal(p);
    }
  }

  /**
   * Advances every particle by dt along its route, samples the trails and
   * writes both buffers.
   */
  function StepSwarm(dt) {
    const cells = layout.leaf.cells;
    const seg = layout.leaf.half * 2;
    const head = swHeadGeo.getAttribute('position');
    const at = head.array;
    for (let i = 0; i < SW_N; i++) {
      const p = swarm[i];
      if (p.t >= 1) SwarmStep(p);
      // a remapped particle may start far from its first cell
      const c = cells[p.to];
      const len = Math.max(seg, Math.hypot(c.x - p.sx, c.y - p.sy, c.z - p.sz));
      p.t = Math.min(1, p.t + (p.speed * dt) / len);
      at[i * 3] = p.sx + (c.x - p.sx) * p.t;
      at[i * 3 + 1] = p.sy + (c.y - p.sy) * p.t;
      at[i * 3 + 2] = p.sz + (c.z - p.sz) * p.t;
      p.goalT += dt;
      if (p.goal >= 0) {
        const g = cells[p.goal];
        const arrived = g && Math.hypot(g.x - c.x, g.y - c.y, g.z - c.z) < seg * 1.5;
        // a goal on another island is given up after a while
        if (arrived || p.goalT > 9) SwarmGoal(p);
      } else if (p.goalT > 4) SwarmGoal(p);
    }
    head.needsUpdate = true;

    // trails: shift each history one step and put the head in front
    swSample += dt;
    if (swSample > 0.045) {
      swSample = 0;
      swHist.copyWithin(3, 0, swHist.length - 3);
      for (let i = 0; i < SW_N; i++) swHist.set(at.subarray(i * 3, i * 3 + 3), i * SW_K * 3);
    }
    const tr = swTrailGeo.getAttribute('position');
    const ta = tr.array;
    for (let i = 0; i < SW_N; i++) {
      const h = i * SW_K * 3;
      for (let j = 0; j < SEG; j++) {
        const o = (i * SEG + j) * 6;
        // the first segment starts at the live head so the trail never lags
        const a = j === 0 ? i * 3 : h + j * 3;
        const src = j === 0 ? at : swHist;
        ta[o] = src[a]; ta[o + 1] = src[a + 1]; ta[o + 2] = src[a + 2];
        ta[o + 3] = swHist[h + (j + 1) * 3];
        ta[o + 4] = swHist[h + (j + 1) * 3 + 1];
        ta[o + 5] = swHist[h + (j + 1) * 3 + 2];
      }
    }
    tr.needsUpdate = true;
  }
  SwarmSeed();

  /* ══ the 404 page: decay, loose voxels, fragments, nodes, dust ══ */
  const C = T.corrupt;
  let corruptT = reduced ? 1 : 0;
  let integrityT = 0;
  const tmpQ = new Quaternion();
  const tmpE = new Euler();
  const integrityEls = [...document.querySelectorAll('[data-oct-integrity]')];
  const lostSys = lost ? BuildLost() : null;
  if (lostSys) PickNodes();

  /**
   * Builds the 404 page's extra pieces: small concrete fragments broken
   * off the zone that drift around it (a few with copper edges), pulsing
   * amber nodes on the lattice, and a sparse dust of warm particles.
   */
  function BuildLost() {
    // fragments, in wall space, sharing the wall's concrete material
    const fragN = isDesktop ? C.fragments : C.fragmentsMobile;
    const fragGeo = boxGeo.clone();
    const fragAttr = new Float32Array(fragN * 2);
    const frags = new InstancedMesh(fragGeo, wallMat, fragN);
    const pieces = [];
    for (let i = 0; i < fragN; i++) {
      // spread around the outside of the zone, a little toward the camera
      const ang = (i / fragN) * Math.PI * 2 + Math.random() * 0.5;
      const rad = ZONE_HALF * (1.15 + Math.random() * 0.4);
      const s = 0.16 + Math.random() * 0.3;
      pieces.push({
        x: ZONE_CENTER[0] + Math.cos(ang) * rad,
        y: ZONE_CENTER[1] + Math.sin(ang) * rad * 0.8,
        z: ZONE_CENTER[2] + (Math.random() - 0.5) * ZONE_HALF * 0.9,
        sx: s * (0.7 + Math.random() * 0.8),
        sy: s * (0.6 + Math.random() * 0.6),
        sz: s * (0.7 + Math.random() * 0.9),
        rx: Math.random() * 6.28,
        ry: Math.random() * 6.28,
        spin: (Math.random() < 0.5 ? -1 : 1) * (0.04 + Math.random() * 0.08),
        bob: 0.08 + Math.random() * 0.14,
        ph: Math.random() * 6.28,
      });
      const metal = Math.random() < 0.3;
      fragAttr[i * 2] = metal ? 1 : 0;
      fragAttr[i * 2 + 1] = 0.5; // between the zone's light and the quieter scenery
      frags.setColorAt(i, toneColor.setScalar(metal ? T.concrete.metal : 0.55 + Math.random() * 0.2));
    }
    fragGeo.setAttribute('aMat', new InstancedBufferAttribute(fragAttr, 2));
    frags.instanceMatrix.setUsage(DynamicDrawUsage);
    frags.frustumCulled = false;
    frags.castShadow = shadows;
    frags.receiveShadow = shadows;
    wallGroup.add(frags);

    const edgeGeo = new EdgesGeometry(boxGeo);
    const edges = [];
    for (let i = 0; i < Math.min(C.edged, fragN); i++) {
      const l = new LineSegments(edgeGeo, new LineBasicMaterial({ color: C_COPPER, transparent: true, opacity: 0 }));
      l.matrixAutoUpdate = false;
      l.renderOrder = 2;
      wallGroup.add(l);
      edges.push(l);
    }

    // pulsing nodes on the lattice's leaf cells, in zone space
    const nodeGeo = new BufferGeometry();
    nodeGeo.setAttribute('position', new BufferAttribute(new Float32Array(C.nodes * 3), 3));
    const phase = new Float32Array(C.nodes);
    for (let i = 0; i < C.nodes; i++) phase[i] = Math.random() * Math.PI * 2;
    nodeGeo.setAttribute('aPhase', new BufferAttribute(phase, 1));
    const nodeMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uClock, uColor: { value: C_EMBER.clone() }, uOpacity: { value: 0 }, uPx: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aPhase; uniform float uClock; uniform float uPx; varying float vP;
        void main() {
          vP = 0.5 + 0.5 * sin(uClock * 1.4 + aPhase);
          gl_PointSize = uPx * (0.75 + 0.5 * vP);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform vec3 uColor; uniform float uOpacity; varying float vP;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = 1.0 - smoothstep(0.07, 0.16, d);
          float halo = (1.0 - smoothstep(0.16, 0.5, d)) * 0.3 * vP;
          float a = (core * (0.55 + 0.45 * vP) + halo) * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor * a, a);
        }`,
    });
    const nodes = new Points(nodeGeo, nodeMat);
    nodes.frustumCulled = false;
    nodes.renderOrder = 6;
    zoneGroup.add(nodes);

    // dust: a sparse field of warm motes rising slowly through the air in
    // front of the wall; the motion runs entirely in the shader
    const dustN = isDesktop ? C.dust : C.dustMobile;
    const dPos = new Float32Array(dustN * 3);
    const dSeed = new Float32Array(dustN);
    for (let i = 0; i < dustN; i++) {
      dPos[i * 3] = ZONE_CENTER[0] - 4 + (Math.random() - 0.5) * 26;
      dPos[i * 3 + 1] = Math.random() * 16;
      dPos[i * 3 + 2] = 0.6 + Math.random() * 10;
      dSeed[i] = Math.random();
    }
    const dustGeo = new BufferGeometry();
    dustGeo.setAttribute('position', new BufferAttribute(dPos, 3));
    dustGeo.setAttribute('aSeed', new BufferAttribute(dSeed, 1));
    const dustMat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uClock,
        uColor: { value: new Color('#e9b088') },
        uOpacity: { value: 0 },
        uPx: { value: 1 },
        uFloor: { value: ZONE_CENTER[1] - 8 },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uClock; uniform float uPx; uniform float uFloor;
        varying float vA;
        void main() {
          vec3 p = position;
          // rise at the mote's own pace and wrap over a 16-cell band
          float y = mod(p.y + uClock * (0.06 + 0.12 * aSeed), 16.0);
          p.y = uFloor + y;
          p.x += sin(uClock * 0.17 + aSeed * 31.0) * 0.35;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = uPx * (0.5 + aSeed) * (30.0 / -mv.z);
          // fade in and out at the ends of the band, and twinkle a little
          vA = smoothstep(0.0, 2.0, y) * (1.0 - smoothstep(14.0, 16.0, y));
          vA *= 0.45 + 0.55 * (0.5 + 0.5 * sin(uClock * 0.8 + aSeed * 53.0));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform vec3 uColor; uniform float uOpacity; varying float vA;
        void main() {
          float m = 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5));
          float a = m * vA * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor * a, a);
        }`,
    });
    const dust = new Points(dustGeo, dustMat);
    dust.frustumCulled = false;
    dust.renderOrder = 7;
    wallGroup.add(dust);

    return { frags, pieces, edges, nodes, nodeMat, dustMat };
  }

  /**
   * Places the pulsing nodes on leaf cells of the current lattice, spread
   * apart so they never cluster. Called at start and on each
   * reconfiguration.
   */
  function PickNodes() {
    const cells = layout.leaf.cells;
    const at = lostSys.nodes.geometry.getAttribute('position');
    const chosen = [];
    for (let tries = 0; chosen.length < C.nodes && tries < 400; tries++) {
      const c = cells[(Math.random() * cells.length) | 0];
      if (chosen.some((o) => Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z) < 0.6)) continue;
      chosen.push(c);
    }
    for (let i = 0; i < C.nodes; i++) {
      const c = chosen[i % Math.max(1, chosen.length)];
      at.setXYZ(i, c.x, c.y, c.z);
    }
    at.needsUpdate = true;
  }

  /**
   * Counts how much of the current octree the corruption has taken and
   * reports it: the readout line, the resolved node count and the
   * integrity percentage.
   */
  function SayIntegrity() {
    const th = C.threshold + 0.06;
    let total = 0;
    let gone = 0;
    for (const lv of layout.levels) {
      for (const c of lv.cells) {
        total++;
        if (CorruptField(c.x, c.y, c.z, uClock.value) > th) gone++;
      }
    }
    // the decay sets in gradually, and so does the count
    const resolved = total - Math.round(gone * uCorrupt.value);
    const pct = Math.round((resolved / total) * 100);
    Say(`INTEGRITY ${pct}% · ${resolved} / ${total} NODES RESOLVED`);
    SayMeta(resolved);
    const p = `${String(pct).padStart(2, '0')}%`;
    for (const el of integrityEls) if (el.textContent !== p) el.textContent = p;
  }

  /**
   * Advances the 404 page's corruption by dt: the decay sets in once the
   * lattice has built, loose voxels and fragments drift, the copper edges
   * and nodes breathe, and the readout is refreshed a few times a second.
   */
  function StepLost(dt, built) {
    if (built) corruptT = Math.min(1, corruptT + dt / C.ramp);
    uCorrupt.value = EASE_IN_OUT(corruptT);
    uClock.value = clock;

    const { frags, pieces, edges, nodeMat, dustMat } = lostSys;
    const grow = Math.max(0.001, rise);
    pieces.forEach((p, i) => {
      tmpP.set(p.x, p.y + Math.sin(clock * 0.4 + p.ph) * p.bob, p.z + Math.sin(clock * 0.27 + p.ph) * p.bob);
      tmpQ.setFromEuler(tmpE.set(p.rx + clock * p.spin, p.ry + clock * p.spin * 0.7, 0));
      tmpS.set(p.sx, p.sy, p.sz).multiplyScalar(grow);
      frags.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
      if (edges[i]) {
        edges[i].matrix.compose(tmpP, tmpQ, tmpS.multiplyScalar(1.015));
        edges[i].material.opacity = (0.32 + 0.22 * Math.sin(clock * 0.9 + p.ph)) * rise * cur.wall;
      }
    });
    frags.instanceMatrix.needsUpdate = true;

    nodeMat.uniforms.uOpacity.value = (0.35 + 0.65 * uCorrupt.value) * rise * cur.wall;
    dustMat.uniforms.uOpacity.value = 0.55 * rise;

    // loose voxels float off their cells and turn
    const V = layout.voxels;
    const u = V.userData;
    for (let k = 0; k < u.loose.length; k++) {
      const off = u.loose[k] * C.voxelDrift * uCorrupt.value * (0.65 + 0.35 * Math.sin(clock * 0.35 + u.ph[k]));
      tmpP.set(u.base[k * 3] + u.dir[k * 3] * off, u.base[k * 3 + 1] + u.dir[k * 3 + 1] * off, u.base[k * 3 + 2] + u.dir[k * 3 + 2] * off);
      const turn = u.loose[k] * uCorrupt.value;
      tmpQ.setFromEuler(tmpE.set(turn * (0.4 + 0.2 * Math.sin(clock * 0.2 + u.ph[k])), turn * clock * 0.12, 0));
      V.setMatrixAt(k, tmpM.compose(tmpP, tmpQ, tmpS.setScalar(u.h)));
    }
    V.instanceMatrix.needsUpdate = true;

    // a still frame (dt 0) always refreshes; the live loop a few times a second
    integrityT -= dt;
    if (dt === 0 || (built && integrityT <= 0)) {
      integrityT = 0.4;
      SayIntegrity();
    }
  }

  let morphT = 1;
  let holdT = 0;

  /**
   * Reconfigures the wall to layout `next`: the zone's juts start their
   * staggered tween, the scenery starts its wave, the old lattice
   * un-draws while the octree for the new geometry draws in, and the
   * swarm migrates toward the volumes that just extended.
   */
  function GoLayout(next) {
    if (next === LI || !layouts[next]) return;
    const oldDepths = layout.depths;
    prevLI = LI;
    LI = next;
    layout = layouts[LI];
    layout.lines.forEach((l) => (l.visible = true));
    TweenZone(layout.depths);
    morphT = 0;
    holdT = 0;
    wallStep += 1;
    wallStepT = 0;

    leaf = layout.leaf;
    neighbours = layout.neighbours;
    // the agent's graph just changed under it
    path = null;
    smooth = null;
    cursorCell = (Math.random() * leaf.cells.length) | 0;
    SwarmRemap(oldDepths, layout.depths);
    if (lostSys) PickNodes();
  }

  /* ══ selective bloom: half-res, two-pass blur, additive ═════ */
  const bloomLayers = new Layers();
  bloomLayers.set(BLOOM_LAYER);
  const rtA = new WebGLRenderTarget(1, 1);
  const rtB = new WebGLRenderTarget(1, 1);
  const quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadScene = new Scene();
  const blurMat = new ShaderMaterial({
    uniforms: { uTex: { value: null }, uDir: { value: new Vector2(1, 0) }, uRadius: { value: T.bloom.radius } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      precision mediump float;
      uniform sampler2D uTex; uniform vec2 uDir; uniform float uRadius; varying vec2 vUv;
      void main() {
        vec4 s = texture2D(uTex, vUv) * 0.227027;
        s += texture2D(uTex, vUv + uDir * 1.3846 * uRadius) * 0.316216;
        s += texture2D(uTex, vUv - uDir * 1.3846 * uRadius) * 0.316216;
        s += texture2D(uTex, vUv + uDir * 3.2308 * uRadius) * 0.070270;
        s += texture2D(uTex, vUv - uDir * 3.2308 * uRadius) * 0.070270;
        gl_FragColor = s;
      }`,
  });
  const compMat = new ShaderMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    uniforms: { uTex: { value: null }, uStrength: { value: T.bloom.strength } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      precision mediump float;
      uniform sampler2D uTex; uniform float uStrength; varying vec2 vUv;
      void main() { gl_FragColor = texture2D(uTex, vUv) * uStrength; }`,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), blurMat);
  quad.frustumCulled = false;
  quadScene.add(quad);
  const bloomOn = isDesktop && !reduced;

  /* ══ placement: CSS says where the zone goes, the wall follows ══ */
  const zoneEl = document.querySelector('[data-oct-zone]');
  const place = { x: 0, y: 0, s: 1 };
  const rot = new Euler();
  const zoneOffset = new Vector3();

  /**
   * Reads the zone element's rect and works out where, and how large, the
   * zone must be in the world: on the camera ray through the element's
   * centre, `dist` units out, sized to the element's width.
   */
  function ReadZone() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!zoneEl || !w || !h) return;
    const r = zoneEl.getBoundingClientRect();
    const tanH = Math.tan(((camera.fov / 2) * Math.PI) / 180);
    const nx = ((r.left + r.width / 2) / w) * 2 - 1;
    const ny = -(((r.top + r.height / 2) / h) * 2 - 1);
    place.x = nx * tanH * camera.aspect * T.dist;
    place.y = ny * tanH * T.dist;
    const worldW = (r.width / w) * 2 * tanH * camera.aspect * T.dist;
    place.s = (worldW * T.fit) / (2 * ZONE_HALF);
  }


  /* ── loop state ───────────────────────────────────────────── */
  const cur = { levels: [0, 0, 0, 0, 0], dim: 0, wall: 0, swarm: 0 };
  let loadT = reduced ? Infinity : 0;
  let agentA = 0;
  let running = true;
  let announced = false;
  let last = performance.now();
  let clock = 0;

  /* ── chapter observer: each chapter has its own zone layout ── */
  let target = lost ? STATES.lost : STATES.hero;
  const chapters = document.querySelectorAll('[data-oct-state]');
  const io = new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        const n = e.target.dataset.octState;
        if (!STATES[n] || STATES[n] === target) continue;
        target = STATES[n];
        if (reduced) RenderStatic();
        else if (loadT === Infinity) GoLayout(target.layout);
      }
    },
    { rootMargin: '-45% 0px -45% 0px' }
  );
  chapters.forEach((c) => io.observe(c));

  /* ── pointer ──────────────────────────────────────────────── */
  const par = { x: 0, y: 0, tx: 0, ty: 0 };
  if (canHover && !reduced) {
    window.addEventListener('pointermove', (e) => {
      par.tx = ((e.clientX / window.innerWidth) * 2 - 1) * 0.05;
      par.ty = ((e.clientY / window.innerHeight) * 2 - 1) * 0.03;
      const r = canvas.getBoundingClientRect();
      uLens.value.set((e.clientX - r.left) * dpr, (r.height - (e.clientY - r.top)) * dpr, T.lens.radiusPx * dpr);
    }, { passive: true });
    window.addEventListener('pointerleave', () => { uLens.value.x = -99999; });
  }

  /* ── readouts ─────────────────────────────────────────────── */
  const readouts = [...document.querySelectorAll('[data-oct-readout]')];
  const nodeEls = [...document.querySelectorAll('[data-oct-nodes]')];
  const layoutEls = [...document.querySelectorAll('[data-oct-layout]')];
  let lastRead = '';

  /**
   * Updates every readout element, skipping the DOM when nothing changed.
   */
  function Say(txt) {
    if (txt === lastRead) return;
    lastRead = txt;
    for (const el of readouts) el.textContent = txt;
  }

  /**
   * Updates the node count and layout number in the hero's annotations.
   */
  function SayMeta(nodes) {
    const n = String(nodes);
    const l = `${String(LI + 1).padStart(2, '0')} / ${String(layouts.length).padStart(2, '0')}`;
    for (const el of nodeEls) if (el.textContent !== n) el.textContent = n;
    for (const el of layoutEls) if (el.textContent !== l) el.textContent = l;
  }

  /* the entrance runs once, when the preloader hands over */
  let intro = reduced ? null : { t: 0, go: false };
  if (!reduced) {
    camera.fov = T.intro.fromFov;
    camera.updateProjectionMatrix();
    /**
     * Starts the entrance: the zone's juts rise as the lens narrows.
     */
    const Go = () => {
      if (!intro || intro.go) return;
      intro.go = true;
      TweenZone(layout.depths);
    };
    document.addEventListener('site:ready', Go, { once: true });
    // never strand the entrance if the ready event is missed
    setTimeout(Go, 7000);
  }

  /* ── size ─────────────────────────────────────────────────── */
  /**
   * Matches the renderer, camera and bloom targets to the canvas size.
   */
  function Resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (!intro) camera.fov = T.fov;
    camera.updateProjectionMatrix();
    const bw = Math.max(1, Math.floor(w * dpr * T.bloom.scale));
    const bh = Math.max(1, Math.floor(h * dpr * T.bloom.scale));
    rtA.setSize(bw, bh);
    rtB.setSize(bw, bh);
    wallMat.userData.uniforms.uRes.value.set(w * dpr, h * dpr);
    swHeadMat.uniforms.uPx.value = T.swarm.size * dpr;
    if (lostSys) {
      lostSys.nodeMat.uniforms.uPx.value = 14 * dpr;
      lostSys.dustMat.uniforms.uPx.value = 3 * dpr;
    }
    ReadZone();
    if (reduced) RenderStatic();
  }

  /**
   * Converts the page's scroll position into screens scrolled.
   */
  function ReadScroll() {
    scrollTarget = window.scrollY / Math.max(1, window.innerHeight);
  }
  Resize();
  ReadScroll();
  scrollF = scrollTarget;
  window.addEventListener('resize', Resize);
  new ResizeObserver(Resize).observe(canvas);
  window.addEventListener('scroll', ReadScroll, { passive: true });
  /* no loop runs under reduced motion, so redraw on scroll instead */
  if (reduced) {
    let queued = false;
    window.addEventListener('scroll', () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; RenderStatic(); });
    }, { passive: true });
  }

  /**
   * Places the wall so the zone lands on its DOM element: scaled to the
   * element, turned to the resting angle (plus a slow sway and pointer
   * parallax), then shifted so the zone's centre sits on the camera ray.
   */
  function PoseWall() {
    const sway = reduced ? 0 : Math.sin(clock * T.pose.swayFreq * Math.PI * 2) * T.pose.sway;
    rot.set(T.pose.tilt + par.y, T.pose.yaw + sway + par.x, 0);
    wallGroup.rotation.copy(rot);
    wallGroup.scale.setScalar(place.s);
    zoneOffset.set(ZONE_CENTER[0], ZONE_CENTER[1], ZONE_CENTER[2]).multiplyScalar(place.s).applyEuler(rot);
    wallGroup.position.set(place.x - zoneOffset.x, place.y - zoneOffset.y, -T.dist - zoneOffset.z);
    // the amber light only reaches the zone and its nearest neighbours
    glowLight.distance = place.s * ZONE_HALF * T.glow.reach;

    // depth-based lattice fades are measured around the zone's centre
    const zoneR = place.s * ZONE_HALF;
    uDepthC.value = T.dist;
    uDepthR.value = zoneR * 1.25;
  }

  /**
   * One frame: load animation, reconfiguration cycle, tweens, scenery,
   * lattices, chapter state, entrance, placement, the swarm and the
   * agent, then render.
   */
  function Tick(nowMs) {
    if (!running) return;
    const dt = Math.min((nowMs - last) / 1000, 0.05);
    last = nowMs;
    clock += dt;
    wallMat.userData.uniforms.uTime.value = clock % 100;

    /* the first build: levels draw in one after another */
    if (loadT !== Infinity) {
      loadT += dt;
      const lt = loadT - T.load.delay;
      let lvl = 0;
      let nodes = 1;
      layout.lines.forEach((l, i) => {
        const p = Math.max(0, Math.min(1, (lt - i * T.load.step) / T.load.dur));
        l.material.uniforms.uProgress.value = EASE_OUT(p);
        if (p > 0.05) { lvl = i; nodes = layout.cum[i]; }
      });
      layout.prog = Math.max(0, Math.min(1, (lt - MAX_LEVEL * T.load.step) / T.load.dur));
      Say(`LEVEL 0${lvl} / 0${MAX_LEVEL} · ${nodes} NODES`);
      SayMeta(nodes);
      if (lt > MAX_LEVEL * T.load.step + T.load.dur + 0.2) loadT = Infinity;
    }
    const done = loadT === Infinity;

    /* idle: the wall keeps reconfiguring itself while you read */
    if (done && morphT >= 1 && blockT >= 1 && !intro) {
      holdT += dt;
      if (holdT > (lost ? C.hold : T.cycle.hold)) GoLayout((LI + 1) % layouts.length);
    }

    /* the entrance: lens narrows, the wall rises out of flat */
    if (intro && intro.go) {
      intro.t = Math.min(1, intro.t + dt / T.intro.dur);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * intro.t); // sine.inOut
      camera.fov = T.intro.fromFov + (T.fov - T.intro.fromFov) * e;
      camera.updateProjectionMatrix();
      rise = e;
      if (intro.t >= 1) intro = null;
    }

    /* the wall: zone juts tween; scenery follows scroll and the wave */
    let dirty = StepZone(dt);
    scrollF += (scrollTarget - scrollF) * (1 - Math.exp(-dt * T.scroll.ease));
    if (wallStepT < 1) wallStepT = Math.min(1, wallStepT + dt / T.morph.sceneryDur);
    const wallF = scrollF + wallStep - 1 + wallStepT;
    if (Math.abs(wallF - lastWallF) > 1e-4 || intro) {
      lastWallF = wallF;
      StepScenery(wallF);
      dirty = true;
    }
    if (dirty) wall.instanceMatrix.needsUpdate = true;
    /* shadows follow the wall's changes at once, and its slow sway at a
       few updates a second, which is all the sway needs */
    shadowAge += dt;
    if (shadows && (dirty || shadowAge > 0.25)) {
      renderer.shadowMap.needsUpdate = true;
      shadowAge = 0;
    }

    /* lattices: the old one un-draws cell by cell as the juts move, the
       octree for the new geometry draws in behind it */
    if (morphT < 1) morphT = Math.min(1, morphT + dt / T.morph.dur);
    for (let i = 0; i < layouts.length; i++) {
      const L = layouts[i];
      let wantA = 0;
      if (i === LI) {
        wantA = 1;
        if (done) L.prog = morphT < 1 ? smooth01(morphT, 0.42, 1) : 1;
      } else if (i === prevLI && morphT < 1) {
        wantA = 1 - smooth01(morphT, 0.3, 0.6);
        L.prog = 1 - smooth01(morphT, 0, 0.45);
      }
      L.alpha += (wantA - L.alpha) * (1 - Math.exp(-dt * 4));
      if (done) for (const l of L.lines) l.material.uniforms.uProgress.value = EASE_OUT(L.prog);
      const show = L.alpha > 0.003 || i === LI;
      for (const l of L.lines) l.visible = show;
      // the filled voxels arrive last, once their cells have drawn
      const fill = L.alpha * smooth01(L.prog, 0.7, 1);
      L.voxels.material.uniforms.uOpacity.value = (lost ? C.voxelOpacity : T.voxels.opacity) * fill * cur.wall;
      L.voxels.visible = fill > 0.01;
    }

    const k = 1 - Math.exp(-dt * 3.4);
    /* on a phone, a step dense with copy sinks the zone behind it */
    cur.dim += ((document.documentElement.dataset.octDim === '1' ? 1 : 0) - cur.dim) * k;
    const vis = 1 - T.dim * cur.dim;
    for (let i = 0; i <= MAX_LEVEL; i++) {
      const g = done ? target.levels[i] : STATES.hero.levels[i];
      cur.levels[i] += (g - cur.levels[i]) * k;
      for (const L of layouts) L.lines[i].material.uniforms.uOpacity.value = cur.levels[i] * L.alpha * vis;
    }
    cur.wall += (target.wall * (0.35 + 0.65 * rise) - cur.wall) * k;
    wallMat.userData.uniforms.uBright.value = cur.wall;
    glowLight.intensity = T.glow.intensity * cur.wall * vis * rise;
    glow.material.opacity = T.glow.opacity * cur.wall * vis * rise;
    uLensStrength.value += ((done && canHover && !reduced ? target.lens : 0) - uLensStrength.value) * k;

    ReadZone();
    par.x += (par.tx - par.x) * (1 - Math.exp(-dt * 2.4));
    par.y += (par.ty - par.y) * (1 - Math.exp(-dt * 2.4));
    PoseWall();

    /* the swarm comes in once the first lattice has drawn */
    cur.swarm += ((done ? target.wall : 0) * vis - cur.swarm) * k;
    swHeadMat.uniforms.uOpacity.value = cur.swarm;
    swTrailMat.uniforms.uOpacity.value = cur.swarm;
    swHeads.visible = swTrails.visible = cur.swarm > 0.01;
    if (swHeads.visible) StepSwarm(dt);

    /* A* */
    const going = done && target.traverse && !reduced && morphT >= 1;
    if (going) {
      if (!path) NextPath();
      if (path) {
        MoveBoid(dt);
        const left = Math.max(0, Math.round(((totalLen - travel) / Math.max(totalLen, 1e-5)) * path.length));
        Say(`A* · ${path.length} NODES · ${left} TO GOAL`);
      }
      agentA += (1 - agentA) * k;
    } else {
      agentA += (0 - agentA) * k;
      if (done && !lostSys) {
        Say(`LEVEL 0${MAX_LEVEL} / 0${MAX_LEVEL} · ${layout.totalNodes} NODES`);
        SayMeta(layout.totalNodes);
      }
    }
    uAgentAmt.value = agentA;
    cone.material.opacity = agentA * vis;
    boid.visible = agentA > 0.02;
    pathDim.material.opacity = agentA * vis * pathDim.userData.max;
    pathHot.material.opacity = agentA * vis * pathHot.userData.max;
    pathDim.visible = pathHot.visible = agentA > 0.02;
    trailMat.uniforms.uOpacity.value = agentA * vis;
    trail.visible = agentA > 0.02;
    for (let i = 0; i < TRAIL_N; i++) if (trailAge[i] < 1) trailAge[i] = Math.min(1, trailAge[i] + dt / T.agent.trailLife);
    trailGeo.getAttribute('aAge').set(trailAge);
    trailGeo.getAttribute('aAge').needsUpdate = true;
    goal.visible = going && path !== null;
    if (goal.visible) {
      goal.scale.setScalar(1.18 + 0.1 * Math.sin(nowMs * 0.004));
      goalEdge.material.opacity = 0.62 + 0.18 * Math.sin(nowMs * 0.004);
    }

    if (lostSys) StepLost(dt, done);

    Render();

    if (!announced && done) { announced = true; onReady?.(); }
    requestAnimationFrame(Tick);
  }

  /**
   * Draws the frame, with the selective bloom pass when the agent is out.
   */
  function Render() {
    if (bloomOn && agentA > 0.02) {
      // 1. emissive objects only, at half res
      const oldLayers = camera.layers.mask;
      camera.layers.mask = bloomLayers.mask;
      renderer.setRenderTarget(rtA);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      camera.layers.mask = oldLayers;

      // 2. separable blur
      quad.material = blurMat;
      blurMat.uniforms.uTex.value = rtA.texture;
      blurMat.uniforms.uDir.value.set(1 / rtA.width, 0);
      renderer.setRenderTarget(rtB);
      renderer.render(quadScene, quadCam);
      blurMat.uniforms.uTex.value = rtB.texture;
      blurMat.uniforms.uDir.value.set(0, 1 / rtA.height);
      renderer.setRenderTarget(rtA);
      renderer.render(quadScene, quadCam);

      // 3. main scene, then composite the glow additively over it
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      quad.material = compMat;
      compMat.uniforms.uTex.value = rtA.texture;
      renderer.autoClear = false;
      renderer.render(quadScene, quadCam);
      renderer.autoClear = true;
    } else {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }
  }


  /**
   * Draws one still frame: the chapter's zone layout, fully built, with
   * the scenery at the current scroll. Used under reduced motion, where
   * nothing animates (the swarm and the reconfiguring stay off).
   */
  function RenderStatic() {
    if (layouts[target.layout] !== layout) {
      layout.lines.forEach((l) => (l.visible = false));
      LI = target.layout;
      layout = layouts[LI];
    }
    for (const i of zoneIdx) {
      depthNow[i * 2] = layout.depths[i * 2];
      depthNow[i * 2 + 1] = layout.depths[i * 2 + 1];
      WriteBlock(i);
    }
    StepScenery(scrollTarget);
    wall.instanceMatrix.needsUpdate = true;
    if (shadows) renderer.shadowMap.needsUpdate = true;
    layout.lines.forEach((l, i) => {
      l.visible = true;
      l.material.uniforms.uProgress.value = 1;
      l.material.uniforms.uOpacity.value = target.levels[i];
    });
    wallMat.userData.uniforms.uBright.value = target.wall;
    glowLight.intensity = T.glow.intensity * target.wall;
    glow.material.opacity = T.glow.opacity * target.wall;
    swHeads.visible = swTrails.visible = false;
    for (const L of layouts) L.voxels.visible = L === layout;
    layout.voxels.material.uniforms.uOpacity.value = (lost ? C.voxelOpacity : T.voxels.opacity) * target.wall;
    Say(`LEVEL 0${MAX_LEVEL} / 0${MAX_LEVEL} · ${layout.totalNodes} NODES`);
    SayMeta(layout.totalNodes);
    ReadZone();
    PoseWall();
    // the 404 page holds one still frame of its corruption
    if (lostSys) {
      cur.wall = target.wall;
      PickNodes();
      StepLost(0, true);
    }
    Render();
  }

  if (import.meta.env.DEV) {
    window.__oct = {
      wallGroup, zoneGroup, camera, layouts, cur, T,
      go: (n) => GoLayout(n),
      get LI() { return LI; },
      get morphT() { return morphT; },
      // the 404 page: jump the decay to a given amount (0 to 1)
      corrupt: (v) => { corruptT = v; },
    };
  }

  document.addEventListener('visibilitychange', () => {
    running = document.visibilityState === 'visible';
    if (running) { last = performance.now(); Tick(last); }
  });

  if (reduced) {
    RenderStatic();
    onReady?.();
    return;
  }
  requestAnimationFrame((n) => { last = n; Tick(n); });
}
