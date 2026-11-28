// Everything the player sees in 3D: the gradient sky, the fog, the sun, the glowing sea, the tide's
// waterline, the Beacon and the island. The island is rebuilt into one merged mesh per block type
// whenever an edit marks it dirty, keeping only the faces that touch air. For a 36x36 island that is
// a few thousand quads, cheap enough to regenerate on demand and simple enough to stay honest.

import { AIR, BLOCK_TYPES, LEAFPUFF, SUNSHARD, SUNSTONE } from './blocks.js';
import { MAX_Y, SEA_LEVEL, SIZE } from './world.js';

const SKY_TOP = 0x2a4877;
const SKY_HORIZON = 0xffcfa2;
const FOG_COLOR = 0xffc9a2;

const BEACON = { x: SIZE / 2, y: 30, z: SIZE / 2 };

// Six faces of a unit cube. Each carries the shade its normal earns, and the palette row it uses.
const FACES = [
  { dir: [1, 0, 0], shade: 0.86, row: 'side', verts: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { dir: [-1, 0, 0], shade: 0.78, row: 'side', verts: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { dir: [0, 1, 0], shade: 1.0, row: 'top', verts: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { dir: [0, -1, 0], shade: 0.5, row: 'bottom', verts: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [0, 0, 1], shade: 0.92, row: 'side', verts: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [0, 0, -1], shade: 0.7, row: 'side', verts: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
];

export function createRender(canvas, world) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(FOG_COLOR);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(FOG_COLOR, 95, 380);

  const camera = new THREE.PerspectiveCamera(74, 1, 0.08, 900);

  // --- Sky --------------------------------------------------------------------------------------
  // A back-facing sphere whose fragment shader blends the warm horizon into the deep-blue zenith.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(500, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenith: { value: new THREE.Color(SKY_TOP) },
        horizon: { value: new THREE.Color(SKY_HORIZON) },
      },
      vertexShader: [
        'varying float height;',
        'void main() {',
        '  height = normalize(position).y;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 zenith;',
        'uniform vec3 horizon;',
        'varying float height;',
        'void main() {',
        '  float t = clamp(pow(max(height, 0.0), 0.55), 0.0, 1.0);',
        '  gl_FragColor = vec4(mix(horizon, zenith, t), 1.0);',
        '}',
      ].join('\n'),
    }),
  );
  scene.add(sky);

  scene.add(new THREE.HemisphereLight(0xc4e2ff, 0x7a5a3e, 0.32));
  scene.add(new THREE.AmbientLight(0xffd9bd, 0.1));
  const sun = new THREE.DirectionalLight(0xffe6bb, 0.55);
  sun.position.set(-20, 42, 28);
  scene.add(sun);
  const rimLight = new THREE.DirectionalLight(0x8fe6ff, 0.16);
  rimLight.position.set(34, 12, -26);
  scene.add(rimLight);

  // --- The sea ----------------------------------------------------------------------------------
  // Two rolling planes: an opaque teal base and an additive glow sheet above it. Displacing the
  // vertices each frame is cheaper than any shader plumbing for a scene this simple.
  const seaGeometry = new THREE.PlaneGeometry(900, 900, 72, 72);
  seaGeometry.rotateX(-Math.PI / 2);
  const seaRest = Float32Array.from(seaGeometry.attributes.position.array);
  const sea = new THREE.Mesh(seaGeometry, new THREE.MeshBasicMaterial({ color: 0x1a7e99 }));
  sea.position.y = SEA_LEVEL;
  scene.add(sea);

  const glowGeometry = new THREE.PlaneGeometry(900, 900, 60, 60);
  glowGeometry.rotateX(-Math.PI / 2);
  const glowRest = Float32Array.from(glowGeometry.attributes.position.array);
  const glow = new THREE.Mesh(
    glowGeometry,
    new THREE.MeshBasicMaterial({
      color: 0x6ff0d6,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  glow.position.y = SEA_LEVEL + 0.4;
  scene.add(glow);

  // The waterline sheet marks the tide's current layer across the whole island.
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
    new THREE.MeshBasicMaterial({
      color: 0xa9ffee,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  crest.rotation.x = -Math.PI / 2;
  crest.position.y = 0.04;
  waterline.add(crest);
  waterline.position.set(SIZE / 2, SEA_LEVEL + 0.05, SIZE / 2);
  scene.add(waterline);

  // --- The Beacon -------------------------------------------------------------------------------
  const beacon = new THREE.Group();
  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(1.05, 0),
    new THREE.MeshLambertMaterial({ color: 0xffe9a6, emissive: 0xffab24, emissiveIntensity: 0.7 }),
  );
  crystal.scale.y = 1.45;
  beacon.add(crystal);

  // A faint additive shell breathes around the crystal, so the Beacon reads as alive from far away.
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(1.55, 20, 14),
    new THREE.MeshBasicMaterial({
      color: 0xffc86a,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.BackSide,
    }),
  );
  beacon.add(halo);

  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffcf72, transparent: true, opacity: 0.5 });
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.05, 6, 48), ringMaterial);
  const ringB = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.035, 6, 48), ringMaterial.clone());
  ringB.material.opacity = 0.26;
  beacon.add(ringA, ringB);

  const beaconLight = new THREE.PointLight(0xffc466, 2.2, 46, 2);
  beacon.add(beaconLight);
  beacon.position.set(BEACON.x, BEACON.y, BEACON.z);
  scene.add(beacon);

  // --- The island -------------------------------------------------------------------------------
  const meshes = new Map();
  for (let type = 1; type < BLOCK_TYPES.length; type += 1) {
    const def = BLOCK_TYPES[type];
    const material = def.glow > 0
      ? new THREE.MeshLambertMaterial({
        vertexColors: true,
        emissive: new THREE.Color(def.side),
        emissiveIntensity: def.glow,
      })
      : new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.frustumCulled = false;
    meshes.set(type, mesh);
    scene.add(mesh);
  }

  let dirty = true;
  const scratch = new THREE.Color();

  function rebuild() {
    const buckets = new Map();
    for (const type of meshes.keys()) buckets.set(type, { position: [], color: [], normal: [] });

    world.eachSolid((x, y, z, type) => {
      const bucket = buckets.get(type);
      if (!bucket) return;
      const def = BLOCK_TYPES[type];
      for (const face of FACES) {
        if (world.get(x + face.dir[0], y + face.dir[1], z + face.dir[2]) !== AIR) continue;
        scratch.setHex(def[face.row]);
        const r = scratch.r * face.shade;
        const g = scratch.g * face.shade;
        const b = scratch.b * face.shade;
        const [a, second, third, fourth] = face.verts;
        bucket.position.push(
          x + a[0], y + a[1], z + a[2],
          x + second[0], y + second[1], z + second[2],
          x + third[0], y + third[1], z + third[2],
          x + a[0], y + a[1], z + a[2],
          x + third[0], y + third[1], z + third[2],
          x + fourth[0], y + fourth[1], z + fourth[2],
        );
        for (let vertex = 0; vertex < 6; vertex += 1) {
          bucket.color.push(r, g, b);
          bucket.normal.push(face.dir[0], face.dir[1], face.dir[2]);
        }
      }
    });

    for (const [type, mesh] of meshes) {
      const bucket = buckets.get(type);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.position, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(bucket.color, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.normal, 3));
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
    dirty = false;
  }

  // --- Highlights and particles -----------------------------------------------------------------
  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
    new THREE.LineBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.85 }),
  );
  highlight.visible = false;
  scene.add(highlight);

  const cubeGeometry = new THREE.BoxGeometry(1, 1, 1);
  const effects = [];
  const melts = [];

  function spawnDebris(x, y, z, color, count, power, life) {
    for (let i = 0; i < count; i += 1) {
      const mesh = new THREE.Mesh(
        cubeGeometry,
        new THREE.MeshLambertMaterial({
          color,
          transparent: true,
          emissive: color,
          emissiveIntensity: 0.35,
        }),
      );
      const size = 0.14 + Math.random() * 0.16;
      mesh.scale.setScalar(size);
      mesh.position.set(
        x + 0.5 + (Math.random() - 0.5) * 0.6,
        y + 0.5 + (Math.random() - 0.5) * 0.6,
        z + 0.5 + (Math.random() - 0.5) * 0.6,
      );
      scene.add(mesh);
      effects.push({
        mesh,
        age: 0,
        life: life * (0.7 + Math.random() * 0.6),
        base: size,
        spin: (Math.random() - 0.5) * 8,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * power,
          Math.random() * power * 0.9 + 0.6,
          (Math.random() - 0.5) * power,
        ),
      });
    }
  }

  // A melting block swells amber for a beat, then thins out of existence.
  function spawnMelt(x, y, z) {
    const mesh = new THREE.Mesh(
      cubeGeometry,
      new THREE.MeshBasicMaterial({
        color: 0xffd07a,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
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
      fx.velocity.y -= 16 * dt;
      fx.mesh.position.addScaledVector(fx.velocity, dt);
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

  // --- Sea animation ----------------------------------------------------------------------------
  let seaTime = 0;
  function updateSea(dt) {
    seaTime += dt;

    const position = seaGeometry.attributes.position;
    const seaArray = position.array;
    for (let i = 0; i < seaArray.length; i += 3) {
      const x = seaRest[i];
      const z = seaRest[i + 2];
      seaArray[i + 1] = Math.sin(x * 0.045 + seaTime * 0.9) * 0.34
        + Math.cos(z * 0.032 - seaTime * 0.7) * 0.42;
    }
    position.needsUpdate = true;

    // Slow bands of light roll across the additive sheet: the glow of the sea lives here.
    const glowPosition = glowGeometry.attributes.position;
    const glowArray = glowPosition.array;
    for (let i = 0; i < glowArray.length; i += 3) {
      const x = glowRest[i];
      const z = glowRest[i + 2];
      glowArray[i + 1] = Math.sin(x * 0.02 - seaTime * 0.55) * 0.7
        + Math.cos(z * 0.026 + seaTime * 0.4) * 0.7;
    }
    glowPosition.needsUpdate = true;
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

    beacon.position.y = BEACON.y + Math.sin(elapsed * 1.3) * 0.35;
    crystal.rotation.y = elapsed * 0.8;
    ringA.rotation.set(elapsed * 0.6, elapsed * 0.4, 0);
    ringB.rotation.set(Math.PI / 2.5, elapsed * -0.5, elapsed * 0.3);
    beaconLight.intensity = 2.0 + Math.sin(elapsed * 2.4) * 0.5;
    const haloPulse = Math.sin(elapsed * 1.7);
    halo.scale.setScalar(1 + haloPulse * 0.05);
    halo.material.opacity = 0.07 + haloPulse * 0.025;

    renderer.render(scene, camera);
  }

  return {
    renderer,
    scene,
    camera,
    beacon: BEACON,
    highlight,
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
