// The scene: sky, fog, sun and hemisphere light, an animated glowing sea, the tide's waterline
// plane, the Beacon, and the island itself as one merged mesh per block type holding only the faces
// that face air. Edits mark the island dirty and the next frame rebuilds it, which for a 36x36
// island is a couple of thousand quads: fast, and the simplest thing that stays honest.

import { AIR, BLOCK_TYPES, LEAFPUFF, SUNSHARD, SUNSTONE } from './blocks.js';
import { MAX_Y, SEA_LEVEL, SIZE } from './world.js';

const SKY_TOP = 0x2a4877;
const SKY_HORIZON = 0xffcfa2;
const FOG_COLOR = 0xffc9a2;

const FACES = [
  { dir: [1, 0, 0], shade: 0.86, face: 'side', verts: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { dir: [-1, 0, 0], shade: 0.78, face: 'side', verts: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { dir: [0, 1, 0], shade: 1.0, face: 'top', verts: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { dir: [0, -1, 0], shade: 0.5, face: 'bottom', verts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [0, 0, 1], shade: 0.92, face: 'side', verts: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [0, 0, -1], shade: 0.7, face: 'side', verts: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
];

export function createRender(canvas, world) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  // The palette is authored in display space, so the renderer leaves it alone: no output
  // encoding, flat and saturated exactly as drawn.
  renderer.setClearColor(FOG_COLOR);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(FOG_COLOR, 95, 380);

  const camera = new THREE.PerspectiveCamera(74, 1, 0.08, 900);

  // Sky: a gradient dome, warm at the horizon and deep blue overhead.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(SKY_TOP) },
        horizon: { value: new THREE.Color(SKY_HORIZON) },
      },
      vertexShader: 'varying float vH; void main(){ vH = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying float vH; void main(){ float t = clamp(pow(max(vH, 0.0), 0.55), 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, t), 1.0); }',
    }),
  );
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xc4e2ff, 0x7a5a3e, 0.32);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xffd9bd, 0.1);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xffe6bb, 0.55);
  sun.position.set(-20, 42, 28);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0x8fe6ff, 0.16);
  rim.position.set(34, 12, -26);
  scene.add(rim);

  // --- The sea -------------------------------------------------------------------------------
  const seaGeometry = new THREE.PlaneGeometry(900, 900, 72, 72);
  seaGeometry.rotateX(-Math.PI / 2);
  const seaBase = Float32Array.from(seaGeometry.attributes.position.array);
  // Flat-shaded water: a basic material keeps the big facets from turning into dark slabs, and the
  // additive sheet above it carries the light.
  const sea = new THREE.Mesh(
    seaGeometry,
    new THREE.MeshBasicMaterial({ color: 0x1a7e99 }),
  );
  sea.position.y = SEA_LEVEL;
  scene.add(sea);

  const glowGeometry = new THREE.PlaneGeometry(900, 900, 60, 60);
  glowGeometry.rotateX(-Math.PI / 2);
  const glowBase = Float32Array.from(glowGeometry.attributes.position.array);
  const glow = new THREE.Mesh(
    glowGeometry,
    new THREE.MeshBasicMaterial({ color: 0x6ff0d6, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  glow.position.y = SEA_LEVEL + 0.4;
  scene.add(glow);

  // The waterline: a translucent sheet laid on the tide's current height, so the rising danger reads
  // even from the far side of the island.
  const waterline = new THREE.Group();
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE + 10, SIZE + 10),
    new THREE.MeshBasicMaterial({
      color: 0x5fe4c8,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sheet.rotation.x = -Math.PI / 2;
  waterline.add(sheet);
  const crest = new THREE.Mesh(
    new THREE.RingGeometry(SIZE * 0.5, SIZE * 0.5 + 1.1, 64),
    new THREE.MeshBasicMaterial({ color: 0xa9ffee, transparent: true, opacity: 0.38, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  crest.rotation.x = -Math.PI / 2;
  crest.position.y = 0.04;
  waterline.add(crest);
  waterline.position.set(SIZE / 2, SEA_LEVEL + 0.05, SIZE / 2);
  scene.add(waterline);

  // --- The Beacon ----------------------------------------------------------------------------
  const beacon = new THREE.Group();
  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(1.05, 0),
    new THREE.MeshLambertMaterial({ color: 0xffe9a6, emissive: 0xffab24, emissiveIntensity: 0.7 }),
  );
  crystal.scale.y = 1.45;
  beacon.add(crystal);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffcf72, transparent: true, opacity: 0.5 });
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.05, 6, 48), ringMaterial);
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.035, 6, 48), ringMaterial.clone());
  ringB.material.opacity = 0.26;
  beacon.add(ringA, ringB);
  const beaconLight = new THREE.PointLight(0xffc466, 2.2, 46, 2);
  beacon.add(beaconLight);
  scene.add(beacon);

  const BEACON = { x: SIZE / 2, y: 30, z: SIZE / 2 };

  // --- The island ----------------------------------------------------------------------------
  const blockMeshes = new Map();
  for (let type = 1; type < BLOCK_TYPES.length; type += 1) {
    const def = BLOCK_TYPES[type];
    const glowing = def.glow > 0;
    const material = glowing
      ? new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(def.side), emissiveIntensity: def.glow })
      : new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.frustumCulled = false;
    blockMeshes.set(type, mesh);
    scene.add(mesh);
  }

  let dirty = true;
  const scratchColor = new THREE.Color();

  function rebuild() {
    const buckets = new Map();
    for (const [type] of blockMeshes) buckets.set(type, { pos: [], col: [], nrm: [] });

    world.eachSolid((x, y, z, type) => {
      const bucket = buckets.get(type);
      if (!bucket) return;
      const def = BLOCK_TYPES[type];
      for (const face of FACES) {
        const nx = x + face.dir[0];
        const ny = y + face.dir[1];
        const nz = z + face.dir[2];
        if (world.get(nx, ny, nz) !== AIR) continue;
        const hex = face.face === 'top' ? def.top : face.face === 'bottom' ? def.bottom : def.side;
        scratchColor.setHex(hex);
        const r = scratchColor.r * face.shade;
        const g = scratchColor.g * face.shade;
        const b = scratchColor.b * face.shade;
        const [a, bb, c, d] = face.verts;
        bucket.pos.push(
          x + a[0], y + a[1], z + a[2],
          x + bb[0], y + bb[1], z + bb[2],
          x + c[0], y + c[1], z + c[2],
          x + a[0], y + a[1], z + a[2],
          x + c[0], y + c[1], z + c[2],
          x + d[0], y + d[1], z + d[2],
        );
        for (let v = 0; v < 6; v += 1) {
          bucket.col.push(r, g, b);
          bucket.nrm.push(face.dir[0], face.dir[1], face.dir[2]);
        }
      }
    });

    for (const [type, mesh] of blockMeshes) {
      const bucket = buckets.get(type);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.pos, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(bucket.col, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.nrm, 3));
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
    dirty = false;
  }

  // --- Picking and effects -------------------------------------------------------------------
  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
    new THREE.LineBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.85 }),
  );
  highlight.visible = false;
  scene.add(highlight);

  const effects = [];
  const effectGeometry = new THREE.BoxGeometry(1, 1, 1);

  function spawnDebris(x, y, z, color, count, power, life) {
    for (let i = 0; i < count; i += 1) {
      const mesh = new THREE.Mesh(
        effectGeometry,
        new THREE.MeshLambertMaterial({ color, transparent: true, emissive: color, emissiveIntensity: 0.35 }),
      );
      const scale = 0.14 + Math.random() * 0.16;
      mesh.scale.setScalar(scale);
      mesh.position.set(x + 0.5 + (Math.random() - 0.5) * 0.6, y + 0.5 + (Math.random() - 0.5) * 0.6, z + 0.5 + (Math.random() - 0.5) * 0.6);
      scene.add(mesh);
      effects.push({
        mesh,
        life: life * (0.7 + Math.random() * 0.6),
        age: 0,
        vel: new THREE.Vector3((Math.random() - 0.5) * power, Math.random() * power * 0.9 + 0.6, (Math.random() - 0.5) * power),
        spin: (Math.random() - 0.5) * 8,
        base: scale,
      });
    }
  }

  // A melting block holds its shape for a beat, swelling amber, then shrinks away.
  const melts = [];
  function spawnMelt(x, y, z) {
    const material = new THREE.MeshBasicMaterial({
      color: 0xffd07a,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(effectGeometry, material);
    mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
    scene.add(mesh);
    melts.push({ mesh, age: 0, life: 1.1 + Math.random() * 0.4 });
  }

  function updateMelts(dt) {
    for (let i = melts.length - 1; i >= 0; i -= 1) {
      const melt = melts[i];
      melt.age += dt;
      const t = melt.age / melt.life;
      if (t >= 1) {
        scene.remove(melt.mesh);
        melt.mesh.material.dispose();
        melts.splice(i, 1);
        continue;
      }
      const swell = t < 0.35 ? 1 + t * 0.25 : 1.09 - (t - 0.35) * 1.3;
      melt.mesh.scale.setScalar(Math.max(0.01, swell));
      melt.mesh.position.y += dt * 0.5;
      melt.mesh.material.opacity = 0.75 * (1 - t * t);
    }
  }

  function updateEffects(dt) {
    updateMelts(dt);
    for (let i = effects.length - 1; i >= 0; i -= 1) {
      const fx = effects[i];
      fx.age += dt;
      const t = fx.age / fx.life;
      if (t >= 1) {
        scene.remove(fx.mesh);
        fx.mesh.material.dispose();
        effects.splice(i, 1);
        continue;
      }
      fx.vel.y -= 16 * dt;
      fx.mesh.position.addScaledVector(fx.vel, dt);
      fx.mesh.rotation.x += fx.spin * dt;
      fx.mesh.rotation.y += fx.spin * 0.7 * dt;
      fx.mesh.scale.setScalar(fx.base * (1 - t * 0.7));
      fx.mesh.material.opacity = 1 - t * t;
    }
  }

  function clearEffects() {
    for (const fx of effects) {
      scene.remove(fx.mesh);
      fx.mesh.material.dispose();
    }
    effects.length = 0;
    for (const melt of melts) {
      scene.remove(melt.mesh);
      melt.mesh.material.dispose();
    }
    melts.length = 0;
  }

  // --- Sea animation -------------------------------------------------------------------------
  let seaTime = 0;
  function updateSea(dt) {
    seaTime += dt;
    const position = seaGeometry.attributes.position;
    const array = position.array;
    for (let i = 0; i < array.length; i += 3) {
      const x = seaBase[i];
      const z = seaBase[i + 2];
      array[i + 1] = Math.sin(x * 0.045 + seaTime * 0.9) * 0.34 + Math.cos(z * 0.032 - seaTime * 0.7) * 0.42;
    }
    position.needsUpdate = true;
    // Slow bands of light rolling across the additive sheet: the sea's glow lives here.
    const light = glowGeometry.attributes.position;
    const glowArray = light.array;
    for (let i = 0; i < glowArray.length; i += 3) {
      const x = glowBase[i];
      const z = glowBase[i + 2];
      glowArray[i + 1] = Math.sin(x * 0.02 - seaTime * 0.55) * 0.7 + Math.cos(z * 0.026 + seaTime * 0.4) * 0.7;
    }
    light.needsUpdate = true;
    glow.rotation.y += dt * 0.01;
  }

  function resize(width, height) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function setTideHeight(height, warning) {
    waterline.position.y = SEA_LEVEL + height + 0.06;
    sheet.material.opacity = 0.05 + (warning ? 0.08 : 0.03) + Math.sin(performance.now() * 0.006) * 0.015;
    crest.material.opacity = warning ? 0.7 : 0.38;
  }

  function render(elapsed) {
    if (dirty) rebuild();
    beacon.position.set(BEACON.x, BEACON.y + Math.sin(elapsed * 1.3) * 0.35, BEACON.z);
    crystal.rotation.y = elapsed * 0.8;
    ringA.rotation.set(elapsed * 0.6, elapsed * 0.4, 0);
    ringB.rotation.set(Math.PI / 2.5, elapsed * -0.5, elapsed * 0.3);
    beaconLight.intensity = 2.0 + Math.sin(elapsed * 2.4) * 0.5;
    renderer.render(scene, camera);
  }

  return {
    renderer,
    scene,
    camera,
    beacon: BEACON,
    markDirty() {
      dirty = true;
    },
    rebuild,
    resize,
    render,
    updateSea,
    updateEffects,
    clearEffects,
    setTideHeight,
    spawnDebris,
    spawnMelt,
    highlight,
    setHighlight(x, y, z) {
      if (x === null) {
        highlight.visible = false;
        return;
      }
      highlight.visible = true;
      highlight.position.set(x + 0.5, y + 0.5, z + 0.5);
    },
  };
}

export const MAX_HEIGHT = MAX_Y;
export { LEAFPUFF, SUNSHARD, SUNSTONE };
