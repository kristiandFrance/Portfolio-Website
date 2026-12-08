/**
 * THE INSTRUMENT, brutalist cut: one WebGL scene behind the whole page.
 *
 *  1. THE WALL.  The whole background is one brutalist relief wall: a grid
 *     of cast-concrete blocks jutting toward the camera, turned away to
 *     the left so it recedes into fog behind the name. As the page
 *     scrolls, its juts push out and pull back in.
 *  2. THE ZONE.  One square patch of the wall reaches much further out,
 *     and a real sparse voxel octree is built over the faces of its juts.
 *     That lattice is the navigation mesh, wrapped onto the architecture.
 *  3. THE SWARM.  When the zone's juts change (a new chapter, or after a
 *     while idle), its blocks slide, the old lattice comes apart into a
 *     stream of fragments, and they fly onto the new lattice as it draws.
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
  DynamicDrawUsage,
  EdgesGeometry,
  Euler,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Layers,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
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
  BlockBoxes,
  ZoneSoup,
  ZONE_CENTER,
  ZONE_HALF,
} from '../lib/architecture.js';
import { CreateConcreteCanvas } from './concrete-texture.js';

/* ══════════════════════════════════════════════════════════════
   TUNING: every taste constant lives here.
   ══════════════════════════════════════════════════════════════ */
const T = {
  ground: '#090909',
  line: '#c9b29a', // warm hairline, never white
  copper: '#d96b35',
  ember: '#ff6a20',

  /* a moderate lens: enough perspective that the wall recedes */
  fov: 30,
  /* how far in front of the camera the zone sits, in world units */
  dist: 30,

  /* the wall's angle: turned so its left side (behind the name) falls
     away into the fog, and tipped so the juts show their top faces */
  pose: { yaw: -0.52, tilt: 0.3, sway: 0.035, swayFreq: 0.045 },

  /* the zone's drawn size inside its DOM element */
  fit: 0.86,

  bloom: { strength: 0.22, radius: 1.6, scale: 0.5 },

  agent: { speed: 1.5, tintRadius: 0.3, tintLift: 0.28, trailCount: 18, trailLife: 1.2, goalFill: 0.14 },

  lens: { radiusPx: 170, latticeFade: 0.12 },

  load: { delay: 0.3, step: 0.4, dur: 0.6 },

  /* the entrance: the lens narrows while the wall rises out of flat */
  intro: { dur: 2.4, fromFov: 40 },

  /* how far the zone sinks when a phone step's copy covers it */
  dim: 0.8,

  /* the zone cycles on its own when you stay put */
  cycle: { layouts: 7, hold: 9 },

  /* a zone change: juts slide with a stagger, the swarm carries the old
     lattice onto the new one, which draws as the swarm lands */
  morph: {
    blockDur: 1.5,
    blockStagger: 0.9,
    drawDur: 1.6,
    flowCount: 2600,
    flowCountMobile: 1100,
    flowDur: 2.8,
    spread: 0.28,
  },

  /* the scenery: one depth set per screen of scroll, eased between */
  scroll: { sets: 8, ease: 4.5, stagger: 0.55 },

  concrete: {
    texScale: 0.42, // texture repeats per wall cell
    tint: '#9a9189',
    edge: 0.5, // how much each block's arrises catch the light
  },

  /* atmosphere, in multiples of `dist` */
  fog: { near: 0.95, far: 2.1 },
  focus: { inner: 4, outer: 17 }, // in wall cells around the zone

  /* restrained amber light inside the zone */
  glow: { intensity: 26, reach: 3.2, opacity: 0.24 },
};

/* Per-chapter state. The architecture never leaves; chapters only change
   how loud it is, and each chapter has its own zone layout so scrolling
   between chapters rebuilds the octree. */
const STATES = {
  hero: { layout: 0, levels: [0.2, 0.24, 0.32, 0.48, 0.8], traverse: false, lens: 1, wall: 1 },
  statement: { layout: 1, levels: [0.12, 0.14, 0.2, 0.32, 0.62], traverse: true, lens: 1, wall: 0.55 },
  shipped: { layout: 2, levels: [0.08, 0.1, 0.14, 0.24, 0.48], traverse: true, lens: 1, wall: 0.42 },
  projects: { layout: 3, levels: [0.06, 0.08, 0.12, 0.2, 0.4], traverse: false, lens: 1, wall: 0.36 },
  jam: { layout: 4, levels: [0.05, 0.06, 0.09, 0.16, 0.32], traverse: false, lens: 1, wall: 0.36 },
  about: { layout: 5, levels: [0.05, 0.06, 0.08, 0.14, 0.3], traverse: false, lens: 1, wall: 0.36 },
  contact: { layout: 6, levels: [0.12, 0.14, 0.18, 0.28, 0.56], traverse: false, lens: 1, wall: 0.7 },
};

/* the twelve edges of a unit cell, as ±1 endpoint pairs */
const CELL_EDGES = [
  [-1, -1, -1, 1, -1, -1], [-1, 1, -1, 1, 1, -1], [-1, -1, 1, 1, -1, 1], [-1, 1, 1, 1, 1, 1],
  [-1, -1, -1, -1, 1, -1], [1, -1, -1, 1, 1, -1], [-1, -1, 1, -1, 1, 1], [1, -1, 1, 1, 1, 1],
  [-1, -1, -1, -1, -1, 1], [1, -1, -1, 1, -1, 1], [-1, 1, -1, -1, 1, 1], [1, 1, -1, 1, 1, 1],
];

const BLOOM_LAYER = 1;

const C_LINE = new Color(T.line);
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

/**
 * Picks a random point ON one of a layout's leaf-cell edges and writes the
 * two ends of a short fragment of that edge into outA and outB. Sampling
 * edges (not cell centres) is what makes the swarm read as the lattice
 * itself coming apart.
 */
function SampleFragment(layout, outA, outB) {
  const lf = layout.leaf;
  const c = lf.cells[(Math.random() * lf.cells.length) | 0];
  const e = CELL_EDGES[(Math.random() * 12) | 0];
  const h = lf.half;
  const t0 = Math.random() * 0.55;
  const t1 = t0 + 0.45;
  const o = [c.x, c.y, c.z];
  for (let k = 0; k < 3; k++) {
    const a = e[k];
    const b = e[k + 3];
    outA[k] = o[k] + (a + (b - a) * t0) * h;
    outB[k] = o[k] + (a + (b - a) * t1) * h;
  }
}

/**
 * Creates the shader material for one octree level's lattice lines.
 * Cells draw in with a per-cell stagger (uProgress), warm toward copper
 * near the heart of the zone and near the A* agent, and thin out under
 * the cursor so the concrete beneath shows through.
 */
function LatticeMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: C_LINE.clone() },
      uCopper: { value: C_COPPER.clone() },
      uAgentGlow: { value: 0 },
      uLens,
      uLensStrength,
      uAgent,
      uAgentAmt,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      attribute float aDelay;
      uniform float uProgress;
      uniform vec3 uAgent;
      varying float vA;
      varying float vNear;
      varying float vCore;
      void main() {
        float t = clamp((uProgress - aDelay * 0.55) / 0.45, 0.0, 1.0);
        float e = 1.0 - pow(1.0 - t, 3.0);
        vec3 pos = aCenter + (position - aCenter) * mix(0.86, 1.0, e);
        vA = e;
        vNear = 1.0 - smoothstep(${(T.agent.tintRadius * 0.3).toFixed(3)}, ${T.agent.tintRadius.toFixed(3)}, distance(aCenter, uAgent));
        // the heart of the zone runs hot, its extremities stay cool
        vCore = 1.0 - smoothstep(0.2, 1.4, length(aCenter * vec3(1.0, 1.0, 0.7)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision mediump float;
      uniform vec3 uColor; uniform vec3 uCopper;
      uniform float uOpacity; uniform float uAgentGlow; uniform float uAgentAmt;
      uniform vec3 uLens; uniform float uLensStrength;
      varying float vA; varying float vNear; varying float vCore;
      void main() {
        float a = vA * uOpacity;
        float d = distance(gl_FragCoord.xy, uLens.xy);
        float inside = 1.0 - smoothstep(uLens.z * 0.35, uLens.z, d);
        a *= mix(1.0, ${T.lens.latticeFade}, inside * uLensStrength);
        float near = vNear * uAgentGlow * uAgentAmt;
        vec3 col = mix(uColor, uCopper, clamp(vCore * 0.9 + near, 0.0, 1.0));
        a *= 1.0 + vCore * 0.7;
        a += near * ${T.agent.tintLift} * vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

/**
 * Builds the LineSegments for one octree level: twelve edges per cell,
 * each vertex tagged with its cell centre and a draw-in delay.
 */
function BuildLevelLines(level) {
  const { cells, half } = level;
  const pos = new Float32Array(cells.length * 24 * 3);
  const cen = new Float32Array(cells.length * 24 * 3);
  const del = new Float32Array(cells.length * 24);
  let p = 0;
  let d = 0;
  cells.forEach((c, i) => {
    const hash = Math.abs(Math.sin(i * 12.9898 + c.ix * 78.233)) % 1;
    const sweep = (c.x + c.y * 0.6 + 3) / 6;
    const delay = Math.min(0.98, sweep * 0.45 + hash * 0.5);
    for (const [ax, ay, az, bx, by, bz] of CELL_EDGES) {
      pos[p] = c.x + ax * half; pos[p + 1] = c.y + ay * half; pos[p + 2] = c.z + az * half;
      pos[p + 3] = c.x + bx * half; pos[p + 4] = c.y + by * half; pos[p + 5] = c.z + bz * half;
      for (let k = 0; k < 6; k += 3) { cen[p + k] = c.x; cen[p + k + 1] = c.y; cen[p + k + 2] = c.z; }
      del[d] = delay; del[d + 1] = delay;
      p += 6; d += 2;
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aCenter', new BufferAttribute(cen, 3));
  g.setAttribute('aDelay', new BufferAttribute(del, 1));
  const lines = new LineSegments(g, LatticeMaterial());
  lines.renderOrder = 2;
  return lines;
}

/**
 * Creates the concrete material for the wall's instanced boxes.
 *  - The texture is mapped triplanar in wall space, so a block that
 *    stretches never stretches its texture.
 *  - Each block's arrises catch a little light.
 *  - Brightness falls off with distance from the zone (uFocus), and the
 *    left of the screen, where the name sits, is darkened (uFadeLeft).
 *  - The result is ordered-dithered with a little grain, which breaks up
 *    fog banding and gives the dark ground its texture.
 */
function ConcreteMaterial(texture, tint) {
  const mat = new MeshLambertMaterial({ color: new Color(tint) });
  const uniforms = {
    uConcrete: { value: texture },
    uTexScale: { value: T.concrete.texScale },
    uEdge: { value: T.concrete.edge },
    uBright: { value: 1 },
    uFadeLeft: { value: 0 },
    uRes: { value: new Vector2(1, 1) },
    uFocus: { value: new Vector3(ZONE_CENTER[0], ZONE_CENTER[1], 0) },
    uFocusR: { value: new Vector2(T.focus.inner, T.focus.outer) },
    uTime: { value: 0 },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const decl = `
      varying vec3 vTri;
      varying vec3 vBoxN;
      varying vec3 vBoxL;
      varying vec3 vBoxS;`;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${decl}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTri = (instanceMatrix * vec4(position, 1.0)).xyz;
        vBoxN = normal;
        vBoxL = position;
        vBoxS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${decl}
        uniform sampler2D uConcrete; uniform float uTexScale; uniform float uEdge;
        uniform float uBright; uniform float uFadeLeft; uniform vec2 uRes;
        uniform vec3 uFocus; uniform vec2 uFocusR; uniform float uTime;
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
        // distance, in wall cells, from this point to the nearest edge of its face
        vec3 toEdge = (1.0 - abs(vBoxL)) * vBoxS;
        float e = an.x > 0.5 ? min(toEdge.y, toEdge.z) : (an.y > 0.5 ? min(toEdge.x, toEdge.z) : min(toEdge.x, toEdge.y));
        float arris = 1.0 - smoothstep(0.0, 0.035, e);
        diffuseColor.rgb *= tex * (1.0 + arris * uEdge);`
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        // the wall is loudest around the zone and fades away from it
        float fd = distance(vTri.xy, uFocus.xy);
        float focus = mix(0.14, 1.0, 1.0 - smoothstep(uFocusR.x, uFocusR.y, fd));
        float sx = gl_FragCoord.x / uRes.x;
        float left = mix(1.0, mix(0.3, 1.0, smoothstep(0.1, 0.6, sx)), uFadeLeft);
        gl_FragColor.rgb *= uBright * focus * left;
        // ordered dither plus a breath of grain
        float grain = fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor.rgb += (Bayer4(gl_FragCoord.xy) - 0.47) * (3.0 / 255.0) + (grain - 0.5) * (5.0 / 255.0);`
      );
  };
  return mat;
}

/**
 * Starts the scene on the given canvas. Falls back to the static poster if
 * WebGL cannot start. Calls onReady once the first build animation ends.
 */
export function InitOctree({ canvas, posterEl, onReady, concreteUrl }) {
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

  const scene = new Scene();
  scene.fog = new Fog(new Color(T.ground), T.dist * T.fog.near, T.dist * T.fog.far);
  const camera = new PerspectiveCamera(T.fov, 1, 0.1, T.dist * 4);
  camera.position.set(0, 0, 0);
  camera.layers.enable(BLOOM_LAYER);

  scene.add(new HemisphereLight(0x8a8178, 0x0b0a0a, 0.55));
  const key = new DirectionalLight(0xfff0e4, 1.7);
  key.position.set(-2.2, 3.4, 2.6);
  scene.add(key);
  const rim = new DirectionalLight(new Color(T.copper), 0.25);
  rim.position.set(3, -1.5, -2);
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
  const zoneIdx = [];
  blocks.forEach((b, i) => { if (b.zone) zoneIdx.push(i); });

  const wallGroup = new Group();
  scene.add(wallGroup);
  const boxGeo = new BoxGeometry(2, 2, 2); // half-extents == instance scale
  const wallMat = ConcreteMaterial(concreteTex, T.concrete.tint);
  wallMat.userData.uniforms.uFadeLeft.value = isDesktop ? 1 : 0;
  const wall = new InstancedMesh(boxGeo, wallMat, blocks.length * 2);
  wall.instanceMatrix.setUsage(DynamicDrawUsage);
  wall.frustumCulled = false; // instances span far beyond the base box
  wallGroup.add(wall);

  /* the depths on screen right now, as [base, cap] pairs per block */
  const depthNow = new Float32Array(blocks.length * 2);

  const tmpM = new Matrix4();
  const tmpP = new Vector3();
  const tmpS = new Vector3();
  const IDQ = new Quaternion();
  const box = new Array(12);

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

  const layouts = zoneSets.map((depths) => {
    const soup = ZoneSoup(blocks, depths);
    const oct = buildOctree(soup.positions, soup.triCount, MAX_LEVEL);
    const cum = [];
    oct.levels.reduce((acc, lv) => {
      cum.push(acc + lv.cells.length);
      return acc + lv.cells.length;
    }, 0);
    const leaf = oct.levels[oct.levels.length - 1];
    const lines = oct.levels.map((lv) => {
      const l = BuildLevelLines(lv);
      l.visible = false;
      zoneGroup.add(l);
      return l;
    });
    lines[MAX_LEVEL].material.uniforms.uAgentGlow.value = 1;
    lines[MAX_LEVEL - 1].material.uniforms.uAgentGlow.value = 0.45;
    return {
      depths,
      totalNodes: oct.totalNodes,
      leaf,
      neighbours: buildLeafGraph(leaf).neighbours,
      cum,
      lines,
      alpha: 0,
      drawT: 1,
    };
  });
  let LI = 0;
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
   */
  function TweenZone(depths) {
    for (const i of zoneIdx) {
      zoneFrom[i * 2] = depthNow[i * 2];
      zoneFrom[i * 2 + 1] = depthNow[i * 2 + 1];
      zoneDelay[i] = Math.random() * T.morph.blockStagger;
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

  /* scenery: scroll scrubs between depth sets, each block on its own delay */
  const sceneryDelay = blocks.map((b) => b.r * T.scroll.stagger);
  let scrollF = 0;
  let scrollTarget = 0;
  let lastScrollF = -1;
  let rise = reduced ? 1 : 0; // the entrance: the wall rises out of flat

  /**
   * Sets every scenery block's depth for scroll position f (in screens)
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

  /* ── amber light at the heart of the zone ─────────────────── */
  const glowLight = new PointLight(new Color(T.copper), T.glow.intensity, 1, 1.4);
  glowLight.position.set(0.1, 0.0, 0.6);
  zoneGroup.add(glowLight);

  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,140,70,1)');
    grd.addColorStop(0.35, 'rgba(217,107,53,0.35)');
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
  glow.scale.setScalar(ROOT_HALF * 4.2);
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
     On a zone change, fragments of the old lattice's edges fly to
     fragments of the new lattice's edges, each with its own delay and a
     small detour, while the juts move under them. */
  const FLOW_N = isDesktop ? T.morph.flowCount : T.morph.flowCountMobile;
  const FLOW_V = FLOW_N * 2; // a fragment is a segment: two vertices
  const flowGeo = new BufferGeometry();
  flowGeo.setAttribute('position', new BufferAttribute(new Float32Array(FLOW_V * 3), 3));
  flowGeo.setAttribute('aFrom', new BufferAttribute(new Float32Array(FLOW_V * 3), 3));
  flowGeo.setAttribute('aTo', new BufferAttribute(new Float32Array(FLOW_V * 3), 3));
  const flowDelay = new Float32Array(FLOW_V);
  const flowDir = new Float32Array(FLOW_V * 3);
  for (let i = 0; i < FLOW_N; i++) {
    const d = Math.random();
    // random point on a sphere: the detour this fragment takes
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const mag = 0.45 + Math.random() * 0.55;
    for (let v = 0; v < 2; v++) {
      const j = i * 2 + v;
      flowDelay[j] = d;
      flowDir[j * 3] = Math.cos(th) * r * mag;
      flowDir[j * 3 + 1] = u * mag;
      // detours lean out of the wall, never into it
      flowDir[j * 3 + 2] = Math.abs(Math.sin(th) * r * mag);
    }
  }
  flowGeo.setAttribute('aDelay', new BufferAttribute(flowDelay, 1));
  flowGeo.setAttribute('aDir', new BufferAttribute(flowDir, 3));
  const flowMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    /* normal blending on purpose: additive sums thousands of fragments to
       white and turns the swarm into a fireball */
    uniforms: {
      uT: { value: 1 },
      uOpacity: { value: 0 },
      uSpread: { value: T.morph.spread },
      uColor: { value: new Color('#e8e2dc') },
      uHot: { value: C_EMBER.clone() },
    },
    vertexShader: `
      attribute vec3 aFrom; attribute vec3 aTo; attribute float aDelay;
      attribute vec3 aDir;
      uniform float uT; uniform float uSpread;
      varying float vA;
      varying float vT;
      void main() {
        // a long stagger: the swarm leaves in waves rather than at once
        float t = clamp((uT - aDelay * 0.62) / 0.38, 0.0, 1.0);
        float e = t * t * (3.0 - 2.0 * t);
        vec3 pos = mix(aFrom, aTo, e);
        pos += aDir * sin(e * 3.14159) * uSpread;
        vA = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.82, 1.0, t));
        vT = t;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }`,
    fragmentShader: `
      precision mediump float;
      uniform float uOpacity; uniform vec3 uColor; uniform vec3 uHot;
      varying float vA;
      varying float vT;
      void main() {
        // hottest in flight, cooling as it lands on the new lattice
        vec3 col = mix(uHot, uColor, smoothstep(0.15, 0.75, vT));
        float a = vA * uOpacity * 0.85;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }`,
  });
  const flow = new LineSegments(flowGeo, flowMat);
  /* positions live in the shader, so the bounding sphere is meaningless */
  flow.frustumCulled = false;
  flow.renderOrder = 4;
  flow.visible = false;
  zoneGroup.add(flow);
  let flowT = 1;
  let prevLI = -1;
  let holdT = 0;

  /**
   * Moves the zone to layout `next`: its juts start their tween, the swarm
   * is seeded from the old lattice to the new one, and the new lattice
   * waits for the swarm before it draws in.
   */
  function GoLayout(next) {
    if (next === LI || !layouts[next]) return;
    const aF = flowGeo.getAttribute('aFrom');
    const aT = flowGeo.getAttribute('aTo');
    const a0 = [0, 0, 0];
    const a1 = [0, 0, 0];
    const b0 = [0, 0, 0];
    const b1 = [0, 0, 0];
    for (let i = 0; i < FLOW_N; i++) {
      SampleFragment(layouts[LI], a0, a1);
      SampleFragment(layouts[next], b0, b1);
      aF.setXYZ(i * 2, a0[0], a0[1], a0[2]);
      aF.setXYZ(i * 2 + 1, a1[0], a1[1], a1[2]);
      aT.setXYZ(i * 2, b0[0], b0[1], b0[2]);
      aT.setXYZ(i * 2 + 1, b1[0], b1[1], b1[2]);
    }
    aF.needsUpdate = true;
    aT.needsUpdate = true;
    flowT = 0;
    flow.visible = true;

    prevLI = LI;
    LI = next;
    layout = layouts[LI];
    layout.drawT = -0.5; // hold while the swarm arrives
    layout.lines.forEach((l) => (l.visible = true));
    TweenZone(layout.depths);
    holdT = 0;

    leaf = layout.leaf;
    neighbours = layout.neighbours;
    // the agent's graph just changed under it
    path = null;
    smooth = null;
    cursorCell = (Math.random() * leaf.cells.length) | 0;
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
  const cur = { levels: [0, 0, 0, 0, 0], dim: 0, wall: 0 };
  let loadT = reduced ? Infinity : 0;
  let agentA = 0;
  let running = true;
  let announced = false;
  let last = performance.now();
  let clock = 0;

  /* ── chapter observer: each chapter has its own zone layout ── */
  let target = STATES.hero;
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
    // the amber light only reaches the zone and its neighbours
    glowLight.distance = place.s * ZONE_HALF * T.glow.reach;
  }

  /**
   * One frame: load animation, zone cycle, tweens, scroll scrub, chapter
   * state, entrance, placement, the agent, then render.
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
      Say(`LEVEL 0${lvl} / 0${MAX_LEVEL} · ${nodes} NODES`);
      SayMeta(nodes);
      if (lt > MAX_LEVEL * T.load.step + T.load.dur + 0.2) loadT = Infinity;
    }
    const done = loadT === Infinity;

    /* idle: the zone keeps rebuilding itself while you read */
    if (done && flowT >= 1 && blockT >= 1 && !intro) {
      holdT += dt;
      if (holdT > T.cycle.hold) GoLayout((LI + 1) % layouts.length);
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

    /* the wall: zone juts tween, scenery scrubs with the scroll */
    let dirty = StepZone(dt);
    scrollF += (scrollTarget - scrollF) * (1 - Math.exp(-dt * T.scroll.ease));
    if (Math.abs(scrollF - lastScrollF) > 1e-4 || intro) {
      lastScrollF = scrollF;
      StepScenery(scrollF);
      dirty = true;
    }
    if (dirty) wall.instanceMatrix.needsUpdate = true;

    /* lattices: the incoming one waits for the swarm and draws in, the
       outgoing one un-draws cell by cell as the juts move */
    for (let i = 0; i < layouts.length; i++) {
      const L = layouts[i];
      let wantA = i === LI ? 1 : 0;
      if (flowT < 1) {
        if (i === LI) wantA = smooth01(flowT, 0.12, 0.85);
        else if (i === prevLI) wantA = 1 - smooth01(flowT, 0.5, 1.0);
      }
      L.alpha += (wantA - L.alpha) * (1 - Math.exp(-dt * 3.2));
      if (L.drawT < 1) L.drawT = Math.min(1, L.drawT + dt / T.morph.drawDur);
      if (done) {
        let prog = EASE_OUT(Math.max(0, L.drawT));
        if (flowT < 1 && i === prevLI) prog = 1 - smooth01(flowT, 0.05, 0.8);
        for (const l of L.lines) l.material.uniforms.uProgress.value = prog;
      }
      const show = L.alpha > 0.003 || i === LI;
      for (const l of L.lines) l.visible = show;
    }
    if (flowT < 1) {
      flowT = Math.min(1, flowT + dt / T.morph.flowDur);
      flowMat.uniforms.uT.value = flowT;
      flowMat.uniforms.uOpacity.value = Math.min(1, Math.sin(flowT * Math.PI) * 1.8);
      if (flowT >= 1) flow.visible = false;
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

    /* A* */
    const going = done && target.traverse && !reduced && flowT >= 1;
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
      if (done) {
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
   * nothing animates.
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
    layout.lines.forEach((l, i) => {
      l.visible = true;
      l.material.uniforms.uProgress.value = 1;
      l.material.uniforms.uOpacity.value = target.levels[i];
    });
    wallMat.userData.uniforms.uBright.value = target.wall;
    glowLight.intensity = T.glow.intensity * target.wall;
    glow.material.opacity = T.glow.opacity * target.wall;
    Say(`LEVEL 0${MAX_LEVEL} / 0${MAX_LEVEL} · ${layout.totalNodes} NODES`);
    SayMeta(layout.totalNodes);
    ReadZone();
    PoseWall();
    Render();
  }

  if (import.meta.env.DEV) {
    window.__oct = {
      wallGroup, zoneGroup, camera, layouts, cur, T,
      go: (n) => GoLayout(n),
      get LI() { return LI; },
      get flowT() { return flowT; },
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
