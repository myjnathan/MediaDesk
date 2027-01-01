import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'

const KEY_FILE = '.event-grants-v1'
const KEY_BYTES = 32
const NONCE_BYTES = 12
const TAG_BYTES = 16
const pendingKeys = new Map<string, Promise<Buffer>>()

const hasCode = (err: unknown, code: string): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  (err as { code?: unknown }).code === code

async function readKey(keyPath: string): Promise<Buffer> {
  const fh = await open(keyPath, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const st = await fh.stat()
    if (!st.isFile()) throw new Error('Vault key must be a regular file')
    if (st.size !== KEY_BYTES) throw new Error('Vault key must be 32 bytes')
    if (process.platform === 'darwin' && (st.mode & 0o7777) !== 0o600) {
      throw new Error('Vault key mode must be 0600')
    }
    const key = await fh.readFile()
    if (key.length !== KEY_BYTES) throw new Error('Vault key must be 32 bytes')
    return key
  } finally {
    await fh.close()
  }
}

async function loadOrCreateKey(keyPath: string): Promise<Buffer> {
  try {
    return await readKey(keyPath)
  } catch (err) {
    if (!hasCode(err, 'ENOENT')) throw err
  }
  const generated = randomBytes(KEY_BYTES)
  try {
    const fh = await open(
      keyPath,
      constants.O_WRONLY |
        constants.O_CREAT |
        constants.O_EXCL |
        constants.O_NOFOLLOW,
      0o600,
    )
    try {
      await fh.writeFile(generated)
      await fh.chmod(0o600)
      return generated
    } finally {
      await fh.close()
    }
  } catch (err) {
    if (!hasCode(err, 'EEXIST')) throw err
    return await readKey(keyPath)
  }
}

async function getKey(keyPath: string): Promise<Buffer> {
  const inflight = pendingKeys.get(keyPath)
  if (inflight !== undefined) return inflight
  const pending = loadOrCreateKey(keyPath)
  pendingKeys.set(keyPath, pending)
  try {
    return await pending
  } finally {
    if (pendingKeys.get(keyPath) === pending) pendingKeys.delete(keyPath)
  }
}

export async function localVault(
  folder: string,
): Promise<{ seal: (plain: string) => string; open: (ticket: string) => string }> {
  const key = await getKey(join(folder, KEY_FILE))

  const seal = (plain: string): string => {
    const nonce = randomBytes(NONCE_BYTES)
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES })
    const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return Buffer.concat([nonce, tag, ciphertext]).toString('base64url')
  }

  const openTicket = (ticket: string): string => {
    if (!/^[A-Za-z0-9_-]+$/.test(ticket)) throw new Error('Invalid ticket')
    const raw = Buffer.from(ticket, 'base64url')
    if (raw.toString('base64url') !== ticket || raw.length < NONCE_BYTES + TAG_BYTES) {
      throw new Error('Invalid ticket')
    }
    const nonce = raw.subarray(0, NONCE_BYTES)
    const tag = raw.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES)
    const ciphertext = raw.subarray(NONCE_BYTES + TAG_BYTES)
    const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES })
    decipher.setAuthTag(tag)
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
    return plain.toString('utf8')
  }

  return { seal, open: openTicket }
}
