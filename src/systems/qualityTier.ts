export type QualityTier = 'low' | 'medium' | 'high';
export type QualitySetting = 'auto' | QualityTier;
export type MistMode = 'height-fog' | 'layered';

export interface TierBudget {
  tier: QualityTier;
  targetFps: number;
  dprCap: number;
  shadowMapSize: number;
  maxPointLights: number;
  enableSSAO: boolean;
  enableBloom: boolean;
  enableDoF: boolean;
  mistMode: MistMode;
  grassCount: number;
  bgFlowerCount: number;
  fernCount: number;
  wildflowerCount: number;
  mossCount: number;
  shrubletCount: number;
  fireflyCount: number;
  dustCount: number;
}

export const TIER_BUDGETS: Record<QualityTier, TierBudget> = {
  high: {
    tier: 'high',
    targetFps: 60,
    dprCap: 2.0,
    shadowMapSize: 2048,
    maxPointLights: 3,
    enableSSAO: true,
    enableBloom: true,
    enableDoF: true,
    mistMode: 'layered',
    grassCount: 34000,
    bgFlowerCount: 1150,
    fernCount: 140,
    wildflowerCount: 520,
    mossCount: 180,
    shrubletCount: 75,
    fireflyCount: 160,
    dustCount: 300,
  },
  medium: {
    tier: 'medium',
    targetFps: 50,
    dprCap: 1.5,
    shadowMapSize: 1024,
    maxPointLights: 2,
    enableSSAO: false,
    enableBloom: true,
    enableDoF: true,
    mistMode: 'layered',
    grassCount: 18000,
    bgFlowerCount: 620,
    fernCount: 80,
    wildflowerCount: 280,
    mossCount: 100,
    shrubletCount: 42,
    fireflyCount: 100,
    dustCount: 180,
  },
  low: {
    tier: 'low',
    targetFps: 30,
    dprCap: 1.25,
    shadowMapSize: 0,
    maxPointLights: 1,
    enableSSAO: false,
    enableBloom: false,
    enableDoF: false,
    mistMode: 'height-fog',
    grassCount: 6500,
    bgFlowerCount: 260,
    fernCount: 32,
    wildflowerCount: 110,
    mossCount: 45,
    shrubletCount: 18,
    fireflyCount: 45,
    dustCount: 80,
  },
};

export interface TierDetectionResult {
  tier: QualityTier;
  method: 'heuristic' | 'benchmark';
  gpuRenderer: string | null;
  benchmarkMs: number | null;
  isCoarsePointer: boolean;
}

export function detectWebGL2Support(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

function getUnmaskedRenderer(): string | null {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return null;
    const renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
    return typeof renderer === 'string' ? renderer : null;
  } catch {
    return null;
  }
}

/**
 * Short GPU micro-benchmark fallback (~50-120ms) for browsers like Safari
 * that mask GPU renderer strings and omit navigator.deviceMemory.
 */
function runGpuMicroBenchmark(): number | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
    if (!gl) return null;

    const vsSource = `#version 300 es
      in vec2 aPos;
      out vec2 vUv;
      void main() {
        vUv = aPos * 0.5 + 0.5;
        gl_Position = vec4(aPos, 0.0, 1.0);
      }`;

    const fsSource = `#version 300 es
      precision mediump float;
      in vec2 vUv;
      out vec4 outColor;
      void main() {
        vec3 acc = vec3(0.0);
        vec2 p = vUv * 8.0;
        for (int i = 0; i < 24; i++) {
          float fi = float(i);
          p = vec2(sin(p.x * 1.3 + fi), cos(p.y * 1.3 - fi));
          acc += vec3(p.x, p.y, p.x * p.y) * 0.04;
        }
        outColor = vec4(abs(acc), 1.0);
      }`;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSource);
    const fs = compile(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return null;

    const prog = gl.createProgram();
    if (!prog) return null;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    // Warm-up draw
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.finish();

    const start = performance.now();
    for (let i = 0; i < 12; i++) {
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.finish();
    const elapsed = performance.now() - start;

    gl.deleteBuffer(buf);
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return elapsed;
  } catch {
    return null;
  }
}

export async function detectInitialQualityTier(): Promise<TierDetectionResult> {
  if (typeof window === 'undefined') {
    return { tier: 'medium', method: 'heuristic', gpuRenderer: null, benchmarkMs: null, isCoarsePointer: false };
  }

  const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const renderer = getUnmaskedRenderer();
  const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency ?? 4;

  // Software / known low-end renderers
  if (renderer && /swiftshader|llvmpipe|software|mali-g3|mali-t|adreno \(tm\) 5|adreno \(tm\) 61/i.test(renderer)) {
    return { tier: 'low', method: 'heuristic', gpuRenderer: renderer, benchmarkMs: null, isCoarsePointer };
  }

  // Known discrete desktop GPUs
  const isDiscreteDesktopGpu =
    Boolean(renderer && /nvidia|geforce|rtx|gtx|radeon rx|apple m[1-9]/i.test(renderer)) && !isCoarsePointer;

  if (isDiscreteDesktopGpu && (deviceMemory === undefined || deviceMemory >= 8)) {
    return { tier: 'high', method: 'heuristic', gpuRenderer: renderer, benchmarkMs: null, isCoarsePointer };
  }

  // If GPU info is hidden (Safari) or deviceMemory is unavailable, run micro-benchmark fallback
  if (!renderer || /apple gpu/i.test(renderer) || deviceMemory === undefined) {
    const benchmarkMs = runGpuMicroBenchmark();
    if (benchmarkMs !== null) {
      let tier: QualityTier = 'medium';
      if (benchmarkMs < 18 && !isCoarsePointer) {
        tier = 'high';
      } else if (benchmarkMs > 45 || (isCoarsePointer && benchmarkMs > 28)) {
        tier = 'low';
      }
      return { tier, method: 'benchmark', gpuRenderer: renderer, benchmarkMs, isCoarsePointer };
    }
  }

  // Fallback heuristic
  if (isCoarsePointer || (deviceMemory !== undefined && deviceMemory <= 4) || cores <= 4) {
    return {
      tier: isCoarsePointer && (deviceMemory === undefined || deviceMemory <= 4) ? 'low' : 'medium',
      method: 'heuristic',
      gpuRenderer: renderer,
      benchmarkMs: null,
      isCoarsePointer,
    };
  }

  return { tier: 'medium', method: 'heuristic', gpuRenderer: renderer, benchmarkMs: null, isCoarsePointer };
}
