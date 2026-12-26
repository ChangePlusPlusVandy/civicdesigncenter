// Draws the still meshes inside it as a few merged meshes (batch.ts): one per
// look, not one per part. After every render of its children it checks
// whether anything it merged changed (a new building, a level, a colour)
// and merges again only then. The parts themselves stay in the scene,
// hidden, so React keeps owning them and taps still find them.
//
// Anything that moves on its own must sit under an object with
// `userData.live` set (batch.ts BatchFlags): it is drawn as before. A child
// that stops moving calls useBatchRefresh()() (batchContext.ts) to be merged
// on the next frame.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  type Group,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import {
  type BatchOptions,
  collectPieces,
  groupPieces,
  mergePieces,
  sameSignature,
  signatureOf,
  tintedMaterial,
} from "./batch";
import { BatchContext } from "./batchContext";
import { requestShadowRedraw } from "./renderLoop";

const noRaycast = () => {};

interface BatchState {
  merged: Mesh[];
  skip: Set<Object3D>;
  hidden: Set<Object3D>;
  signature: number[];
}

function show(object: Object3D, visible: boolean) {
  object.visible = visible;
  // Hidden parts need no world matrix every frame; the batch works out
  // their transforms itself (collectPieces).
  object.matrixWorldAutoUpdate = visible;
}

export function StaticBatch({
  children,
  transparent = false,
}: {
  children: ReactNode;
} & BatchOptions) {
  const get = useThree((state) => state.get);
  const root = useRef<Group>(null);
  const state = useRef<BatchState>({
    merged: [],
    skip: new Set(),
    hidden: new Set(),
    signature: [],
  });
  const dirty = useRef(false);

  const clear = useCallback(() => {
    const s = state.current;
    for (const mesh of s.merged) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    s.merged = [];
    s.skip.clear();
    for (const object of s.hidden) show(object, true);
    s.hidden.clear();
  }, []);

  const sync = useCallback(() => {
    const group = root.current;
    if (!group) return;
    const s = state.current;
    const options = { transparent };
    const pieces = collectPieces(group, options, s.skip, s.hidden);
    const signature = signatureOf(pieces);
    if (sameSignature(signature, s.signature)) return;
    clear();
    s.signature = signature;
    for (const [key, group_] of groupPieces(pieces)) {
      // One piece alone gains nothing from merging.
      if (group_.length < 2) continue;
      const first = group_[0]!.mesh;
      const source = first.material as MeshStandardMaterial;
      const tinted = key.startsWith("look:");
      const mesh = new Mesh(
        mergePieces(group_, tinted),
        tinted ? tintedMaterial(source) : source,
      );
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.renderOrder = first.renderOrder;
      mesh.frustumCulled = first.frustumCulled;
      mesh.layers.mask = first.layers.mask;
      // Taps go to the hidden parts, as before.
      mesh.raycast = noRaycast;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      s.merged.push(mesh);
      s.skip.add(mesh);
      for (const { mesh: part } of group_) {
        show(part, false);
        s.hidden.add(part);
      }
    }
    requestShadowRedraw(get);
  }, [clear, get, transparent]);

  // After every render of the children (their meshes are in place by now).
  useLayoutEffect(() => {
    sync();
  });

  useFrame(() => {
    if (!dirty.current) return;
    dirty.current = false;
    sync();
  });

  useEffect(
    () => () => {
      clear();
      state.current.signature = [];
    },
    [clear],
  );

  const refresh = useMemo(
    () => () => {
      dirty.current = true;
      get().invalidate();
    },
    [get],
  );

  return (
    <group ref={root} userData-batchRoot>
      <BatchContext.Provider value={refresh}>{children}</BatchContext.Provider>
    </group>
  );
}
