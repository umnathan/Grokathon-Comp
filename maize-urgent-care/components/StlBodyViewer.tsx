"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";

type Vertex = [number,number,number];
type Face = { vertices: [Vertex,Vertex,Vertex]; normal: Vertex; region: string };
type Model = "male" | "female";

function regionAt(x:number,h:number,z:number,front:boolean):string {
  const side=x<0?"right":"left";
  const a=Math.abs(x);
  if(h>.89) return front && h<.97?"face":"head";
  if(h>.835) return "neck";
  // The supplied figures have an A-pose, with hands near hip height.
  if(h>.52 && h<.84 && a>Math.max(.115,.49*h-.21)) {
    return side+"-"+(a<.16?"shoulder":a<.215?"upper-arm":a<.245?"elbow":a<.285?"forearm":a<.30?"wrist":"hand");
  }
  if(h>.73) return front?"chest":"upper-back";
  if(h>.65) return front?(a>.055?side+"-upper-abdomen":"upper-abdomen"):"mid-back";
  if(h>.57) return front?(a>.055?side+"-lower-abdomen":"lower-abdomen"):"lower-back";
  if(h>.48) return a>.09?side+"-hip":front?"pelvis":"buttocks";
  if(h>.285) return side+"-thigh";
  if(h>.245) return side+"-knee";
  if(h>.065) return side+"-lower-leg";
  if(h>.035 && z<.10) return side+"-ankle";
  return side+"-foot";
}

function parseStl(buffer:ArrayBuffer):Face[] {
  const data=new DataView(buffer);
  if(buffer.byteLength<84) throw new Error("Invalid STL");
  const count=data.getUint32(80,true);
  if(count<1 || count>150000 || 84+count*50!==buffer.byteLength) throw new Error("Unsupported binary STL");
  let min=Infinity,max=-Infinity;
  for(let i=0;i<count;i++) for(let j=0;j<3;j++){
    const h=data.getFloat32(84+i*50+12+j*12+8,true);
    min=Math.min(min,h);max=Math.max(max,h);
  }
  const height=max-min;
  if(!Number.isFinite(height)||height<=0) throw new Error("Invalid model dimensions");
  const faces:Face[]=[];
  for(let i=0;i<count;i++){
    const offset=84+i*50;
    const vertices=Array.from({length:3},(_,j)=>{
      const k=offset+12+j*12;
      return [data.getFloat32(k,true)/height,(data.getFloat32(k+8,true)-min)/height,data.getFloat32(k+4,true)/height] as Vertex;
    }) as [Vertex,Vertex,Vertex];
    if(!vertices.every(v=>v.every(Number.isFinite))) throw new Error("Invalid vertex");
    const [a,b,c]=vertices;
    const u=b.map((v,j)=>v-a[j]),v=c.map((n,j)=>n-a[j]);
    // Swapping STL Y/Z reverses handedness.
    const n:Vertex=[u[2]*v[1]-u[1]*v[2],u[0]*v[2]-u[2]*v[0],u[1]*v[0]-u[0]*v[1]];
    const len=Math.hypot(...n)||1;
    const normal=n.map(n=>n/len) as Vertex;
    const center=a.map((n,j)=>(n+b[j]+c[j])/3);
    const region=regionAt(center[0],center[1],center[2],normal[2]>.0);
    faces.push({vertices,normal,region});
  }
  return faces;
}

export function StlBodyViewer({model,rotation,selected,onRotate,onSelect,onUnavailable}:{
  model:Model;rotation:number;selected:string|null;onRotate:(angle:number)=>void;
  onSelect:(id:string)=>void;onUnavailable:()=>void;
}) {
  const [faces,setFaces]=useState<Face[]|null>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const pick=useRef<HTMLCanvasElement|null>(null);
  const regions=useRef<string[]>([]);
  const drag=useRef<{x:number;y:number;angle:number;moved:boolean}|null>(null);
  const unavailable=useRef(onUnavailable);
  useEffect(()=>{unavailable.current=onUnavailable;},[onUnavailable]);
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/models/human_body_"+model+".stl",{signal:controller.signal})
      .then(res=>{if(!res.ok)throw new Error("Model unavailable");return res.arrayBuffer();})
      .then(parseStl).then(setFaces).catch(()=>{if(!controller.signal.aborted)unavailable.current();});
    return ()=>controller.abort();
  },[model]);
  useEffect(()=>{
    if(!faces||!canvas.current)return;
    const cv=canvas.current,ctx=cv.getContext("2d");
    if(!ctx)return;
    const off=pick.current??document.createElement("canvas");
    pick.current=off;off.width=cv.width;off.height=cv.height;
    const hit=off.getContext("2d",{willReadFrequently:true});
    if(!hit)return;
    const ids=Array.from(new Set(faces.map(f=>f.region)));
    regions.current=ids;
    const codes=new Map(ids.map((id,i)=>[id,i+1]));
    const angle=rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
    const scale=cv.height*.91;
    ctx.clearRect(0,0,cv.width,cv.height);
    ctx.fillStyle="#e2e8f0";ctx.beginPath();ctx.ellipse(cv.width/2,cv.height*.969,scale*.18,6,0,0,Math.PI*2);ctx.fill();
    const projected=faces.flatMap(f=>{
      const [nx,ny,nz]=f.normal;
      const facing=nz*c-nx*s;
      if(facing<=0)return [];
      const p=f.vertices.map(([x,y,z])=>[cv.width/2+(x*c+(z-.07)*s)*scale,cv.height*.955-y*scale,(z-.07)*c-x*s]);
      const depth=(p[0][2]+p[1][2]+p[2][2])/3;
      const light=Math.max(0,facing*.8-(nx*c+nz*s)*.35+ny*.25);
      return [{p,depth,light,region:f.region}];
    }).sort((a,b)=>a.depth-b.depth);
    for(const f of projected){
      const shade=Math.min(245,Math.round(124+104*f.light));
      const active=selected===f.region;
      const fill=active?"rgb("+Math.min(255,190+Math.round(65*f.light))+","+Math.min(220,140+Math.round(70*f.light))+",12)":"rgb("+shade+","+Math.min(255,shade+10)+","+Math.min(255,shade+19)+")";
      const code=codes.get(f.region)??0;
      for(const [g,color] of [[ctx,fill],[hit,"rgb("+code+",0,0)"]] as const){
        g.beginPath();g.moveTo(f.p[0][0],f.p[0][1]);g.lineTo(f.p[1][0],f.p[1][1]);g.lineTo(f.p[2][0],f.p[2][1]);g.closePath();
        g.fillStyle=color;g.fill();g.strokeStyle=color;g.lineWidth=.65;g.stroke();
      }
    }
  },[faces,rotation,selected]);
  function down(e:PointerEvent<HTMLCanvasElement>){
    drag.current={x:e.clientX,y:e.clientY,angle:rotation,moved:false};e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent<HTMLCanvasElement>){
    const d=drag.current;if(!d)return;
    const dx=e.clientX-d.x;
    if(Math.abs(dx)>5||Math.abs(e.clientY-d.y)>5)d.moved=true;
    if(d.moved)onRotate(d.angle+dx*1.2);
  }
  function up(e:PointerEvent<HTMLCanvasElement>){
    const d=drag.current;drag.current=null;if(!d||d.moved)return;
    const rect=e.currentTarget.getBoundingClientRect();
    const x=Math.floor((e.clientX-rect.left)*e.currentTarget.width/rect.width);
    const y=Math.floor((e.clientY-rect.top)*e.currentTarget.height/rect.height);
    if(x<0||y<0||x>=e.currentTarget.width||y>=e.currentTarget.height)return;
    const code=pick.current?.getContext("2d")?.getImageData(x,y,1,1).data[0]??0;
    if(code>0&&regions.current[code-1])onSelect(regions.current[code-1]);
  }
  return <div className="relative mx-auto w-full max-w-[440px]">
    {!faces?<p className="py-8 text-center text-sm" role="status">Loading anatomical model…</p>:null}
    <canvas ref={canvas} width={540} height={650} className="h-auto w-full touch-none cursor-grab active:cursor-grabbing" aria-label="Interactive anatomical model. Drag to rotate, or use the region selector below." onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>{drag.current=null;}}/>
  </div>;
}
