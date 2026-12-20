import {Readability} from "@mozilla/readability";

// Run only in an isolated world. Never transfer DOM, form values or markup.
export function extract(){
  const doc=document.implementation.createHTMLDocument(document.title.slice(0,160));
  const article=doc.createElement("article");
  doc.body.append(article);
  let remaining=64000;
  for(const el of document.querySelectorAll<HTMLElement>("h1,h2,h3,p,li,pre,blockquote")){
    if(!remaining)break;
    if(el.closest("nav,aside,footer,form,[contenteditable],[hidden],[aria-hidden=true]")||
       !el.getClientRects().length||el.querySelector("input,textarea,select,[contenteditable],p,li"))continue;
    const text=el.innerText.trim().slice(0,remaining);
    if(!text)continue;
    const p=doc.createElement("p");
    p.textContent=text+"\n";
    article.append(p);
    remaining-=text.length;
  }
  return (new Readability(doc,{charThreshold:1}).parse()?.textContent||"").trim().slice(0,16000);
}
