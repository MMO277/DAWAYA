import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils';

/**
 * Loader for the CC0 models in public/models (see public/models/LICENCES.md).
 *
 * Characters are Quaternius' animated pack: rigged, ~1.8 m tall, origin at the
 * feet, facing +Z, with Idle / Walk / Run / Sit clips. Furniture is Quaternius'
 * house interior pack, modelled in metres.
 *
 * Everything is fetched once and cloned per instance, so twenty beds cost one
 * download. The loader is fire-and-forget: the scene is built immediately with
 * its placeholder and the model swaps in when it arrives.
 */

const loader = new GLTFLoader();
const cache = new Map<string, Promise<GLTF>>();

const assetBase = (): string => {
  const base = import.meta.env.BASE_URL || './';
  return base.endsWith('/') ? base : `${base}/`;
};

const url = (kind: 'chars' | 'props', file: string) => `${assetBase()}models/${kind}/${file}.glb`;

function load(kind: 'chars' | 'props', file: string): Promise<GLTF> {
  const key = `${kind}/${file}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const promise = new Promise<GLTF>((resolve, reject) => {
    loader.load(
      url(kind, file),
      (gltf) => resolve(gltf),
      undefined,
      (err) => reject(err),
    );
  });
  cache.set(key, promise);
  return promise;
}

export type CharacterState = 'idle' | 'walk' | 'run' | 'sit';

export interface CharacterHandle {
  root: THREE.Group;
  state: CharacterState;
  /** Small procedural idle on top of a held pose, so a seated or lying
   * character breathes instead of standing still like a mannequin. */
  breathe: boolean;
  setState: (state: CharacterState) => void;
  /** Hold one clip at a fixed point of its timeline, for a static pose. */
  pose: (clipName: string, atFraction: number) => boolean;
  update: (dt: number) => void;
}

function pickClip(clips: THREE.AnimationClip[], wanted: string[]): THREE.AnimationClip | null {
  for (const want of wanted) {
    const exact = clips.find((c) => c.name.toLowerCase() === want);
    if (exact) return exact;
    const starts = clips.find((c) => c.name.toLowerCase().startsWith(want));
    if (starts) return starts;
  }
  return null;
}

// Skin tones for the cast. One flat tone for everyone made the whole hospital
// look like one family, so each spawned character takes the next tone from this
// spread instead.
const SKIN_TONES = [0xf2d0b0, 0xe4b18a, 0xd09668, 0xb8784a, 0x925c38, 0x6d4429, 0x4a2c1b];
let nextSkinVariant = 0;

/**
 * Builds one animated character from a pack model. `name` is a file in
 * public/models/chars without the .glb extension.
 */
export function spawnCharacter(name: string): CharacterHandle {
  const skinVariant = nextSkinVariant++;
  const root = new THREE.Group();
  let pendingPose: { name: string; at: number } | null = null;
  let applyPose: ((name: string, at: number) => boolean) | null = null;
  const handle: CharacterHandle = {
    pose: (name2, at) => {
      if (applyPose) return applyPose(name2, at);
      pendingPose = { name: name2, at };
      return true;
    },
    root,
    state: 'idle',
    breathe: false,
    setState: (state) => {
      if (handle.state === state) return;
      handle.state = state;
      // A character can be asked to sit before its GLB has arrived, which is
      // what happens to the patients placed in the scene builder. Remember the
      // request and play it once the clips exist, instead of dropping it.
      if (!modelReady) return;
      playState(state);
    },
    update: (dt) => mixer.update(dt),
  };

  const actions: Partial<Record<CharacterState, THREE.AnimationAction>> = {};
  let mixer: THREE.AnimationMixer = new THREE.AnimationMixer(root);
  let modelReady = false;
  const playState = (state: CharacterState) => {
    const next = actions[state];
    if (!next) return;
    Object.values(actions).forEach((a) => {
      if (a && a !== next) a.fadeOut(0.2);
    });
    next.reset().fadeIn(0.2).play();
    if (state === 'sit') {
      // SitDown is a one-shot: played on repeat the character bobs up and
      // down forever. Hold the final seated frame instead.
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    }
  };

  void load('chars', name)
    .then((gltf) => {
      const model = cloneSkinned(gltf.scene) as THREE.Group;
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = false;
          mesh.frustumCulled = false;
        }
      });
      // Normalise every character to 1.75 m with the feet on the floor, so all
      // the packs and all the roles stand at the same scale in the same rooms.
      const box = new THREE.Box3().setFromObject(model);
      const height = Math.max(0.1, box.max.y - box.min.y);
      const factor = 1.75 / height;
      model.scale.setScalar(factor);
      model.position.y = -box.min.y * factor;
      tameMaterials(model);
      reskinCharacter(model, skinVariant);
      root.add(model);
      mixer = new THREE.AnimationMixer(model);
      const bones: { torso?: THREE.Object3D; head?: THREE.Object3D; neck?: THREE.Object3D } = {};
      model.traverse((obj) => {
        const n = obj.name;
        if (n === 'Torso') bones.torso = obj;
        else if (n === 'Head') bones.head = obj;
        else if (n === 'Neck') bones.neck = obj;
      });
      const base = new Map<THREE.Object3D, THREE.Euler>();
      let phase = Math.random() * Math.PI * 2;
      handle.update = (dt) => {
        mixer.update(dt);
        if (!handle.breathe) return;
        // The mixer rewrites the skeleton every frame, so the offsets sit on
        // top of whatever pose is being held.
        [bones.torso, bones.head, bones.neck].forEach((b) => {
          if (b && !base.has(b)) base.set(b, b.rotation.clone());
        });
        phase += dt;
        const b0 = bones.torso && base.get(bones.torso);
        if (bones.torso && b0) bones.torso.rotation.set(b0.x + Math.sin(phase * 1.35) * 0.02, b0.y, b0.z);
        const h0 = bones.head && base.get(bones.head);
        if (bones.head && h0) {
          bones.head.rotation.set(h0.x + Math.sin(phase * 1.35 + 0.5) * 0.012, h0.y + Math.sin(phase * 0.37) * 0.16, h0.z);
        }
        const n0 = bones.neck && base.get(bones.neck);
        if (bones.neck && n0) bones.neck.rotation.set(n0.x + Math.sin(phase * 1.35 + 0.9) * 0.008, n0.y, n0.z);
      };
      const clips = gltf.animations || [];
      const map: Array<[CharacterState, string[]]> = [
        ['idle', ['idle', 'idleanimation']],
        ['walk', ['walk', 'walking']],
        ['run', ['run', 'running']],
        ['sit', ['sit', 'sitdown', 'sitting']],
      ];
      for (const [state, wanted] of map) {
        const clip = pickClip(clips, wanted);
        if (clip) actions[state] = mixer.clipAction(clip);
      }
      applyPose = (clipName, at) => {
        const clip = clips.find((c) => c.name.toLowerCase() === clipName.toLowerCase());
        if (!clip) return false;
        Object.values(actions).forEach((a) => a && a.stop());
        const act = mixer.clipAction(clip);
        act.reset();
        act.play();
        act.paused = true;
        act.time = clip.duration * Math.min(1, Math.max(0, at));
        mixer.update(0);
        return true;
      };
      modelReady = true;
      const wanted = actions[handle.state] ? handle.state : actions.idle ? 'idle' : null;
      if (wanted) {
        handle.state = wanted;
        playState(wanted);
      } else {
        const start = Object.values(actions)[0];
        if (start) start.play();
      }
      // The placeholder was already in the scene; the model simply appears.
      root.userData.modelLoaded = true;
      if (pendingPose) {
        applyPose(pendingPose.name, pendingPose.at);
        pendingPose = null;
      }
    })
    .catch(() => {
      // Keep the placeholder silhouette if the model cannot be fetched.
    });

  return handle;
}

/**
 * Adds a static prop (furniture) to a parent at a position, in metres.
 * Resolves to the loaded object so callers can adjust it, and does nothing if
 * the file is missing.
 */
/** The packs ship every material at metalness 0.4; indoors, with no environment
 * behind it, that reads as a black box. Take the metal down and the roughness up
 * so painted furniture looks painted. */
function tameMaterials(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach((mat) => {
      const std = mat as THREE.MeshStandardMaterial;
      if (!std || !(std as unknown as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial) return;
      std.metalness = Math.min(std.metalness ?? 0, 0.12);
      std.roughness = Math.max(std.roughness ?? 1, 0.58);
      std.envMapIntensity = 0.9;
      // Several pieces are authored near-black (the couches especially), which
      // indoors reads as a shipping container beside a pale wall. Lift the
      // darkest fabrics towards a neutral upholstery grey.
      if (std.color) {
        const lum = 0.2126 * std.color.r + 0.7152 * std.color.g + 0.0722 * std.color.b;
        if (lum < 0.1) std.color.lerp(new THREE.Color(0xc3ccd8), 0.5);
      }
      // Atlas-textured skin/face materials were rendering black: the base colour
      // multiplies the map, so force it white and let the texture carry the tone.
      // Any atlas-textured material: the base colour multiplies the map, and these
      // packs ship dark base colours, which rendered the face black. Let the
      // texture carry the tone.
      if (std.map) {
        std.color.setHex(0xffffff);
      }
      std.needsUpdate = true;
    });
  });
}


/**
 * The character atlases rendered the face black no matter what the base colour
 * was, so the model is re-skinned outright: a flat low-poly look with an
 * explicit skin tone on the head and clean clothing colours on the body.
 */
function reskinCharacter(model: THREE.Object3D, variant = 0): void {
  const meshes: THREE.Mesh[] = [];
  model.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
  });
  if (!meshes.length) return;
  let head: THREE.Mesh | null = null;
  let bestY = -Infinity;
  for (const mesh of meshes) {
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    if (!box) continue;
    const midY = (box.min.y + box.max.y) / 2;
    if (midY > bestY) {
      bestY = midY;
      head = mesh;
    }
  }
  const skinTone = SKIN_TONES[Math.abs(variant) % SKIN_TONES.length];
  const skin = new THREE.MeshStandardMaterial({ color: skinTone, roughness: 0.78, metalness: 0, vertexColors: false });
  const clothLight = new THREE.MeshStandardMaterial({ color: 0xe4ecf4, roughness: 0.82, metalness: 0, vertexColors: false });
  const clothDark = new THREE.MeshStandardMaterial({ color: 0x2f4a63, roughness: 0.85, metalness: 0, vertexColors: false });
  const hair = new THREE.MeshStandardMaterial({ color: 0x3a2a21, roughness: 0.9, metalness: 0, vertexColors: false });
  meshes.forEach((mesh, index) => {
    if (mesh === head) mesh.material = skin;
    else if (index % 5 === 0) mesh.material = hair;
    else mesh.material = index % 2 === 0 ? clothLight : clothDark;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.flatShading = false;
    mat.vertexColors = false;
    mat.needsUpdate = true;
  });
}

export function placeProp(
  parent: THREE.Object3D,
  file: string,
  opts: {
    x: number;
    y?: number;
    z: number;
    rotY?: number;
    scale?: number | [number, number, number];
    castShadow?: boolean;
    /** Author scale of the pack; the house interior props come in at ~2x life size. */
    unit?: number;
    /** Sit the model on the floor instead of at its own origin (default true). */
    drop?: boolean;
    /** Flat colour for the whole piece, for the packs' near-black fabrics. */
    tint?: number;
  },
): void {
  void load('props', file)
    .then((gltf) => {
      const obj = gltf.scene.clone(true);
      obj.position.set(opts.x, opts.y ?? 0, opts.z);
      obj.rotation.y = opts.rotY ?? 0;
      const unit = opts.unit ?? 0.5;
      if (Array.isArray(opts.scale)) {
        obj.scale.set(opts.scale[0] * unit, opts.scale[1] * unit, opts.scale[2] * unit);
      } else {
        obj.scale.setScalar((typeof opts.scale === 'number' ? opts.scale : 1) * unit);
      }
      if (opts.drop !== false) {
        // Pack origins sit at the centre of the model, so drop it onto the floor.
        const box = new THREE.Box3().setFromObject(obj);
        obj.position.y -= box.min.y;
      }
      tameMaterials(obj);
      if (opts.tint !== undefined) {
        obj.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((mat) => {
            const std = mat as THREE.MeshStandardMaterial;
            if (std && std.color) {
              std.color.setHex(opts.tint as number);
              std.needsUpdate = true;
            }
          });
        });
      }
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = opts.castShadow ?? true;
          mesh.receiveShadow = true;
        }
      });
      parent.add(obj);
    })
    .catch(() => {
      /* missing prop: the room simply stays as it is */
    });
}

/** Preloads the character models so the first frame of the game already has people. */
export function preloadCharacters(names: string[]): void {
  names.forEach((n) => void load('chars', n).catch(() => {}));
}
