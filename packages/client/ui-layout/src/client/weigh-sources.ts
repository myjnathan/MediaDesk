export type Source={ name:string;note:string;vote:'A'|'B'|'both' }
export function weigh(rows:Source[]){
  const groups=new Map<string,Set<string>>()
  for(const row of rows){
    const name=row.name.normalize('NFKC').trim().toLowerCase()
    if(!name||!row.note.trim())continue
    const group=groups.get(name)??new Set<string>()
    group.add(row.vote)
    groups.set(name,group)
  }
  let a=0,b=0
  const conflicts:string[]=[]
  for(const [name,group] of groups){
    if(group.size>1){conflicts.push(name);continue}
    if(group.has('A'))a++
    if(group.has('B'))b++
  }
  const decision=!a&&!b?'依据不足，先补充独立来源':a===b?'支持数相同，建议找不同视角交叉验证':a>b?'优先试 A':'优先试 B'
  return { a,b,conflicts,decision }
}
