// Independent of the selector. Original pre-annotated polygons, original-pixel
// neighbourhoods and the old wearer/label/overlap scorer are never bundled.
import { read } from "../portrait/cache.mjs";
import { contains } from "../portrait/checks.mjs";
import { linkPick } from "../understanding/score.mjs";
import { lab } from "../../src/core.ts";
import { hex } from "../analyze.ts";
export const settings=read(new URL("../../tests/selection/protocol.json",import.meta.url));
const limits=settings.evidence;

export function clothEvidence(src,poly,pick){
  const {width:W,height:H,data}=src;
  const [x,y]=pick.sample;
  const [a,b,c]=lab(pick.color);
  const close=(u,v)=>{
    const [l,m,n]=lab(hex(data,4*(v*W+u)));
    return Math.hypot(a-l,b-m,c-n)<=limits.radius;
  };
  const corners=poly.flat(), range=(i,side)=>corners.map(p=>p[i]*side/1000);
  const xvals=range(0,W),yvals=range(1,H);
  let all=0,hit=0,area=0,near=0;
  const d=limits.step;
  const start=values=>Math.max(0,d*Math.floor(Math.min(...values)/d));
  const stopX=Math.min(W,Math.ceil(Math.max(...xvals))),stopY=Math.min(H,Math.ceil(Math.max(...yvals)));
  for(let v=start(yvals);v<stopY;v+=d)
    for(let u=start(xvals);u<stopX;u+=d)
      if(contains(poly,(u+.5)*1000/W,(v+.5)*1000/H)){
        all++;
        if(close(u,v))hit++;
      }
  const r=Math.max(1,Math.round(limits.radiusFraction*Math.min(W,H)));
  for(let v=Math.max(0,y-r);v<=Math.min(H-1,y+r);v++)
    for(let u=Math.max(0,x-r);u<=Math.min(W-1,x+r);u++)
      if((u-x)**2+(v-y)**2<=r**2){
        area++;
        if(close(u,v))near++;
      }
  const cloth=hit/(all||1),neighborhood=near/(area||1);
  return {cloth,neighborhood,pass:cloth>=limits.clothFraction&&neighborhood>=limits.neighborhood};
}
export function mark(src,row,p){
  if(!p)return {first:false,representative:false,why:"无首选"};
  const ix=linkPick(row.ref,row,row,p,row.size), t=row.ref.targets[ix];
  const first=!!t?.main && !(p.notes?.length);
  const evidence=t?clothEvidence(src,t.polygons,p):null;
  const representative=first&&evidence.pass;
  return {first, representative,index:p.garment.index, reference:ix,evidence, why:!first?"首选与参照不一致":!representative?"颜色代表性不足":"通过"};
}

