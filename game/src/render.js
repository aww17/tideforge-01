// Everything the player sees in 3D: the gradient sky, the fog, the sun, the glowing sea, the tide
// climbing the island, the Beacon and the island itself. The island is rebuilt into one merged mesh
// per block type whenever an edit marks it dirty, keeping only the faces that touch air. For a 36x36
// island that is a few thousand quads, cheap enough to regenerate on demand.
//
// The sea is the twist's face: it is a real surface whose height follows the tide, so every rise is
// visible from anywhere on the island, and standing under it turns the whole frame to deep water.
// Two small stage-aware marks sit on top of that: the water darkens a little for each later stage,
// and a faint amber sheet hangs one layer above the sea to show where it goes next.
//
// The round's juice lives here too: the sea surface rolls with a second, faster chop, a pickup or a
// rise gives the camera a short shake, a floating "+N" sprite carries the score up from the shard,
// and a Beacon surge raises a cone of light under the crystal so the climax has a silhouette.
//
// The mining round adds four visible marks: amber glint points on every block that touches a buried
// Sunshard, a crack outline that grows while a block is being broken (red when it needs the pick), a
// Sunstone Pick viewmodel in the player's hand, and a hardening flash when a placed block snaps into
// Sunstone. The sky also warms toward dusk as the sea climbs, so the tide reads on the horizon too.

import { AIR, BLOCK_TYPES, SUNSHARD, SUNSTONE } from './blocks.js';
import { MAX_Y, SEA_LEVEL, SIZE } from './world.js';

const SKY_TOP = 0x2a4877;
const SKY_HORIZON = 0xffcfa2;
const FOG_COLOR = 0xffc9a2;
const FOG_NEAR = 95;
const FOG_FAR = 380;

const DEEP_COLOR = 0x07333f;
const DEEP_FOG = 0x0b4b5a;

const SEA_LOW = 0x1a7e99;
const SEA_HIGH = 0x11687f;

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
  scene.fog = new THREE.Fog(FOG_COLOR, FOG_NEAR, FOG_FAR);

  const camera = new THREE.PerspectiveCamera(74, 1, 0.08, 900);

  // --- Sky --------------------------------------------------------------------------------------
  // A back-facing sphere whose fragment shader blends the warm horizon into the deep-blue zenith.
  const skyTopBase = new THREE.Color(SKY_TOP);
  const skyHorizonBase = new THREE.Color(SKY_HORIZON);
  const duskTop = new THREE.Color(0x1b2a4a);
  const duskHorizon = new THREE.Color(0xff9a5e);
  const duskFog = new THREE.Color(0xffa072);
  const fogBase = new THREE.Color(FOG_COLOR);
  const fogColor = new THREE.Color(FOG_COLOR);
  const sunBase = new THREE.Color(0xffe6bb);
  const sunDusk = new THREE.Color(0xffb070);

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

  // The glare was washing out block faces turned toward the sun, so the direct light is a warm fill
  // rather than a spotlight: enough to read the faces, never enough to bleach them white.
  scene.add(new THREE.HemisphereLight(0xc4e2ff, 0x7a5a3e, 0.24));
  scene.add(new THREE.AmbientLight(0xffd9bd, 0.07));
  const sun = new THREE.DirectionalLight(0xffe6bb, 0.4);
  sun.position.set(-20, 42, 28);
  scene.add(sun);
  // The camera carries the pick viewmodel, so it has to be part of the scene graph.
  scene.add(camera);
  const rimLight = new THREE.DirectionalLight(0x8fe6ff, 0.16);
  rimLight.position.set(34, 12, -26);
  scene.add(rimLight);

  // --- The sea ----------------------------------------------------------------------------------
  // An opaque teal sheet and an additive glow sheet above it. Both sit at the tide's height: the sea
  // rises with the clock. They are double-sided, so a player who falls in sees the water above them.
  const seaGeometry = new THREE.PlaneGeometry(900, 900, 72, 72);
  seaGeometry.rotateX(-Math.PI / 2);
  const seaRest = Float32Array.from(seaGeometry.attributes.position.array);
  const seaMaterial = new THREE.MeshBasicMaterial({ color: SEA_LOW, side: THREE.DoubleSide });
  const sea = new THREE.Mesh(seaGeometry, seaMaterial);
  scene.add(sea);

  const glowGeometry = new THREE.PlaneGeometry(900, 900, 60, 60);
  glowGeometry.rotateX(-Math.PI / 2);
  const glowRest = Float32Array.from(glowGeometry.attributes.position.array);
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: 0x6ff0d6,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const glow = new THREE.Mesh(glowGeometry, glowMaterial);
  scene.add(glow);

  // The waterline marks the height the sea has reached, across the whole island.
  const waterline = new THREE.Group();
  const sheetMaterial = new THREE.MeshBasicMaterial({
    color: 0x5fe4c8,
    transparent: true,
    opacity: 0.1,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 10, SIZE + 10), sheetMaterial);
  sheet.rotation.x = -Math.PI / 2;
  waterline.add(sheet);

  const crestMaterial = new THREE.MeshBasicMaterial({
    color: 0xa9ffee,
    transparent: true,
    opacity: 0.38,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const crest = new THREE.Mesh(new THREE.RingGeometry(SIZE * 0.46, SIZE * 0.5 + 1.1, 72), crestMaterial);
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
  const haloMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc86a,
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.BackSide,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.55, 20, 14), haloMaterial);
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

  let powered = false;

  // --- The next layer ---------------------------------------------------------------------------
  // A thin RED sheet one layer above the waterline: the layer the next rise will take. It used to be
  // amber, the sun's own colour, and players read the rising danger line as sunlight. Red can never
  // be confused with the sky, so the preview now says "this is the sea, and it is coming".
  const nextLayerMaterial = new THREE.MeshBasicMaterial({
    color: 0xff2a1e,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const nextLayerSheet = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 6, SIZE + 6), nextLayerMaterial);
  nextLayerSheet.rotation.x = -Math.PI / 2;
  nextLayerSheet.visible = false;
  scene.add(nextLayerSheet);

  // --- The Beacon surge ------------------------------------------------------------------------
  // A cone of light under the crystal while the surge runs: the sea climbing at the Beacon, made
  // visible from anywhere on the island. It is the alarm's shape, not a new rule.
  const surgeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffa863,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const surgeColumn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.6, 2.8, BEACON.y, 20, 1, true),
    surgeMaterial,
  );
  surgeColumn.position.set(BEACON.x, BEACON.y / 2, BEACON.z);
  surgeColumn.visible = false;
  scene.add(surgeColumn);
  let surgeActive = false;
  let surgeProgress = 0;
  let shake = 0;

  // --- The collection Shield -------------------------------------------------------------------
  // A faint ring at the walker's feet while a Shield is stored: a rule the body can see. It is
  // cosmetic only; the game owns the count and the sea-fall rule.
  const shieldRingMaterial = new THREE.MeshBasicMaterial({
    color: 0x8ffff0,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shieldRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 40), shieldRingMaterial);
  shieldRing.rotation.x = -Math.PI / 2;
  shieldRing.visible = false;
  scene.add(shieldRing);
  let shieldOn = false;

  // --- The island -------------------------------------------------------------------------------
  const meshes = new Map();
  for (let type = 1; type < BLOCK_TYPES.length; type += 1) {
    const def = BLOCK_TYPES[type];
    // Ids are sparse (retired blocks leave a hole), so a gap is not a block and gets no mesh.
    if (!def) continue;
    // Emissive blocks light their own faces, which is what made a Sunstone tower glare when it was
    // built toward the sun. The glow is scaled back so the block's colour and edges stay readable.
    const material = def.glow > 0
      ? new THREE.MeshLambertMaterial({
        vertexColors: true,
        emissive: new THREE.Color(def.side),
        emissiveIntensity: Math.min(0.45, def.glow * 0.68),
      })
      : new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.frustumCulled = false;
    meshes.set(type, mesh);
    scene.add(mesh);
  }

  // --- Shard glints -----------------------------------------------------------------------------
  // A warm point on every solid face that touches a living Sunshard: the dig's visible trail. The
  // positions are rebuilt from the world whenever the island changes, so a dug shard takes its own
  // glint away with it.
  const glintGeometry = new THREE.BufferGeometry();
  const glintMaterial = new THREE.PointsMaterial({
    color: 0xffcb63,
    size: 0.32,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glints = new THREE.Points(glintGeometry, glintMaterial);
  glints.frustumCulled = false;
  scene.add(glints);

  // --- The pick in hand -------------------------------------------------------------------------
  // Three boxes and no image: a Cloudwood haft and a Sunstone head, held low-right. It reads as a
  // tool in a still, and its presence is the proof the pick was forged.
  const tool = new THREE.Group();
  const haft = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.78, 0.07),
    new THREE.MeshLambertMaterial({ color: 0xd8c7a2, emissive: 0x4a3a1c, emissiveIntensity: 0.1 }),
  );
  const pickHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.11, 0.11),
    new THREE.MeshLambertMaterial({ color: 0xf7d070, emissive: 0xffab24, emissiveIntensity: 0.5 }),
  );
  pickHead.position.y = 0.36;
  const pickTip = new THREE.Mesh(
    new THREE.BoxGeometry(0.13, 0.2, 0.13),
    new THREE.MeshLambertMaterial({ color: 0xeab13d, emissive: 0xffab24, emissiveIntensity: 0.35 }),
  );
  pickTip.position.set(0.24, 0.32, 0);
  tool.add(haft, pickHead, pickTip);
  // Held low and close to the corner: a tool in the frame, not a screen-filling prop.
  tool.scale.setScalar(0.34);
  tool.position.set(0.78, -0.74, -1.06);
  tool.rotation.set(-0.12, -0.42, 0.62);
  tool.visible = false;
  camera.add(tool);

  // The Deepglass Pick: the same haft, a violet crystal head and a glowing tip. It is a separate
  // group rather than a recolour, so the swapped tool reads as a different object in a still.
  const deepTool = new THREE.Group();
  const deepHaft = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.82, 0.07),
    new THREE.MeshLambertMaterial({ color: 0xd8c7a2, emissive: 0x4a3a1c, emissiveIntensity: 0.1 }),
  );
  const deepHead = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.12, 0.12),
    new THREE.MeshLambertMaterial({ color: 0xb077e0, emissive: 0x7a4aa8, emissiveIntensity: 0.7 }),
  );
  deepHead.position.y = 0.38;
  const deepTip = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.14, 0),
    new THREE.MeshLambertMaterial({ color: 0xe8b6ff, emissive: 0xb077e0, emissiveIntensity: 0.8 }),
  );
  deepTip.position.set(0.27, 0.33, 0);
  deepTool.add(deepHaft, deepHead, deepTip);
  deepTool.scale.setScalar(0.34);
  deepTool.position.set(0.78, -0.74, -1.06);
  deepTool.rotation.set(-0.12, -0.42, 0.62);
  deepTool.visible = false;
  camera.add(deepTool);

  // The swing: the game sets this every frame from the walker's own swing state, so a break is a
  // motion in the hand rather than a number on the block.
  let swingAmount = 0;

  let dirty = true;
  let waterLevel = 0;
  const scratch = new THREE.Color();
  const SUBMERGED = new THREE.Color(0x0a3a4e);

  /**
   * Rock below the sea is painted deep teal as the mesh is rebuilt. That tint is the whole twist made
   * visible at a glance: the waterline is a hard colour line across the island, and it climbs.
   */
  function rebuild() {
    const buckets = new Map();
    for (const type of meshes.keys()) buckets.set(type, { position: [], color: [], normal: [] });

    world.eachSolid((x, y, z, type) => {
      const bucket = buckets.get(type);
      if (!bucket) return;
      const def = BLOCK_TYPES[type];
      const depth = waterLevel - (y + 1);
      for (const face of FACES) {
        if (world.get(x + face.dir[0], y + face.dir[1], z + face.dir[2]) !== AIR) continue;
        scratch.setHex(def[face.row]);
        if (depth > -0.2) scratch.lerp(SUBMERGED, Math.min(0.82, 0.5 + Math.max(0, depth) * 0.1));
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

    // The glints: one point just above each block face next to a living Sunshard.
    const glintPositions = [];
    for (const [x, y, z] of world.shardVicinity()) {
      glintPositions.push(x + 0.5, y + 0.78, z + 0.5);
    }
    glintGeometry.setAttribute('position', new THREE.Float32BufferAttribute(glintPositions, 3));
    glintGeometry.computeBoundingSphere();
    dirty = false;
  }

  // --- Highlights and particles -----------------------------------------------------------------
  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
    new THREE.LineBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.85 }),
  );
  highlight.visible = false;
  scene.add(highlight);

  // The crack outline: three nested edges that tighten onto the block being broken. It is shown
  // whenever the break button is held, gold for rock and red for Deepglass without the pick.
  const crack = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.05, 1.05, 1.05)),
    new THREE.LineBasicMaterial({ color: 0xffe0a0, transparent: true, opacity: 0 }),
  );
  crack.visible = false;
  scene.add(crack);
  let crackAmount = 0;

  const cubeGeometry = new THREE.BoxGeometry(1, 1, 1);
  const effects = [];
  const melts = [];
  const splashes = [];
  const pops = [];
  const flashes = [];

  /**
   * A floating "+N" at the point it was earned: a canvas sprite that rises and fades. It is drawn
   * into a texture rather than into the DOM, so it sits at the shard's own place in the world.
   */
  function spawnScorePop(x, y, z, text, color = '#ffd98a') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.font = '700 58px "Segoe UI", system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineWidth = 10;
    context.strokeStyle = 'rgba(10, 18, 32, 0.85)';
    context.strokeText(text, 128, 50);
    context.fillStyle = color;
    context.fillText(text, 128, 50);
    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.set(x, y, z);
    sprite.scale.set(2.8, 1.05, 1);
    scene.add(sprite);
    pops.push({ sprite, age: 0, life: 1.4 });
  }

  function updatePops(dt) {
    for (let i = pops.length - 1; i >= 0; i -= 1) {
      const pop = pops[i];
      pop.age += dt;
      const t = pop.age / pop.life;
      if (t >= 1) {
        scene.remove(pop.sprite);
        pop.sprite.material.map?.dispose();
        pop.sprite.material.dispose();
        pops.splice(i, 1);
        continue;
      }
      pop.sprite.position.y += dt * 1.5;
      pop.sprite.material.opacity = 1 - t * t;
      pop.sprite.scale.set(2.8 * (1 + t * 0.16), 1.05 * (1 + t * 0.16), 1);
    }
  }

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

  /** A ring of light running out from the island at the new sea level: the rise, made legible. */
  function riseSplash(height) {
    const material = new THREE.MeshBasicMaterial({
      color: 0xb4fff0,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(SIZE * 0.34, SIZE * 0.38, 64), material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(SIZE / 2, SEA_LEVEL + height + 0.12, SIZE / 2);
    scene.add(ring);
    splashes.push({ mesh: ring, age: 0, life: 1.5 });
  }

  function updateSplashes(dt) {
    for (let i = splashes.length - 1; i >= 0; i -= 1) {
      const splash = splashes[i];
      splash.age += dt;
      const t = splash.age / splash.life;
      if (t >= 1) {
        scene.remove(splash.mesh);
        splash.mesh.geometry.dispose();
        splash.mesh.material.dispose();
        splashes.splice(i, 1);
        continue;
      }
      splash.mesh.scale.setScalar(1 + t * 1.8);
      splash.mesh.material.opacity = 0.5 * (1 - t) * (1 - t);
    }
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

  /** The snap a placed block makes as it hardens into Sunstone: a quick amber shell, then gone. */
  function spawnHardenFlash(x, y, z) {
    const mesh = new THREE.Mesh(
      cubeGeometry,
      new THREE.MeshBasicMaterial({
        color: 0xffe1a0,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
    mesh.scale.setScalar(1.02);
    scene.add(mesh);
    flashes.push({ mesh, age: 0, life: 0.55 });
  }

  function updateFlashes(dt) {
    for (let i = flashes.length - 1; i >= 0; i -= 1) {
      const flash = flashes[i];
      flash.age += dt;
      const t = flash.age / flash.life;
      if (t >= 1) {
        scene.remove(flash.mesh);
        flash.mesh.material.dispose();
        flashes.splice(i, 1);
        continue;
      }
      flash.mesh.scale.setScalar(1.02 + t * 0.95);
      flash.mesh.material.opacity = 0.72 * (1 - t) * (1 - t);
    }
  }

  function updateEffects(dt) {
    updateMelts(dt);
    updateSplashes(dt);
    updatePops(dt);
    updateFlashes(dt);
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
    for (const splash of splashes) {
      scene.remove(splash.mesh);
      splash.mesh.geometry.dispose();
      splash.mesh.material.dispose();
    }
    splashes.length = 0;
    for (const pop of pops) {
      scene.remove(pop.sprite);
      pop.sprite.material.map?.dispose();
      pop.sprite.material.dispose();
    }
    pops.length = 0;
    for (const flash of flashes) {
      scene.remove(flash.mesh);
      flash.mesh.material.dispose();
    }
    flashes.length = 0;
    crack.visible = false;
  }

  /** A short camera shake: a pickup, a rise, a spent anchor. Capped so it never stops being juice. */
  function addShake(amount) {
    shake = Math.min(0.9, shake + Math.max(0, amount));
  }

  /** Show the surge's cone of light under the crystal, and how far through the surge we are. */
  function setSurge(active, progress = 0) {
    surgeActive = !!active;
    surgeProgress = Math.max(0, Math.min(1, progress));
    surgeColumn.visible = surgeActive;
  }

  // --- Sea animation ----------------------------------------------------------------------------
  let seaTime = 0;
  let seaTarget = SEA_LEVEL;
  let seaY = SEA_LEVEL;
  let tideWarning = false;
  let tideHeld = false;

  const seaLow = new THREE.Color(SEA_LOW);
  const seaHigh = new THREE.Color(SEA_HIGH);
  const baseSeaLow = new THREE.Color(SEA_LOW);
  const baseSeaHigh = new THREE.Color(SEA_HIGH);
  const stageSea = new THREE.Color(0x0a4058);
  const mixColor = new THREE.Color();

  function updateSea(dt) {
    seaTime += dt;

    // The sea eases up to the clock's layer: a rise reads as a swell, not a teleport.
    const blend = Math.min(1, dt * 1.8);
    seaY += (seaTarget - seaY) * blend;
    if (Math.abs(seaTarget - seaY) < 0.002) seaY = seaTarget;

    const position = seaGeometry.attributes.position;
    const seaArray = position.array;
    for (let i = 0; i < seaArray.length; i += 3) {
      const x = seaRest[i];
      const z = seaRest[i + 2];
      // Two crossing swells plus a faster chop: the surface is always visibly moving.
      seaArray[i + 1] = seaY
        + Math.sin(x * 0.045 + seaTime * 1.15) * 0.5
        + Math.cos(z * 0.032 - seaTime * 0.85) * 0.6
        + Math.sin((x + z) * 0.062 - seaTime * 1.7) * 0.24
        + Math.cos(x * 0.11 + z * 0.09 + seaTime * 2.1) * 0.11;
    }
    position.needsUpdate = true;

    // Slow bands of light roll across the additive sheet: the glow of the sea lives here.
    const glowPosition = glowGeometry.attributes.position;
    const glowArray = glowPosition.array;
    for (let i = 0; i < glowArray.length; i += 3) {
      const x = glowRest[i];
      const z = glowRest[i + 2];
      glowArray[i + 1] = seaY + 0.42
        + Math.sin(x * 0.02 - seaTime * 0.55) * 0.7
        + Math.cos(z * 0.026 + seaTime * 0.4) * 0.7;
    }
    glowPosition.needsUpdate = true;
    glow.rotation.y += dt * 0.01;

    const climb = Math.min(1, Math.max(0, seaY) / 14);
    mixColor.copy(seaLow).lerp(seaHigh, climb);
    seaMaterial.color.copy(mixColor);
    glowMaterial.opacity = 0.14 + climb * 0.12 + (tideHeld ? 0.1 : 0);

    // The whole sky warms as the sea climbs: a dusk tint that makes a late-run still read as late,
    // without touching a single block colour.
    const dusk = Math.min(1, Math.max(0, seaY) / 16);
    sky.material.uniforms.zenith.value.copy(skyTopBase).lerp(duskTop, dusk * 0.55);
    sky.material.uniforms.horizon.value.copy(skyHorizonBase).lerp(duskHorizon, dusk * 0.8);
    fogColor.copy(fogBase).lerp(duskFog, dusk * 0.7);
    sun.color.copy(sunBase).lerp(sunDusk, dusk);
    sun.intensity = 0.4 + dusk * 0.1;

    waterline.position.y = seaY + 0.06;
    sheetMaterial.opacity = 0.05 + (tideWarning ? 0.09 : 0.03)
      + (tideHeld ? 0.12 : 0)
      + Math.sin(seaTime * 2.2) * 0.015;
    crestMaterial.opacity = tideHeld ? 0.75 : tideWarning ? 0.7 : 0.34;
    // The waterline crest stays water-coloured in every state: a held tide goes bright cyan, never
    // amber, so the only warm-coloured line on the island is the sun.
    crestMaterial.color.setHex(tideHeld ? 0xd8fffa : 0xa9ffee);

    // The next-layer sheet breathes red so it reads as danger without competing with the clock. It
    // is painted, not added to the scene's light: red additive over a sunset still looked like sun,
    // which is exactly the confusion this fix removes.
    nextLayerMaterial.opacity = 0.13 + (Math.sin(seaTime * 1.6) + 1) * 0.035;
  }

  /**
   * Later stages get a darker, older sea: the same water, several islands further in. Stage 1 keeps
   * the colours the game shipped with, so a first run still looks like the cover.
   */
  function setStage(stage) {
    const depth = Math.min(1, Math.max(0, (stage || 1) - 1) / 7);
    seaLow.copy(baseSeaLow).lerp(stageSea, depth * 0.8);
    seaHigh.copy(baseSeaHigh).lerp(stageSea, depth * 0.7);
    // The island's mesh is tinted from the waterline, so a stage change wants a rebuild.
    dirty = true;
  }

  /** Where the next rise will land: a sheet one block above the current tide height. */
  function setNextLayer(layer) {
    const height = Math.max(0, Math.floor(layer));
    nextLayerSheet.position.set(SIZE / 2, SEA_LEVEL + height + 0.965, SIZE / 2);
    nextLayerSheet.visible = height > 0;
  }

  function setTideHeight(height, warning, held) {
    seaTarget = SEA_LEVEL + Math.max(0, height);
    tideWarning = !!warning;
    tideHeld = !!held;
    // A new layer means a new waterline, and the island has to be repainted to show it.
    if (Math.abs(height - waterLevel) > 0.001) {
      waterLevel = Math.max(0, height);
      dirty = true;
    }
  }

  /** Put the sea straight at its target, for a still frame. */
  function snapSea() {
    seaY = seaTarget;
    updateSea(0);
  }

  /** The loop drops the pixel ratio when frames get expensive; the still below keeps it sharp. */
  function setPixelRatio(ratio) {
    renderer.setPixelRatio(Math.max(1, Math.min(2, ratio)));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  function resize(width, height) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  /** False until the Beacon holds all six Sunshards. */
  function setBeaconPowered(next) {
    if (next === powered) return;
    powered = next;
    crystal.material.emissiveIntensity = powered ? 1.05 : 0.32;
    crystal.material.color.setHex(powered ? 0xfff6cf : 0xc8c2ae);
    haloMaterial.color.setHex(powered ? 0xffc86a : 0x8f9aa2);
    ringMaterial.opacity = powered ? 0.75 : 0.18;
    ringB.material.opacity = powered ? 0.45 : 0.1;
  }

  const underwater = () => camera.position.y < seaY - 0.15;

  function render(elapsed) {
    if (dirty) rebuild();

    // Surge: the Beacon's cone climbs, the light turns to alarm orange, and the whole frame shakes
    // a little harder as the clock runs out.
    if (surgeActive) {
      surgeColumn.rotation.y = elapsed * 1.8;
      surgeMaterial.opacity = 0.1 + surgeProgress * 0.2 + (Math.sin(elapsed * 8) + 1) * 0.035;
      beaconLight.color.setHex(0xff8a4c);
      beaconLight.intensity += Math.sin(elapsed * 15) * 0.5 + shake * 2;
      crystal.rotation.y = elapsed * 2.4;
    } else {
      beaconLight.color.setHex(0xffc466);
    }

    // A short decaying shake, applied after the loop has placed the camera and undone next frame.
    if (shake > 0.001) {
      camera.position.x += Math.sin(elapsed * 53) * shake * 0.32;
      camera.position.y += Math.cos(elapsed * 61) * shake * 0.26;
      camera.position.z += Math.sin(elapsed * 47 + 1.7) * shake * 0.32;
      shake = Math.max(0, shake * 0.86);
    }

    const under = underwater();
    if (under) {
      scene.fog.color.setHex(DEEP_FOG);
      scene.fog.near = 0.1;
      scene.fog.far = 42;
      renderer.setClearColor(DEEP_COLOR);
      sky.visible = false;
    } else {
      scene.fog.color.copy(fogColor);
      scene.fog.near = FOG_NEAR;
      scene.fog.far = FOG_FAR;
      renderer.setClearColor(fogColor);
      sky.visible = true;
    }

    // The shield ring breathes slowly, so it is noticed without becoming a second crosshair.
    if (shieldOn) shieldRingMaterial.opacity = 0.26 + (Math.sin(elapsed * 2.6) + 1) * 0.1;

    beacon.position.y = BEACON.y + Math.sin(elapsed * 1.3) * 0.35;
    crystal.rotation.y = elapsed * 0.8;
    ringA.rotation.set(elapsed * 0.6, elapsed * 0.4, 0);
    ringB.rotation.set(Math.PI / 2.5, elapsed * -0.5, elapsed * 0.3);
    beaconLight.intensity = (powered ? 3.4 : 1.1) + Math.sin(elapsed * 2.4) * 0.5;
    const haloPulse = Math.sin(elapsed * 1.7);
    halo.scale.setScalar(1 + haloPulse * 0.05);
    haloMaterial.opacity = (powered ? 0.14 : 0.05) + haloPulse * 0.025;

    // The glints breathe so they read as a sparkle rather than as a painted dot.
    glintMaterial.opacity = 0.34 + (Math.sin(elapsed * 3.1) + 1) * 0.16;
    // The picks rest in the hand with a small idle bob, and arc when the game reports a swing.
    const bob = Math.sin(elapsed * 2.2) * 0.008;
    if (tool.visible) {
      tool.position.y = -0.74 + bob + swingAmount * 0.14;
      tool.rotation.z = 0.62 - swingAmount * 0.95;
      tool.rotation.x = -0.12 - swingAmount * 0.25;
    }
    if (deepTool.visible) {
      deepTool.position.y = -0.74 + bob + swingAmount * 0.16;
      deepTool.rotation.z = 0.62 - swingAmount * 1.1;
      deepTool.rotation.x = -0.12 - swingAmount * 0.28;
    }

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
    setPixelRatio,
    resize,
    render,
    updateSea,
    updateEffects,
    clearEffects,
    setTideHeight,
    setStage,
    setNextLayer,
    snapSea,
    spawnDebris,
    spawnMelt,
    spawnScorePop,
    addShake,
    setSurge,
    riseSplash,
    setBeaconPowered,
    spawnHardenFlash,
    /** A burst of forge sparks at a point: the craft made something, and it shows. */
    spawnForgeSparks(x, y, z, color = 0xffcf72, count = 9) {
      spawnDebris(x, y, z, color, count, 2.8, 0.7);
    },
    /** A brighter halo for a high-grade ore coming free: Deepglass and Coldfire get their own light. */
    spawnOreFlash(x, y, z, color = 0x8fe0f0, tier = 3) {
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.5 + tier * 0.08, 0),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.5,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      mesh.position.set(x + 0.5, y + 0.55, z + 0.5);
      scene.add(mesh);
      flashes.push({ mesh, age: 0, life: 0.45 });
    },
    /** The Beacon answers the last shard: a column of amber sparks climbing the crystal's light. */
    beaconSurgePulse() {
      spawnDebris(BEACON.x, BEACON.y - 2.2, BEACON.z, 0xffcf72, 26, 6.5, 1.5);
      addShake(0.32);
    },
    /** The walker's swing, 0..1, set every frame by the game. */
    setSwing(amount) {
      swingAmount = Math.max(0, Math.min(1, Number(amount) || 0));
    },
    get swing() {
      return swingAmount;
    },
    /**
     * Put a tier of pick in the hand: 0 none, 1 Sunstone, 2 Deepglass. The older `setTool` boolean
     * is kept as a one-line wrapper for the staged scenes that predate the ladder.
     */
    setToolLevel(tier = 0) {
      const level = Math.max(0, Math.min(2, Math.floor(Number(tier) || 0)));
      tool.visible = level >= 1;
      deepTool.visible = level >= 2;
    },
    setTool(visible) {
      this.setToolLevel(visible ? 1 : 0);
    },
    /**
     * Show the crack stages on the block under the crosshair. `amount` is 0..1 within the current
     * break; `locked` paints it red because the block needs the Sunstone Pick.
     */
    setCrack(target, amount, locked = false) {
      crackAmount = Math.max(0, Math.min(1, amount || 0));
      if (!target || crackAmount <= 0.02) {
        crack.visible = false;
        return;
      }
      crack.visible = true;
      crack.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
      crack.scale.setScalar(0.86 + crackAmount * 0.2);
      crack.material.opacity = 0.22 + crackAmount * 0.68;
      crack.material.color.setHex(locked ? 0xff6a3c : 0xffe0a0);
    },
    get crackAmount() {
      return crackAmount;
    },
    /** Show the faint Shield ring at the walker's feet, and where the walker is. */
    setShield(x, y, z, active) {
      shieldOn = !!active;
      shieldRing.visible = shieldOn;
      shieldRing.position.set(x, y + 0.05, z);
    },
    /** The Shield breaking: a bright ring rushing out from the walker. */
    spawnShieldFlash(x, y, z) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xa8fff2,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.65, 36), material);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x, y, z);
      scene.add(ring);
      flashes.push({ mesh: ring, age: 0, life: 0.6 });
    },
    underwater,
    get seaLevel() {
      return seaY;
    },
    get waterLevel() {
      return waterLevel;
    },
    get tideTarget() {
      return seaTarget;
    },
    get powered() {
      return powered;
    },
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
export { SUNSHARD, SUNSTONE };
