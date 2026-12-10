/**
 * Deterministic, seeded fleece DataTextures. A crisp 256x256 isotropic
 * fur-strand density map is splatted from thousands of tiny circular tufts so
 * it tiles seamlessly with no directional stripes, then read as the shell
 * alphaMap and the plush bump/roughness map. A decimal PRNG keeps it
 * byte-for-byte reproducible; no literal colours live here.
 */
import * as THREE from "three";

const FUR_TEXTURE_SIZE = 256;
const FUR_REPEAT = 5;
const BUMP_SEED = 20261210;
const ALPHA_SEED = 88675123;
const BUMP_DOTS = 6200;
const ALPHA_DOTS = 7800;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 1831565813) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Splat smooth round tufts onto a wrapped density buffer. Every tuft is
 * mirrored across the texture edges, so the result repeats without a seam.
 */
function splatTufts(seed: number, dotCount: number): Float32Array {
  const rand = mulberry32(seed);
  const density = new Float32Array(FUR_TEXTURE_SIZE * FUR_TEXTURE_SIZE);
  for (let dot = 0; dot < dotCount; dot += 1) {
    const centerX = rand() * FUR_TEXTURE_SIZE;
    const centerY = rand() * FUR_TEXTURE_SIZE;
    const radius = 0.62 + rand() * 1.15;
    const strength = 0.42 + rand() * 0.58;
    const reach = Math.ceil(radius);
    const baseX = Math.floor(centerX);
    const baseY = Math.floor(centerY);
    for (let offsetY = -reach; offsetY <= reach; offsetY += 1) {
      for (let offsetX = -reach; offsetX <= reach; offsetX += 1) {
        const distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY) / radius;
        if (distance >= 1) continue;
        const falloff = (1 - distance * distance) ** 2;
        const x = (((baseX + offsetX) % FUR_TEXTURE_SIZE) + FUR_TEXTURE_SIZE) % FUR_TEXTURE_SIZE;
        const y = (((baseY + offsetY) % FUR_TEXTURE_SIZE) + FUR_TEXTURE_SIZE) % FUR_TEXTURE_SIZE;
        const index = y * FUR_TEXTURE_SIZE + x;
        const value = density[index] + falloff * strength;
        density[index] = value > 1 ? 1 : value;
      }
    }
  }
  return density;
}

function densityToTexture(density: Float32Array): THREE.DataTexture {
  const data = new Uint8Array(density.length * 4);
  for (let index = 0; index < density.length; index += 1) {
    const value = Math.round(Math.min(1, density[index] * 1.35) * 255);
    const offset = index * 4;
    data[offset] = value;
    data[offset + 1] = value;
    data[offset + 2] = value;
    data[offset + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, FUR_TEXTURE_SIZE, FUR_TEXTURE_SIZE, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(FUR_REPEAT, FUR_REPEAT);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Fine fleece bump/roughness: isotropic tufts, no directional stripes. */
export function createFurBumpTexture(): THREE.DataTexture {
  return densityToTexture(splatTufts(BUMP_SEED, BUMP_DOTS));
}

/** Shell alpha density: denser, crisper tufts for the wispy outer tips. */
export function createFurAlphaTexture(): THREE.DataTexture {
  return densityToTexture(splatTufts(ALPHA_SEED, ALPHA_DOTS));
}
