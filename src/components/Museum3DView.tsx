import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Headphones,
  Lamp,
  Maximize2,
  Moon,
  RotateCcw,
  Share2,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Artwork, MuseumRoom, MuseumSettings } from '../types/museum';
import { buildMuseumGallery, BuiltGallery } from '../three/galleryBuilder';
import { ambientAudio, audioGuide } from '../lib/audioGuide';

interface Museum3DViewProps {
  artworks: Artwork[];
  rooms: MuseumRoom[];
  settings: MuseumSettings;
  onSelectArtworkForLightbox: (artwork: Artwork) => void;
  onToggleLighting: () => void;
  onToggleSpotlights: () => void;
  onOpenShare: () => void;
}

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _up = new THREE.Vector3(0, 1, 0);

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function Museum3DView({
  artworks,
  rooms,
  settings,
  onSelectArtworkForLightbox,
  onToggleLighting,
  onToggleSpotlights,
  onOpenShare,
}: Museum3DViewProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [musicOn, setMusicOn] = useState(ambientAudio.isPlaying());
  const [speakingId, setSpeakingId] = useState<string | null>(audioGuide.getSpeakingId());
  const [webglError, setWebglError] = useState(false);

  const focusedIndexRef = useRef<number | null>(null);
  focusedIndexRef.current = focusedIndex;

  const galleryRef = useRef<BuiltGallery | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const transitionRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    yaw: number;
    pitch: number;
  }>({
    active: false,
    pos: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
  });

  const yawPitchRef = useRef<{ yaw: number; pitch: number }>({ yaw: 0, pitch: 0 });
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const artworksRef = useRef(artworks);
  artworksRef.current = artworks;

  // Keep speech narration state synced
  useEffect(() => audioGuide.subscribe((id) => setSpeakingId(id)), []);

  // Keyboard shortcut 'H' to hide/show bottom control dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const flyToArtwork = (idx: number) => {
    const gallery = galleryRef.current;
    if (!gallery || !gallery.placements[idx]) return;
    const p = gallery.placements[idx];
    const dir = new THREE.Vector3().subVectors(p.lookTarget, p.standPos).normalize();
    const targetYaw = Math.atan2(-dir.x, -dir.z);
    const targetPitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.5, 0.5));
    transitionRef.current = {
      active: true,
      pos: p.standPos.clone(),
      yaw: targetYaw,
      pitch: targetPitch,
    };
    setFocusedIndex(idx);
  };

  const resetView = () => {
    const gallery = galleryRef.current;
    if (!gallery) return;
    const dir = new THREE.Vector3()
      .subVectors(gallery.startLookTarget, gallery.startPos)
      .normalize();
    transitionRef.current = {
      active: true,
      pos: gallery.startPos.clone(),
      yaw: Math.atan2(-dir.x, -dir.z),
      pitch: Math.asin(THREE.MathUtils.clamp(dir.y, -0.4, 0.4)),
    };
    setFocusedIndex(null);
  };

  // Build / rebuild 3D WebGL Museum Scene
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = settingsRef.current.lightingMode === 'evening' ? 1.05 : 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const handleContextRestored = () => {
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const evening = settings.lightingMode === 'evening';
    const bgHex = evening ? 0x161412 : 0xeae4d9;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, evening ? 0.024 : 0.014);

    // Mandatory studio environment map for metallic brass frames & subtle reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      58,
      Math.max(0.5, container.clientWidth / Math.max(1, container.clientHeight)),
      0.1,
      80
    );
    cameraRef.current = camera;

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const gallery = buildMuseumGallery(artworks, settings, maxAnisotropy, isSoftwareGl);
    galleryRef.current = gallery;
    scene.add(gallery.root);

    // Place camera at grand entrance facing down the gallery aisle
    camera.position.copy(gallery.startPos);
    const startDir = new THREE.Vector3()
      .subVectors(gallery.startLookTarget, gallery.startPos)
      .normalize();
    yawPitchRef.current = {
      yaw: Math.atan2(-startDir.x, -startDir.z),
      pitch: Math.asin(THREE.MathUtils.clamp(startDir.y, -0.4, 0.4)),
    };
    _euler.set(yawPitchRef.current.pitch, yawPitchRef.current.yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(_euler);

    // Subtle floor target ring for click-to-walk affordance
    const markerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.24, 32),
      new THREE.MeshBasicMaterial({
        color: evening ? 0xd4a373 : 0x78350f,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      })
    );
    markerRing.rotation.x = -Math.PI / 2;
    markerRing.position.y = 0.015;
    markerRing.visible = false;
    scene.add(markerRing);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Input state
    const keys: Record<string, boolean> = {};
    let dragging = false;
    let pointerDownPos = { x: 0, y: 0 };
    let lastPointer = { x: 0, y: 0 };
    let lastHoverTime = 0;

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const hitMeshes = gallery.placements.map((p) => p.hitMesh);

    const updateNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keys[e.code] = true;
      if (
        ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(
          e.code
        )
      ) {
        transitionRef.current.active = false;
        setFocusedIndex(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      lastPointer = { x: e.clientX, y: e.clientY };
      renderer.domElement.style.cursor = 'grabbing';
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragging) {
        const dx = e.clientX - lastPointer.x;
        const dy = e.clientY - lastPointer.y;
        lastPointer = { x: e.clientX, y: e.clientY };
        if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 4) {
          transitionRef.current.active = false;
        }
        yawPitchRef.current.yaw -= dx * 0.0042;
        yawPitchRef.current.pitch = THREE.MathUtils.clamp(
          yawPitchRef.current.pitch - dy * 0.0036,
          -0.55,
          0.65
        );
        return;
      }

      const now = performance.now();
      if (now - lastHoverTime < 60) return;
      lastHoverTime = now;

      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(ndc, camera);
      const artHits = raycaster.intersectObjects(hitMeshes, false);
      if (artHits.length > 0) {
        markerRing.visible = false;
        renderer.domElement.style.cursor = 'pointer';
        return;
      }

      const floorHits = raycaster.intersectObject(gallery.floorMesh, false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        markerRing.position.set(
          THREE.MathUtils.clamp(pt.x, gallery.bounds.minX, gallery.bounds.maxX),
          0.018,
          THREE.MathUtils.clamp(pt.z, gallery.bounds.minZ, gallery.bounds.maxZ)
        );
        markerRing.visible = true;
        renderer.domElement.style.cursor = 'grab';
      } else {
        markerRing.visible = false;
        renderer.domElement.style.cursor = 'grab';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (moved > 6) return;

      updateNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(ndc, camera);

      const artHits = raycaster.intersectObjects(hitMeshes, false);
      if (artHits.length > 0) {
        const artId = artHits[0].object.userData.artworkId as string;
        const idx = gallery.placements.findIndex((p) => p.artwork.id === artId);
        if (idx >= 0) {
          flyToArtwork(idx);
          return;
        }
      }

      const floorHits = raycaster.intersectObject(gallery.floorMesh, false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        const targetX = THREE.MathUtils.clamp(pt.x, gallery.bounds.minX, gallery.bounds.maxX);
        const targetZ = THREE.MathUtils.clamp(pt.z, gallery.bounds.minZ, gallery.bounds.maxZ);
        transitionRef.current = {
          active: true,
          pos: new THREE.Vector3(targetX, 1.72, targetZ),
          yaw: yawPitchRef.current.yaw,
          pitch: yawPitchRef.current.pitch,
        };
        setFocusedIndex(null);
      }
    };

    const onPointerLeave = () => {
      dragging = false;
      markerRing.visible = false;
      renderer.domElement.style.cursor = 'grab';
    };

    renderer.domElement.style.cursor = 'grab';
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Render loop with software-WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();

    const clampInsideRoom = (pos: THREE.Vector3) => {
      pos.x = THREE.MathUtils.clamp(pos.x, gallery.bounds.minX, gallery.bounds.maxX);
      pos.z = THREE.MathUtils.clamp(pos.z, gallery.bounds.minZ, gallery.bounds.maxZ);
      pos.y = 1.72;

      // Gently nudge player out of center wooden benches
      for (const b of gallery.bounds.benches) {
        if (pos.x > b.minX && pos.x < b.maxX && pos.z > b.minZ && pos.z < b.maxZ) {
          const distLeft = Math.abs(pos.x - b.minX);
          const distRight = Math.abs(b.maxX - pos.x);
          const distTop = Math.abs(pos.z - b.minZ);
          const distBottom = Math.abs(b.maxZ - pos.z);
          const minDist = Math.min(distLeft, distRight, distTop, distBottom);
          if (minDist === distLeft) pos.x = b.minX;
          else if (minDist === distRight) pos.x = b.maxX;
          else if (minDist === distTop) pos.z = b.minZ;
          else pos.z = b.maxZ;
        }
      }
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, (now - lastTime) / 1000);
      lastTime = now;

      // Active smooth transition to artwork or floor point
      const tr = transitionRef.current;
      if (tr.active) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, tr.pos.x, 4.2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, tr.pos.z, 4.2, dt);
        camera.position.y = 1.72;

        // Shortest-angle yaw wrap
        let diffYaw = tr.yaw - yawPitchRef.current.yaw;
        while (diffYaw > Math.PI) diffYaw -= Math.PI * 2;
        while (diffYaw < -Math.PI) diffYaw += Math.PI * 2;
        yawPitchRef.current.yaw += diffYaw * (1 - Math.exp(-5.0 * dt));
        yawPitchRef.current.pitch = THREE.MathUtils.damp(
          yawPitchRef.current.pitch,
          tr.pitch,
          5.0,
          dt
        );

        if (
          camera.position.distanceToSquared(tr.pos) < 0.002 &&
          Math.abs(diffYaw) < 0.01 &&
          Math.abs(tr.pitch - yawPitchRef.current.pitch) < 0.01
        ) {
          tr.active = false;
        }
      } else {
        // Free walking via WASD / Arrow keys
        _euler.set(0, yawPitchRef.current.yaw, 0, 'YXZ');
        _forward.set(0, 0, -1).applyEuler(_euler).normalize();
        _right.crossVectors(_forward, _up).normalize();
        _move.set(0, 0, 0);

        if (keys['KeyW'] || keys['ArrowUp']) _move.add(_forward);
        if (keys['KeyS'] || keys['ArrowDown']) _move.sub(_forward);
        if (keys['KeyD'] || keys['ArrowRight']) _move.add(_right);
        if (keys['KeyA'] || keys['ArrowLeft']) _move.sub(_right);

        if (_move.lengthSq() > 0) {
          const speed = 3.8;
          _move.normalize().multiplyScalar(speed * dt);
          camera.position.add(_move);
          clampInsideRoom(camera.position);
        }
      }

      _euler.set(yawPitchRef.current.pitch, yawPitchRef.current.yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(_euler);

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      markerRing.geometry.dispose();
      (markerRing.material as THREE.Material).dispose();
      envTarget.dispose();
      gallery.dispose();
      renderer.dispose();
    };
  }, [artworks, settings.lightingMode, settings.showSpotlights, settings.museumName, settings.subtitle]);

  const focusedArtwork = focusedIndex !== null ? artworks[focusedIndex] : null;
  const focusedRoom = focusedArtwork
    ? rooms.find((r) => r.id === focusedArtwork.roomId)
    : undefined;
  const isSpeakingFocused = focusedArtwork ? speakingId === focusedArtwork.id : false;

  const handleToggleMusic = () => {
    const nowPlaying = ambientAudio.toggle();
    setMusicOn(nowPlaying);
  };

  return (
    <section
      aria-label="3D Walk-Through Museum Hall"
      className="relative h-[calc(100vh-8.5rem)] min-h-[540px] max-h-[820px] w-full overflow-hidden border-y border-[#1C1917]/12 bg-[#EAE4D9] dark:border-[#F5F1E8]/12 dark:bg-[#161412]"
    >
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="h-full w-full" />

      {/* WebGL Unavailable Fallback */}
      {webglError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#F2EEE6] p-8 text-center dark:bg-[#191714]">
          <p className="font-serif text-3xl text-[#1C1917] dark:text-[#F5F1E8]">
            3D Walk-Through Unavailable
          </p>
          <p className="mt-2 max-w-md text-sm text-[#5C554C] dark:text-[#B3AA9C]">
            Your browser could not start a WebGL context. You can still browse every photograph in the Walk Hall or Catalogue views above.
          </p>
        </div>
      )}

      {/* Quiet Top-Left Room Hint (no side panels occluding the center!) */}
      <div className="pointer-events-none absolute left-5 top-5 z-10 border border-[#1C1917]/12 bg-[#FAF7F2]/92 px-3.5 py-2 text-xs text-[#1C1917] dark:border-[#F5F1E8]/15 dark:bg-[#181613]/92 dark:text-[#F5F1E8]">
        <span className="font-serif text-base">{settings.museumName} · 3D Hall</span>
        <span className="ml-2 text-[#5C554C] dark:text-[#B3AA9C]">
          WASD / Arrows to walk · Drag to look · Click a frame or floor
        </span>
      </div>

      {/* Focused Artwork Info Strip directly above the bottom dock */}
      {focusedArtwork && !dockCollapsed && (
        <div className="absolute bottom-[86px] left-1/2 z-20 w-[min(680px,92vw)] -translate-x-1/2 border border-[#1C1917]/14 bg-[#FAF7F2]/95 px-5 py-3.5 text-[#1C1917] dark:border-[#F5F1E8]/16 dark:bg-[#171512]/95 dark:text-[#F5F1E8]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-[10px] tracking-[0.14em] text-[#78350F] dark:text-[#D4A373]">
                {focusedArtwork.accessionNumber}
                {focusedRoom ? ` · ${focusedRoom.title}` : ''}
              </p>
              <h3 className="truncate font-serif text-xl font-medium">{focusedArtwork.title}</h3>
              <p className="truncate text-xs text-[#5C554C] dark:text-[#B3AA9C]">
                {focusedArtwork.photographer} · {focusedArtwork.year}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {audioGuide.isSupported() && (
                <button
                  type="button"
                  onClick={() => audioGuide.speakArtwork(focusedArtwork, focusedRoom?.title)}
                  className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    isSpeakingFocused
                      ? 'border-[#78350F] bg-[#78350F] text-[#FAF7F2] dark:border-[#D4A373] dark:bg-[#D4A373] dark:text-[#141311]'
                      : 'border-[#1C1917]/20 hover:bg-[#1C1917]/5 dark:border-[#F5F1E8]/20 dark:hover:bg-[#F5F1E8]/10'
                  }`}
                >
                  <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                  {isSpeakingFocused ? 'Stop Audio' : 'Listen'}
                </button>
              )}
              <button
                type="button"
                onClick={() => onSelectArtworkForLightbox(focusedArtwork)}
                className="inline-flex items-center gap-1.5 bg-[#1C1917] px-3 py-1.5 text-xs font-medium text-[#FAF7F2] hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                Inspect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Unified Bottom Dock (Zero backdrop-filter over WebGL!) */}
      <div
        className={`absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center transition-transform duration-300 ${
          dockCollapsed ? 'translate-y-[calc(100%-26px)]' : 'translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="inline-flex items-center gap-1.5 border border-b-0 border-[#1C1917]/15 bg-[#FAF7F2]/95 px-3 py-1 text-[11px] font-medium text-[#5C554C] hover:text-[#1C1917] cursor-pointer dark:border-[#F5F1E8]/15 dark:bg-[#171512]/95 dark:text-[#B3AA9C] dark:hover:text-[#F5F1E8]"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              Show Controls
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              Hide Controls
            </>
          )}
        </button>

        <div className="flex max-w-[94vw] flex-wrap items-center justify-center gap-1.5 border border-[#1C1917]/15 bg-[#FAF7F2]/96 px-3 py-2 text-xs text-[#1C1917] dark:border-[#F5F1E8]/16 dark:bg-[#171512]/96 dark:text-[#F5F1E8]">
          {/* Step through artworks */}
          <button
            type="button"
            disabled={artworks.length === 0}
            onClick={() => {
              const next =
                focusedIndex === null
                  ? 0
                  : (focusedIndex - 1 + artworks.length) % artworks.length;
              flyToArtwork(next);
            }}
            aria-label="Walk to previous artwork"
            className="inline-flex h-8 w-8 items-center justify-center border border-[#1C1917]/12 hover:bg-[#1C1917]/6 disabled:opacity-35 cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={artworks.length === 0}
            onClick={() => {
              const next = focusedIndex === null ? 0 : (focusedIndex + 1) % artworks.length;
              flyToArtwork(next);
            }}
            className="inline-flex h-8 items-center gap-1.5 border border-[#1C1917]/12 px-3 font-medium hover:bg-[#1C1917]/6 disabled:opacity-35 whitespace-nowrap cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <span className="tabular-nums">
              {focusedIndex !== null
                ? `${focusedIndex + 1} / ${artworks.length}`
                : 'Next Frame'}
            </span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={resetView}
            className="inline-flex h-8 items-center gap-1.5 border border-[#1C1917]/12 px-2.5 hover:bg-[#1C1917]/6 whitespace-nowrap cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Entrance
          </button>

          <span className="mx-1 h-4 w-[1px] bg-[#1C1917]/15 dark:bg-[#F5F1E8]/15" aria-hidden="true" />

          {/* Ambient Music */}
          <button
            type="button"
            onClick={handleToggleMusic}
            className={`inline-flex h-8 items-center gap-1.5 border px-3 font-medium whitespace-nowrap cursor-pointer ${
              musicOn
                ? 'border-[#78350F] bg-[#78350F] text-[#FAF7F2] dark:border-[#D4A373] dark:bg-[#D4A373] dark:text-[#141311]'
                : 'border-[#1C1917]/12 hover:bg-[#1C1917]/6 dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10'
            }`}
          >
            {musicOn ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {musicOn ? 'Music On' : 'Music'}
          </button>

          {/* Lighting & Spotlights */}
          <button
            type="button"
            onClick={onToggleSpotlights}
            className="inline-flex h-8 items-center gap-1.5 border border-[#1C1917]/12 px-2.5 hover:bg-[#1C1917]/6 whitespace-nowrap cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <Lamp className="h-3.5 w-3.5" aria-hidden="true" />
            {settings.showSpotlights ? 'Spots On' : 'Spots Off'}
          </button>

          <button
            type="button"
            onClick={onToggleLighting}
            className="inline-flex h-8 items-center gap-1.5 border border-[#1C1917]/12 px-2.5 hover:bg-[#1C1917]/6 whitespace-nowrap cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            {settings.lightingMode === 'daylight' ? (
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {settings.lightingMode === 'daylight' ? 'Evening' : 'Daylight'}
          </button>

          <button
            type="button"
            onClick={onOpenShare}
            className="inline-flex h-8 items-center gap-1.5 border border-[#1C1917]/12 px-2.5 hover:bg-[#1C1917]/6 whitespace-nowrap cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            Share
          </button>
        </div>
      </div>
    </section>
  );
}
