"use client";

import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import { StlBodyViewer } from "./StlBodyViewer";

type Part = { id: string; label: string; x: number; y: number; z: number; rx: number; ry: number; rz: number; side?: "front" | "back" };
const parts: Part[] = [
  {id:"head",label:"Head / scalp",x:0,y:36,z:0,rx:20,ry:25,rz:19},
  {id:"face",label:"Face / jaw",x:0,y:45,z:15,rx:15,ry:15,rz:8,side:"front"},
  {id:"neck",label:"Neck / throat",x:0,y:67,z:0,rx:10,ry:12,rz:10},
  {id:"chest",label:"Central chest",x:0,y:98,z:10,rx:29,ry:23,rz:13,side:"front"},
  {id:"upper-abdomen",label:"Upper abdomen",x:0,y:137,z:10,rx:25,ry:18,rz:13,side:"front"},
  {id:"lower-abdomen",label:"Lower abdomen",x:0,y:167,z:9,rx:25,ry:17,rz:12,side:"front"},
  {id:"pelvis",label:"Pelvis / groin",x:0,y:193,z:8,rx:26,ry:16,rz:12,side:"front"},
  {id:"upper-back",label:"Upper back",x:0,y:99,z:-10,rx:30,ry:24,rz:13,side:"back"},
  {id:"mid-back",label:"Mid back",x:0,y:139,z:-10,rx:26,ry:18,rz:13,side:"back"},
  {id:"lower-back",label:"Lower back",x:0,y:170,z:-10,rx:25,ry:17,rz:12,side:"back"},
  {id:"buttocks",label:"Buttocks",x:0,y:195,z:-9,rx:27,ry:17,rz:13,side:"back"},
];
for (const side of ["right","left"] as const) {
  const sign = side === "right" ? -1 : 1;
  const name = side === "right" ? "Right" : "Left";
  for (const [id,label,x,y,rx,ry,rz] of [
    ["shoulder","shoulder",37,91,13,15,13],
    ["upper-arm","upper arm",45,119,11,23,11],
    ["elbow","elbow",51,148,9,10,9],
    ["forearm","forearm",55,171,9,20,9],
    ["wrist","wrist",58,195,7,8,7],
    ["hand","hand / fingers",60,211,9,13,6],
    ["hip","hip",20,193,14,17,14],
    ["thigh","thigh",18,232,15,32,14],
    ["knee","knee",18,271,12,12,12],
    ["lower-leg","shin / calf",18,301,12,25,12],
    ["ankle","ankle",18,332,8,9,9],
    ["foot","foot / toes",18,345,12,8,17],
  ] as const) {
    parts.push({id:side+"-"+id,label:name+" "+label,x:x*sign,y,z:0,rx,ry,rz});
  }
  for (const [id,label,y] of [["upper-abdomen","upper abdomen",136],["lower-abdomen","lower abdomen",166]] as const) {
    parts.push({id:side+"-"+id,label:name+" "+label,x:19*sign,y,z:15,rx:10,ry:13,rz:5,side:"front"});
  }
}
const radians = (angle: number) => angle * Math.PI / 180;
const normalize = (angle: number) => ((angle % 360) + 360) % 360;


type Ring = readonly [y: number, x: number, width: number, depth: number, z?: number];
type Surface = { a: Ring; b: Ring; region: (theta: number) => string };
const surfaces: Surface[] = [];
function addSurface(rings: readonly Ring[], region: (y: number, theta: number) => string) {
  for (let i=0; i<rings.length-1; i++) {
    const a=rings[i], b=rings[i+1];
    surfaces.push({a,b,region:theta=>region((a[0]+b[0])/2,theta)});
  }
}
// Continuous cross sections: shoulder girdle, rib cage, waist and pelvis.
addSurface([
  [72,0,10,10],[78,0,24,13],[86,0,36,17],[97,0,35,20],
  [112,0,32,20],[121,0,30,18],[134,0,26,16],[151,0,24,15],
  [164,0,24,16],[180,0,29,18],[194,0,31,19],[204,0,25,16],[211,0,15,12],
], (y,t)=>{
  const front=Math.cos(t)>=0;
  if(y<121) return front?"chest":"upper-back";
  if(y<151) return front?(Math.abs(Math.sin(t))>.45?(Math.sin(t)<0?"right":"left")+"-upper-abdomen":"upper-abdomen"):"mid-back";
  if(y<180) return front?(Math.abs(Math.sin(t))>.45?(Math.sin(t)<0?"right":"left")+"-lower-abdomen":"lower-abdomen"):"lower-back";
  if(Math.abs(Math.sin(t))>.7) return (Math.sin(t)<0?"right":"left")+"-hip";
  return front?"pelvis":"buttocks";
});
// Smooth limb profiles with shared boundaries instead of separate bubbles.
for(const side of ["right","left"] as const) {
  const sign=side==="right"?-1:1;
  const rings=(rows:readonly Ring[])=>rows.map(([y,x,w,d,z])=>[y,x*sign,w,d,z] as Ring);
  addSurface(rings([
    [82,32,8,10],[89,39,12,13],[100,43,12,12],[113,46,11,11],
    [132,49,9,9],[143,51,8,8],[153,53,8,8],[165,55,9,9],
    [181,58,7,7],[195,60,5,6],[202,61,5,6],[208,63,8,5],
    [220,64,7,4],[229,63,3,3],
  ]),(y)=>side+"-"+(y<100?"shoulder":y<143?"upper-arm":y<153?"elbow":y<195?"forearm":y<202?"wrist":"hand"));
  addSurface(rings([
    [194,16,15,15],[207,17,16,16],[225,18,15,15],[248,18,12,12],
    [262,18,10,10],[278,18,10,10],[289,18,11,12],[305,18,11,11],
    [322,18,7,8],[334,18,6,7],[341,18,8,12,4],[350,18,10,17,7],
    [355,18,8,14,8],
  ]),(y)=>side+"-"+(y<262?"thigh":y<278?"knee":y<334?"lower-leg":y<341?"ankle":"foot"));
}
addSurface([[55,0,10,10],[64,0,9,9],[74,0,11,10],[80,0,15,12]],()=>"neck");
addSurface([[10,0,3,4],[14,0,12,13],[23,0,17,17],[37,0,18,18],[47,0,15,15],[55,0,11,12],[59,0,6,7]],(y,t)=>y>=37&&Math.cos(t)>.55?"face":"head");

function meshAt(rotation:number) {
  const c=Math.cos(rotation),s=Math.sin(rotation);
  function point(r:Ring,t:number) {
    const [y,x,w,d,z=0]=r;
    const px=x+w*Math.sin(t),pz=z+d*Math.cos(t);
    return {x:120+px*c+pz*s,y,depth:pz*c-px*s};
  }
  return surfaces.flatMap(({a,b,region},i)=>Array.from({length:32},(_,j)=>{
    const t=j*Math.PI/16, u=(j+1)*Math.PI/16, mid=(t+u)/2;
    const facing=Math.cos(mid+rotation);
    if(facing<=0) return null;
    const pts=[point(a,t),point(a,u),point(b,u),point(b,t)];
    const light=Math.max(0,Math.cos(mid+rotation+.55));
    const depth=pts.reduce((sum,p)=>sum+p.depth,0)/4;
    return {key:i+"-"+j,region:region(mid),depth,light,points:pts.map(p=>p.x.toFixed(2)+","+p.y.toFixed(2)).join(" ")};
  })).filter(p=>p!==null).sort((a,b)=>a.depth-b.depth);
}

export function BodyMap({view,selected,onSelect,onViewChange}: {
  view: "front" | "back";
  selected: string | null;
  onSelect: (id: string) => void;
  onViewChange: (view: "front" | "back") => void;
}) {
  const [model,setModel] = useState<"male" | "female">("male");
  const [assetMissing,setAssetMissing] = useState(false);
  const [rotation,setRotation] = useState(view === "front" ? 0 : 180);
  const drag = useRef<{x:number; angle:number; moved:boolean} | null>(null);
  const lastDrag = useRef(false);
  const angle = radians(rotation);
  const mesh=meshAt(angle);
  function rotate(value:number) {
    const next = normalize(value);
    setRotation(next);
    onViewChange(Math.cos(radians(next)) >= 0 ? "front" : "back");
  }
  function start(event:PointerEvent<SVGSVGElement>) {
    drag.current={x:event.clientX,angle:rotation,moved:false};
    lastDrag.current=false;
  }
  function move(event:PointerEvent<SVGSVGElement>) {
    const d=drag.current;
    if(!d) return;
    const delta=event.clientX-d.x;
    if(Math.abs(delta)>5) {
      d.moved=true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if(d.moved) rotate(d.angle+delta*1.3);
  }
  function end() {
    lastDrag.current=drag.current?.moved ?? false;
    drag.current=null;
  }
  const selectedLabel=parts.find(p=>p.id===selected)?.label ?? (selected==="general"?"General / no specific location":null);
  return (
    <div>
      <fieldset className="mb-4">
        <legend className="mb-2 text-sm font-semibold">Choose an anatomical model</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["male","female"] as const).map(value=>(
            <button type="button" key={value} aria-pressed={model===value} onClick={()=>{setAssetMissing(false);setModel(value);}} className={`rounded-xl border px-4 py-3 text-sm font-semibold capitalize ${model===value?"bg-[#00274C] text-white":"border-[#00274C]/20 bg-white"}`}>{value}</button>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap justify-center gap-2">
        {[["Front",0],["Right side",90],["Back",180],["Left side",270]].map(([label,value])=>(
          <button key={label} type="button" onClick={()=>rotate(Number(value))} className="rounded-full border border-[#00274C]/20 px-3 py-2 text-xs font-semibold">{label}</button>
        ))}
      </div>
      <div className="mt-3 rounded-2xl bg-gradient-to-b from-slate-100 to-white p-2">
        {!assetMissing ? <StlBodyViewer key={model} model={model} rotation={rotation} selected={selected} onRotate={rotate} onSelect={onSelect} onUnavailable={()=>setAssetMissing(true)} /> : <>
        <p className="mb-2 text-center text-xs text-[#00274C]/70">Anatomical asset unavailable — showing the standard body map.</p>
        <svg viewBox="0 0 240 370" className="mx-auto h-[380px] w-full max-w-[270px] sm:h-[480px] sm:max-w-[340px] lg:h-[520px] lg:max-w-[380px] touch-none select-none cursor-grab active:cursor-grabbing" aria-label="Rotatable body model. Drag horizontally to rotate, or select a body region below."
          onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerLeave={()=>{if(!drag.current?.moved)drag.current=null;}}>
          <ellipse cx="120" cy="359" rx="43" ry="5" fill="#00274C" opacity=".09"/>
          {mesh.map(p=>{
            const active=selected===p.region;
            const shade=Math.round(145+75*p.light);
            const fill=active?"rgb("+Math.round(202+53*p.light)+","+Math.round(153+50*p.light)+",22)":"rgb("+shade+","+Math.min(255,shade+10)+","+Math.min(255,shade+23)+")";
            return <polygon key={p.key} points={p.points} fill={fill} stroke={fill} strokeWidth=".65"
              onClick={()=>{if(!lastDrag.current)onSelect(p.region);}} className="cursor-pointer">
              <title>{parts.find(part=>part.id===p.region)?.label ?? p.region}</title>
            </polygon>;
          })}
        </svg></>}
        <p className="text-center text-xs text-[#00274C]/70">Drag left or right to rotate · Tap to select</p>
      </div>
      <div className="mt-3 rounded-xl bg-[#00274C] px-4 py-3 text-sm text-white" aria-live="polite">
        {selectedLabel ? "Selected: "+selectedLabel : "No region selected"}
      </div>
      <label className="mt-4 block text-sm font-semibold">
        Or choose a precise location
        <select value={selected ?? ""} onChange={e=>{const id=e.target.value;if(!id)return;const p=parts.find(part=>part.id===id);if(p?.side && p.side!==view)rotate(p.side==="back"?180:0);onSelect(id);}} className="mt-2 w-full rounded-xl border border-[#00274C]/20 bg-white px-3 py-3 text-sm">
          <option value="">Select body region</option>
          <option value="general">General symptoms / no specific location</option>
          {parts.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
    </div>
  );
}
