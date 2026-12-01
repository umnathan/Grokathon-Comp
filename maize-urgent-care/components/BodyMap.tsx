"use client";

import { useRef, useState } from "react";
import type { PointerEvent } from "react";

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

export function BodyMap({view,selected,onSelect,onViewChange}: {
  view: "front" | "back";
  selected: string | null;
  onSelect: (id: string) => void;
  onViewChange: (view: "front" | "back") => void;
}) {
  const [rotation,setRotation] = useState(view === "front" ? 0 : 180);
  const drag = useRef<{x:number; angle:number; moved:boolean} | null>(null);
  const lastDrag = useRef(false);
  const angle = radians(rotation);
  const c = Math.cos(angle), s = Math.sin(angle);
  const visible = parts.filter(p => !p.side || (p.side === "front" ? c >= 0 : c < 0));
  const projected = visible.map(p => ({
    ...p, screenX: 120 + p.x*c + p.z*s,
    depth: p.z*c-p.x*s,
    width: Math.sqrt(p.rx*p.rx*c*c+p.rz*p.rz*s*s),
  })).sort((a,b)=>a.depth-b.depth);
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
      <div className="flex flex-wrap justify-center gap-2">
        {[["Front",0],["Right side",90],["Back",180],["Left side",270]].map(([label,value])=>(
          <button key={label} type="button" onClick={()=>rotate(Number(value))} className="rounded-full border border-[#00274C]/20 px-3 py-2 text-xs font-semibold">{label}</button>
        ))}
      </div>
      <div className="mt-3 rounded-2xl bg-gradient-to-b from-slate-100 to-white p-2">
        <svg viewBox="0 0 240 370" className="mx-auto h-[380px] w-full max-w-[270px] touch-none select-none cursor-grab active:cursor-grabbing" aria-label="Rotatable body model. Drag horizontally to rotate, or select a body region below."
          onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onPointerLeave={()=>{if(!drag.current?.moved)drag.current=null;}}>
          <defs>
            <radialGradient id="body-shade" cx="33%" cy="28%" r="75%"><stop offset="0%" stopColor="#f8fafc"/><stop offset="55%" stopColor="#cbd5e1"/><stop offset="100%" stopColor="#8194aa"/></radialGradient>
            <radialGradient id="body-selected" cx="32%" cy="25%" r="78%"><stop offset="0%" stopColor="#fff5b3"/><stop offset="55%" stopColor="#ffcb05"/><stop offset="100%" stopColor="#d29a00"/></radialGradient>
          </defs>
          <ellipse cx="120" cy="359" rx="45" ry="5" fill="#00274C" opacity=".1"/>
          {projected.map(p=>(
            <ellipse key={p.id} cx={p.screenX} cy={p.y} rx={p.width} ry={p.ry}
              fill={selected===p.id?"url(#body-selected)":"url(#body-shade)"}
              stroke={selected===p.id?"#00274C":"#64748b"} strokeWidth={selected===p.id?2:0.65}
              onClick={()=>{if(!lastDrag.current)onSelect(p.id);}} className="cursor-pointer">
              <title>{p.label}</title>
            </ellipse>
          ))}
        </svg>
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
