import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BUILDINGS, GRID_SIZE, LAND_ZONES, TILE_SIZE } from '../data/catalog';
import type { BuildingTypeId, GameSettings, PlacedBuilding, UnitTypeId } from '../types';
import { warmupShaders } from './shaderWarmup';

export interface ActiveSoldierVisual {
  id: string;
  unitType: UnitTypeId;
  group: THREE.Group;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  bobPhase: number;
}

export interface ProjectileVisual {
  mesh: THREE.Mesh;
  active: boolean;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  t: number;
  duration: number;
  color: number;
}

interface Particle {
  mesh: THREE.Mesh;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export class CityScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;

  private buildingPrototypes = new Map<string, THREE.Object3D>();
  private unitPrototypes = new Map<string, THREE.Object3D>();
  private envPrototypes = new Map<string, THREE.Object3D>();

  private cityGroup = new THREE.Group();
  private zoneOverlayGroup = new THREE.Group();
  private deployRingGroup = new THREE.Group();
  private unitGroup = new THREE.Group();
  private envGroup = new THREE.Group();
  private vfxGroup = new THREE.Group();

  private buildingMeshes = new Map<string, { group: THREE.Group; data: PlacedBuilding; isConstructing: boolean }>();
  private boats: Array<{ obj: THREE.Object3D; z: number; speed: number; dir: number }> = [];

  private waterUniforms = { uTime: { value: 0 } };
  private keyLight!: THREE.DirectionalLight;
  private groundPlane!: THREE.Mesh;
  private roadTex!: THREE.Texture;
  private grassTex!: THREE.Texture;

  // Placement ghost
  private ghostGroup = new THREE.Group();
  private ghostMatValid = new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.48, depthWrite: false });
  private ghostMatInvalid = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.48, depthWrite: false });
  private ghostType: BuildingTypeId | null = null;
  private ghostRotation = 0;
  private ghostGridX = 7;
  private ghostGridZ = 7;

  // Selection ring
  private selectionRing: THREE.Mesh;

  // Pooled particles & projectiles
  private particles: Particle[] = [];
  private projectiles: ProjectileVisual[] = [];

  // Raycasting
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };
  private pointerMoved = false;

  // Callbacks
  public onTileClick: ((gx: number, gz: number, wx: number, wz: number) => void) | null = null;
  public onBuildingClick: ((uid: string) => void) | null = null;
  public onCollectBadgeClick: ((uid: string) => void) | null = null;

  private titleAutoOrbit = true;
  private overlayEl: HTMLElement;
  private resizeHandler: () => void;

  constructor(private canvas: HTMLCanvasElement, overlayEl: HTMLElement) {
    this.overlayEl = overlayEl;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#c8e1f5', 46, 125);

    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.5, 220);
    this.camera.position.set(24, 24, 26);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.43;
    this.controls.minPolarAngle = Math.PI * 0.14;
    this.controls.minDistance = 11;
    this.controls.maxDistance = 52;
    this.controls.target.set(0, 0, 0);

    // Selection ring
    const ringGeo = new THREE.RingGeometry(0.95, 1.18, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionRing.position.y = 0.07;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.scene.add(this.cityGroup);
    this.scene.add(this.zoneOverlayGroup);
    this.scene.add(this.deployRingGroup);
    this.scene.add(this.unitGroup);
    this.scene.add(this.envGroup);
    this.scene.add(this.vfxGroup);
    this.scene.add(this.ghostGroup);
    this.ghostGroup.visible = false;

    this.setupLightingAndSky();
    this.initPools();

    this.resizeHandler = () => this.handleResize();
    window.addEventListener('resize', this.resizeHandler);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });
    this.bindPointerEvents();
  }

  private setupLightingAndSky(): void {
    // Atmospheric sky dome shader
    const skyGeo = new THREE.SphereGeometry(140, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#2874c6') },
        uHorizon: { value: new THREE.Color('#c8e1f5') },
        uGround: { value: new THREE.Color('#4a7c59') },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(mat3(modelMatrix) * position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, -1.0, 1.0);
          vec3 col = h >= 0.0
            ? mix(uHorizon, uZenith, pow(max(h, 1e-4), 0.52))
            : mix(uHorizon, uGround, pow(max(-h, 1e-4), 0.45));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Balanced 3-point world rig
    const hemi = new THREE.HemisphereLight(0xdff0ff, 0x5c7a52, 1.35);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xfff5e0, 2.35);
    this.keyLight.position.set(22, 34, 18);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 6;
    this.keyLight.shadow.camera.far = 95;
    const d = 26;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    const rimLight = new THREE.DirectionalLight(0x9bc8ff, 0.55);
    rimLight.position.set(-24, 18, -20);
    this.scene.add(rimLight);
  }

  private initPools(): void {
    const pGeo = new THREE.SphereGeometry(0.16, 6, 6);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
    for (let i = 0; i < 90; i++) {
      const m = new THREE.Mesh(pGeo, pMat.clone());
      m.visible = false;
      this.vfxGroup.add(m);
      this.particles.push({ mesh: m, active: false, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5 });
    }

    const prGeo = new THREE.SphereGeometry(0.14, 8, 8);
    const prMat = new THREE.MeshBasicMaterial({ color: 0xff9f1c });
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(prGeo, prMat.clone());
      m.visible = false;
      this.vfxGroup.add(m);
      this.projectiles.push({
        mesh: m,
        active: false,
        startX: 0,
        startY: 0,
        startZ: 0,
        endX: 0,
        endY: 0,
        endZ: 0,
        t: 0,
        duration: 0.35,
        color: 0xff9f1c,
      });
    }
  }

  async loadAssets(): Promise<void> {
    const texLoader = new THREE.TextureLoader();
    const gltfLoader = new GLTFLoader();

    const [grassTex, roadTex, buildingsGltf, unitsGltf, envGltf] = await Promise.all([
      texLoader.loadAsync('assets/textures/grass_albedo.png'),
      texLoader.loadAsync('assets/textures/road_albedo.png'),
      gltfLoader.loadAsync('assets/models/buildings.glb'),
      gltfLoader.loadAsync('assets/models/units.glb'),
      gltfLoader.loadAsync('assets/models/environment.glb'),
    ]);

    grassTex.colorSpace = THREE.SRGBColorSpace;
    grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.repeat.set(16, 16);
    this.grassTex = grassTex;

    roadTex.colorSpace = THREE.SRGBColorSpace;
    roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
    this.roadTex = roadTex;

    const registerPrototypes = (root: THREE.Object3D, target: Map<string, THREE.Object3D>) => {
      for (const child of root.children) {
        child.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        target.set(child.name, child);
      }
    };

    registerPrototypes(buildingsGltf.scene, this.buildingPrototypes);
    registerPrototypes(unitsGltf.scene, this.unitPrototypes);
    registerPrototypes(envGltf.scene, this.envPrototypes);

    this.buildTerrainAndEnvironment();
    this.buildDeploymentRing();

    await warmupShaders({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      textures: [this.grassTex, this.roadTex],
    });
  }

  private buildTerrainAndEnvironment(): void {
    // Broad outer valley floor
    const outerGeo = new THREE.PlaneGeometry(180, 180);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE.MeshStandardMaterial({
      map: this.grassTex,
      color: 0x8cc87c,
      roughness: 0.9,
    });
    const outerFloor = new THREE.Mesh(outerGeo, outerMat);
    outerFloor.position.y = -0.18;
    outerFloor.receiveShadow = true;
    this.envGroup.add(outerFloor);

    // Playable city plateau (32 x 32 units for 16x16 grid of size 2.0)
    const citySpan = GRID_SIZE * TILE_SIZE;
    const platGeo = new THREE.BoxGeometry(citySpan + 1.2, 0.36, citySpan + 1.2);
    const platMat = new THREE.MeshStandardMaterial({
      map: this.grassTex,
      color: 0xa4dc8c,
      roughness: 0.85,
    });
    this.groundPlane = new THREE.Mesh(platGeo, platMat);
    this.groundPlane.position.y = -0.18;
    this.groundPlane.receiveShadow = true;
    this.envGroup.add(this.groundPlane);

    // Subtle build grid lines
    const gridHelper = new THREE.GridHelper(citySpan, GRID_SIZE, 0xffffff, 0xffffff);
    gridHelper.position.y = 0.015;
    const gridMat = gridHelper.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.16;
    this.envGroup.add(gridHelper);

    // Stylized animated river along the East side (x = +22)
    const riverGeo = new THREE.PlaneGeometry(11, 140, 12, 32);
    riverGeo.rotateX(-Math.PI / 2);
    const riverMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.waterUniforms.uTime,
        uDeep: { value: new THREE.Color('#136ca8') },
        uShallow: { value: new THREE.Color('#38bdf8') },
      },
      vertexShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 p = position;
          p.y += sin(p.z * 0.45 + uTime * 1.8) * 0.06 + cos(p.x * 0.9 + uTime * 1.3) * 0.04;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        varying vec2 vUv;
        void main() {
          float wave = sin(vUv.y * 42.0 - uTime * 2.4 + sin(vUv.x * 10.0) * 1.5) * 0.5 + 0.5;
          float foam = smoothstep(0.84, 0.97, wave) * 0.32;
          float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          vec3 col = mix(uShallow, uDeep, edge * 0.72) + vec3(foam);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const river = new THREE.Mesh(riverGeo, riverMat);
    river.position.set(citySpan * 0.5 + 6.5, -0.05, 0);
    this.envGroup.add(river);

    // Bridge over the river
    const bridgeMat = new THREE.MeshStandardMaterial({ color: 0xd6d9e0, roughness: 0.7 });
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.35, 2.8), bridgeMat);
    bridge.position.set(citySpan * 0.5 + 6.5, 0.32, 0);
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    this.envGroup.add(bridge);

    // Animated river boats
    const boatProto = this.envPrototypes.get('Boat');
    if (boatProto) {
      for (let i = 0; i < 3; i++) {
        const b = boatProto.clone();
        b.position.set(citySpan * 0.5 + 4.5 + i * 2.0, -0.03, -24 + i * 22);
        const dir = i % 2 === 0 ? 1 : -1;
        if (dir < 0) b.rotation.y = Math.PI;
        this.envGroup.add(b);
        this.boats.push({ obj: b, z: b.position.z, speed: 1.4 + i * 0.35, dir });
      }
    }

    // Perimeter trees and rocks for rich 3-layer depth staging
    const pine = this.envPrototypes.get('PineTree');
    const oak = this.envPrototypes.get('OakTree');
    const rock = this.envPrototypes.get('Rock');
    const half = citySpan * 0.5 + 2.5;
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < 58; i++) {
      const side = i % 4;
      let x = 0;
      let z = 0;
      if (side === 0) {
        x = -half - 1.5 - rand() * 14;
        z = (rand() - 0.5) * 62;
      } else if (side === 1) {
        x = (rand() - 0.5) * 46;
        z = -half - 1.5 - rand() * 14;
      } else if (side === 2) {
        x = (rand() - 0.5) * 46;
        z = half + 1.5 + rand() * 14;
      } else {
        x = citySpan * 0.5 + 13.5 + rand() * 12;
        z = (rand() - 0.5) * 62;
      }
      const proto = rand() > 0.45 ? pine : oak;
      if (proto) {
        const t = proto.clone();
        const s = 0.85 + rand() * 0.65;
        t.scale.setScalar(s);
        t.position.set(x, -0.16, z);
        t.rotation.y = rand() * Math.PI * 2;
        this.envGroup.add(t);
      }
      if (rock && rand() > 0.72) {
        const r = rock.clone();
        r.scale.setScalar(0.7 + rand() * 0.8);
        r.position.set(x + 1.4, -0.16, z + 0.8);
        r.rotation.y = rand() * Math.PI;
        this.envGroup.add(r);
      }
    }

    // Distant low-poly horizon hills
    const hillGeo = new THREE.ConeGeometry(16, 11, 7);
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x5c8f66, roughness: 0.92 });
    const hillPositions: Array<[number, number, number]> = [
      [-48, -42, 1.4],
      [-12, -52, 1.7],
      [26, -48, 1.3],
      [-52, 8, 1.5],
      [-46, 44, 1.3],
      [48, -36, 1.5],
      [50, 32, 1.4],
    ];
    for (const [hx, hz, hs] of hillPositions) {
      const h = new THREE.Mesh(hillGeo, hillMat);
      h.position.set(hx, 3.8 * hs - 2, hz);
      h.scale.set(hs, hs * 0.85, hs);
      this.envGroup.add(h);
    }
  }

  private buildDeploymentRing(): void {
    const span = GRID_SIZE * TILE_SIZE;
    const mat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const borderWidth = 2.4;
    const strips: Array<[number, number, number, number]> = [
      [0, -span * 0.5 + borderWidth * 0.5, span, borderWidth],
      [0, span * 0.5 - borderWidth * 0.5, span, borderWidth],
      [-span * 0.5 + borderWidth * 0.5, 0, borderWidth, span - borderWidth * 2],
      [span * 0.5 - borderWidth * 0.5, 0, borderWidth, span - borderWidth * 2],
    ];
    for (const [x, z, w, h] of strips) {
      const g = new THREE.PlaneGeometry(w, h);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, 0.04, z);
      this.deployRingGroup.add(m);
    }
    this.deployRingGroup.visible = false;
  }

  setBattleDeployRingVisible(visible: boolean): void {
    this.deployRingGroup.visible = visible;
  }

  setTitleAutoOrbit(enabled: boolean): void {
    this.titleAutoOrbit = enabled;
  }

  applySettings(settings: GameSettings): void {
    const maxDpr = settings.graphicsQuality === 'low' ? 1 : settings.graphicsQuality === 'medium' ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.shadowMap.enabled = settings.graphicsQuality !== 'low';
    this.controls.rotateSpeed = 0.75 * settings.cameraSensitivity;
    this.controls.panSpeed = 0.85 * settings.cameraSensitivity;
    this.controls.zoomSpeed = 0.9 * settings.cameraSensitivity;
  }

  gridToWorld(gx: number, gz: number, footprint: 1 | 2 = 1): { x: number; z: number } {
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const offset = footprint === 2 ? TILE_SIZE : TILE_SIZE * 0.5;
    return {
      x: -half + gx * TILE_SIZE + offset,
      z: -half + gz * TILE_SIZE + offset,
    };
  }

  worldToGrid(wx: number, wz: number): { gx: number; gz: number } {
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const gx = Math.floor((wx + half) / TILE_SIZE);
    const gz = Math.floor((wz + half) / TILE_SIZE);
    return { gx, gz };
  }

  panCameraToGrid(gx: number, gz: number): void {
    const pos = this.gridToWorld(gx, gz, 1);
    const deltaX = pos.x - this.controls.target.x;
    const deltaZ = pos.z - this.controls.target.z;
    this.controls.target.set(pos.x, 0, pos.z);
    this.camera.position.x += deltaX;
    this.camera.position.z += deltaZ;
    this.controls.update();
  }

  syncUnlockedZones(unlockedZones: string[]): void {
    while (this.zoneOverlayGroup.children.length > 0) {
      this.zoneOverlayGroup.remove(this.zoneOverlayGroup.children[0]);
    }
    const lockedMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    for (const z of LAND_ZONES) {
      if (unlockedZones.includes(z.id)) continue;
      const w = (z.maxX - z.minX + 1) * TILE_SIZE;
      const h = (z.maxZ - z.minZ + 1) * TILE_SIZE;
      const center = this.gridToWorld(z.minX, z.minZ, 1);
      const cx = center.x + (w - TILE_SIZE) * 0.5;
      const cz = center.z + (h - TILE_SIZE) * 0.5;
      const geo = new THREE.PlaneGeometry(w - 0.08, h - 0.08);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, lockedMat);
      mesh.position.set(cx, 0.025, cz);
      this.zoneOverlayGroup.add(mesh);
    }
  }

  syncBuildings(buildings: PlacedBuilding[], selectedUid: string | null): void {
    const now = Date.now();
    const seen = new Set<string>();

    for (const b of buildings) {
      seen.add(b.uid);
      const isConstructing = b.buildCompleteAt > now;
      const existing = this.buildingMeshes.get(b.uid);

      if (existing && existing.isConstructing === isConstructing && existing.data.type === b.type) {
        existing.data = b;
        existing.group.rotation.y = b.rotation * (Math.PI / 2);
        this.applyBuildingLevelScale(existing.group, b);
        this.applyBuildingDamageTint(existing.group, b);
      } else {
        if (existing) {
          this.cityGroup.remove(existing.group);
        }
        const grp = this.createBuildingObject(b, isConstructing);
        this.cityGroup.add(grp);
        this.buildingMeshes.set(b.uid, { group: grp, data: b, isConstructing });
      }
    }

    for (const [uid, entry] of [...this.buildingMeshes.entries()]) {
      if (!seen.has(uid)) {
        this.cityGroup.remove(entry.group);
        this.buildingMeshes.delete(uid);
      }
    }

    // Update selection ring
    if (selectedUid && this.buildingMeshes.has(selectedUid)) {
      const entry = this.buildingMeshes.get(selectedUid)!;
      const def = BUILDINGS[entry.data.type];
      const pos = this.gridToWorld(entry.data.gx, entry.data.gz, def.footprint);
      this.selectionRing.position.set(pos.x, 0.07, pos.z);
      this.selectionRing.scale.setScalar(def.footprint === 2 ? 1.95 : 1.0);
      this.selectionRing.visible = true;
    } else {
      this.selectionRing.visible = false;
    }
  }

  private createBuildingObject(b: PlacedBuilding, isConstructing: boolean): THREE.Group {
    const def = BUILDINGS[b.type];
    const grp = new THREE.Group();
    const pos = this.gridToWorld(b.gx, b.gz, def.footprint);
    grp.position.set(pos.x, 0, pos.z);
    grp.rotation.y = b.rotation * (Math.PI / 2);
    grp.userData.buildingUid = b.uid;

    if (b.type === 'road') {
      const roadGeo = new THREE.BoxGeometry(TILE_SIZE - 0.04, 0.06, TILE_SIZE - 0.04);
      const roadMat = new THREE.MeshStandardMaterial({
        map: this.roadTex,
        roughness: 0.85,
      });
      const mesh = new THREE.Mesh(roadGeo, roadMat);
      mesh.position.y = 0.03;
      mesh.receiveShadow = true;
      grp.add(mesh);
      return grp;
    }

    const protoName = isConstructing ? 'ConstructionSite' : def.modelName;
    const proto = this.buildingPrototypes.get(protoName);
    if (proto) {
      const clone = proto.clone();
      if (isConstructing && def.footprint === 2) {
        clone.scale.set(1.9, 1.3, 1.9);
      }
      grp.add(clone);
    }

    this.applyBuildingLevelScale(grp, b);
    this.applyBuildingDamageTint(grp, b);
    return grp;
  }

  private applyBuildingLevelScale(grp: THREE.Group, b: PlacedBuilding): void {
    if (b.type === 'road') return;
    const now = Date.now();
    if (b.buildCompleteAt > now && b.buildDurationSec > 0) {
      const rem = (b.buildCompleteAt - now) / 1000;
      const prog = Math.max(0.15, Math.min(1, 1 - rem / b.buildDurationSec));
      grp.scale.set(1, 0.35 + prog * 0.65, 1);
      return;
    }
    const lvlScale = 1 + (b.level - 1) * 0.06;
    grp.scale.set(1, lvlScale, 1);
  }

  private applyBuildingDamageTint(grp: THREE.Group, b: PlacedBuilding): void {
    if (b.hp <= 0) {
      grp.scale.y = 0.14;
    }
  }

  // --- Ghost Placement Preview ---
  setPlacementGhost(type: BuildingTypeId | null, rotation: number): void {
    this.ghostType = type;
    this.ghostRotation = rotation;
    while (this.ghostGroup.children.length > 0) {
      this.ghostGroup.remove(this.ghostGroup.children[0]);
    }
    if (!type) {
      this.ghostGroup.visible = false;
      return;
    }
    const def = BUILDINGS[type];
    const size = def.footprint * TILE_SIZE - 0.12;
    const box = new THREE.Mesh(new THREE.BoxGeometry(size, 0.25, size), this.ghostMatValid);
    box.position.y = 0.14;
    this.ghostGroup.add(box);

    if (type !== 'road') {
      const proto = this.buildingPrototypes.get(def.modelName);
      if (proto) {
        const clone = proto.clone();
        clone.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.castShadow = false;
            o.material = this.ghostMatValid;
          }
        });
        this.ghostGroup.add(clone);
      }
    }
    this.ghostGroup.visible = true;
    this.updateGhostPosition(this.ghostGridX, this.ghostGridZ, true);
  }

  updateGhostPosition(gx: number, gz: number, isValid: boolean): void {
    if (!this.ghostType) return;
    this.ghostGridX = gx;
    this.ghostGridZ = gz;
    const def = BUILDINGS[this.ghostType];
    const pos = this.gridToWorld(gx, gz, def.footprint);
    this.ghostGroup.position.set(pos.x, 0, pos.z);
    this.ghostGroup.rotation.y = this.ghostRotation * (Math.PI / 2);
    const mat = isValid ? this.ghostMatValid : this.ghostMatInvalid;
    this.ghostGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) o.material = mat;
    });
  }

  // --- Soldier & Combat Visuals ---
  spawnSoldierVisual(id: string, unitType: UnitTypeId, x: number, z: number, maxHp: number): ActiveSoldierVisual {
    const grp = new THREE.Group();
    const modelName = unitType === 'infantry' ? 'Infantry' : unitType === 'tank' ? 'HeavyTank' : 'Drone';
    const proto = this.unitPrototypes.get(modelName);
    if (proto) {
      const clone = proto.clone();
      clone.scale.setScalar(unitType === 'infantry' ? 1.15 : unitType === 'tank' ? 1.05 : 1.0);
      grp.add(clone);
    }
    grp.position.set(x, unitType === 'drone' ? 1.35 : 0.02, z);
    this.unitGroup.add(grp);
    return { id, unitType, group: grp, x, z, hp: maxHp, maxHp, bobPhase: Math.random() * Math.PI * 2 };
  }

  removeSoldierVisual(vis: ActiveSoldierVisual): void {
    this.unitGroup.remove(vis.group);
  }

  clearAllSoldiers(): void {
    while (this.unitGroup.children.length > 0) {
      this.unitGroup.remove(this.unitGroup.children[0]);
    }
  }

  spawnProjectile(sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, color = 0xffb703): void {
    const slot = this.projectiles.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.startX = sx;
    slot.startY = sy;
    slot.startZ = sz;
    slot.endX = ex;
    slot.endY = ey;
    slot.endZ = ez;
    slot.t = 0;
    slot.duration = 0.28;
    slot.color = color;
    (slot.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
    slot.mesh.position.set(sx, sy, sz);
    slot.mesh.visible = true;
  }

  spawnBurst(x: number, y: number, z: number, color = 0xfbbf24, count = 10): void {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.35 + Math.random() * 0.35;
      p.vx = (Math.random() - 0.5) * 4.5;
      p.vy = 1.8 + Math.random() * 3.8;
      p.vz = (Math.random() - 0.5) * 4.5;
      p.mesh.position.set(x, y, z);
      p.mesh.scale.setScalar(0.7 + Math.random() * 0.9);
      (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
      p.mesh.visible = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  rotateTowerToward(uid: string, targetX: number, targetZ: number): void {
    const entry = this.buildingMeshes.get(uid);
    if (!entry) return;
    const dx = targetX - entry.group.position.x;
    const dz = targetZ - entry.group.position.z;
    entry.group.rotation.y = Math.atan2(dx, dz) + Math.PI;
  }

  // --- Pointer Picking ---
  private bindPointerEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.pointerMoved = false;
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 8) this.pointerMoved = true;

      if (this.ghostType) {
        const hit = this.raycastGround(e.clientX, e.clientY);
        if (hit) {
          const { gx, gz } = this.worldToGrid(hit.x, hit.z);
          this.ghostGridX = Math.max(0, Math.min(GRID_SIZE - 1, gx));
          this.ghostGridZ = Math.max(0, Math.min(GRID_SIZE - 1, gz));
        }
      }
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (this.pointerMoved) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      const hitGround = this.raycastGround(e.clientX, e.clientY);
      if (!hitGround) return;

      // If placing a building or deploying in battle, prioritize tile click
      if (this.ghostType || this.deployRingGroup.visible) {
        const { gx, gz } = this.worldToGrid(hitGround.x, hitGround.z);
        this.onTileClick?.(gx, gz, hitGround.x, hitGround.z);
        return;
      }

      // Check building hit first
      const uid = this.raycastBuilding(e.clientX, e.clientY);
      if (uid) {
        this.onBuildingClick?.(uid);
      } else {
        const { gx, gz } = this.worldToGrid(hitGround.x, hitGround.z);
        this.onTileClick?.(gx, gz, hitGround.x, hitGround.z);
      }
    });
  }

  private raycastGround(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObject(this.groundPlane, false);
    return hits.length > 0 ? hits[0].point : null;
  }

  private raycastBuilding(clientX: number, clientY: number): string | null {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.cityGroup.children, true);
    for (const h of hits) {
      let cur: THREE.Object3D | null = h.object;
      while (cur) {
        if (cur.userData?.buildingUid) return cur.userData.buildingUid as string;
        cur = cur.parent;
      }
    }
    return null;
  }

  getGhostGridCoords(): { gx: number; gz: number } {
    return { gx: this.ghostGridX, gz: this.ghostGridZ };
  }

  // --- Frame Update & Projected Overlays ---
  update(dt: number, battleMode: boolean, isHomeCity: boolean, soldiers: ActiveSoldierVisual[]): void {
    this.waterUniforms.uTime.value += dt;

    // Gentle title auto-orbit
    if (this.titleAutoOrbit) {
      const angle = dt * 0.18;
      const x = this.camera.position.x;
      const z = this.camera.position.z;
      this.camera.position.x = x * Math.cos(angle) - z * Math.sin(angle);
      this.camera.position.z = x * Math.sin(angle) + z * Math.cos(angle);
      this.camera.lookAt(0, 0, 0);
    } else {
      // Clamp orbit target inside playable world
      const lim = 17;
      this.controls.target.x = Math.max(-lim, Math.min(lim, this.controls.target.x));
      this.controls.target.z = Math.max(-lim, Math.min(lim, this.controls.target.z));
      this.controls.target.y = 0;
      this.controls.update();
    }

    // Move boats along the river
    for (const b of this.boats) {
      b.z += b.speed * b.dir * dt;
      if (b.z > 32) b.z = -32;
      if (b.z < -32) b.z = 32;
      b.obj.position.z = b.z;
    }

    // Update particles
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 9.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      const fade = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.05, fade));
    }

    // Update projectiles
    for (const pr of this.projectiles) {
      if (!pr.active) continue;
      pr.t += dt / pr.duration;
      if (pr.t >= 1) {
        pr.active = false;
        pr.mesh.visible = false;
        continue;
      }
      const u = pr.t;
      const arc = Math.sin(u * Math.PI) * 1.1;
      pr.mesh.position.set(
        pr.startX + (pr.endX - pr.startX) * u,
        pr.startY + (pr.endY - pr.startY) * u + arc,
        pr.startZ + (pr.endZ - pr.startZ) * u
      );
    }

    // Update building construction rise animation
    const now = Date.now();
    for (const entry of this.buildingMeshes.values()) {
      if (entry.data.buildCompleteAt > now) {
        this.applyBuildingLevelScale(entry.group, entry.data);
      }
    }

    this.updateWorldOverlays(battleMode, isHomeCity, soldiers);
  }

  private projVec = new THREE.Vector3();
  private overlayThrottle = 0;

  private updateWorldOverlays(battleMode: boolean, isHomeCity: boolean, soldiers: ActiveSoldierVisual[]): void {
    if (this.titleAutoOrbit) {
      if (this.overlayEl.innerHTML !== '') this.overlayEl.innerHTML = '';
      return;
    }

    this.overlayThrottle++;
    if (this.overlayThrottle % 2 !== 0) return;

    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const now = Date.now();
    const fragments: string[] = [];
    const placedBoxes: Array<{ x: number; y: number; hw: number; hh: number }> = [];

    const overlapsExisting = (cx: number, cy: number, hw: number, hh: number): boolean => {
      for (const box of placedBoxes) {
        if (Math.abs(cx - box.x) < hw + box.hw + 6 && Math.abs(cy - box.y) < hh + box.hh + 6) {
          return true;
        }
      }
      return false;
    };

    // 1. Buildings: construction timers, ready-to-collect badges (home), or HP bars (battle/damaged)
    for (const entry of this.buildingMeshes.values()) {
      const b = entry.data;
      if (b.type === 'road') continue;
      const def = BUILDINGS[b.type];
      const worldY = b.type === 'city_hall' ? 3.9 : 2.3;
      this.projVec.set(entry.group.position.x, worldY, entry.group.position.z);
      this.projVec.project(this.camera);
      if (this.projVec.z > 1) continue;
      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      if (sx < 60 || sx > w - 60 || sy < 95 || sy > h - 95) continue;

      if (battleMode || b.hp < b.maxHp) {
        if (b.hp > 0 && (b.hp < b.maxHp || b.type === 'city_hall')) {
          const pct = Math.max(0, Math.min(100, Math.round((b.hp / b.maxHp) * 100)));
          const barCol = pct > 55 ? '#22c55e' : pct > 25 ? '#f59e0b' : '#ef4444';
          fragments.push(
            `<div class="hp-bar-float" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px"><div class="hp-bar-fill" style="width:${pct}%;background:${barCol}"></div></div>`
          );
        }
      } else if (isHomeCity) {
        if (b.buildCompleteAt > now) {
          if (overlapsExisting(sx, sy - 14, 34, 14)) continue;
          placedBoxes.push({ x: sx, y: sy - 14, hw: 34, hh: 14 });
          const rem = Math.ceil((b.buildCompleteAt - now) / 1000);
          fragments.push(
            `<div class="build-progress-float" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px">🔨 ${rem}s</div>`
          );
        } else if (def.produces && b.storedProduction >= 15) {
          if (overlapsExisting(sx, sy - 16, 42, 16)) continue;
          placedBoxes.push({ x: sx, y: sy - 16, hw: 42, hh: 16 });
          const ico =
            def.produces.resource === 'coins'
              ? '🪙'
              : def.produces.resource === 'materials'
              ? '🧱'
              : def.produces.resource === 'food'
              ? '🌾'
              : '⚡';
          fragments.push(
            `<button class="collect-badge" data-collect-uid="${b.uid}" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px">${ico} +${Math.floor(b.storedProduction)}</button>`
          );
        }
      }
    }

    // 2. Active battle soldiers HP bars
    if (battleMode) {
      for (const s of soldiers) {
        if (s.hp <= 0 || s.hp >= s.maxHp) continue;
        this.projVec.set(s.x, s.unitType === 'drone' ? 2.1 : 1.35, s.z);
        this.projVec.project(this.camera);
        if (this.projVec.z > 1) continue;
        const sx = (this.projVec.x * 0.5 + 0.5) * w;
        const sy = (-this.projVec.y * 0.5 + 0.5) * h;
        const pct = Math.max(0, Math.round((s.hp / s.maxHp) * 100));
        fragments.push(
          `<div class="hp-bar-float" style="left:${sx.toFixed(1)}px;top:${sy.toFixed(1)}px;width:36px;height:5px"><div class="hp-bar-fill" style="width:${pct}%;background:#38bdf8"></div></div>`
        );
      }
    }

    this.overlayEl.innerHTML = fragments.join('');
    this.overlayEl.querySelectorAll<HTMLButtonElement>('[data-collect-uid]').forEach((btn) => {
      btn.onclick = (ev) => {
        ev.stopPropagation();
        const uid = btn.dataset.collectUid;
        if (uid) this.onCollectBadgeClick?.(uid);
      };
    });
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  handleResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  dispose(): void {
    window.removeEventListener('resize', this.resizeHandler);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
