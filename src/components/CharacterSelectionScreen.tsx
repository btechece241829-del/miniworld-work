import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { ArrowRight, Hand, Images, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import {
  DEFAULT_FEMALE_APPEARANCE,
  DEFAULT_MALE_APPEARANCE,
  FEMALE_HAIR_STYLES,
  FEMALE_OUTFITS,
  HAIR_COLORS,
  MALE_HAIR_STYLES,
  MALE_OUTFITS,
  sanitizeDisplayName,
  SKIN_TONES,
  VISITOR_PRESETS,
  VisitorAppearance,
  VisitorGender,
} from '../types/visitor';
import { VisitorAvatarMesh } from '../museum3d/VisitorAvatarMesh';

interface CharacterSelectionScreenProps {
  museumName: string;
  artworkCount: number;
  initialName: string;
  initialAppearance: VisitorAppearance;
  isReturningEdit?: boolean;
  onConfirm: (displayName: string, appearance: VisitorAppearance) => void;
  onCancel?: () => void;
  onOpenAdmin: () => void;
}

function PreviewContextCleanup({ unmountingRef }: { unmountingRef: React.MutableRefObject<boolean> }) {
  const { gl } = useThree();
  useEffect(() => {
    unmountingRef.current = false;
    return () => {
      unmountingRef.current = true;
      try {
        gl.renderLists.dispose();
        gl.dispose();
        const ext = gl.getContext()?.getExtension('WEBGL_lose_context');
        ext?.loseContext();
      } catch {
        // Ignore teardown errors if browser already reclaimed context
      }
    };
  }, [gl, unmountingRef]);
  return null;
}

function CharacterPreviewActor({
  appearance,
  rotationYawRef,
  waveNonce,
}: {
  appearance: VisitorAppearance;
  rotationYawRef: React.MutableRefObject<number>;
  waveNonce: number;
}) {
  const turntableRef = useRef<THREE.Group>(null);
  const spineRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);
  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);
  const scarfTailRef = useRef<THREE.Group>(null);

  const smoothYawRef = useRef(rotationYawRef.current);
  const waveTimerRef = useRef(0);
  const lastWaveRef = useRef(waveNonce);
  const nextBlinkRef = useRef(2.0);
  const blinkTimerRef = useRef(0);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const t = state.clock.elapsedTime;

    if (waveNonce !== lastWaveRef.current) {
      lastWaveRef.current = waveNonce;
      if (waveNonce > 0) waveTimerRef.current = 2.4;
    }
    if (waveTimerRef.current > 0) {
      waveTimerRef.current = Math.max(0, waveTimerRef.current - dt);
    }

    smoothYawRef.current = THREE.MathUtils.damp(smoothYawRef.current, rotationYawRef.current, 7, dt);
    if (turntableRef.current) {
      turntableRef.current.rotation.y = smoothYawRef.current;
    }

    const breathe = Math.sin(t * 1.9);
    const waving = waveTimerRef.current > 0;

    if (spineRef.current) {
      spineRef.current.rotation.set(breathe * 0.012, Math.sin(t * 0.45) * 0.025, Math.sin(t * 0.65) * 0.008);
      spineRef.current.position.y = 0.06 + breathe * 0.005;
    }
    if (headRef.current) {
      headRef.current.rotation.set(
        waving ? -0.04 + Math.sin(t * 4) * 0.025 : Math.sin(t * 0.7) * 0.025,
        Math.sin(t * 0.5) * 0.14,
        Math.sin(t * 0.9) * 0.02
      );
    }

    // Organic blinking
    let blinkClose = 0;
    if (blinkTimerRef.current > 0) {
      blinkTimerRef.current = Math.max(0, blinkTimerRef.current - dt);
      blinkClose = Math.sin((1 - blinkTimerRef.current / 0.16) * Math.PI);
    } else if (t >= nextBlinkRef.current) {
      blinkTimerRef.current = 0.16;
      nextBlinkRef.current = t + 2.8 + Math.random() * 2.4;
    }
    if (leftLidRef.current) leftLidRef.current.scale.y = 0.14 + blinkClose * 0.96;
    if (rightLidRef.current) rightLidRef.current.scale.y = 0.14 + blinkClose * 0.96;

    // Relaxed natural studio poise or friendly greeting wave
    const rArmX = waving ? 2.08 : 0.06 + breathe * 0.02;
    const rArmZ = waving ? 0.44 + Math.sin(t * 8.4) * 0.22 : 0.1;
    const rElbX = waving ? 0.72 + Math.sin(t * 8.4) * 0.16 : 0.22;

    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = THREE.MathUtils.damp(leftArmRef.current.rotation.x, 0.05 - breathe * 0.02, 8, dt);
      leftArmRef.current.rotation.z = THREE.MathUtils.damp(leftArmRef.current.rotation.z, -0.1, 8, dt);
    }
    if (leftForearmRef.current) {
      leftForearmRef.current.rotation.x = THREE.MathUtils.damp(leftForearmRef.current.rotation.x, 0.22, 8, dt);
    }
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = THREE.MathUtils.damp(rightArmRef.current.rotation.x, rArmX, 9, dt);
      rightArmRef.current.rotation.z = THREE.MathUtils.damp(rightArmRef.current.rotation.z, rArmZ, 9, dt);
    }
    if (rightForearmRef.current) {
      rightForearmRef.current.rotation.x = THREE.MathUtils.damp(rightForearmRef.current.rotation.x, rElbX, 9, dt);
    }
    if (scarfTailRef.current) {
      scarfTailRef.current.rotation.x = Math.sin(t * 1.4) * 0.035;
    }
  });

  return (
    <group ref={turntableRef} position={[0, -0.82, 0]}>
      {/* Avatar faces -Z natively -> rotate Math.PI to face preview camera (+Z) */}
      <group rotation={[0, Math.PI, 0]}>
        <VisitorAvatarMesh
          appearance={appearance}
          rig={{
            spineRef,
            headRef,
            leftArmRef,
            leftForearmRef,
            rightArmRef,
            rightForearmRef,
            leftLidRef,
            rightLidRef,
            scarfTailRef,
          }}
        />
      </group>

      {/* Warm travertine gallery turntable plinth */}
      <mesh position={[0, -0.055, 0]} receiveShadow>
        <cylinderGeometry args={[0.88, 0.94, 0.11, 48]} />
        <meshStandardMaterial color="#2D2823" roughness={0.55} metalness={0.12} />
      </mesh>
      <mesh position={[0, -0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <ringGeometry args={[0.84, 0.875, 48]} />
        <meshStandardMaterial color="#C89E5E" roughness={0.28} metalness={0.86} />
      </mesh>
    </group>
  );
}

export function CharacterSelectionScreen({
  museumName,
  artworkCount,
  initialName,
  initialAppearance,
  isReturningEdit = false,
  onConfirm,
  onCancel,
  onOpenAdmin,
}: CharacterSelectionScreenProps) {
  const [displayName, setDisplayName] = useState(initialName);
  const [appearance, setAppearance] = useState<VisitorAppearance>(initialAppearance);
  const [nameError, setNameError] = useState<string | null>(null);
  const [waveNonce, setWaveNonce] = useState(0);
  const [webglReady, setWebglReady] = useState(true);
  const unmountingRef = useRef(false);

  const rotationYawRef = useRef(0.24);
  const dragStateRef = useRef({ active: false, lastX: 0 });

  const presets = useMemo(
    () => VISITOR_PRESETS.filter((p) => p.gender === appearance.gender),
    [appearance.gender]
  );
  const hairPool = appearance.gender === 'female' ? FEMALE_HAIR_STYLES : MALE_HAIR_STYLES;
  const outfitPool = appearance.gender === 'female' ? FEMALE_OUTFITS : MALE_OUTFITS;

  // Reset rotation gently when switching gender
  const handleSelectGender = (gender: VisitorGender) => {
    if (gender === appearance.gender) return;
    setAppearance(gender === 'female' ? { ...DEFAULT_FEMALE_APPEARANCE } : { ...DEFAULT_MALE_APPEARANCE });
    rotationYawRef.current = 0.24;
  };

  const handleSelectPreset = (presetId: string) => {
    const p = VISITOR_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    const defaultHair = (p.gender === 'female' ? FEMALE_HAIR_STYLES : MALE_HAIR_STYLES).find(
      (h) => h.id === p.defaultHairId
    );
    setAppearance({
      gender: p.gender,
      presetId: p.id,
      hairId: p.defaultHairId,
      hairColor: defaultHair?.color ?? appearance.hairColor,
      skinId: p.defaultSkinId,
      outfitId: p.defaultOutfitId,
    });
  };

  const handleConfirm = () => {
    const clean = sanitizeDisplayName(displayName);
    if (!clean) {
      setNameError('Please enter your display name before entering.');
      return;
    }
    setNameError(null);
    onConfirm(clean, appearance);
  };

  // Drag-to-rotate pointer handlers on preview stage
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!dragStateRef.current.active) return;
      const dx = e.clientX - dragStateRef.current.lastX;
      dragStateRef.current.lastX = e.clientX;
      rotationYawRef.current += dx * 0.012;
    };
    const onUp = () => {
      dragStateRef.current.active = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const previewName = sanitizeDisplayName(displayName) || 'Your Name';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Enter ${museumName}`}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#141311] text-[#F5F1E8] lg:flex-row"
    >
      {/* Left: Full-Body Interactive 3D Character Preview Stage */}
      <div
        className="relative flex h-[38dvh] min-h-[220px] max-h-[420px] shrink-0 flex-col justify-between overflow-hidden bg-[radial-gradient(circle_at_50%_38%,#2A2520_0%,#181613_56%,#11100E_100%)] select-none lg:h-full lg:max-h-none lg:min-h-0 lg:flex-1"
        onPointerDown={(e) => {
          dragStateRef.current.active = true;
          dragStateRef.current.lastX = e.clientX;
        }}
      >
        {/* Top subtle gallery header */}
        <div className="pointer-events-none relative z-10 flex items-center justify-between px-6 pt-5 sm:px-8 sm:pt-6">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#D4A373]">
              {museumName} · {artworkCount} {artworkCount === 1 ? 'Work' : 'Works'}
            </p>
            <h1 className="mt-1 font-serif text-3xl font-normal tracking-tight text-[#F5F1E8] sm:text-4xl">
              Visitor Studio
            </h1>
          </div>
        </div>

        {/* Dedicated 3D Preview Canvas */}
        <div className="absolute inset-0 cursor-grab active:cursor-grabbing">
          {webglReady ? (
            <Canvas
              shadows="percentage"
              dpr={[1, 1.5]}
              camera={{ position: [0, 0.28, 3.05], fov: 36, near: 0.1, far: 30 }}
              gl={{ antialias: true, powerPreference: 'default', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }}
              onCreated={({ gl }) => {
                gl.domElement.addEventListener('webglcontextlost', (ev) => {
                  ev.preventDefault();
                  if (!unmountingRef.current) setWebglReady(false);
                });
              }}
            >
              <PreviewContextCleanup unmountingRef={unmountingRef} />
              <ambientLight intensity={0.42} color="#F2E9DE" />
              <directionalLight
                position={[3.2, 4.4, 3.8]}
                intensity={2.4}
                color="#FFF3DF"
                castShadow
                shadow-mapSize={[512, 512]}
                shadow-bias={-0.0005}
              />
              <directionalLight position={[-3.4, 2.2, 2.4]} intensity={0.85} color="#CBD8EC" />
              <directionalLight position={[0.4, 3.2, -3.5]} intensity={1.35} color="#F5D7B2" />

              <Environment resolution={128} frames={1}>
                <Lightformer intensity={1.5} position={[0, 5, 2]} scale={[8, 8, 1]} color="#FFF4E4" />
                <Lightformer intensity={0.8} position={[-5, 2, 0]} scale={[6, 4, 1]} color="#D2DEF0" />
                <Lightformer intensity={0.9} position={[5, 2, -2]} scale={[6, 4, 1]} color="#F2D4B0" />
              </Environment>

              <Suspense fallback={null}>
                <CharacterPreviewActor
                  appearance={appearance}
                  rotationYawRef={rotationYawRef}
                  waveNonce={waveNonce}
                />
              </Suspense>
            </Canvas>
          ) : (
            <div className="flex h-full items-center justify-center p-8 text-center text-sm text-[#B3AA9C]">
              3D preview paused. You can still select your look and enter the museum.
            </div>
          )}
        </div>

        {/* Bottom nameplate + interactive preview controls */}
        <div
          className="relative z-10 flex flex-wrap items-end justify-between gap-4 px-6 pb-5 sm:px-8 sm:pb-7"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#B3AA9C]">
              Drag to Rotate · Guest Profile
            </p>
            <p className="mt-0.5 font-serif text-2xl font-normal text-[#F5F1E8] sm:text-3xl">
              {previewName}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWaveNonce((n) => n + 1)}
              className="inline-flex h-10 items-center gap-1.5 border border-[#F5F1E8]/22 bg-[#141311]/72 px-3.5 text-xs font-medium text-[#F5F1E8] transition-colors hover:border-[#D4A373] hover:text-[#E8BC8A] cursor-pointer whitespace-nowrap"
            >
              <Hand className="h-3.5 w-3.5" aria-hidden="true" />
              Wave
            </button>
            <button
              type="button"
              onClick={() => {
                rotationYawRef.current = 0.24;
              }}
              aria-label="Reset character rotation"
              className="inline-flex h-10 items-center gap-1.5 border border-[#F5F1E8]/22 bg-[#141311]/72 px-3.5 text-xs font-medium text-[#F5F1E8] transition-colors hover:border-[#D4A373] hover:text-[#E8BC8A] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset View
            </button>
          </div>
        </div>
      </div>

      {/* Right: Editorial Customization Panel */}
      <div className="flex min-h-0 w-full flex-1 flex-col border-t border-[#F5F1E8]/12 bg-[#181613] lg:h-full lg:w-[460px] lg:flex-none lg:shrink-0 lg:border-l lg:border-t-0">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 sm:px-8 sm:py-6">
          {/* Display Name */}
          <div>
            <label
              htmlFor="visitor-display-name"
              className="block font-mono text-[10px] uppercase tracking-[0.18em] text-[#D4A373]"
            >
              Display Name
            </label>
            <input
              id="visitor-display-name"
              type="text"
              maxLength={24}
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (nameError) setNameError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirm();
              }}
              placeholder="Enter your name"
              className="mt-2 h-11 w-full border border-[#F5F1E8]/20 bg-[#12100E] px-3.5 text-sm text-[#F5F1E8] placeholder:text-[#7E766B] focus:border-[#D4A373] focus:outline-none"
            />
            {nameError && (
              <p className="mt-1.5 text-xs text-[#E5987B]">{nameError}</p>
            )}
            <p className="mt-1.5 text-xs text-[#9E9486]">
              Guest session · No account or registration required
            </p>
          </div>

          {/* Gender Segmented Selector */}
          <div className="mt-6 border-t border-[#F5F1E8]/10 pt-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#D4A373]">
              Category
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-1 bg-[#12100E] p-1">
              {(['male', 'female'] as VisitorGender[]).map((g) => {
                const active = appearance.gender === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => handleSelectGender(g)}
                    className={`h-10 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#F5F1E8] text-[#141311]'
                        : 'text-[#B3AA9C] hover:text-[#F5F1E8]'
                    }`}
                  >
                    {g === 'male' ? 'Male' : 'Female'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Character Appearance Presets */}
          <div className="mt-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#D4A373]">
              Character Model
            </p>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {presets.map((p) => {
                const active = appearance.presetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className={`border px-2.5 py-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#D4A373] bg-[#D4A373]/14 text-[#F5F1E8]'
                        : 'border-[#F5F1E8]/14 bg-[#141311] text-[#C8C0B4] hover:border-[#F5F1E8]/34'
                    }`}
                  >
                    <p className="font-serif text-base leading-tight">{p.name}</p>
                    <p className="mt-0.5 text-[10px] leading-snug text-[#9E9486] line-clamp-1">
                      {p.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Skin Tone */}
          <div className="mt-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#D4A373]">
              Skin Tone
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
              {SKIN_TONES.map((s) => {
                const active = appearance.skinId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    title={s.label}
                    aria-label={`Skin tone: ${s.label}`}
                    onClick={() => setAppearance((prev) => ({ ...prev, skinId: s.id }))}
                    className={`h-8 w-8 rounded-full border-2 transition-transform cursor-pointer ${
                      active ? 'scale-110 border-[#D4A373]' : 'border-[#F5F1E8]/18 hover:scale-105'
                    }`}
                    style={{ backgroundColor: s.skin }}
                  />
                );
              })}
            </div>
          </div>

          {/* Hairstyle */}
          <div className="mt-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#D4A373]">
              Hairstyle
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {hairPool.map((h) => {
                const active = appearance.hairId === h.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setAppearance((prev) => ({ ...prev, hairId: h.id, hairColor: h.color }))}
                    className={`h-9 border px-3 text-left text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                      active
                        ? 'border-[#D4A373] bg-[#D4A373]/14 text-[#F5F1E8]'
                        : 'border-[#F5F1E8]/14 bg-[#141311] text-[#C8C0B4] hover:border-[#F5F1E8]/34'
                    }`}
                  >
                    {h.label}
                  </button>
                );
              })}
            </div>

            {/* Hair Color Swatches */}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {HAIR_COLORS.map((c) => {
                const active = appearance.hairColor.toLowerCase() === c.color.toLowerCase();
                return (
                  <button
                    key={c.id}
                    type="button"
                    title={c.label}
                    aria-label={`Hair color: ${c.label}`}
                    onClick={() => setAppearance((prev) => ({ ...prev, hairColor: c.color }))}
                    className={`h-6 w-6 rounded-full border-2 transition-transform cursor-pointer ${
                      active ? 'scale-110 border-[#D4A373]' : 'border-[#F5F1E8]/16 hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.color }}
                  />
                );
              })}
            </div>
          </div>

          {/* Outfit */}
          <div className="mt-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#D4A373]">
              Outfit
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              {outfitPool.map((o) => {
                const active = appearance.outfitId === o.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setAppearance((prev) => ({ ...prev, outfitId: o.id }))}
                    className={`flex h-10 items-center gap-2.5 border px-3 text-left text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                      active
                        ? 'border-[#D4A373] bg-[#D4A373]/14 text-[#F5F1E8]'
                        : 'border-[#F5F1E8]/14 bg-[#141311] text-[#C8C0B4] hover:border-[#F5F1E8]/34'
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 shrink-0 border border-[#F5F1E8]/25"
                      style={{ backgroundColor: o.coat }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{o.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sticky Bottom CTA */}
        <div className="shrink-0 border-t border-[#F5F1E8]/12 bg-[#161412] px-6 py-3.5 sm:px-8 sm:py-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleConfirm}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 bg-[#F5F1E8] px-5 text-sm font-medium text-[#141311] transition-colors hover:bg-[#D4A373] cursor-pointer whitespace-nowrap"
            >
              {isReturningEdit ? 'Save Character' : 'Enter Museum World'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            {isReturningEdit && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex h-11 items-center border border-[#F5F1E8]/22 px-4 text-sm font-medium text-[#F5F1E8] hover:bg-[#F5F1E8]/10 cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex h-11 items-center gap-1.5 border border-[#F5F1E8]/22 px-4 text-xs font-medium text-[#E2DACD] hover:bg-[#F5F1E8]/10 cursor-pointer whitespace-nowrap"
              >
                <Images className="h-3.5 w-3.5" aria-hidden="true" />
                Admin library
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
