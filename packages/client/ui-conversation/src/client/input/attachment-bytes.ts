/** Each Alca project uses a separate persistent Electron Session (including IndexedDB). */
const STORE = 'files'

async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('alca.draft-attachments', 1)
    opening.onupgradeneeded = () => { opening.result.createObjectStore(STORE) }
    opening.onerror = () => reject(opening.error)
    opening.onblocked = () => {
      opening.onsuccess = () => opening.result.close()
      reject(new Error('无法打开本机附件库'))
    }
    opening.onsuccess = () => resolve(opening.result)
  })
}

async function run<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode, { durability: 'strict' })
      const request = operation(tx.objectStore(STORE))
      tx.onabort = () => reject(tx.error)
      tx.oncomplete = () => resolve(request.result)
    })
  } finally {
    db.close()
  }
}

/** IndexedDB commits the bytes of each slice without loading all files into the JS heap.
 * Slicing to a plain Blob also strips the browser's path-backed File metadata. */
export const attachmentBytes = {
  async save(session: string, key: string, file: File, current: () => boolean): Promise<void> {
    await run('readwrite', (store) => {
      if (!current()) throw new Error('附件已移除')
      const data = file.slice()
      return store.put({ data, name: file.name, type: file.type, modified: file.lastModified, size: file.size }, [session, key])
    })
  },

  async read(session: string, key: string): Promise<File> {
    const row = await run('readonly', store => store.get([session, key]))
    if (!row || !(row.data instanceof Blob) || row.data.size !== row.size
      || typeof row.type !== 'string' || typeof row.name !== 'string' || !Number.isSafeInteger(row.modified)) {
      throw new Error('本机附件缺失或已损坏')
    }
    return new File([row.data], row.name, { type: row.type, lastModified: row.modified })
  },

  async remove(session: string, key: string): Promise<void> {
    await run('readwrite', store => store.delete([session, key]))
  },
}
