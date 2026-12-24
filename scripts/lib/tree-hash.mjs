import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir, readlink } from "node:fs/promises";
import path from "node:path";

export async function hashTree(directory) {
  const hash = createHash("sha256");
  let files = 0;
  let bytes = 0;
  const walk = async (dir, rel) => {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      const file = path.join(dir, entry.name);
      const name = `${rel}/${entry.name}`;
      const info = await lstat(file);
      if (info.isSymbolicLink()) {
        hash.update(`L\0${name}\0${await readlink(file)}\n`);
      } else if (info.isDirectory()) {
        hash.update(`D\0${name}\n`);
        await walk(file, name);
      } else if (info.isFile()) {
        const content = createHash("sha256");
        for await (const chunk of createReadStream(file)) content.update(chunk);
        hash.update(`F\0${name}\0${info.size}\0${content.digest("hex")}\n`);
        files += 1;
        bytes += info.size;
      } else {
        hash.update(`O\0${name}\0${info.mode}\n`);
      }
    }
  };
  await walk(directory, "");
  return { sha256: hash.digest("hex"), files, bytes };
}
