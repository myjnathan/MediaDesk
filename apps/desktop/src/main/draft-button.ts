// Only the creator window owns this capability. No renderer supplied selectors,
// coordinates, protocol commands, scripts or arbitrary navigation.
interface Inspector {
  isAttached():boolean;
  attach(version:string):void;
  detach():void;
  sendCommand(method:string,params?:Record<string,unknown>):Promise<unknown>;
}
interface NodeView {
  ignored:boolean;
  role?:{value:string};
  name?:{value:string};
  properties?:Array<{name:string;value:{value:unknown}}>;
  backendDOMNodeId?:number;
}
function draftOnly(node:NodeView){
  return !node.ignored&&node.role?.value==="button"&&node.name?.value==="暂存离开"&&
    !node.properties?.some(p=>p.name==="disabled"&&p.value.value);
}

export async function clickDraftOnly(page:{getURL():string;debugger?:Inspector}){
  const inspector=page.debugger;
  const allowed=()=>new URL(page.getURL()).origin==="https://creator.xiaohongshu.com"&&
    new URL(page.getURL()).pathname==="/publish/publish";
  if(!inspector||inspector.isAttached()||!allowed())return false;
  inspector.attach("1.3");
  try{
    const {nodes}=await inspector.sendCommand("Accessibility.getFullAXTree") as {nodes:NodeView[]};
    const targets=nodes.filter(draftOnly);
    if(targets.length!==1||!targets[0].backendDOMNodeId||!allowed())return false;
    const {object}=await inspector.sendCommand("DOM.resolveNode",{backendNodeId:targets[0].backendDOMNodeId}) as {object:{objectId?:string}};
    if(!object.objectId)return false;
    const result=await inspector.sendCommand("Runtime.callFunctionOn",{
      objectId:object.objectId,returnByValue:true,
      functionDeclaration:`function(){
        if(location.origin!=="https://creator.xiaohongshu.com"||location.pathname!=="/publish/publish"||
          !this.isConnected||this.disabled||this.getAttribute("aria-disabled")==="true"||!this.getClientRects().length)return false;
        const label=(this.getAttribute("aria-label")||this.innerText||this.textContent||"").replace(/\\s+/g,"");
        if(!label.includes("暂存离开")||label.includes("发布")||this.type==="submit"&&this.form)return false;
        this.click();return true;
      }`
    }) as {result?:{value?:boolean}};
    return result.result?.value===true;
  }finally{inspector.detach()}
}
