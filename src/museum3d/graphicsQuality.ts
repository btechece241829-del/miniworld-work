export type GraphicsTier =
  | 'auto'
  | 'ultra'
  | 'high'
  | 'balanced'
  | 'performance'
  | 'legacy'
  | 'compatibility';

export type ResolvedGraphicsTier =
  | 'ultra'
  | 'high'
  | 'balanced'
  | 'performance'
  | 'legacy'
  | 'compatibility';

export const TIER_ORDER: ResolvedGraphicsTier[] = [
  'compatibility',
  'legacy',
  'performance',
  'balanced',
  'high',
  'ultra',
];

export const GRAPHICS_TIER_CYCLE: GraphicsTier[] = [
  'auto',
  'ultra',
  'high',
  'balanced',
  'performance',
  'legacy',
  'compatibility',
];

export type GpuFamily =
  | 'modern_discrete'
  | 'legacy_discrete'
  | 'integrated'
  | 'mobile'
  | 'software'
  | 'unknown';

export interface GraphicsQualityConfig {
  tier: ResolvedGraphicsTier;
  isSoftwareGl: boolean;
  dpr: [number, number];
  msaaSamples: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowRadius: number;
  shadowUpdateEveryNFrames: number;
  envResolution: number;
  waterEnvSize: number;
  animateWaterDroplets: boolean;
  useSimpleWater: boolean;
  useSimpleMaterials: boolean;
  reflectorRes: number;
  useReflector: boolean;
  useSoftboxes: boolean;
  usePostFX: boolean;
  useBloom: boolean;
  floorTexSize: number;
  detailTexSize: number;
  anisotropy: number;
  maxPhotoSize: number;
  particleScale: number;
  farClip: number;
  treeLodSplitDist: number;
  npcAnimRange: number;
  festivalAnimRange: number;
  targetFrameMs: number;
  label: string;
}

export interface DetectedHardware {
  gpuRenderer: string;
  gpuVendor: string;
  gpuFamily: GpuFamily;
  legacyGpuLabel: string | null;
  isWebGL2: boolean;
  isSoftwareGl: boolean;
  isDiscreteGpu: boolean;
  isLegacyDiscreteGpu: boolean;
  isIntegratedGpu: boolean;
  isMobileOrTablet: boolean;
  cores: number;
  deviceMem: number;
  jsHeapLimitMb: number | null;
  recommendedTier: ResolvedGraphicsTier;
  maxAnisotropy: number;
  maxTextureSize: number;
  maxCubeMapSize: number;
  maxRenderbufferSize: number;
  maxTextureImageUnits: number;
  maxFragmentUniformVectors: number;
  maxVertexUniformVectors: number;
  fragmentPrecision: 'highp' | 'mediump' | 'lowp';
  supportsFloatColorBuffer: boolean;
  supportsFloatLinear: boolean;
  supportsDepthTexture: boolean;
  extensionsCount: number;
}

/**
 * Identifies legacy GT 730 variants and other older entry-level discrete GPUs
 * from the unmasked WebGL renderer string when exposed by the browser.
 */
function identifyLegacyDiscreteGpu(renderer: string): string | null {
  if (/GT\s*730/i.test(renderer)) {
    if (/GK208|Kepler/i.test(renderer)) return 'GT 730 (Kepler GK208)';
    if (/GF108|Fermi/i.test(renderer)) return 'GT 730 (Fermi GF108)';
    return 'GT 730 (variant unexposed by browser)';
  }
  const match = renderer.match(
    /(GT\s*(?:210|220|240|420|430|440|520|530|545|610|620|630|640|705|710|720|740|1010|1030)|GeForce\s*(?:210|310|405|510|605|705|820M|830M|840M|920M|930M|940M|MX110|MX130|MX150|8[456]00|9[4568]00)|GTX\s*(?:460|465|470|480|550|560|570|580|650|660|745|750)|Quadro\s*(?:FX|NVS|K\d{3}|K2\d{3}|P400|P600)|NVS\s*\d+|Radeon\s*(?:HD\s*[2-8]\d{3}|R5|R7\s*(?:240|250|340|350)))/i
  );
  return match ? match[1].replace(/\s+/g, ' ').trim() : null;
}

function detectFragmentPrecision(
  gl: WebGLRenderingContext | WebGL2RenderingContext
): 'highp' | 'mediump' | 'lowp' {
  try {
    const high = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    if (high && high.precision > 0) return 'highp';
    const med = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.MEDIUM_FLOAT);
    if (med && med.precision > 0) return 'mediump';
  } catch {
    // ignore
  }
  return 'lowp';
}

export function detectHardwareCapabilities(): DetectedHardware {
  const fallback: DetectedHardware = {
    gpuRenderer: 'Unavailable (no WebGL context)',
    gpuVendor: 'Unknown',
    gpuFamily: 'software',
    legacyGpuLabel: null,
    isWebGL2: false,
    isSoftwareGl: true,
    isDiscreteGpu: false,
    isLegacyDiscreteGpu: false,
    isIntegratedGpu: false,
    isMobileOrTablet: false,
    cores: 2,
    deviceMem: 2,
    jsHeapLimitMb: null,
    recommendedTier: 'compatibility',
    maxAnisotropy: 1,
    maxTextureSize: 1024,
    maxCubeMapSize: 512,
    maxRenderbufferSize: 1024,
    maxTextureImageUnits: 8,
    maxFragmentUniformVectors: 64,
    maxVertexUniformVectors: 128,
    fragmentPrecision: 'mediump',
    supportsFloatColorBuffer: false,
    supportsFloatLinear: false,
    supportsDepthTexture: false,
    extensionsCount: 0,
  };

  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2');
    const gl = gl2 || canvas.getContext('webgl');
    if (!gl) return fallback;

    const isWebGL2 = Boolean(gl2);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuRenderer = String(
      gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || 'Unknown GPU'
    );
    const gpuVendor = String(
      gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR) || 'Unknown'
    );

    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuRenderer);
    const legacyGpuLabel = identifyLegacyDiscreteGpu(gpuRenderer);
    const isModernDiscreteName =
      /RTX\s*\d|GTX\s*(?:9|10|16)\d{2}|GTX\s*(?:760|770|780)|RX\s*(?:4|5|6|7|8|9)\d{2,3}|Radeon\s*(?:Pro|VII)|Arc\s*[AB]\d|Apple\s*M[1-9]\s*(Pro|Max|Ultra)/i.test(
        gpuRenderer
      );
    const isDiscreteName =
      /NVIDIA|RTX|GTX|GeForce|Radeon\s*(RX|Pro|VII|HD|R[579])|Arc\s*[AB]\d|Quadro|NVS|Apple\s*M[1-9]\s*(Pro|Max|Ultra)/i.test(
        gpuRenderer
      );
    const isIntegratedGpu =
      !isDiscreteName &&
      /Intel.*(HD|UHD|Iris)|Radeon.*(Vega|Graphics)|Adreno\s*[34567]|Mali-?[TG][0-9]|PowerVR|Apple\s*GPU/i.test(
        gpuRenderer
      );

    const anisoExt =
      gl.getExtension('EXT_texture_filter_anisotropic') ||
      gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') ||
      gl.getExtension('MOZ_EXT_texture_filter_anisotropic');
    const maxAnisotropy = anisoExt
      ? Math.min(16, Number(gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 4)
      : 1;

    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
    const maxCubeMapSize = Number(gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE)) || 1024;
    const maxRenderbufferSize = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 2048;
    const maxTextureImageUnits = Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)) || 8;
    const maxFragmentUniformVectors =
      Number(gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)) || 256;
    const maxVertexUniformVectors =
      Number(gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)) || 256;
    const fragmentPrecision = detectFragmentPrecision(gl);

    const extensions = gl.getSupportedExtensions() || [];
    const extensionsCount = extensions.length;
    const supportsFloatColorBuffer = isWebGL2
      ? extensions.includes('EXT_color_buffer_float') ||
        extensions.includes('EXT_color_buffer_half_float')
      : extensions.includes('WEBGL_color_buffer_float') ||
        extensions.includes('EXT_color_buffer_half_float');
    const supportsFloatLinear = extensions.includes('OES_texture_float_linear');
    const supportsDepthTexture = isWebGL2 || extensions.includes('WEBGL_depth_texture');

    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const deviceMem =
      typeof navigator !== 'undefined' && 'deviceMemory' in navigator
        ? Number((navigator as { deviceMemory?: number }).deviceMemory) || 4
        : 4;
    const perfMem =
      typeof performance !== 'undefined'
        ? (performance as unknown as { memory?: { jsHeapSizeLimit?: number } }).memory
        : undefined;
    const jsHeapLimitMb =
      perfMem && typeof perfMem.jsHeapSizeLimit === 'number'
        ? Math.round(perfMem.jsHeapSizeLimit / (1024 * 1024))
        : null;

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isMobileOrTablet = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      ua
    );
    const isWeakMobile =
      isMobileOrTablet && (cores <= 4 || deviceMem <= 3 || maxTextureSize < 4096);

    // Capability-based legacy detection (does not rely solely on renderer name)
    const lowHardwareLimits =
      !isWebGL2 ||
      maxTextureSize < 4096 ||
      maxCubeMapSize < 2048 ||
      maxRenderbufferSize < 4096 ||
      maxFragmentUniformVectors < 256 ||
      maxTextureImageUnits < 16 ||
      fragmentPrecision !== 'highp' ||
      (!supportsFloatColorBuffer && !supportsFloatLinear);

    const isLegacyDiscreteGpu =
      !isSoftwareGl &&
      (Boolean(legacyGpuLabel) ||
        (isDiscreteName && !isModernDiscreteName && (lowHardwareLimits || /GeForce\s*GT\b/i.test(gpuRenderer))));

    const isDiscreteGpu = isDiscreteName && !isSoftwareGl;

    const gpuFamily: GpuFamily = isSoftwareGl
      ? 'software'
      : isLegacyDiscreteGpu
        ? 'legacy_discrete'
        : isModernDiscreteName || (isDiscreteGpu && !lowHardwareLimits)
          ? 'modern_discrete'
          : isMobileOrTablet
            ? 'mobile'
            : isIntegratedGpu
              ? 'integrated'
              : 'unknown';

    gl.getExtension('WEBGL_lose_context')?.loseContext();

    // Conservative initial tier based on both real GPU capabilities and identified family.
    // Runtime adaptive hysteresis refines DPR and tier based on measured frame times.
    let recommendedTier: ResolvedGraphicsTier = 'balanced';
    if (isSoftwareGl || maxTextureSize < 2048 || fragmentPrecision === 'lowp') {
      recommendedTier = 'compatibility';
    } else if (isLegacyDiscreteGpu || (!isModernDiscreteName && lowHardwareLimits && !isMobileOrTablet)) {
      recommendedTier = 'legacy';
    } else if (isWeakMobile) {
      recommendedTier = 'legacy';
    } else if (
      // Integrated GPUs frequently report generous WebGL limits even when the
      // CPU/RAM budget is entry-level. Prefer the lightweight path in that
      // case so Auto does not start a low-end machine with dynamic shadows.
      (isIntegratedGpu || (!isDiscreteGpu && !isMobileOrTablet)) &&
      (cores <= 4 || deviceMem <= 4 || maxTextureSize < 4096)
    ) {
      recommendedTier = 'legacy';
    } else if (isDiscreteGpu && !isMobileOrTablet && cores >= 8 && deviceMem >= 8 && !lowHardwareLimits) {
      recommendedTier = 'ultra';
    } else if (isDiscreteGpu && !isMobileOrTablet && !lowHardwareLimits) {
      recommendedTier = 'high';
    } else if (!isMobileOrTablet && !isIntegratedGpu && cores >= 8 && deviceMem >= 8 && !lowHardwareLimits) {
      recommendedTier = 'high';
    } else if (isMobileOrTablet && isIntegratedGpu && deviceMem <= 4) {
      recommendedTier = 'performance';
    } else {
      recommendedTier = 'balanced';
    }

    return {
      gpuRenderer,
      gpuVendor,
      gpuFamily,
      legacyGpuLabel,
      isWebGL2,
      isSoftwareGl,
      isDiscreteGpu,
      isLegacyDiscreteGpu,
      isIntegratedGpu,
      isMobileOrTablet,
      cores,
      deviceMem,
      jsHeapLimitMb,
      recommendedTier,
      maxAnisotropy,
      maxTextureSize,
      maxCubeMapSize,
      maxRenderbufferSize,
      maxTextureImageUnits,
      maxFragmentUniformVectors,
      maxVertexUniformVectors,
      fragmentPrecision,
      supportsFloatColorBuffer,
      supportsFloatLinear,
      supportsDepthTexture,
      extensionsCount,
    };
  } catch {
    return {
      ...fallback,
      gpuRenderer: 'Detection failed',
    };
  }
}

export function stepTierDown(tier: ResolvedGraphicsTier): ResolvedGraphicsTier {
  const idx = TIER_ORDER.indexOf(tier);
  return idx > 0 ? TIER_ORDER[idx - 1] : tier;
}

export function stepTierUp(
  tier: ResolvedGraphicsTier,
  maxAllowed: ResolvedGraphicsTier = 'ultra'
): ResolvedGraphicsTier {
  const idx = TIER_ORDER.indexOf(tier);
  const maxIdx = TIER_ORDER.indexOf(maxAllowed);
  return idx < maxIdx ? TIER_ORDER[idx + 1] : tier;
}

export function resolveGraphicsQuality(
  requested: GraphicsTier,
  hw: DetectedHardware
): GraphicsQualityConfig {
  const tier: ResolvedGraphicsTier = requested === 'auto' ? hw.recommendedTier : requested;

  // On software WebGL, lock to safe non-blocking features regardless of requested label
  if (hw.isSoftwareGl || tier === 'compatibility') {
    return {
      tier: 'compatibility',
      isSoftwareGl: hw.isSoftwareGl,
      dpr: [0.6, 0.85],
      msaaSamples: 0,
      shadowsEnabled: false,
      shadowMapSize: 256,
      shadowRadius: 1.0,
      shadowUpdateEveryNFrames: 0,
      envResolution: 32,
      waterEnvSize: 0,
      animateWaterDroplets: false,
      useSimpleWater: true,
      useSimpleMaterials: true,
      reflectorRes: 0,
      useReflector: false,
      useSoftboxes: false,
      usePostFX: false,
      useBloom: false,
      floorTexSize: 256,
      detailTexSize: 128,
      anisotropy: Math.min(hw.maxAnisotropy, 2),
      maxPhotoSize: 512,
      particleScale: 0.2,
      farClip: 150,
      treeLodSplitDist: 14,
      npcAnimRange: 10,
      festivalAnimRange: 16,
      targetFrameMs: 33.3,
      label: 'Compat',
    };
  }

  // Dedicated Legacy Performance profile (older discrete/integrated GPUs).
  // Keep the full world visible while removing the most expensive GPU passes.
  if (tier === 'legacy') {
    return {
      tier: 'legacy',
      isSoftwareGl: false,
      dpr: [0.65, 0.85],
      msaaSamples: 0,
      shadowsEnabled: false,
      shadowMapSize: 256,
      shadowRadius: 1.0,
      shadowUpdateEveryNFrames: 4,
      envResolution: 32,
      waterEnvSize: 0,
      animateWaterDroplets: false,
      useSimpleWater: true,
      useSimpleMaterials: true,
      reflectorRes: 0,
      useReflector: false,
      useSoftboxes: false,
      usePostFX: false,
      useBloom: false,
      floorTexSize: 256,
      detailTexSize: 128,
      anisotropy: Math.min(hw.maxAnisotropy, 2),
      maxPhotoSize: 640,
      particleScale: 0.2,
      farClip: 160,
      treeLodSplitDist: 18,
      npcAnimRange: 14,
      festivalAnimRange: 20,
      targetFrameMs: 33.3,
      label: 'Legacy Perf',
    };
  }

  if (tier === 'performance') {
    return {
      tier: 'performance',
      isSoftwareGl: false,
      dpr: [0.75, 0.95],
      msaaSamples: 0,
      shadowsEnabled: false,
      shadowMapSize: 512,
      shadowRadius: 1.6,
      shadowUpdateEveryNFrames: 3,
      envResolution: 128,
      waterEnvSize: 0,
      animateWaterDroplets: false,
      useSimpleWater: false,
      useSimpleMaterials: false,
      reflectorRes: 0,
      useReflector: false,
      useSoftboxes: false,
      usePostFX: false,
      useBloom: false,
      floorTexSize: 512,
      detailTexSize: 256,
      anisotropy: Math.min(hw.maxAnisotropy, 4),
      maxPhotoSize: 1024,
      particleScale: 0.45,
      farClip: 200,
      treeLodSplitDist: 24,
      npcAnimRange: 22,
      festivalAnimRange: 32,
      targetFrameMs: 33.3,
      label: 'Perf',
    };
  }

  if (tier === 'balanced') {
    return {
      tier: 'balanced',
      isSoftwareGl: false,
      dpr: [1, 1.3],
      msaaSamples: 0,
      shadowsEnabled: true,
      shadowMapSize: 1024,
      shadowRadius: 2.1,
      shadowUpdateEveryNFrames: 2,
      envResolution: 256,
      waterEnvSize: 128,
      animateWaterDroplets: true,
      useSimpleWater: false,
      useSimpleMaterials: false,
      reflectorRes: 384,
      useReflector: true,
      useSoftboxes: false,
      usePostFX: false,
      useBloom: false,
      floorTexSize: 512,
      detailTexSize: 256,
      anisotropy: Math.min(hw.maxAnisotropy, 8),
      maxPhotoSize: 1280,
      particleScale: 0.65,
      farClip: 280,
      treeLodSplitDist: 36,
      npcAnimRange: 38,
      festivalAnimRange: 58,
      targetFrameMs: 22.2,
      label: 'Balanced',
    };
  }

  if (tier === 'high') {
    return {
      tier: 'high',
      isSoftwareGl: false,
      dpr: [1, 1.65],
      msaaSamples: 2,
      shadowsEnabled: true,
      shadowMapSize: 2048,
      shadowRadius: 2.5,
      shadowUpdateEveryNFrames: 1,
      envResolution: 256,
      waterEnvSize: 256,
      animateWaterDroplets: true,
      useSimpleWater: false,
      useSimpleMaterials: false,
      reflectorRes: 512,
      useReflector: true,
      useSoftboxes: true,
      usePostFX: true,
      useBloom: false, // native AA + filmic grade without heavy 6-pass bloom
      floorTexSize: 1024,
      detailTexSize: 512,
      anisotropy: Math.min(hw.maxAnisotropy, 12),
      maxPhotoSize: 2048,
      particleScale: 0.85,
      farClip: 340,
      treeLodSplitDist: 42,
      npcAnimRange: 48,
      festivalAnimRange: 75,
      targetFrameMs: 16.7,
      label: 'High',
    };
  }

  // Ultra — discrete GPUs (e.g. RTX 4050+ desktops & laptops)
  return {
    tier: 'ultra',
    isSoftwareGl: false,
    dpr: [1, 2.0],
    msaaSamples: 4,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    shadowRadius: 2.8,
    shadowUpdateEveryNFrames: 1,
    envResolution: 256,
    waterEnvSize: 512,
    animateWaterDroplets: true,
    useSimpleWater: false,
    useSimpleMaterials: false,
    reflectorRes: 768,
    useReflector: true,
    useSoftboxes: true,
    usePostFX: true,
    useBloom: true,
    floorTexSize: 1024,
    detailTexSize: 512,
    anisotropy: Math.min(hw.maxAnisotropy, 16),
    maxPhotoSize: 2048,
    particleScale: 1.0,
    farClip: 360,
    treeLodSplitDist: 42,
    npcAnimRange: 60,
    festivalAnimRange: 95,
    targetFrameMs: 16.7,
    label: 'Ultra',
  };
}
