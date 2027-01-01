import { useEffect, useState } from 'react'
import { loadBook } from './edition-book.ts'

function read() {
  try { return loadBook() } catch { return undefined }
}

/** @param visible - Subscribe only while the corresponding overview is open.
 * @returns One ledger snapshot shared by all rows of this overview.
 */
export function useEditionBook(visible:boolean) {
  const [book,show]=useState(()=>visible?read():undefined)
  useEffect(()=>{
    if(!visible)return
    const sync=()=>{ show(read()) }
    window.addEventListener('storage',sync)
    window.addEventListener('alca:edition-book',sync)
    sync()
    return ()=>{
      window.removeEventListener('storage',sync)
      window.removeEventListener('alca:edition-book',sync)
    }
  },[visible])
  return visible?book:undefined
}
