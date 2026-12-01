"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";

import type { BodyPin } from "@/lib/bodyPin";
import { BACK_REGIONS, classifyBodyPoint } from "@/lib/bodyRegions3d";
import { BODY_PARTS, BodyMap } from "./BodyMap";
import { bodyRegionLabel, type Language, translatePatient } from "./PatientLanguage";

type BodyModel = "female" | "male";
type Anchor = { point: THREE.Vector3; normal: THREE.Vector3 };
type Loaded = {
  geometry: THREE.BufferGeometry;
  regions: string[];
  anchors: Map<string, Anchor>;
  height: number;
};

const MODEL_KEY = "maize-body-model";
const BASE = new THREE.Color("#d5dce6");
const HOVER = new THREE.Color("#e9e2c4");
const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

/** Parsed once per model and shared by every viewer on the page. */
const cache = new Map<BodyModel, Promise<Loaded>>();
function loadModel(model: BodyModel): Promise<Loaded> {
  let pending = cache.get(model);
  if (!pending) {
    pending = new STLLoader().loadAsync(`/models/body-${model}.stl`).then((raw) => {
      const geometry = raw.index ? raw.toNonIndexed() : raw;
      const position = geometry.getAttribute("position");
      // The exported STLs wind triangles inward. Swap two corners so faces
      // point outward; otherwise the near side is culled and taps hit the far side.
      for (let i = 0; i < position.count; i += 3) {
        const x = position.getX(i + 1), y = position.getY(i + 1), z = position.getZ(i + 1);
        position.setXYZ(i + 1, position.getX(i + 2), position.getY(i + 2), position.getZ(i + 2));
        position.setXYZ(i + 2, x, y, z);
      }
      geometry.computeBoundingBox();
      const height = geometry.boundingBox!.max.z;
      const regions: string[] = [];
      forEachFace(geometry, (center, normal) => regions.push(classifyBodyPoint(center, normal, height)));
      // Model space is Z-up facing +Y. Turn it Y-up facing the camera (+Z).
      geometry.rotateX(-Math.PI / 2);
      geometry.rotateY(Math.PI);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      geometry.translate(0, -(box.min.y + box.max.y) / 2, -(box.min.z + box.max.z) / 2);
      geometry.scale(1 / 1000, 1 / 1000, 1 / 1000);
      smoothNormals(geometry);
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(position.count * 3), 3));
      return { geometry, regions, anchors: regionAnchors(geometry, regions), height: height / 1000 };
    });
    pending.catch(() => cache.delete(model));
    cache.set(model, pending);
  }
  return pending;
}

function forEachFace(
  geometry: THREE.BufferGeometry,
  visit: (center: THREE.Vector3, normal: THREE.Vector3, face: number) => void,
) {
  const position = geometry.getAttribute("position");
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  for (let face = 0; face < position.count / 3; face += 1) {
    a.fromBufferAttribute(position, face * 3);
    b.fromBufferAttribute(position, face * 3 + 1);
    c.fromBufferAttribute(position, face * 3 + 2);
    const normal = ab.subVectors(b, a).cross(ac.subVectors(c, a)).normalize();
    visit(a.clone().add(b).add(c).divideScalar(3), normal.clone(), face);
  }
}

/**
 * Where to drop the pin when a region is picked from the list: the surface
 * triangle nearest the region's middle, on the side a patient would point at.
 */
function regionAnchors(geometry: THREE.BufferGeometry, regions: string[]) {
  const faces = new Map<string, { center: THREE.Vector3; normal: THREE.Vector3 }[]>();
  forEachFace(geometry, (center, normal, face) => {
    const list = faces.get(regions[face]) ?? [];
    list.push({ center, normal });
    faces.set(regions[face], list);
  });
  const anchors = new Map<string, Anchor>();
  for (const [region, list] of faces) {
    const middle = list.reduce((sum, f) => sum.add(f.center), new THREE.Vector3()).divideScalar(list.length);
    const facing = BACK_REGIONS.has(region) ? (n: THREE.Vector3) => n.z < -0.3 : (n: THREE.Vector3) => n.z > 0.3;
    const candidates = list.filter((f) => facing(f.normal));
    let best = (candidates.length ? candidates : list)[0];
    for (const f of candidates.length ? candidates : list) {
      if (f.center.distanceToSquared(middle) < best.center.distanceToSquared(middle)) best = f;
    }
    anchors.set(region, { point: best.center, normal: best.normal });
  }
  return anchors;
}

/**
 * Smooth shading without sharing vertices, so each triangle keeps its own
 * colour: average the normals of every corner at the same position.
 */
function smoothNormals(geometry: THREE.BufferGeometry) {
  geometry.computeVertexNormals();
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const sums = new Map<string, [number, number, number]>();
  const keyOf = (i: number) =>
    `${Math.round(position.getX(i) * 1e5)},${Math.round(position.getY(i) * 1e5)},${Math.round(position.getZ(i) * 1e5)}`;
  for (let i = 0; i < position.count; i += 1) {
    const key = keyOf(i);
    const sum = sums.get(key) ?? [0, 0, 0];
    sum[0] += normal.getX(i); sum[1] += normal.getY(i); sum[2] += normal.getZ(i);
    sums.set(key, sum);
  }
  for (let i = 0; i < position.count; i += 1) {
    const [x, y, z] = sums.get(keyOf(i))!;
    const length = Math.hypot(x, y, z) || 1;
    normal.setXYZ(i, x / length, y / length, z / length);
  }
  normal.needsUpdate = true;
}

/** A map pin: maize head on a navy needle, tip at the group origin, pointing along +Y. */
function buildPin() {
  const group = new THREE.Group();
  const needle = new THREE.Mesh(
    new THREE.ConeGeometry(0.009, 0.07, 20),
    new THREE.MeshStandardMaterial({ color: 0x00274c, roughness: 0.4 }),
  );
  needle.rotation.x = Math.PI;
  needle.position.y = 0.035;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.022, 32, 20),
    new THREE.MeshStandardMaterial({ color: 0xffcb05, emissive: 0xffcb05, emissiveIntensity: 0.25, roughness: 0.3 }),
  );
  head.position.y = 0.078;
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.008, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x00274c }),
  );
  dot.position.set(0, 0.078, 0.0175);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.012, 0.018, 40),
    new THREE.MeshBasicMaterial({ color: 0xffcb05, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.002;
  group.add(needle, head, dot, ring);
  group.visible = false;
  return { group, head, ring };
}

type Props = {
  language?: Language;
  view: "front" | "back";
  selected: string | null;
  onSelect: (id: string) => void;
  onViewChange: (view: "front" | "back") => void;
  /** The exact pin to show. In check-in it restores the patient's last tap. */
  pin?: BodyPin | null;
  /** Called whenever the pin moves, with scene coordinates for the staff view. */
  onPinChange?: (pin: BodyPin | null) => void;
  /** Staff view: show the patient's pin on their chosen model, no tapping. */
  readOnly?: boolean;
};

export function BodyModel3D(props: Props) {
  const { view, selected, onSelect, onViewChange, language = "en", pin: savedPin = null, onPinChange, readOnly = false } = props;
  const tr = (value: string) => translatePatient(value, language);
  const [model, setModel] = useState<BodyModel>("female");
  const [mode, setMode] = useState<"3d" | "simple">("3d");
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [hovered, setHovered] = useState<string | null>(null);
  const activeModel: BodyModel = readOnly && savedPin ? savedPin.model : model;

  const mountRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const api = useRef<{
    turnTo: (azimuth: number) => void;
    pinRegion: (region: string | null) => void;
    hover: (region: string | null) => void;
  } | null>(null);
  const latest = useRef({ onSelect, onViewChange, onPinChange, selected, view, savedPin, readOnly });
  latest.current = { onSelect, onViewChange, onPinChange, selected, view, savedPin, readOnly };

  useEffect(() => {
    try {
      const saved = localStorage.getItem(MODEL_KEY);
      if (saved === "male" || saved === "female") setModel(saved);
    } catch {}
  }, []);

  function chooseModel(next: BodyModel) {
    setModel(next);
    try { localStorage.setItem(MODEL_KEY, next); } catch {}
  }

  useEffect(() => {
    if (mode !== "3d") return;
    const mount = mountRef.current;
    if (!mount) return;
    let disposed = false;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setState("failed");
      return;
    }
    setState("loading");
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("role", "img");
    renderer.domElement.setAttribute(
      "aria-label",
      tr("Interactive 3D body model. Drag to rotate and tap where it hurts to drop a pin, or choose a body region from the list below."),
    );
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8ea3c0, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(2, 3, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xbcd2ff, 0.8);
    rim.position.set(-3, 2, -4);
    scene.add(rim);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.minPolarAngle = Math.PI / 2 - 0.45;
    controls.maxPolarAngle = Math.PI / 2 + 0.3;
    controls.rotateSpeed = 0.8;

    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 });
    const pin = buildPin();
    scene.add(pin.group);
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.32, 48),
      new THREE.MeshBasicMaterial({ color: 0x00274c, transparent: true, opacity: 0.08 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    scene.add(shadow);

    let mesh: THREE.Mesh | null = null;
    let loaded: Loaded | null = null;
    let turning: number | null = null;
    let lastView = latest.current.view;
    let droppedAt = 0;
    const pinNormal = new THREE.Vector3(0, 0, 1);

    function resize() {
      const width = mount!.clientWidth;
      const height = mount!.clientHeight;
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = width + "px";
      renderer.domElement.style.height = height + "px";
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    resize();

    /** Light tint on the region under the mouse; no fill for the pinned region. */
    function paint(hover: string | null) {
      if (!loaded) return;
      const colors = loaded.geometry.getAttribute("color") as THREE.BufferAttribute;
      const array = colors.array as Float32Array;
      loaded.regions.forEach((region, face) => {
        const color = region === hover ? HOVER : BASE;
        for (let v = 0; v < 3; v += 1) {
          const i = (face * 3 + v) * 3;
          array[i] = color.r; array[i + 1] = color.g; array[i + 2] = color.b;
        }
      });
      colors.needsUpdate = true;
    }

    function dropPin(point: THREE.Vector3, normal: THREE.Vector3, emit = true) {
      pinNormal.copy(normal).normalize();
      // Lean the pin toward "up" so it reads as a map pin from any angle.
      const direction = pinNormal.clone().multiplyScalar(1).add(UP.clone().multiplyScalar(0.8)).normalize();
      pin.group.position.copy(point).addScaledVector(pinNormal, 0.002);
      pin.group.quaternion.setFromUnitVectors(UP, direction);
      pin.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), pinNormal.clone().applyQuaternion(pin.group.quaternion.clone().invert()));
      pin.group.visible = true;
      droppedAt = performance.now();
      if (emit) {
        latest.current.onPinChange?.({
          model: activeModel,
          x: point.x, y: point.y, z: point.z,
          nx: pinNormal.x, ny: pinNormal.y, nz: pinNormal.z,
        });
      }
    }

    function pinRegion(region: string | null, emit = true) {
      const anchor = region ? loaded?.anchors.get(region) : undefined;
      if (!anchor) {
        pin.group.visible = false;
        if (emit) latest.current.onPinChange?.(null);
        return;
      }
      dropPin(anchor.point, anchor.normal, emit);
    }

    function azimuth() {
      return Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
    }
    function placeCamera(angle: number) {
      const offset = camera.position.clone().sub(controls.target);
      const radius = Math.hypot(offset.x, offset.z);
      camera.position.set(controls.target.x + Math.sin(angle) * radius, camera.position.y, controls.target.z + Math.cos(angle) * radius);
      camera.lookAt(controls.target);
    }

    api.current = {
      turnTo: (angle) => { turning = angle; },
      pinRegion,
      hover: paint,
    };

    controls.addEventListener("change", () => {
      const next = Math.cos(azimuth()) >= 0 ? "front" : "back";
      if (next !== lastView) {
        lastView = next;
        latest.current.onViewChange(next);
      }
    });
    controls.addEventListener("start", () => { turning = null; });

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    function hit(event: PointerEvent) {
      if (!mesh || !loaded) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const [first] = raycaster.intersectObject(mesh, false);
      if (!first || first.faceIndex == null) return null;
      return { region: loaded.regions[first.faceIndex], point: first.point, normal: first.face?.normal ?? new THREE.Vector3(0, 0, 1) };
    }
    let down: { x: number; y: number } | null = null;
    let hoverRegion: string | null = null;
    const onDown = (event: PointerEvent) => { if (!latest.current.readOnly) down = { x: event.clientX, y: event.clientY }; };
    const onUp = (event: PointerEvent) => {
      if (!down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved > 6) return;
      const result = hit(event);
      if (!result) return;
      dropPin(result.point, result.normal);
      latest.current.onSelect(result.region);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || down || latest.current.readOnly) return;
      const region = hit(event)?.region ?? null;
      if (region !== hoverRegion) {
        hoverRegion = region;
        renderer.domElement.style.cursor = region ? "crosshair" : "grab";
        paint(region);
        setHovered(region);
      }
    };
    const onLeave = () => { hoverRegion = null; paint(null); setHovered(null); };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerleave", onLeave);

    loadModel(activeModel).then((result) => {
      if (disposed) return;
      loaded = result;
      mesh = new THREE.Mesh(result.geometry, material);
      scene.add(mesh);
      const box = new THREE.Box3().setFromObject(mesh);
      shadow.position.y = box.min.y + 0.001;
      controls.target.set(0, 0, 0);
      const distance = (result.height / 2) / Math.tan((camera.fov / 2) * DEG) * 1.06;
      camera.position.set(0, 0.05, distance);
      controls.minDistance = distance * 0.35;
      controls.maxDistance = distance * 1.4;
      const facePin = latest.current.readOnly && latest.current.savedPin?.model === activeModel ? latest.current.savedPin : null;
      // Staff open the visit already facing the patient's pin.
      placeCamera(facePin ? Math.atan2(facePin.nx, facePin.nz) : latest.current.view === "back" ? Math.PI : 0);
      controls.update();
      paint(null);
      // Restore the exact tap when it was made on this model; otherwise use
      // the region's middle (older visits, list picks, or a model switch).
      const saved = latest.current.savedPin;
      if (saved && saved.model === activeModel) {
        dropPin(new THREE.Vector3(saved.x, saved.y, saved.z), new THREE.Vector3(saved.nx, saved.ny, saved.nz), false);
      } else {
        pinRegion(latest.current.selected, !latest.current.readOnly);
      }
      setState("ready");
    }).catch(() => { if (!disposed) setState("failed"); });

    const projected = new THREE.Vector3();
    const toCamera = new THREE.Vector3();
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      if (turning != null) {
        const current = azimuth();
        let delta = turning - current;
        delta = Math.atan2(Math.sin(delta), Math.cos(delta));
        if (Math.abs(delta) < 0.01) {
          placeCamera(turning);
          turning = null;
        } else {
          placeCamera(current + delta * 0.16);
        }
      }
      controls.update();

      // Drop-in bounce, then a slow pulse on the ring.
      if (pin.group.visible) {
        const t = Math.min(1, (performance.now() - droppedAt) / 380);
        const ease = 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
        pin.group.scale.setScalar(Math.max(0.01, ease) * 1.4);
        const pulse = ((performance.now() - droppedAt) / 1400) % 1;
        pin.ring.scale.setScalar(1 + pulse * 2.2);
        (pin.ring.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - pulse);
      }
      renderer.render(scene, camera);

      // Keep the HTML label next to the pin head, hidden when the pin faces away.
      const tag = tagRef.current;
      if (tag) {
        if (pin.group.visible && loaded) {
          pin.head.getWorldPosition(projected);
          toCamera.subVectors(camera.position, projected).normalize();
          const facing = toCamera.dot(pinNormal) > -0.15;
          projected.project(camera);
          const width = renderer.domElement.clientWidth, height = renderer.domElement.clientHeight;
          tag.style.transform = `translate(${(projected.x * 0.5 + 0.5) * width}px, ${(-projected.y * 0.5 + 0.5) * height}px) translate(-50%, -150%)`;
          tag.style.opacity = facing ? "1" : "0";
        } else {
          tag.style.opacity = "0";
        }
      }
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerleave", onLeave);
      material.dispose();
      pin.group.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          (object.material as THREE.Material).dispose();
        }
      });
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
    // The scene is rebuilt only when the body model or mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeModel, mode]);

  function turn(angle: number) {
    api.current?.turnTo(angle);
  }

  /** List picks and the "general" button place the pin at the region's middle. */
  function choose(id: string) {
    if (!id) return;
    if (id !== "general") {
      const angle = BACK_REGIONS.has(id) ? Math.PI : 0;
      turn(angle);
      onViewChange(angle === 0 ? "front" : "back");
    }
    api.current?.pinRegion(id === "general" ? null : id);
    onSelect(id);
  }

  if (readOnly && state === "failed") {
    return <p className="rounded-xl bg-slate-50 p-4 text-sm">3D view is unavailable on this device. Body area is listed above.</p>;
  }

  if (mode === "simple" || state === "failed") {
    return (
      <div>
        {state !== "failed" ? (
          <div className="mb-3 flex justify-end">
            <button type="button" onClick={() => { setState("loading"); setMode("3d"); }} className="cursor-pointer rounded-full border border-[#00274C]/20 px-3 py-2 text-xs font-semibold hover:bg-slate-100">
              {tr("Use 3D view")}
            </button>
          </div>
        ) : null}
        <BodyMap view={view} selected={selected} onSelect={(id) => { onPinChange?.(null); onSelect(id); }} onViewChange={onViewChange} language={language} />
      </div>
    );
  }

  const label = (id: string) =>
    bodyRegionLabel(id, language, BODY_PARTS.find((part) => part.id === id)?.label ?? (id === "general" ? "General / no specific location" : undefined));
  const chip = "cursor-pointer rounded-full border border-[#00274C]/20 px-3 py-2 text-xs font-semibold transition hover:bg-slate-100 active:scale-95";
  const pinned = selected && selected !== "general" ? selected : null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {readOnly ? (
          <p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold">
            {savedPin ? `Patient used the ${activeModel} model` : "Approximate spot from the body region"}
          </p>
        ) : <div role="group" aria-label={tr("Body model")} className="flex gap-1 rounded-full border border-[#00274C]/15 bg-white p-1">
          {(["female", "male"] as const).map((value) => (
            <button key={value} type="button" aria-pressed={model === value} onClick={() => chooseModel(value)}
              className={"cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold " + (model === value ? "bg-[#00274C] text-white" : "hover:bg-slate-100")}>
              {tr(value === "female" ? "Female" : "Male")}
            </button>
          ))}
        </div>}
        <div className="flex flex-wrap gap-1.5">
          {([["Front", 0], ["Right side", -Math.PI / 2], ["Back", Math.PI], ["Left side", Math.PI / 2]] as const).map(([text, angle]) => (
            <button key={text} type="button" onClick={() => turn(angle)} className={chip}>{tr(text)}</button>
          ))}
        </div>
      </div>
      <div className="relative mt-3 overflow-hidden rounded-2xl bg-gradient-to-b from-slate-100 to-white">
        <div ref={mountRef} className={"w-full cursor-grab select-none active:cursor-grabbing " + (readOnly ? "h-[380px] sm:h-[440px]" : "h-[420px] sm:h-[500px] lg:h-[540px]")} />
        <div ref={tagRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-full bg-[#00274C] px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-lg transition-opacity">
          {pinned ? "📍 " + label(pinned) : ""}
        </div>
        {state === "loading" ? (
          <div className="absolute inset-0 grid place-items-center" role="status">
            <div className="flex flex-col items-center gap-3">
              <div className="premium-skeleton h-64 w-24 rounded-full" />
              <p className="text-xs font-medium text-[#00274C]/70">{tr("Loading 3D body model…")}</p>
            </div>
          </div>
        ) : null}
        {state === "ready" && !pinned && readOnly ? (
          <p className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-max max-w-[90%] rounded-full bg-white/95 px-4 py-2 text-center text-xs font-semibold shadow-sm">
            {selected === "general" ? "Patient chose no specific spot" : "No pin recorded"}
          </p>
        ) : null}
        {state === "ready" && !pinned && !readOnly ? (
          <p className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-max max-w-[90%] rounded-full bg-white/95 px-4 py-2 text-center text-xs font-semibold shadow-sm">
            {hovered ? "📍 " + label(hovered) : tr("Tap the spot that hurts to drop a pin")}
          </p>
        ) : null}
        <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-[#00274C] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#FFCB05]">3D</span>
      </div>
      {readOnly ? (
        <p className="mt-2 text-xs text-[#00274C]/70">Drag to rotate · Scroll or pinch to zoom · Patient-reported location, not a diagnosis.</p>
      ) : <>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#00274C]/70">{tr("Drag to rotate · Pinch or scroll to zoom · Tap again to move the pin")}</p>
        <button type="button" onClick={() => setMode("simple")} className="cursor-pointer text-xs font-semibold underline underline-offset-4">{tr("Use simple view")}</button>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#00274C] px-4 py-3 text-sm text-white" aria-live="polite">
        <span>{selected ? (selected === "general" ? tr("Selected: ") + label("general") : tr("Pin dropped: ") + label(selected)) : tr("No pin yet")}</span>
        <button type="button" onClick={() => choose("general")} aria-pressed={selected === "general"}
          className={"cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold " + (selected === "general" ? "border-[#FFCB05] bg-[#FFCB05] text-[#00274C]" : "border-white/40 hover:bg-white/10")}>
          {tr("No specific spot")}
        </button>
      </div>
      <details className="mt-3 rounded-xl border border-[#00274C]/15 bg-white px-4 py-3">
        <summary className="cursor-pointer text-sm font-semibold">{tr("Can’t tap it? Choose from a list")}</summary>
        <select aria-label={tr("Select body region")} value={selected ?? ""} onChange={(event) => choose(event.target.value)} className="mt-3 w-full rounded-xl border border-[#00274C]/20 bg-white px-3 py-3 text-sm">
          <option value="">{tr("Select body region")}</option>
          <option value="general">{tr("General symptoms / no specific location")}</option>
          {BODY_PARTS.map((part) => <option key={part.id} value={part.id}>{bodyRegionLabel(part.id, language, part.label)}</option>)}
        </select>
      </details>
      </>}
    </div>
  );
}
