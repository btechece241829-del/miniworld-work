import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Artwork, FrameStyle } from '../types/museum';
import { ColliderBox, EXHIBIT_SLOTS, ExhibitSlot } from './floorplan';
import {
  createChampagneMetalPBR,
  createExhibitPlaqueTexture,
  createWarmOakPBR,
  PBRTextureSet,
} from './textures';
import { PlacedExhibitInfo } from './VisitorCharacter';

function computeExhibitDimensions(artwork: Artwork, slot: ExhibitSlot) {
  const rawScale = typeof artwork.scale === 'number' && Number.isFinite(artwork.scale) ? artwork.scale : 1.0;
  const rawAspect =
    typeof artwork.aspectRatio === 'number' && Number.isFinite(artwork.aspectRatio) && artwork.aspectRatio > 0
      ? artwork.aspectRatio
      : 1.33;
  const scaleMul = THREE.MathUtils.clamp(rawScale, 0.65, 1.85);
  const aspect = THREE.MathUtils.clamp(rawAspect, 0.5, 2.2);
  let artW = slot.maxWidth * 0.94 * scaleMul;
  let artH = artW / aspect;
  if (artH > slot.maxHeight * 0.96 * scaleMul) {
    artH = slot.maxHeight * 0.96 * scaleMul;
    artW = artH * aspect;
  }
  const isFrameless = artwork.frameStyle === 'frameless';
  const matPad =
    artwork.matStyle === 'generous' ? 0.17 : artwork.matStyle === 'slim' ? 0.085 : 0;
  const frameBar = isFrameless ? 0 : artwork.frameStyle === 'brass' ? 0.042 : 0.064;
  const frameDepth = isFrameless ? 0.048 : 0.092;
  const matW = artW + matPad * 2;
  const matH = artH + matPad * 2;
  const totalW = matW + frameBar * 2;
  const totalH = matH + frameBar * 2;
  // Gently lift large frames so bottom edge never sinks into floor/skirting
  const minCenterY = totalH / 2 + 0.28;
  const centerY = Math.max(slot.position[1], minCenterY);
  return { artW, artH, isFrameless, matPad, frameBar, frameDepth, matW, matH, totalW, totalH, centerY };
}

function buildFrameCollider(artwork: Artwork, slot: ExhibitSlot): ColliderBox {
  const { totalW, totalH, frameDepth, centerY } = computeExhibitDimensions(artwork, slot);
  // Protrusion from wall mount point along local +Z (frame + glass + subtle museum buffer)
  const depthOut = frameDepth + 0.18;
  const halfSpan = totalW / 2 + 0.08;
  const sinY = Math.sin(slot.rotationY);
  const cosY = Math.cos(slot.rotationY);
  // Local corners covering [−halfSpan..+halfSpan] along X and [0..depthOut] along Z
  const corners = [
    [-halfSpan, 0],
    [halfSpan, 0],
    [-halfSpan, depthOut],
    [halfSpan, depthOut],
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [lx, lz] of corners) {
    const wx = slot.position[0] + lx * cosY + lz * sinY;
    const wz = slot.position[2] - lx * sinY + lz * cosY;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wz < minZ) minZ = wz;
    if (wz > maxZ) maxZ = wz;
  }
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    maxY: centerY + totalH / 2 + 0.25,
  };
}

const FRAME_NORMAL_SCALE = new THREE.Vector2(0.4, 0.4);

function buildOptimizedPhotoTexture(
  source: HTMLImageElement | ImageBitmap,
  maxDim: number,
  anisotropy: number
): THREE.Texture {
  const natW = source instanceof HTMLImageElement ? source.naturalWidth || source.width || 512 : source.width || 512;
  const natH = source instanceof HTMLImageElement ? source.naturalHeight || source.height || 512 : source.height || 512;
  const safeMax = Math.max(256, Math.min(2048, maxDim));
  let tex: THREE.Texture;

  try {
    // Draw through a canvas capped to hardware texture limits so every image is
    // 100% rasterized and mipmap-ready before WebGL upload (works for JPG/WebP/dataURL).
    const scale = Math.min(1, safeMax / Math.max(natW, natH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(natW * scale));
    canvas.height = Math.max(1, Math.round(natH * scale));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      tex = new THREE.CanvasTexture(canvas);
    } else if (source instanceof HTMLImageElement) {
      tex = new THREE.Texture(source);
    } else {
      tex = new THREE.Texture();
    }
  } catch {
    tex = source instanceof HTMLImageElement ? new THREE.Texture(source) : new THREE.Texture();
  }

  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = true;
  tex.anisotropy = Math.max(1, anisotropy);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// Module-level throttled streaming queue: processes at most 1 heavy rasterization / plaque job per animation frame
// so mounting dozens of exhibits never stalls the main thread in one burst.
type StreamTask = { priority: number; run: () => void };
const streamQueue: StreamTask[] = [];
let streamRafId = 0;

function flushNextStreamTask() {
  streamRafId = 0;
  if (streamQueue.length === 0) return;
  streamQueue.sort((a, b) => a.priority - b.priority);
  const next = streamQueue.shift();
  if (next) {
    try {
      next.run();
    } catch {
      // Never allow a single exhibit job to stall the streaming queue
    }
  }
  if (streamQueue.length > 0) {
    streamRafId = window.requestAnimationFrame(flushNextStreamTask);
  }
}

function enqueueStreamTask(priority: number, run: () => void): () => void {
  const task: StreamTask = { priority, run };
  streamQueue.push(task);
  if (!streamRafId) {
    streamRafId = window.requestAnimationFrame(flushNextStreamTask);
  }
  return () => {
    const idx = streamQueue.indexOf(task);
    if (idx >= 0) streamQueue.splice(idx, 1);
  };
}

function isCrossOriginUrl(url: string): boolean {
  if (!url || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('/')) {
    return false;
  }
  try {
    return new URL(url, window.location.href).origin !== window.location.origin;
  } catch {
    return false;
  }
}

interface ArtworkExhibitsProps {
  artworks: Artwork[];
  nearbyArtworkId: string | null;
  anisotropy?: number;
  detailTexSize?: number;
  maxPhotoSize?: number;
  onSelectArtwork: (artwork: Artwork) => void;
  onExhibitsMapped: (exhibits: PlacedExhibitInfo[]) => void;
  onProgress?: (loaded: number, total: number) => void;
}

function FrameMaterial({
  style,
  oakPbr,
  champagnePbr,
}: {
  style: FrameStyle;
  oakPbr: PBRTextureSet;
  champagnePbr: PBRTextureSet;
}) {
  if (style === 'brass') {
    return (
      <meshStandardMaterial
        map={champagnePbr.map}
        normalMap={champagnePbr.normalMap}
        normalScale={FRAME_NORMAL_SCALE}
        roughnessMap={champagnePbr.roughnessMap}
        metalness={0.94}
        roughness={0.3}
      />
    );
  }
  if (style === 'oak') {
    return (
      <meshStandardMaterial
        map={oakPbr.map}
        normalMap={oakPbr.normalMap}
        normalScale={FRAME_NORMAL_SCALE}
        roughnessMap={oakPbr.roughnessMap}
        roughness={0.62}
        metalness={0.03}
      />
    );
  }
  if (style === 'ebony') {
    return (
      <meshStandardMaterial
        color="#1D1C1A"
        roughness={0.3}
        metalness={0.22}
      />
    );
  }
  return <meshStandardMaterial color="#1F1E1C" roughness={0.55} metalness={0.08} />;
}

function FramedExhibit({
  artwork,
  slot,
  isNearby,
  priority,
  oakPbr,
  champagnePbr,
  anisotropy,
  maxPhotoSize,
  onClick,
  onStreamDone,
}: {
  artwork: Artwork;
  slot: ExhibitSlot;
  isNearby: boolean;
  priority: number;
  oakPbr: PBRTextureSet;
  champagnePbr: PBRTextureSet;
  anisotropy: number;
  maxPhotoSize: number;
  onClick: () => void;
  onStreamDone: (artworkKey: string) => void;
}) {
  const { gl } = useThree();
  const [photoTex, setPhotoTex] = useState<THREE.Texture | null>(null);
  const [plaqueTex, setPlaqueTex] = useState<THREE.CanvasTexture | null>(null);
  const [hovered, setHovered] = useState(false);
  const streamKey = `${artwork.id}-${slot.id}`;

  // Stream image decode off the main thread, then rasterize & upload at most 1 photo per frame
  useEffect(() => {
    let active = true;
    let createdTex: THREE.Texture | null = null;
    let cancelQueued: (() => void) | null = null;
    let reported = false;
    const hwLimit = gl.capabilities.maxTextureSize || 2048;
    const effectiveMax = Math.min(maxPhotoSize, hwLimit);

    const markDone = () => {
      if (!reported && active) {
        reported = true;
        onStreamDone(streamKey);
      }
    };

    if (!artwork.imageUrl) {
      setPhotoTex(null);
      markDone();
      return;
    }

    const img = new Image();
    let handled = false;
    let retried = false;

    const finalize = () => {
      if (handled || !active) return;
      handled = true;
      if ((img.naturalWidth || img.width) <= 0) {
        setPhotoTex(null);
        markDone();
        return;
      }

      const scheduleUpload = (source: HTMLImageElement | ImageBitmap, bitmap?: ImageBitmap) => {
        if (!active) {
          bitmap?.close();
          return;
        }
        cancelQueued = enqueueStreamTask(priority, () => {
          if (!active) {
            bitmap?.close();
            return;
          }
          createdTex = buildOptimizedPhotoTexture(source, effectiveMax, anisotropy);
          bitmap?.close();
          // Upload incrementally on the same streaming frame so first view inside the gallery won't hitch
          try {
            gl.initTexture(createdTex);
          } catch {
            // Safe fallback: Three.js uploads on first draw
          }
          setPhotoTex(createdTex);
          markDone();
        });
      };

      // Prefer off-thread ImageBitmap decoding when supported; gracefully fall back to img.decode() / direct image
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(img)
          .then((bitmap) => scheduleUpload(bitmap, bitmap))
          .catch(() => {
            if (typeof img.decode === 'function') {
              img.decode().catch(() => {}).finally(() => scheduleUpload(img));
            } else {
              scheduleUpload(img);
            }
          });
      } else if (typeof img.decode === 'function') {
        img.decode().catch(() => {}).finally(() => scheduleUpload(img));
      } else {
        scheduleUpload(img);
      }
    };

    const handleError = () => {
      if (!active || handled) return;
      // Retry once without crossOrigin if an image server refuses CORS headers
      if (!retried && img.crossOrigin) {
        retried = true;
        img.crossOrigin = null;
        img.src = artwork.imageUrl;
        return;
      }
      console.warn('[Galerie] Unable to load exhibit photo:', artwork.title);
      setPhotoTex(null);
      markDone();
    };

    img.decoding = 'async';
    if (isCrossOriginUrl(artwork.imageUrl)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = finalize;
    img.onerror = handleError;
    img.src = artwork.imageUrl;
    if (img.complete && img.naturalWidth > 0) {
      finalize();
    }

    return () => {
      active = false;
      img.onload = null;
      img.onerror = null;
      if (cancelQueued) cancelQueued();
      if (createdTex) {
        createdTex.dispose();
        createdTex = null;
      }
    };
  }, [artwork.imageUrl, artwork.title, maxPhotoSize, anisotropy, gl, priority, streamKey, onStreamDone]);

  // Defer exhibit plaque canvas rasterization into the streaming queue behind the photographs
  useEffect(() => {
    let active = true;
    let created: THREE.CanvasTexture | null = null;
    const cancel = enqueueStreamTask(priority + 1000, () => {
      if (!active) return;
      created = createExhibitPlaqueTexture(artwork);
      setPlaqueTex(created);
    });
    return () => {
      active = false;
      cancel();
      if (created) {
        created.dispose();
        created = null;
      }
    };
  }, [artwork.accessionNumber, artwork.title, artwork.photographer, artwork.year, priority]);

  // Preserve original image aspect ratio inside slot bounds with adjustable scale
  const { artW, artH, isFrameless, matPad, frameBar, frameDepth, matW, matH, totalW, totalH, centerY } =
    computeExhibitDimensions(artwork, slot);
  const lampSpan = Math.min(2.4, totalW * 0.56);

  const highlighted = isNearby || hovered;

  return (
    <group
      position={[slot.position[0], centerY, slot.position[2]]}
      rotation={[0, slot.rotationY, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'grab';
      }}
    >
      {/* Subtle architectural brushed-brass perimeter hairline accent when hovered or nearby */}
      {highlighted && (
        <group position={[0, 0, 0.008]}>
          <mesh position={[0, totalH / 2 + 0.04, 0]}>
            <boxGeometry args={[totalW + 0.1, 0.014, 0.008]} />
            <meshStandardMaterial color="#D4A362" metalness={0.9} roughness={0.28} />
          </mesh>
          <mesh position={[0, -(totalH / 2 + 0.04), 0]}>
            <boxGeometry args={[totalW + 0.1, 0.014, 0.008]} />
            <meshStandardMaterial color="#D4A362" metalness={0.9} roughness={0.28} />
          </mesh>
          <mesh position={[-(totalW / 2 + 0.04), 0, 0]}>
            <boxGeometry args={[0.014, totalH + 0.1, 0.008]} />
            <meshStandardMaterial color="#D4A362" metalness={0.9} roughness={0.28} />
          </mesh>
          <mesh position={[totalW / 2 + 0.04, 0, 0]}>
            <boxGeometry args={[0.014, totalH + 0.1, 0.008]} />
            <meshStandardMaterial color="#D4A362" metalness={0.9} roughness={0.28} />
          </mesh>
        </group>
      )}

      {/* Recessed gallery cleat backing board creating crisp architectural float depth */}
      <mesh position={[0, 0, 0.014]}>
        <boxGeometry args={[totalW - 0.06, totalH - 0.06, 0.028]} />
        <meshStandardMaterial color="#12100E" roughness={0.92} />
      </mesh>

      {/* Solid museum backing panel */}
      <mesh position={[0, 0, 0.034]} castShadow receiveShadow>
        <boxGeometry args={[totalW - 0.01, totalH - 0.01, 0.024]} />
        <meshStandardMaterial color="#181614" roughness={0.86} />
      </mesh>

      {/* Crisp museum cotton rag passe-partout mat board */}
      {matPad > 0 && (
        <group>
          <mesh position={[0, 0, 0.054]} receiveShadow>
            <boxGeometry args={[matW, matH, 0.018]} />
            <meshStandardMaterial color="#ECE7DC" roughness={0.95} metalness={0.01} />
          </mesh>
          {/* Inner 45° beveled window border */}
          <mesh position={[0, artH / 2 + 0.004, 0.0645]}>
            <boxGeometry args={[artW + 0.016, 0.008, 0.005]} />
            <meshStandardMaterial color="#DFD9CE" roughness={0.9} />
          </mesh>
          <mesh position={[0, -(artH / 2 + 0.004), 0.0645]}>
            <boxGeometry args={[artW + 0.016, 0.008, 0.005]} />
            <meshStandardMaterial color="#DFD9CE" roughness={0.9} />
          </mesh>
          <mesh position={[-(artW / 2 + 0.004), 0, 0.0645]}>
            <boxGeometry args={[0.008, artH + 0.004, 0.005]} />
            <meshStandardMaterial color="#DFD9CE" roughness={0.9} />
          </mesh>
          <mesh position={[artW / 2 + 0.004, 0, 0.0645]}>
            <boxGeometry args={[0.008, artH + 0.004, 0.005]} />
            <meshStandardMaterial color="#DFD9CE" roughness={0.9} />
          </mesh>
        </group>
      )}

      {/* High-Resolution Archival Print Surface (keyed so USE_MAP compiles reliably on load) */}
      <mesh position={[0, 0, matPad > 0 ? 0.07 : 0.054]} renderOrder={1}>
        <planeGeometry args={[artW, artH]} />
        {photoTex ? (
          <meshStandardMaterial
            key={photoTex.uuid}
            map={photoTex}
            emissive="#FFF5E6"
            emissiveMap={photoTex}
            emissiveIntensity={highlighted ? 0.48 : 0.36}
            color="#FFFFFF"
            roughness={0.68}
            metalness={0.01}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
          />
        ) : (
          <meshStandardMaterial
            key="placeholder"
            color="#35302B"
            roughness={0.86}
            metalness={0.01}
          />
        )}
      </mesh>

      {/* Anti-Reflective Conservation Museum Glass Glazing */}
      {!isFrameless && (
        <mesh position={[0, 0, matPad > 0 ? 0.09 : 0.072]} renderOrder={2}>
          <planeGeometry args={[matW - 0.004, matH - 0.004]} />
          <meshStandardMaterial
            color="#FFFFFF"
            transparent
            opacity={0.032}
            roughness={0.06}
            metalness={0.12}
            envMapIntensity={1.0}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Stepped Archival Frame Moldings */}
      {!isFrameless && (
        <group>
          <mesh position={[0, matH / 2 + frameBar / 2, frameDepth / 2 + 0.01]} receiveShadow>
            <boxGeometry args={[totalW, frameBar, frameDepth]} />
            <FrameMaterial style={artwork.frameStyle} oakPbr={oakPbr} champagnePbr={champagnePbr} />
          </mesh>
          <mesh position={[0, -(matH / 2 + frameBar / 2), frameDepth / 2 + 0.01]} receiveShadow>
            <boxGeometry args={[totalW, frameBar, frameDepth]} />
            <FrameMaterial style={artwork.frameStyle} oakPbr={oakPbr} champagnePbr={champagnePbr} />
          </mesh>
          <mesh position={[-(matW / 2 + frameBar / 2), 0, frameDepth / 2 + 0.01]} receiveShadow>
            <boxGeometry args={[frameBar, matH, frameDepth]} />
            <FrameMaterial style={artwork.frameStyle} oakPbr={oakPbr} champagnePbr={champagnePbr} />
          </mesh>
          <mesh position={[matW / 2 + frameBar / 2, 0, frameDepth / 2 + 0.01]} receiveShadow>
            <boxGeometry args={[frameBar, matH, frameDepth]} />
            <FrameMaterial style={artwork.frameStyle} oakPbr={oakPbr} champagnePbr={champagnePbr} />
          </mesh>
          {/* Subtle inner matte-black shadow lip */}
          <mesh position={[0, matH / 2 + 0.006, frameDepth - 0.004]}>
            <boxGeometry args={[matW + 0.016, 0.012, 0.016]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.48} metalness={0.4} />
          </mesh>
          <mesh position={[0, -(matH / 2 + 0.006), frameDepth - 0.004]}>
            <boxGeometry args={[matW + 0.016, 0.012, 0.016]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.48} metalness={0.4} />
          </mesh>
          <mesh position={[-(matW / 2 + 0.006), 0, frameDepth - 0.004]}>
            <boxGeometry args={[0.012, matH + 0.016, 0.016]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.48} metalness={0.4} />
          </mesh>
          <mesh position={[matW / 2 + 0.006, 0, frameDepth - 0.004]}>
            <boxGeometry args={[0.012, matH + 0.016, 0.016]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.48} metalness={0.4} />
          </mesh>
        </group>
      )}

      {/* Ivory & Champagne Wall Plaque on 4 slim champagne standoff pins */}
      <group position={[totalW / 2 + 0.36, -0.36, 0]}>
        {[
          [-0.18, 0.1],
          [0.18, 0.1],
          [-0.18, -0.1],
          [0.18, -0.1],
        ].map(([px, py], i) => (
          <mesh key={i} position={[px, py, 0.014]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.008, 0.008, 0.028, 10]} />
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.94}
              roughness={0.3}
            />
          </mesh>
        ))}
        <mesh position={[0, 0, 0.024]} receiveShadow>
          <boxGeometry args={[0.42, 0.26, 0.016]} />
          {plaqueTex ? (
            <meshStandardMaterial key={plaqueTex.uuid} map={plaqueTex} roughness={0.56} metalness={0.08} />
          ) : (
            <meshStandardMaterial key="plaque-placeholder" color="#EAE4D7" roughness={0.56} metalness={0.08} />
          )}
        </mesh>
      </group>

      {/* Minimalist Slim Champagne Picture Lamp */}
      <group position={[0, totalH / 2 + 0.21, 0]}>
        <mesh position={[0, 0, 0.014]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.048, 0.052, 0.026, 18]} />
          <meshStandardMaterial color="#1C1B19" roughness={0.42} metalness={0.78} />
        </mesh>
        <mesh position={[0, 0.015, 0.125]} rotation={[0.14, 0, 0]}>
          <boxGeometry args={[0.022, 0.018, 0.23]} />
          <meshStandardMaterial color="#1C1B19" roughness={0.42} metalness={0.78} />
        </mesh>
        <mesh position={[0, -0.004, 0.24]} rotation={[0.42, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.024, 0.024, lampSpan, 18]} />
          <meshStandardMaterial
            map={champagnePbr.map}
            normalMap={champagnePbr.normalMap}
            roughnessMap={champagnePbr.roughnessMap}
            metalness={0.94}
            roughness={0.28}
          />
        </mesh>
        <mesh position={[0, -0.023, 0.235]}>
          <boxGeometry args={[lampSpan * 0.88, 0.01, 0.015]} />
          <meshStandardMaterial
            color="#FFF7E8"
            emissive="#FFE1B0"
            emissiveIntensity={highlighted ? 2.6 : 1.7}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}

export const ArtworkExhibits = memo(function ArtworkExhibits({
  artworks,
  nearbyArtworkId,
  anisotropy = 8,
  detailTexSize = 256,
  maxPhotoSize = 1536,
  onSelectArtwork,
  onExhibitsMapped,
  onProgress,
}: ArtworkExhibitsProps) {
  // Lock frame PBR sizes & photo decode resolution for the session so tier switching never re-fetches or rebuilds artwork textures
  const sessionSizesRef = useRef({ anisotropy, detailTexSize, maxPhotoSize });
  const lockedAnisotropy = sessionSizesRef.current.anisotropy;
  const lockedDetailSize = sessionSizesRef.current.detailTexSize;
  const lockedMaxPhoto = sessionSizesRef.current.maxPhotoSize;

  const sharedPbr = useMemo(() => {
    const oak = createWarmOakPBR(1, 2, lockedDetailSize, lockedAnisotropy);
    const champagne = createChampagneMetalPBR(1, 1, lockedDetailSize, lockedAnisotropy);
    return { oak, champagne };
  }, [lockedDetailSize, lockedAnisotropy]);

  useEffect(() => {
    return () => {
      sharedPbr.oak.dispose();
      sharedPbr.champagne.dispose();
    };
  }, [sharedPbr]);

  const assignments = useMemo(() => {
    const usedSlotIds = new Set<string>();
    const pairs: { artwork: Artwork; slot: ExhibitSlot }[] = [];

    for (const art of artworks) {
      const roomSlot = EXHIBIT_SLOTS.find(
        (s) => s.roomId === art.roomId && !usedSlotIds.has(s.id)
      );
      if (roomSlot) {
        usedSlotIds.add(roomSlot.id);
        pairs.push({ artwork: art, slot: roomSlot });
      }
    }

    for (const art of artworks) {
      if (pairs.some((p) => p.artwork.id === art.id)) continue;
      const spare = EXHIBIT_SLOTS.find((s) => !usedSlotIds.has(s.id));
      if (!spare) break;
      usedSlotIds.add(spare.id);
      pairs.push({ artwork: art, slot: spare });
    }

    return pairs;
  }, [artworks]);

  const streamedKeysRef = useRef<Set<string>>(new Set());
  const totalCount = assignments.length;

  useEffect(() => {
    streamedKeysRef.current.clear();
    if (onProgress) {
      onProgress(totalCount === 0 ? 1 : 0, Math.max(1, totalCount));
    }
  }, [totalCount, onProgress]);

  const handleStreamDone = useCallback(
    (artworkKey: string) => {
      if (streamedKeysRef.current.has(artworkKey)) return;
      streamedKeysRef.current.add(artworkKey);
      if (onProgress) {
        const done = Math.min(totalCount, streamedKeysRef.current.size);
        onProgress(done, Math.max(1, totalCount));
      }
    },
    [totalCount, onProgress]
  );

  useEffect(() => {
    onExhibitsMapped(
      assignments.map(({ artwork, slot }) => ({
        artworkId: artwork.id,
        title: artwork.title,
        worldPos: new THREE.Vector3(...slot.position),
        frameCollider: buildFrameCollider(artwork, slot),
      }))
    );
  }, [assignments, onExhibitsMapped]);

  return (
    <group>
      {assignments.map(({ artwork, slot }) => {
        // Prioritize photographs nearest the grand entrance & atrium first
        const priority = Math.hypot(slot.position[0], slot.position[2] - 10);
        return (
          <FramedExhibit
            key={`${artwork.id}-${slot.id}`}
            artwork={artwork}
            slot={slot}
            isNearby={nearbyArtworkId === artwork.id}
            priority={priority}
            oakPbr={sharedPbr.oak}
            champagnePbr={sharedPbr.champagne}
            anisotropy={lockedAnisotropy}
            maxPhotoSize={lockedMaxPhoto}
            onClick={() => onSelectArtwork(artwork)}
            onStreamDone={handleStreamDone}
          />
        );
      })}
    </group>
  );
});
