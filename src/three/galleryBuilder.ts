import * as THREE from 'three';
import { Artwork, FrameStyle, MuseumSettings } from '../types/museum';
import {
  createContactShadowTexture,
  createParquetTextures,
  createPlaqueTexture,
  createPlasterTexture,
  createTitleWallTexture,
} from './galleryTextures';

export interface ArtworkPlacement {
  artwork: Artwork;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  standPos: THREE.Vector3;
  lookTarget: THREE.Vector3;
}

export interface GalleryBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  benches: { minX: number; maxX: number; minZ: number; maxZ: number }[];
}

export interface BuiltGallery {
  root: THREE.Group;
  floorMesh: THREE.Mesh;
  placements: ArtworkPlacement[];
  bounds: GalleryBounds;
  startPos: THREE.Vector3;
  startLookTarget: THREE.Vector3;
  dispose: () => void;
}

function getFrameMaterial(style: FrameStyle): THREE.MeshStandardMaterial {
  switch (style) {
    case 'oak':
      return new THREE.MeshStandardMaterial({
        color: 0xb6956c,
        roughness: 0.62,
        metalness: 0.05,
      });
    case 'ebony':
      return new THREE.MeshStandardMaterial({
        color: 0x1b1917,
        roughness: 0.45,
        metalness: 0.12,
      });
    case 'brass':
      return new THREE.MeshStandardMaterial({
        color: 0xb89656,
        roughness: 0.28,
        metalness: 0.88,
      });
    case 'frameless':
    default:
      return new THREE.MeshStandardMaterial({
        color: 0x262320,
        roughness: 0.7,
        metalness: 0.05,
      });
  }
}

/**
 * Composite 7-part museum viewing bench grounded flush at y = 0.
 */
function buildMuseumBench(
  shadowTex: THREE.CanvasTexture,
  evening: boolean
): THREE.Group {
  const bench = new THREE.Group();

  const oakMat = new THREE.MeshStandardMaterial({
    color: evening ? 0x5c4632 : 0xb8976d,
    roughness: 0.58,
    metalness: 0.04,
  });
  const walnutMat = new THREE.MeshStandardMaterial({
    color: evening ? 0x241c16 : 0x3b2f24,
    roughness: 0.42,
    metalness: 0.08,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xb8985c,
    roughness: 0.26,
    metalness: 0.88,
  });

  // 4 slatted seat planks
  const plankGeo = new THREE.BoxGeometry(0.16, 0.06, 2.35);
  for (let i = 0; i < 4; i++) {
    const xOffset = (i - 1.5) * 0.19;
    const plank = new THREE.Mesh(plankGeo, oakMat);
    plank.position.set(xOffset, 0.46, 0);
    plank.castShadow = true;
    plank.receiveShadow = true;
    bench.add(plank);
  }

  // Brass under-seat spacer rails
  const railGeo = new THREE.BoxGeometry(0.7, 0.025, 0.04);
  [-0.78, 0.78].forEach((zPos) => {
    const rail = new THREE.Mesh(railGeo, brassMat);
    rail.position.set(0, 0.415, zPos);
    bench.add(rail);
  });

  // Twin solid plinth leg frames
  const legGeo = new THREE.BoxGeometry(0.68, 0.4, 0.09);
  [-0.78, 0.78].forEach((zPos) => {
    const leg = new THREE.Mesh(legGeo, walnutMat);
    leg.position.set(0, 0.2, zPos);
    leg.castShadow = true;
    leg.receiveShadow = true;
    bench.add(leg);
  });

  // Central stretcher bar
  const stretcher = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 1.56), walnutMat);
  stretcher.position.set(0, 0.18, 0);
  stretcher.castShadow = true;
  bench.add(stretcher);

  // Soft grounded contact shadow plane
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: evening ? 0.65 : 0.42,
    depthWrite: false,
  });
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 3.0), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.008;
  bench.add(shadowPlane);

  return bench;
}

/**
 * Composite framed artwork assembly with backing, 4 mitered rails, optional mat,
 * photo surface, adjacent wall plaque, and invisible proxy raycast box.
 */
function buildFramedArtwork(
  artwork: Artwork,
  evening: boolean,
  maxAnisotropy: number,
  textureLoader: THREE.TextureLoader,
  texturesToDispose: THREE.Texture[]
): { group: THREE.Group; hitMesh: THREE.Mesh; totalWidth: number } {
  const group = new THREE.Group();

  const aspect = Math.min(2.1, Math.max(0.55, artwork.aspectRatio || 1.33));
  const targetHeight = aspect < 0.9 ? 1.85 : aspect > 1.5 ? 1.35 : 1.55;
  const artH = targetHeight;
  const artW = artH * aspect;

  const isFrameless = artwork.frameStyle === 'frameless';
  const matPad =
    artwork.matStyle === 'generous' ? 0.16 : artwork.matStyle === 'slim' ? 0.08 : 0;
  const frameBar = isFrameless ? 0.0 : artwork.frameStyle === 'brass' ? 0.036 : 0.055;
  const frameDepth = isFrameless ? 0.035 : 0.075;

  const matW = artW + matPad * 2;
  const matH = artH + matPad * 2;
  const totalW = matW + frameBar * 2;
  const totalH = matH + frameBar * 2;

  // Shadow backing board
  const backMat = new THREE.MeshStandardMaterial({
    color: 0x161412,
    roughness: 0.9,
    metalness: 0.0,
  });
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(totalW - 0.02, totalH - 0.02, 0.025),
    backMat
  );
  backing.position.z = 0.0125;
  backing.castShadow = true;
  group.add(backing);

  // Mat passe-partout layer
  if (matPad > 0) {
    const matMaterial = new THREE.MeshStandardMaterial({
      color: evening ? 0xe7e1d5 : 0xfaf7f0,
      roughness: 0.94,
      metalness: 0.0,
    });
    const matPlane = new THREE.Mesh(new THREE.BoxGeometry(matW, matH, 0.018), matMaterial);
    matPlane.position.z = 0.032;
    matPlane.receiveShadow = true;
    group.add(matPlane);
  }

  // Photo texture mesh
  const photoMat = new THREE.MeshStandardMaterial({
    color: 0xd8d2c7,
    roughness: 0.42,
    metalness: 0.02,
  });
  const photoPlane = new THREE.Mesh(new THREE.PlaneGeometry(artW, artH), photoMat);
  photoPlane.position.z = matPad > 0 ? 0.044 : 0.037;
  group.add(photoPlane);

  textureLoader.load(
    artwork.imageUrl,
    (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAnisotropy;
      texturesToDispose.push(tex);
      photoMat.map = tex;
      photoMat.color.set(0xffffff);
      photoMat.needsUpdate = true;
    },
    undefined,
    () => {
      // Keep calm neutral surface if image fails to load
    }
  );

  // 4 beveled frame bars around perimeter
  if (!isFrameless) {
    const frameMat = getFrameMaterial(artwork.frameStyle);
    const topBar = new THREE.Mesh(
      new THREE.BoxGeometry(totalW, frameBar, frameDepth),
      frameMat
    );
    topBar.position.set(0, matH / 2 + frameBar / 2, frameDepth / 2);
    topBar.castShadow = true;
    group.add(topBar);

    const bottomBar = new THREE.Mesh(
      new THREE.BoxGeometry(totalW, frameBar, frameDepth),
      frameMat
    );
    bottomBar.position.set(0, -(matH / 2 + frameBar / 2), frameDepth / 2);
    bottomBar.castShadow = true;
    group.add(bottomBar);

    const leftBar = new THREE.Mesh(
      new THREE.BoxGeometry(frameBar, matH, frameDepth),
      frameMat
    );
    leftBar.position.set(-(matW / 2 + frameBar / 2), 0, frameDepth / 2);
    leftBar.castShadow = true;
    group.add(leftBar);

    const rightBar = new THREE.Mesh(
      new THREE.BoxGeometry(frameBar, matH, frameDepth),
      frameMat
    );
    rightBar.position.set(matW / 2 + frameBar / 2, 0, frameDepth / 2);
    rightBar.castShadow = true;
    group.add(rightBar);
  }

  // Adjacent museum wall plaque
  const plaqueTex = createPlaqueTexture(artwork, evening, maxAnisotropy);
  texturesToDispose.push(plaqueTex);
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: plaqueTex,
    roughness: 0.78,
    metalness: 0.02,
  });
  const plaqueW = 0.42;
  const plaqueH = 0.26;
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(plaqueW, plaqueH, 0.015), plaqueMat);
  plaque.position.set(totalW / 2 + 0.34, -0.35, 0.012);
  plaque.receiveShadow = true;
  group.add(plaque);

  // Subtle brass picture lamp bar mounted overhead above each frame
  const fixtureGroup = new THREE.Group();
  const fixtureMat = new THREE.MeshStandardMaterial({
    color: evening ? 0x1d1b18 : 0x2b2824,
    roughness: 0.38,
    metalness: 0.72,
  });
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.22), fixtureMat);
  arm.position.set(0, totalH / 2 + 0.19, 0.11);
  fixtureGroup.add(arm);

  const hood = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, Math.min(0.95, totalW * 0.52), 14),
    new THREE.MeshStandardMaterial({
      color: 0xb89656,
      roughness: 0.28,
      metalness: 0.88,
    })
  );
  hood.rotation.z = Math.PI / 2;
  hood.position.set(0, totalH / 2 + 0.19, 0.22);
  fixtureGroup.add(hood);

  // Soft warm glow strip beneath picture lamp
  const bulbGlow = new THREE.Mesh(
    new THREE.BoxGeometry(Math.min(0.82, totalW * 0.44), 0.01, 0.014),
    new THREE.MeshBasicMaterial({
      color: evening ? 0xffe0ad : 0xfff4dc,
    })
  );
  bulbGlow.position.set(0, totalH / 2 + 0.168, 0.22);
  fixtureGroup.add(bulbGlow);
  group.add(fixtureGroup);

  // Invisible simplified proxy box for crisp click raycasting
  const hitMesh = new THREE.Mesh(
    new THREE.BoxGeometry(totalW + 0.2, totalH + 0.2, 0.18),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.position.z = 0.06;
  hitMesh.userData.artworkId = artwork.id;
  group.add(hitMesh);

  return { group, hitMesh, totalWidth: totalW };
}

/**
 * Assembles the complete walkable 3D architectural museum room.
 */
export function buildMuseumGallery(
  artworks: Artwork[],
  settings: MuseumSettings,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): BuiltGallery {
  const evening = settings.lightingMode === 'evening';
  const root = new THREE.Group();
  const texturesToDispose: THREE.Texture[] = [];
  const textureLoader = new THREE.TextureLoader();
  textureLoader.setCrossOrigin('anonymous');

  const hallW = 10.6;
  const hallH = 5.2;

  // Separate optional North-Wall hero work if odd count or featured
  const northWork = artworks.length > 0 ? artworks[0] : null;
  const sideWorks = artworks.length > 1 ? artworks.slice(1) : [];
  const pairs = Math.ceil(sideWorks.length / 2);
  const spacing = 5.0;
  const hallL = Math.max(15.0, pairs * spacing + 7.2);

  const halfW = hallW / 2;
  const halfL = hallL / 2;

  // Floor & Plaster textures
  const { map: floorMap, roughnessMap: floorRough } = createParquetTextures(
    evening,
    maxAnisotropy
  );
  floorMap.repeat.set(hallW / 2.6, hallL / 2.6);
  floorRough.repeat.set(hallW / 2.6, hallL / 2.6);
  texturesToDispose.push(floorMap, floorRough);

  const plasterMap = createPlasterTexture(evening, maxAnisotropy);
  plasterMap.repeat.set(hallL / 4.2, hallH / 4.2);
  texturesToDispose.push(plasterMap);

  const shadowTex = createContactShadowTexture();
  texturesToDispose.push(shadowTex);

  // Floor plane
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorMap,
    roughnessMap: floorRough,
    roughness: 0.72,
    metalness: 0.04,
  });
  const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(hallW, hallL), floorMat);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.receiveShadow = true;
  floorMesh.name = 'gallery_floor';
  root.add(floorMesh);

  // Walls
  const wallMat = new THREE.MeshStandardMaterial({
    map: plasterMap,
    roughness: 0.92,
    metalness: 0.01,
  });

  const northWall = new THREE.Mesh(new THREE.PlaneGeometry(hallW, hallH), wallMat);
  northWall.position.set(0, hallH / 2, -halfL);
  northWall.receiveShadow = true;
  root.add(northWall);

  const southWall = new THREE.Mesh(new THREE.PlaneGeometry(hallW, hallH), wallMat);
  southWall.position.set(0, hallH / 2, halfL);
  southWall.rotation.y = Math.PI;
  southWall.receiveShadow = true;
  root.add(southWall);

  const westWall = new THREE.Mesh(new THREE.PlaneGeometry(hallL, hallH), wallMat);
  westWall.position.set(-halfW, hallH / 2, 0);
  westWall.rotation.y = Math.PI / 2;
  westWall.receiveShadow = true;
  root.add(westWall);

  const eastWall = new THREE.Mesh(new THREE.PlaneGeometry(hallL, hallH), wallMat);
  eastWall.position.set(halfW, hallH / 2, 0);
  eastWall.rotation.y = -Math.PI / 2;
  eastWall.receiveShadow = true;
  root.add(eastWall);

  // Architectural Baseboards & Cornice Trim
  const trimMat = new THREE.MeshStandardMaterial({
    color: evening ? 0x161412 : 0xdad2c4,
    roughness: 0.65,
    metalness: 0.05,
  });
  const baseH = 0.16;
  const addTrim = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), trimMat);
    m.position.set(x, y, z);
    root.add(m);
  };
  addTrim(hallW, baseH, 0.06, 0, baseH / 2, -halfL + 0.03);
  addTrim(hallW, baseH, 0.06, 0, baseH / 2, halfL - 0.03);
  addTrim(0.06, baseH, hallL, -halfW + 0.03, baseH / 2, 0);
  addTrim(0.06, baseH, hallL, halfW - 0.03, baseH / 2, 0);

  // Coffered Skylit Ceiling
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: evening ? 0x181613 : 0xf4f0e8,
    roughness: 0.94,
    metalness: 0.0,
  });
  const sideCeilW = 2.6;
  const westCeil = new THREE.Mesh(new THREE.PlaneGeometry(sideCeilW, hallL), ceilingMat);
  westCeil.position.set(-halfW + sideCeilW / 2, hallH, 0);
  westCeil.rotation.x = Math.PI / 2;
  root.add(westCeil);

  const eastCeil = new THREE.Mesh(new THREE.PlaneGeometry(sideCeilW, hallL), ceilingMat);
  eastCeil.position.set(halfW - sideCeilW / 2, hallH, 0);
  eastCeil.rotation.x = Math.PI / 2;
  root.add(eastCeil);

  // Central Skylight Atrium Glass Panel
  const skylightW = hallW - sideCeilW * 2;
  const skylightMat = new THREE.MeshBasicMaterial({
    color: evening ? 0x1f2530 : 0xfdfcf8,
  });
  const skylightPane = new THREE.Mesh(
    new THREE.PlaneGeometry(skylightW, hallL),
    skylightMat
  );
  skylightPane.position.set(0, hallH + 0.32, 0);
  skylightPane.rotation.x = Math.PI / 2;
  root.add(skylightPane);

  // Skylight Side Wells
  const wellMat = new THREE.MeshStandardMaterial({
    color: evening ? 0x1c1916 : 0xebe6dc,
    roughness: 0.9,
  });
  const westWell = new THREE.Mesh(new THREE.PlaneGeometry(hallL, 0.36), wellMat);
  westWell.position.set(-skylightW / 2, hallH + 0.16, 0);
  westWell.rotation.y = Math.PI / 2;
  root.add(westWell);

  const eastWell = new THREE.Mesh(new THREE.PlaneGeometry(hallL, 0.36), wellMat);
  eastWell.position.set(skylightW / 2, hallH + 0.16, 0);
  eastWell.rotation.y = -Math.PI / 2;
  root.add(eastWell);

  // Transverse Architectural Beams
  const beamGeo = new THREE.BoxGeometry(hallW, 0.24, 0.22);
  const beamCount = Math.max(3, Math.floor(hallL / 4.8));
  for (let i = 0; i <= beamCount; i++) {
    const zPos = -halfL + (i / beamCount) * hallL;
    const beam = new THREE.Mesh(beamGeo, ceilingMat);
    beam.position.set(0, hallH + 0.08, zPos);
    root.add(beam);
  }

  // Suspended Track Lighting Rails
  const railMat = new THREE.MeshStandardMaterial({
    color: evening ? 0x12110f : 0x262320,
    roughness: 0.45,
    metalness: 0.7,
  });
  [-2.6, 2.6].forEach((xPos) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, hallL - 1.5), railMat);
    rail.position.set(xPos, hallH - 0.34, 0);
    root.add(rail);
  });

  // Museum End Title Graphic on South Entrance Wall
  const titleTex = createTitleWallTexture(
    settings.museumName,
    settings.subtitle,
    evening,
    maxAnisotropy
  );
  texturesToDispose.push(titleTex);
  const titlePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 2.4),
    new THREE.MeshBasicMaterial({ map: titleTex, transparent: true })
  );
  titlePlane.position.set(0, 2.35, halfL - 0.02);
  titlePlane.rotation.y = Math.PI;
  root.add(titlePlane);

  // Composite Wooden Viewing Benches down the center aisle
  const benchBounds: GalleryBounds['benches'] = [];
  const benchPositions = hallL > 22 ? [-halfL + 6.5, 1.5, halfL - 6.5] : [0];
  benchPositions.forEach((bz) => {
    const bench = buildMuseumBench(shadowTex, evening);
    bench.position.set(0, 0, bz);
    root.add(bench);
    benchBounds.push({
      minX: -0.92,
      maxX: 0.92,
      minZ: bz - 1.7,
      maxZ: bz + 1.7,
    });
  });

  // Hang Artworks
  const placements: ArtworkPlacement[] = [];
  const eyeY = 1.92;

  if (northWork) {
    const { group, hitMesh } = buildFramedArtwork(
      northWork,
      evening,
      maxAnisotropy,
      textureLoader,
      texturesToDispose
    );
    group.position.set(0, eyeY, -halfL + 0.02);
    root.add(group);
    placements.push({
      artwork: northWork,
      group,
      hitMesh,
      standPos: new THREE.Vector3(0, 1.72, -halfL + 3.45),
      lookTarget: new THREE.Vector3(0, eyeY, -halfL),
    });

    if (settings.showSpotlights) {
      const spot = new THREE.SpotLight(
        evening ? 0xffe0b2 : 0xfff7e8,
        evening ? 16 : 9,
        12,
        Math.PI / 5.5,
        0.72,
        1.5
      );
      spot.position.set(0, hallH - 0.35, -halfL + 2.4);
      spot.target.position.set(0, eyeY, -halfL);
      root.add(spot);
      root.add(spot.target);
    }
  }

  sideWorks.forEach((work, i) => {
    const side = i % 2 === 0 ? -1 : 1; // -1 = West wall, +1 = East wall
    const row = Math.floor(i / 2);
    const zStart = -halfL + 4.4;
    const zPos = zStart + row * spacing;

    const { group, hitMesh } = buildFramedArtwork(
      work,
      evening,
      maxAnisotropy,
      textureLoader,
      texturesToDispose
    );

    const wallX = side * (halfW - 0.02);
    group.position.set(wallX, eyeY, zPos);
    group.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
    root.add(group);

    placements.push({
      artwork: work,
      group,
      hitMesh,
      standPos: new THREE.Vector3(side * (halfW - 3.35), 1.72, zPos),
      lookTarget: new THREE.Vector3(wallX, eyeY, zPos),
    });

    // Limit heavy dynamic spotlights on software GL while keeping rich lighting
    if (settings.showSpotlights && (!isSoftwareGl || i < 4)) {
      const spot = new THREE.SpotLight(
        evening ? 0xffe0b2 : 0xfff7e8,
        evening ? 15 : 8,
        10,
        Math.PI / 5.2,
        0.75,
        1.5
      );
      spot.position.set(side * 2.55, hallH - 0.38, zPos);
      spot.target.position.set(wallX, eyeY, zPos);
      root.add(spot);
      root.add(spot.target);
    }
  });

  // Base 3-point atmospheric gallery lighting rig
  const hemi = new THREE.HemisphereLight(
    evening ? 0x8ea0ba : 0xfffaf2,
    evening ? 0x261f18 : 0x9c8870,
    evening ? 0.55 : 1.15
  );
  root.add(hemi);

  const keyLight = new THREE.DirectionalLight(
    evening ? 0xffdfb0 : 0xfff5e4,
    evening ? 0.65 : 1.25
  );
  keyLight.position.set(2.8, hallH + 2.5, 4.0);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 36;
    const d = Math.max(12, halfL + 4);
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  root.add(keyLight);

  const startPos = new THREE.Vector3(0, 1.72, Math.min(halfL - 2.2, 6.2));
  const startLookTarget = new THREE.Vector3(0, 1.9, -halfL);

  const dispose = () => {
    texturesToDispose.forEach((t) => t.dispose());
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material.dispose();
        }
      }
    });
  };

  return {
    root,
    floorMesh,
    placements,
    bounds: {
      minX: -halfW + 0.85,
      maxX: halfW - 0.85,
      minZ: -halfL + 0.95,
      maxZ: halfL - 0.95,
      benches: benchBounds,
    },
    startPos,
    startLookTarget,
    dispose,
  };
}
