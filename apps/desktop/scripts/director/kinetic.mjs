/** Offline, fixed-scene animation. Only data fields cross into the frame worker. */
import { writeFile } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'

const stage = join(import.meta.dirname.replace(/\.asar(?=\/)/, '.asar.unpacked'), 'kinetic-scene.mjs')

function normalize({ prompt, seconds, camera, seed }) {
  if (typeof prompt !== 'string' || !prompt.trim() || Array.from(prompt).length > 16 ||
      !Number.isInteger(seconds) || seconds < 1 || seconds > 5 ||
      !Number.isInteger(seed) || seed < 0 || seed > 2147483647 ||
      !['orbit', 'flyby', 'chase', 'portal'].includes(camera)) throw Error('invalid shot')
  return { prompt, seconds, camera, seed }
}

/**
 * @param options Director job, previously verified local source, private scratch directory and managed child launcher.
 * @returns A promise that settles after the silent output has been encoded. The director verifies and publishes it.
 */
export async function renderKinetic({ job, source, output, tmp, signal, progress, child, ff }) {
  signal.throwIfAborted()
  const hybrid = job.engine === 'hybrid'
  if (!hybrid && job.engine !== 'code') throw Error('invalid engine')
  if (hybrid ? typeof source !== 'string' || !isAbsolute(source) || !/\.mp4$/i.test(source) : source != null)
    throw Error('invalid source')
  if (!Array.isArray(job.shots) || !job.shots.length || job.shots.length > 6) throw Error('invalid shots')
  const shots = job.shots.map(normalize)
  const frames = shots.reduce((n, s) => n + 24 * s.seconds, 0)
  const flags = ['-v', 'error', '-xerror', '-nostdin', '-n']
  await writeFile(join(tmp, 'film.json'), JSON.stringify({ shots, hybrid }), { flag: 'wx', mode: 0o600 })
  if (hybrid) {
    await child(ff, [...flags, '-ss', '4', '-protocol_whitelist', 'file', '-f', 'mov', '-i', source,
      '-t', '4', '-vf', 'fps=24,scale=432:768', '-an', '-q:v', '2', '-start_number', '0',
      'source-%d.jpg'], tmp, signal)
  }
  await child(process.execPath, [stage], tmp, signal, 350000, progress)
  await child(ff, [...flags, '-framerate', '24', '-start_number', '0', '-i', 'frame-%d.jpg',
    '-frames:v', String(frames), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-crf', '16',
    '-maxrate', '7M', '-bufsize', '7M', '-movflags', '+faststart', output], tmp, signal, 90000)
}
