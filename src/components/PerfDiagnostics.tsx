import { useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Activity, X } from 'lucide-react';
import type { DetectedHardware, GraphicsQualityConfig } from '../museum3d/graphicsQuality';

export interface PerfSnapshot {
  fps: number;
  onePercentLowFps: number;
  avgFrameMs: number;
  maxFrameMs: number;
  drawCalls: number;
  triangles: number;
  totalDrawCalls: number;
  totalTriangles: number;
  postFxActive: boolean;
  activeObjects: number;
  geometries: number;
  textures: number;
  dpr: number;
  heapUsedMb: number | null;
  heapLimitMb: number | null;
  area: string;
}

export interface AreaTransition {
  area: string;
  fps: number;
  drawCalls: number;
  deltaFps: number | null;
}

interface RenderPassStats {
  sceneCalls: number;
  sceneTris: number;
  totalCalls: number;
  totalTris: number;
  postFxActive: boolean;
  updatedAt: number;
}

interface PerfStore {
  expanded: boolean;
  latest: PerfSnapshot | null;
  history: AreaTransition[];
  passStats: RenderPassStats;
  listeners: Set<() => void>;
}

const perfStore: PerfStore = {
  expanded: false,
  latest: null,
  history: [],
  passStats: {
    sceneCalls: 0,
    sceneTris: 0,
    totalCalls: 0,
    totalTris: 0,
    postFxActive: false,
    updatedAt: 0,
  },
  listeners: new Set(),
};

/**
 * Records accurate per-frame render pass counts captured directly from WebGLRenderer.info
 * before OutputPass clears it. Zero allocations; safe to call every frame.
 */
export function recordRenderPassStats(
  sceneCalls: number,
  sceneTris: number,
  totalCalls: number,
  totalTris: number,
  postFxActive: boolean
): void {
  const ps = perfStore.passStats;
  ps.sceneCalls = sceneCalls;
  ps.sceneTris = sceneTris;
  ps.totalCalls = totalCalls;
  ps.totalTris = totalTris;
  ps.postFxActive = postFxActive;
  ps.updatedAt = performance.now();
}

export function isPerfDiagnosticsExpanded(): boolean {
  return perfStore.expanded;
}

function notifyListeners() {
  perfStore.listeners.forEach((fn) => fn());
}

export function isPerfDiagnosticsEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('perf') === '1';
  } catch {
    return false;
  }
}

const RING_SIZE = 120;

interface PerfProbeProps {
  area: string;
}

/**
 * Zero-overhead inside-Canvas telemetry collector.
 * Runs sampling only while the diagnostics panel is expanded,
 * uses pre-allocated ring buffers, and emits at most twice per second (500 ms).
 */
export function PerfProbe({ area }: PerfProbeProps) {
  const { gl, scene } = useThree();
  const areaRef = useRef(area);
  areaRef.current = area;
  const pendingAreaLogRef = useRef<string | null>(null);

  const ringRef = useRef<Float32Array>(new Float32Array(RING_SIZE));
  const sortBufRef = useRef<Float32Array>(new Float32Array(RING_SIZE));
  const ringMetaRef = useRef({ idx: 0, count: 0 });

  const accumRef = useRef({
    frames: 0,
    totalMs: 0,
    maxMs: 0,
    lastEmit: 0,
    lastArea: area,
  });

  useFrame((_, rawDelta) => {
    if (!perfStore.expanded) return;

    const dtMs = Math.min(rawDelta * 1000, 250);
    const acc = accumRef.current;
    acc.frames += 1;
    acc.totalMs += dtMs;
    if (dtMs > acc.maxMs) acc.maxMs = dtMs;

    const meta = ringMetaRef.current;
    ringRef.current[meta.idx] = dtMs;
    meta.idx = (meta.idx + 1) % RING_SIZE;
    if (meta.count < RING_SIZE) meta.count += 1;

    const now = performance.now();
    if (acc.lastEmit === 0) {
      acc.lastEmit = now;
      return;
    }

    if (now - acc.lastEmit >= 500) {
      const avgFrameMs = acc.totalMs / Math.max(1, acc.frames);
      const fps = Math.round(1000 / Math.max(1, avgFrameMs));

      // Compute 1% low FPS from ring buffer without heap allocation
      let onePercentLowFps = fps;
      if (meta.count >= 10) {
        const buf = sortBufRef.current;
        for (let i = 0; i < meta.count; i++) buf[i] = ringRef.current[i];
        const slice = buf.subarray(0, meta.count);
        slice.sort();
        const p99Idx = Math.min(meta.count - 1, Math.floor(meta.count * 0.99));
        onePercentLowFps = Math.round(1000 / Math.max(1, slice[p99Idx]));
      }

      // Count visible meshes once per emit (never per frame)
      let activeObjects = 0;
      scene.traverseVisible((obj) => {
        if ((obj as { isMesh?: boolean }).isMesh) activeObjects += 1;
      });

      let heapUsedMb: number | null = null;
      let heapLimitMb: number | null = null;
      const perfMem = (performance as unknown as {
        memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
      }).memory;
      if (perfMem) {
        heapUsedMb = Math.round(perfMem.usedJSHeapSize / (1024 * 1024));
        heapLimitMb = Math.round(perfMem.jsHeapSizeLimit / (1024 * 1024));
      }

      // Use accurate RenderPass/multi-pass counts when PostFX manages gl.info.reset(), otherwise read live gl.info.render
      const ps = perfStore.passStats;
      const hasFreshPassStats = ps.updatedAt > 0 && now - ps.updatedAt < 1000;
      const drawCalls = hasFreshPassStats ? ps.sceneCalls : gl.info.render.calls;
      const triangles = hasFreshPassStats ? ps.sceneTris : gl.info.render.triangles;
      const totalDrawCalls = hasFreshPassStats ? ps.totalCalls : gl.info.render.calls;
      const totalTriangles = hasFreshPassStats ? ps.totalTris : gl.info.render.triangles;
      const postFxActive = hasFreshPassStats ? ps.postFxActive : false;

      const snap: PerfSnapshot = {
        fps,
        onePercentLowFps,
        avgFrameMs: Number(avgFrameMs.toFixed(1)),
        maxFrameMs: Number(acc.maxMs.toFixed(1)),
        drawCalls,
        triangles,
        totalDrawCalls,
        totalTriangles,
        postFxActive,
        activeObjects,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
        dpr: Number(gl.getPixelRatio().toFixed(2)),
        heapUsedMb,
        heapLimitMb,
        area: areaRef.current,
      };

      const prevArea = acc.lastArea;
      if (areaRef.current !== prevArea) {
        acc.lastArea = areaRef.current;
        pendingAreaLogRef.current = areaRef.current;
      } else if (pendingAreaLogRef.current === areaRef.current) {
        const prevEntry = perfStore.history[0];
        const deltaFps = prevEntry ? fps - prevEntry.fps : null;
        perfStore.history = [
          { area: areaRef.current, fps, drawCalls: snap.drawCalls, deltaFps },
          ...perfStore.history,
        ].slice(0, 4);
        pendingAreaLogRef.current = null;
      } else if (perfStore.history.length === 0) {
        perfStore.history = [{ area: areaRef.current, fps, drawCalls: snap.drawCalls, deltaFps: null }];
      }

      perfStore.latest = snap;
      acc.frames = 0;
      acc.totalMs = 0;
      acc.maxMs = 0;
      acc.lastEmit = now;
      notifyListeners();
    }
  });

  return null;
}

interface PerfDiagnosticsPanelProps {
  quality: GraphicsQualityConfig;
  hwCaps: DetectedHardware;
  isAutoMode: boolean;
  isNearIndoors: boolean;
  showSpotlights: boolean;
}

/**
 * Lightweight dev-only (or ?perf=1 opt-in) overlay showing real-device WebGL metrics.
 * Never rendered for ordinary visitors on production links.
 */
export function PerfDiagnosticsPanel({
  quality,
  hwCaps,
  isAutoMode,
  isNearIndoors,
  showSpotlights,
}: PerfDiagnosticsPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    perfStore.expanded = expanded;
    if (!expanded) return;
    const onUpdate = () => setTick((t) => t + 1);
    perfStore.listeners.add(onUpdate);
    return () => {
      perfStore.listeners.delete(onUpdate);
      perfStore.expanded = false;
    };
  }, [expanded]);

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-1.5 border border-[#F5F1E8]/25 bg-[#12100E]/82 px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[#E6BA8A] hover:bg-[#1E1A16] cursor-pointer"
        title="Open performance diagnostics"
      >
        <Activity className="h-3 w-3" aria-hidden="true" />
        Perf
      </button>
    );
  }

  const snap = perfStore.latest;
  const activeReflector = isNearIndoors && quality.useReflector && quality.reflectorRes > 0;
  const activeSoftboxes = quality.useSoftboxes && showSpotlights;
  const shadowLabel = !quality.shadowsEnabled
    ? 'off'
    : quality.shadowUpdateEveryNFrames > 1
      ? `${quality.shadowMapSize}px (1/${quality.shadowUpdateEveryNFrames}f)`
      : `${quality.shadowMapSize}px`;
  const gpuTag = hwCaps.isSoftwareGl
    ? 'SOFTWARE'
    : hwCaps.isLegacyDiscreteGpu
      ? 'LEGACY'
      : hwCaps.isDiscreteGpu
        ? 'DISCRETE'
        : hwCaps.isMobileOrTablet
          ? 'MOBILE'
          : hwCaps.isIntegratedGpu
            ? 'INTEGRATED'
            : 'GPU';

  return (
    <aside
      aria-label="Performance diagnostics"
      className="fixed bottom-4 left-4 z-40 w-[290px] border border-[#F5F1E8]/25 bg-[#12100E]/92 p-3 font-mono text-[10px] leading-relaxed text-[#F5F1E8]"
    >
      <div className="mb-2 flex items-center justify-between border-b border-[#F5F1E8]/15 pb-1.5">
        <span className="inline-flex items-center gap-1.5 uppercase tracking-[0.16em] text-[#E6BA8A]">
          <Activity className="h-3 w-3" aria-hidden="true" />
          Perf Diagnostics
        </span>
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="text-[#B3AA9C] hover:text-[#F5F1E8] cursor-pointer"
          aria-label="Close performance diagnostics"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {snap ? (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">FPS</dt>
            <dd className={snap.fps >= 50 ? 'text-emerald-400' : snap.fps >= 28 ? 'text-amber-300' : 'text-rose-400'}>
              {snap.fps}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">1% Low</dt>
            <dd className={snap.onePercentLowFps >= 40 ? 'text-emerald-400' : snap.onePercentLowFps >= 22 ? 'text-amber-300' : 'text-rose-400'}>
              {snap.onePercentLowFps}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">Avg</dt>
            <dd>{snap.avgFrameMs} ms</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">Worst</dt>
            <dd>{snap.maxFrameMs} ms</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">Draws</dt>
            <dd>{snap.drawCalls.toLocaleString()}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">Tris</dt>
            <dd>{snap.triangles.toLocaleString()}</dd>
          </div>
          {snap.postFxActive && (snap.totalDrawCalls !== snap.drawCalls || snap.totalTriangles !== snap.triangles) && (
            <div className="col-span-2 flex justify-between text-[9.5px]">
              <dt className="text-[#9E9486]">All Passes</dt>
              <dd className="text-[#D7D0C4]">
                {snap.totalDrawCalls.toLocaleString()}d · {snap.totalTriangles.toLocaleString()}t
              </dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">Meshes</dt>
            <dd>{snap.activeObjects}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">DPR</dt>
            <dd>{snap.dpr}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">Geom</dt>
            <dd>{snap.geometries}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-[#9E9486]">Tex</dt>
            <dd>{snap.textures}</dd>
          </div>
          {snap.heapUsedMb !== null && (
            <div className="col-span-2 flex justify-between">
              <dt className="text-[#9E9486]">JS Heap</dt>
              <dd>{snap.heapUsedMb} / {snap.heapLimitMb} MB</dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="text-[#9E9486]">Sampling WebGL frames…</p>
      )}

      <div className="mt-2 border-t border-[#F5F1E8]/12 pt-1.5 text-[9.5px] text-[#B3AA9C]">
        <div className="flex justify-between">
          <span>Tier</span>
          <span className="text-[#F5F1E8]">
            {isAutoMode ? `Auto (${quality.label})` : quality.label}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Shadows</span>
          <span className="text-[#F5F1E8]">{shadowLabel}</span>
        </div>
        <div className="flex justify-between">
          <span>Reflector / Water</span>
          <span className="text-[#F5F1E8]">
            {activeReflector ? `${quality.reflectorRes}px` : 'off'} /{' '}
            {quality.useSimpleWater
              ? 'simple'
              : quality.waterEnvSize > 0
                ? `${quality.waterEnvSize}px`
                : 'off'}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Softbox / PostFX</span>
          <span className="text-[#F5F1E8]">
            {activeSoftboxes ? 'on' : 'off'} / {quality.usePostFX ? (quality.useBloom ? 'bloom' : 'msaa') : 'native'}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Clip / TreeLOD</span>
          <span className="text-[#F5F1E8]">
            {quality.farClip}m / {quality.treeLodSplitDist}m
          </span>
        </div>
        <div className="flex justify-between">
          <span>DPR / Wildlife</span>
          <span className="text-[#F5F1E8]">
            {quality.dpr[0]}–{quality.dpr[1]} / {Math.round(quality.particleScale * 100)}%
          </span>
        </div>
        <div className="mt-1 flex flex-col gap-0.5 border-t border-[#F5F1E8]/10 pt-1">
          <div className="flex items-center justify-between">
            <span>Renderer</span>
            <span
              className={
                hwCaps.isSoftwareGl
                  ? 'text-rose-400'
                  : hwCaps.isLegacyDiscreteGpu
                    ? 'text-amber-300'
                    : hwCaps.isDiscreteGpu
                      ? 'text-emerald-400'
                      : 'text-amber-300'
              }
            >
              {gpuTag}
            </span>
          </div>
          {hwCaps.legacyGpuLabel && (
            <span className="text-[9px] text-amber-300">{hwCaps.legacyGpuLabel}</span>
          )}
          <span className="break-words text-[9px] text-[#D7D0C4]">{hwCaps.gpuRenderer}</span>
          <span className="text-[8.5px] text-[#9E9486]">
            {hwCaps.isWebGL2 ? 'GL2' : 'GL1'} · tex {hwCaps.maxTextureSize} · {hwCaps.fragmentPrecision} · {hwCaps.supportsFloatColorBuffer ? 'floatCB' : 'noFloatCB'} · {hwCaps.extensionsCount} ext
          </span>
        </div>
        {snap && (
          <div className="mt-1 flex justify-between">
            <span>Area</span>
            <span className="max-w-[180px] truncate text-[#E6BA8A]">{snap.area}</span>
          </div>
        )}
      </div>

      {perfStore.history.length > 0 && (
        <div className="mt-2 border-t border-[#F5F1E8]/12 pt-1.5">
          <p className="mb-1 text-[9px] uppercase tracking-[0.14em] text-[#9E9486]">Area Log</p>
          <ul className="space-y-0.5 text-[9.5px]">
            {perfStore.history.map((h, i) => (
              <li key={`${h.area}-${i}`} className="flex items-center justify-between gap-2">
                <span className="truncate text-[#C9C1B4]">{h.area}</span>
                <span className="shrink-0 text-[#F5F1E8]">
                  {h.fps}f · {h.drawCalls}d
                  {h.deltaFps !== null && (
                    <span className={h.deltaFps >= 0 ? ' text-emerald-400' : ' text-rose-400'}>
                      {' '}({h.deltaFps >= 0 ? '+' : ''}{h.deltaFps})
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
