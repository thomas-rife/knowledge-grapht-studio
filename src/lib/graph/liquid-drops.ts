// Adapted from the supplied liquid-drop-nodes.html. Keep this small uniform-based
// renderer bounded: large course maps need a texture/tile renderer or flat nodes.
export const MAX_NODES = 15;
export const GRAPH_FRAME_MS = 1000 / 60;
export const MIN_LIQUID_ZOOM = 0.45;
export const DROP_CENTER = { x: 80, y: 42 };
export const DROP_RADIUS = 40;
// Opacity of topics outside the hovered lesson, in both flat and liquid rendering.
// Increase toward 1 to keep unrelated topics more visible; decrease toward 0 to fade them.
export const DIMMED_TOPIC_OPACITY = 0.4;

export function masteryAmount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : 0;
}

// Brand mastery stops: unpracticed baseline, then 25%, 50%, 75%, and 100%.
const masteryStops = [
  [238, 246, 252],
  [181, 226, 227],
  [111, 195, 204],
  [46, 147, 168],
  [21, 94, 122],
];
export function masteryBlue(value: unknown): string {
  const scaled = masteryAmount(value) * 4;
  const index = Math.min(3, Math.floor(scaled));
  const fraction = scaled - index;
  return `rgb(${masteryStops[index].map((channel, i) => Math.round(channel + (masteryStops[index + 1][i] - channel) * fraction)).join(", ")})`;
}

export type SpringPosition = { x: number; y: number; vx: number; vy: number };

// The prototype's loose release spring (k=.07, damping=.85), with substeps so
// 120Hz screens and briefly delayed frames retain the same spring behavior.
export function advanceSpring(
  spring: SpringPosition,
  home: { x: number; y: number },
  elapsedFrames: number,
): SpringPosition {
  let { x, y, vx, vy } = spring;
  const steps = Math.max(1, Math.ceil(elapsedFrames));
  const dt = elapsedFrames / steps;
  const damping = Math.pow(0.85, dt);
  for (let step = 0; step < steps; step++) {
    vx = (vx + (home.x - x) * 0.07 * dt) * damping;
    vy = (vy + (home.y - y) * 0.07 * dt) * damping;
    x += vx * dt;
    y += vy * dt;
  }
  return { x, y, vx, vy };
}

export type DropNode = {
  id?: string;
  type?: string;
  hidden?: boolean;
  data?: { mastery?: number | null; emphasis?: "highlight" | "dim" };
  measured: { width?: number; height?: number };
  internals: { positionAbsolute: { x: number; y: number } };
};

// positionAbsolute already accounts for React Flow's node origin and parent offsets.
export function visibleDrops(
  nodes: Iterable<DropNode>,
  transform: [number, number, number],
  width: number,
  height: number,
) {
  const [panX, panY, zoom] = transform;
  const drops: {
    id?: string;
    x: number;
    y: number;
    radius: number;
    mastery: number;
    emphasis: number;
  }[] = [];
  const radius = DROP_RADIUS * zoom;
  const margin = radius * 1.7 + 16;
  for (const node of nodes) {
    if (
      node.hidden ||
      node.type === "studioLesson" ||
      !node.measured.width ||
      !node.measured.height
    )
      continue;
    const p = node.internals.positionAbsolute;
    const x = (p.x + DROP_CENTER.x) * zoom + panX;
    const y = (p.y + DROP_CENTER.y) * zoom + panY;
    if (
      x + margin < 0 ||
      y + margin < 0 ||
      x - margin > width ||
      y - margin > height
    )
      continue;
    drops.push({
      id: node.id,
      x,
      y,
      radius,
      mastery: masteryAmount(node.data?.mastery),
      emphasis: node.data?.emphasis === "dim" ? DIMMED_TOPIC_OPACITY : 1,
    });
  }
  return drops;
}

export const vertexSource = `
attribute vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }
`;

export const fragmentSource = `
precision highp float;
uniform vec2  uRes;          // canvas size in device pixels
uniform vec3  uB[${MAX_NODES}]; // each drop: x, y, radius (device pixels, top-left origin)
uniform float uM[${MAX_NODES}]; // each drop's mastery, 0..1
uniform float uE[${MAX_NODES}]; // emphasis per drop
uniform int uCount;
uniform vec3 uView; // pan x, pan y, zoom in CSS pixels
uniform float uDpr;          // device pixel ratio

// Metaball field: each drop contributes a smooth bump that falls to 0 at 1.7x its radius.
// Bumps add together, so nearby drops bulge toward each other and merge.
float field(vec2 p) {
  float f = 0.0;
  for (int i = 0; i < ${MAX_NODES}; i++) {
    if (i >= uCount) break;
    vec2 d = p - uB[i].xy;
    float R = uB[i].z * 1.7;
    float q = max(0.0, 1.0 - dot(d, d) / (R * R));
    f += q * q;
  }
  return f;
}

// Mastery at a point: average of each drop's mastery, weighted by its contribution.
// Merged drops blend their tints smoothly.
float mastery(vec2 p) {
  float s = 0.0, w = 0.0;
  for (int i = 0; i < ${MAX_NODES}; i++) {
    if (i >= uCount) break;
    vec2 d = p - uB[i].xy;
    float R = uB[i].z * 1.7;
    float q = max(0.0, 1.0 - dot(d, d) / (R * R));
    q *= q;
    s += q * uM[i];
    w += q;
  }
  return w > 0.0 ? s / w : 0.0;
}

vec3 masteryTint(float m) {
  vec3 a = vec3(238.0, 246.0, 252.0) / 255.0;
  vec3 b = vec3(181.0, 226.0, 227.0) / 255.0;
  vec3 c = vec3(111.0, 195.0, 204.0) / 255.0;
  vec3 d = vec3(46.0, 147.0, 168.0) / 255.0;
  vec3 e = vec3(21.0, 94.0, 122.0) / 255.0;
  if (m <= 0.25) return mix(a, b, m * 4.0);
  if (m <= 0.5) return mix(b, c, (m - 0.25) * 4.0);
  if (m <= 0.75) return mix(c, d, (m - 0.5) * 4.0);
  return mix(d, e, (m - 0.75) * 4.0);
}

float emphasis(vec2 p) {
  float s = 0.0, w = 0.0;
  for (int i = 0; i < ${MAX_NODES}; i++) {
    if (i >= uCount) break;
    vec2 d = p - uB[i].xy;
    float R = uB[i].z * 1.7;
    float q = max(0.0, 1.0 - dot(d, d) / (R * R));
    s += q * q * uE[i];
    w += q * q;
  }
  return w > 0.0 ? s / w : 1.0;
}

// Keep Studio's light dotted background, including inside the refracted drops.
// One of .instructor-graph-canvas's light tints: fixed to the panel, fading linearly to its radius.
float tintAt(vec2 screen, vec2 centre, float reach) {
  vec2 corner = max(centre, 1.0 - centre) * uRes;
  return clamp(1.0 - length(screen - centre * uRes) / (reach * length(corner)), 0.0, 1.0);
}

vec3 background(vec2 p) {
  vec2 screen = p;
  p = (p - uView.xy * uDpr) / uView.z;
  vec2 g = mod(p, 24.0 * uDpr) - 12.0 * uDpr;
  float dotMask = (1.0 - smoothstep(1.4 * uDpr, 2.6 * uDpr, length(g)));
  vec3 base = vec3(0.90588, 0.92941, 0.96078); // #e7edf5, matches .instructor-graph-canvas
  base = mix(base, vec3(0.83922, 0.91765, 0.97255), 0.95 * tintAt(screen, vec2(0.14, 0.08), 0.42)); // #d6eaf8
  base = mix(base, vec3(0.70980, 0.88627, 0.89020), 0.6 * tintAt(screen, vec2(0.88, 0.92), 0.44)); // #b5e2e3
  vec3 ink = vec3(0.68235, 0.74118, 0.81176); // #aebdcf, matches <Background>
  return mix(base, ink, dotMask);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y); // flip to top-left origin
  const float THRESHOLD = 0.43; // field value at the drop's edge
  float f = field(p);
  vec3 col = background(p);

  // Soft contact shadow: sample the field slightly above and darken outside the drop.
  float fShadow = field(p - vec2(0.0, 14.0 * uDpr));
  float shadow = smoothstep(0.15, 0.6, fShadow) * (1.0 - smoothstep(THRESHOLD - 0.02, THRESHOLD + 0.02, f)) * 0.10;
  col *= 1.0 - shadow;

  if (f > THRESHOLD - 0.05) {
    // Surface normal from the field's gradient: flat on top, steep at the edges.
    float e = 1.0;
    vec2 grad = vec2(
      field(p + vec2(e, 0.0)) - field(p - vec2(e, 0.0)),
      field(p + vec2(0.0, e)) - field(p - vec2(0.0, e))
    ) / (2.0 * e);
    vec3 n = normalize(vec3(-grad * 110.0 * uDpr, 1.0));

    float inside = smoothstep(THRESHOLD - 0.015, THRESHOLD + 0.015, f); // anti-aliased edge

    // Refraction: look up the background at an offset along the normal.
    vec3 refracted = background(p + n.xy * 34.0 * uDpr);

    // Tint by mastery: light blue when low, progressively deeper blue when high.
    float m = mastery(p);
    vec3 tint = masteryTint(m);
    // Let the refracted background show through, retaining a stronger blue at high mastery.
    refracted = mix(refracted, tint, mix(0.28, 0.55, m));

    // Specular highlight (light from the top left) and a Fresnel rim.
    vec3 L = normalize(vec3(-0.45, -0.6, 0.75));
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(n, H), 0.0), 80.0);
    float rim = pow(1.0 - n.z, 2.5);

    vec3 glass = refracted + spec * 0.65 + rim * vec3(0.48, 0.68, 0.95) * 0.35;
    glass = mix(glass, glass * 0.85, smoothstep(0.6, 1.0, 1.0 - n.z) * 0.4); // darken the edge slightly
    col = mix(col, glass, inside);
  }
  col = mix(background(p), col, emphasis(p));
  gl_FragColor = vec4(col, 1.0);
}
`;
