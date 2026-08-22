/**
 * GLSL for the atlas — transcribed verbatim (re-commented) from the
 * reference implementation's deployed bundle (aicodingdictionary.com).
 *
 * Four materials:
 *  - NODE_VERT/NODE_FRAG  — instanced, camera-facing quads.
 *  - EDGE_VERT/EDGE_FRAG  — bezier ribbon edges.
 *  - POINT_VERT/POINT_FRAG — soft round particles.
 *  - DUOTONE_FRAG — post-processing duotone.
 */

// ── nodes (instanced quads) ────────────────────────────────────────────────

export const NODE_VERT = /* glsl */ `
  uniform sampler2D uNodePos;
  uniform vec2 uTexSize;
  attribute float aIndex;
  attribute vec3 aColor;
  attribute float aState;
  varying vec3 vColor;
  varying float vState;
  varying float vDepth;
  varying vec2 vUv;

  vec4 nodeTexel(float idx) {
    float x = mod(idx, uTexSize.x);
    float y = floor(idx / uTexSize.x);
    vec2 uv = (vec2(x, y) + 0.5) / uTexSize;
    return texture2D(uNodePos, uv);
  }

  void main() {
    vColor = aColor;
    vState = aState;
    vUv = position.xy;

    vec4 nd = nodeTexel(aIndex);
    vec3 center = nd.xyz;
    float radius = nd.w;

    vec4 centerView = modelViewMatrix * vec4(center, 1.0);
    centerView.xy += position.xy * radius * 2.0;
    vDepth = -centerView.z;
    gl_Position = projectionMatrix * centerView;
  }
`;

export const NODE_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uPaper;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform float uFadeStrength;
  uniform float uFocalDepth;
  varying vec3 vColor;
  varying float vState;
  varying float vDepth;
  varying vec2 vUv;

  void main() {
    if (length(vUv) > 0.5) discard;

    vec3 col = vColor;
    float hot = clamp(vState - 1.0, 0.0, 1.0);
    col = mix(col, vec3(1.0), hot * 0.22);

    float sep = clamp(
      (vDepth - (uFocalDepth - 160.0)) / 200.0,
      0.0, 1.0
    );
    col = mix(col, uPaper, sep * 0.220);

    float depthFade = 1.0 - smoothstep(uFadeNear, uFadeFar, vDepth) * uFadeStrength;
    float dim = clamp(vState, 0.0, 1.0);
    float fade = depthFade * mix(0.2, 1.0, dim);
    col = mix(uPaper, col, fade);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// ── edges (bezier ribbons) ─────────────────────────────────────────────────

export const EDGE_VERT = /* glsl */ `
  uniform sampler2D uNodePos;
  uniform vec2 uTexSize;
  uniform float uActiveIndex;
  uniform float uPulseTime;
  uniform float uLineWidth;
  uniform float uControlScale;
  const float PI = 3.14159265;
  const float PI2 = 6.2831853;
  attribute float aSrcIndex;
  attribute float aTgtIndex;
  attribute float aT;
  attribute vec3 aControlOffset;
  attribute vec3 aColor;
  attribute float aBright;
  attribute float aSide;
  attribute float aWidth;
  varying vec3 vColor;
  varying float vBright;
  varying float vDepth;
  varying float vEdgeT;
  varying float vConnected;

  vec3 nodePos(float idx) {
    float x = mod(idx, uTexSize.x);
    float y = floor(idx / uTexSize.x);
    vec2 uv = (vec2(x, y) + 0.5) / uTexSize;
    return texture2D(uNodePos, uv).xyz;
  }

  void main() {
    vColor = aColor;
    vBright = aBright;
    bool srcActive = abs(aSrcIndex - uActiveIndex) < 0.5;
    bool tgtActive = abs(aTgtIndex - uActiveIndex) < 0.5;
    vConnected = (srcActive || tgtActive) ? 1.0 : 0.0;
    vEdgeT = srcActive ? aT : (tgtActive ? 1.0 - aT : aT);
    vec3 s = nodePos(aSrcIndex);
    vec3 t = nodePos(aTgtIndex);
    vec3 c = mix(s, t, 0.5) + aControlOffset * uControlScale;
    float u = aT;
    float mu = 1.0 - u;
    vec3 p = mu * mu * s + 2.0 * mu * u * c + u * u * t;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);

    vec3 tangent = 2.0 * mu * (c - s) + 2.0 * u * (t - c);
    vec3 tanView = (modelViewMatrix * vec4(tangent, 0.0)).xyz;
    vec2 perp = normalize(vec2(-tanView.y, tanView.x) + 1e-5);
    float seed = fract(sin(aSrcIndex * 12.9898 + aTgtIndex * 78.233) * 43758.5453);
    float env = exp(-uPulseTime * (1.50000 + seed * 0.80000));
    float wf = uPulseTime * (2.60000 + seed * 1.20000);
    float front = 1.0 - smoothstep(wf, wf + 0.5, vEdgeT);
    float ends = sin(vEdgeT * PI);
    float freq = 0.80000 + seed * 0.80000;
    float wave = sin((vEdgeT * freq - uPulseTime * 0.60000 + seed) * PI2);
    float len = distance(s, t);
    float amp = vConnected * env * front * ends * wave * len * (0.02200 + seed * 0.01200);
    mv.xy += perp * amp;

    mv.xy += perp * (aSide * 0.5 * uLineWidth * aWidth);

    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

export const EDGE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform float uFadeStrength;
  varying vec3 vColor;
  varying float vBright;
  varying float vDepth;
  void main() {
    float depthFade = 1.0 - smoothstep(uFadeNear, uFadeFar, vDepth) * uFadeStrength;
    depthFade *= depthFade;
    gl_FragColor = vec4(vColor, vBright * depthFade);
  }
`;

// ── soft points (flowing edge particles) ───────────────────────────────────

export const POINT_VERT = /* glsl */ `
  uniform float uPixelRatio;
  attribute float aSize;
  attribute float aBright;
  varying float vBright;
  void main() {
    vBright = aBright;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (300.0 / -mv.z);
  }
`;

export const POINT_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  varying float vBright;
  void main() {
    if (vBright <= 0.001) discard;
    vec2 uv = gl_PointCoord - 0.5;
    if (length(uv) > 0.5) discard;
    float a = smoothstep(0.5, 0.32, length(uv)) * vBright;
    gl_FragColor = vec4(uColor, a);
  }
`;

// ── post-processing: duotone ───────────────────────────────────────────────

export const DUOTONE_FRAG = /* glsl */ `
  uniform vec3 shadow;
  uniform vec3 highlight;

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    float l = dot(inputColor.rgb, vec3(0.299, 0.587, 0.114));
    l = clamp(l / 0.86, 0.0, 1.0);
    vec3 ramp = mix(shadow, highlight, l);

    float mx = max(inputColor.r, max(inputColor.g, inputColor.b));
    float mn = min(inputColor.r, min(inputColor.g, inputColor.b));
    float chroma = mx - mn;
    float inLuma = dot(inputColor.rgb, vec3(0.299, 0.587, 0.114));
    float scale = l / max(inLuma, 1e-4);
    vec3 hueKept = inputColor.rgb * scale;
    vec3 col = mix(ramp, hueKept, clamp(chroma * 2.0, 0.0, 1.0));
    outputColor = vec4(col, inputColor.a);
  }
`;
