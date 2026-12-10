/**
 * In-memory GLB parsing for the bundled VRM and VRMA files.
 *
 * glTF embeds its textures as `blob:` URLs, and three's GLTFLoader prefers
 * `ImageBitmapLoader`, whose `fetch()` call is blocked by `connect-src 'none'`.
 * Hiding `createImageBitmap` for the synchronous parser setup makes the loader
 * fall back to `TextureLoader` (`<img src="blob:...">`), which the CSP's
 * `img-src ... blob:` allows and which performs no network request.
 */
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin } from "@pixiv/three-vrm";
import {
  VRMAnimationLoaderPlugin,
  type VRMAnimation,
} from "@pixiv/three-vrm-animation";

type ImageBitmapScope = typeof globalThis & {
  createImageBitmap?: typeof createImageBitmap;
};

function parseError(event: unknown): Error {
  if (event instanceof Error) return event;
  if (typeof event === "object" && event !== null && "message" in event) {
    return new Error(String((event as { message: unknown }).message));
  }
  return new Error("Muse glTF parse failed");
}

function withoutImageBitmap<T>(run: () => T): T {
  const scope = globalThis as ImageBitmapScope;
  const original = scope.createImageBitmap;
  try {
    Reflect.defineProperty(scope, "createImageBitmap", {
      configurable: true,
      writable: true,
      value: undefined,
    });
  } catch (error) {
    void error;
    return run();
  }
  try {
    return run();
  } finally {
    try {
      Reflect.defineProperty(scope, "createImageBitmap", {
        configurable: true,
        writable: true,
        value: original,
      });
    } catch (error) {
      // The loader is already built; texture decoding still works through <img>.
      void error;
    }
  }
}

function parseGlb(buffer: ArrayBuffer, configure: (loader: GLTFLoader) => void): Promise<GLTF> {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    configure(loader);
    withoutImageBitmap(() => {
      loader.parse(buffer, "", resolve, (event) => reject(parseError(event)));
    });
  });
}

export function parseVRM(buffer: ArrayBuffer): Promise<GLTF> {
  return parseGlb(buffer, (loader) => {
    loader.register((parser) => new VRMLoaderPlugin(parser));
  });
}

export function parseVRMAnimations(buffer: ArrayBuffer): Promise<VRMAnimation[]> {
  return parseGlb(buffer, (loader) => {
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
  }).then((gltf) => {
    const animations = gltf.userData.vrmAnimations;
    if (!Array.isArray(animations) || animations.length === 0) {
      throw new Error("VRMA file contains no VRMC_vrm_animation clip");
    }
    return animations as VRMAnimation[];
  });
}
