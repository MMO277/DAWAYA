import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Blender hospital models (public/models/hospital, 24 GLBs, meshopt+webp).
 * Loaded lazily and sequentially only when the hospital game opens, so the
 * rest of Dawaya never pays for them and a phone is not hit with 24 parallel
 * downloads/parses. Each model is fetched once and cloned per placement.
 * Fronts face -Z in glTF space (Blender -Y); beds run head -X to foot +X.
 */
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<THREE.Group>>();
let queue: Promise<void> = Promise.resolve();

const base = (): string => {
  const b = import.meta.env.BASE_URL || './';
  return b.endsWith('/') ? b : `${b}/`;
};

function load(name: string): Promise<THREE.Group> {
  const hit = cache.get(name);
  if (hit) return hit;
  const p = new Promise<THREE.Group>((resolve, reject) => {
    // Sequential queue: one model at a time, idle-friendly on mobile.
    queue = queue.then(
      () =>
        new Promise<void>((done) => {
          loader.load(
            `${base()}models/hospital/${name}.glb`,
            (gltf) => { resolve(gltf.scene as THREE.Group); done(); },
            undefined,
            (err) => { reject(err); done(); },
          );
        }),
    );
  });
  cache.set(name, p);
  return p;
}

export interface BlenderPlacement {
  x: number; z: number; rotY?: number; scale?: number;
  /** Hide these placeholder objects once the real model arrives. */
  replaces?: THREE.Object3D[];
}

export function placeBlenderModel(
  parent: THREE.Object3D,
  name: string,
  at: BlenderPlacement,
): void {
  const holder = new THREE.Group();
  holder.position.set(at.x, 0, at.z);
  holder.rotation.y = at.rotY ?? 0;
  if (at.scale) holder.scale.setScalar(at.scale);
  holder.name = `blender:${name}`;
  parent.add(holder);
  void load(name)
    .then((scene) => {
      const model = scene.clone(true);
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      holder.add(model);
      at.replaces?.forEach((o) => { o.visible = false; });
    })
    .catch(() => { /* placeholder stays visible if a model fails */ });
}
