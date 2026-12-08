// Electron-backed logo sampling. nativeImage decodes every format the app can
// import; its PNG output is then decoded by the pure core decoder so the main
// process, unit tests and the E2E sampler all read identical canonical RGBA.
import {
  decodePngToRgba,
  type RgbaImage,
} from "../../../../packages/core/src/studio/brand-kit-png.ts";

const SAMPLE_MAX_EDGE = 64;

export interface NativeImageLike {
  isEmpty?(): boolean;
  getSize(): { width: number; height: number };
  resize(options: {
    width: number;
    height: number;
    quality?: "good" | "better" | "best";
  }): NativeImageLike;
  toPNG(): Buffer;
}

export interface NativeImageModule {
  createFromBuffer(buffer: Buffer): NativeImageLike;
}

export function createElectronImageSampler(
  nativeImage: NativeImageModule,
): (bytes: Uint8Array) => Promise<RgbaImage> {
  return async (bytes) => {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
      throw new Error("logo image bytes are empty");
    }
    let image = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (typeof image.isEmpty === "function" && image.isEmpty()) {
      throw new Error("logo image could not be decoded");
    }
    const size = image.getSize();
    if (size.width <= 0 || size.height <= 0) throw new Error("logo image has no pixels");
    const longest = Math.max(size.width, size.height);
    if (longest > SAMPLE_MAX_EDGE) {
      const scale = SAMPLE_MAX_EDGE / longest;
      image = image.resize({
        width: Math.max(1, Math.round(size.width * scale)),
        height: Math.max(1, Math.round(size.height * scale)),
        quality: "good",
      });
    }
    return decodePngToRgba(image.toPNG());
  };
}
