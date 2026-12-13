"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { engine } from "@/lib/audio/engine";
import { gsap } from "@/lib/gsap";
import { Tex } from "../ui/primitives";

export const SURFACES = [
  { name: "Ripple", latex: "z = \\dfrac{\\sin(7r - 2.2t)}{1 + 2.5r}" },
  { name: "Egg crate", latex: "z = \\sin(5x + t)\\,\\cos(5y - 0.7t)" },
  { name: "Saddle", latex: "z = (x^2 - y^2)\\,\\sin(0.6t)" },
  { name: "Warp", latex: "z = \\sin\\!\\big(6x + 2\\sin(4y + t)\\big)" },
];

const vert = /* glsl */ `
uniform float uTime;
uniform float uA;
uniform float uB;
uniform float uMorph;
uniform vec2 uMouse;
uniform float uMouseAmp;
uniform float uPulse;
uniform float uPixel;
attribute vec2 aGrid;
varying float vH;
varying float vEdge;

float f(float i, vec2 p, float t) {
  float r = length(p);
  if (i < 0.5) return sin(r * 7.0 - t * 2.2) / (1.0 + r * 2.5) * 1.5;
  if (i < 1.5) return sin(p.x * 5.0 + t) * cos(p.y * 5.0 - t * 0.7) * 0.5;
  if (i < 2.5) return (p.x * p.x - p.y * p.y) * 0.9 * sin(t * 0.6);
  return sin(p.x * 6.0 + sin(p.y * 4.0 + t) * 2.0) * 0.42;
}

void main() {
  vec2 p = aGrid;
  float h = mix(f(uA, p, uTime), f(uB, p, uTime), uMorph);
  float d = length(p - uMouse);
  h += exp(-d * d * 10.0) * sin(d * 26.0 - uTime * 7.0) * 0.28 * uMouseAmp;
  h *= 1.0 + uPulse * 0.9;
  vec3 pos = vec3(p.x * 7.2, h * 1.05, p.y * 4.2);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  vH = h;
  vEdge = smoothstep(1.0, 0.72, max(abs(p.x), abs(p.y)));
  gl_PointSize = uPixel * (2.2 + abs(h) * 1.6) * (7.0 / -mv.z);
}
`;

const frag = /* glsl */ `
uniform vec3 uLow;
uniform vec3 uHigh;
varying float vH;
varying float vEdge;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5) discard;
  float k = smoothstep(-0.6, 0.8, vH);
  vec3 col = mix(uLow, uHigh, k);
  float a = smoothstep(0.5, 0.05, r) * (0.35 + 0.65 * k) * vEdge;
  gl_FragColor = vec4(col, a);
}
`;

export function Surface3D({ className = "" }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "high-performance" });
    } catch {
      return; // no WebGL: the hero keeps its dark backdrop
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.style.display = "block";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 3.6, 8.4);
    camera.lookAt(0, -0.35, 0);

    const NX = 230;
    const NY = 130;
    const grid = new Float32Array(NX * NY * 2);
    const pos = new Float32Array(NX * NY * 3);
    for (let j = 0; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        const k = j * NX + i;
        grid[k * 2] = (i / (NX - 1)) * 2 - 1;
        grid[k * 2 + 1] = (j / (NY - 1)) * 2 - 1;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aGrid", new THREE.BufferAttribute(grid, 2));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
    const uniforms = {
      uTime: { value: 0 },
      uA: { value: 0 },
      uB: { value: 1 },
      uMorph: { value: 0 },
      uMouse: { value: new THREE.Vector2(9, 9) },
      uMouseAmp: { value: 0 },
      uPulse: { value: 0 },
      uPixel: { value: dpr },
      uLow: { value: new THREE.Color().setRGB(0.16, 0.42, 0.95, THREE.SRGBColorSpace) },
      uHigh: { value: new THREE.Color().setRGB(0.82, 0.93, 1.0, THREE.SRGBColorSpace) },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.9, 0.6, 0.05);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    // morph between surfaces, in time with the overlay formula
    let current = 0;
    const tl = gsap.timeline({ repeat: -1, paused: reduced });
    SURFACES.forEach((_, idx) => {
      tl.fromTo(uniforms.uMorph, { value: 0 }, {
        value: 1,
        immediateRender: false,
        duration: 1.8,
        ease: "sine.inOut",
        delay: 3.4,
        onStart: () => {
          const next = (idx + 1) % SURFACES.length;
          uniforms.uA.value = idx;
          uniforms.uB.value = next;
          current = next;
          setActive(next);
        },
      });
    });

    // pointer ripple
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    let mouseTarget = 0;
    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(plane, hit)) {
        uniforms.uMouse.value.set(hit.x / 7.2, hit.z / 4.2);
        mouseTarget = 1;
      }
    };
    const onLeave = () => (mouseTarget = 0);
    window.addEventListener("pointermove", onMove);
    document.addEventListener("pointerleave", onLeave);

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.position.z = w / h < 1 ? 13 : 8.4;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let visible = true;
    const io = new IntersectionObserver(([en]) => {
      visible = en.isIntersecting;
      if (visible && !reduced) tl.resume();
      else tl.pause();
    });
    io.observe(el);

    const clock = new THREE.Clock();
    let raf = 0;
    let pulse = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) return;
      const t = reduced ? 2 : clock.getElapsedTime();
      uniforms.uTime.value = t;
      uniforms.uMouseAmp.value += (mouseTarget - uniforms.uMouseAmp.value) * 0.05;
      mouseTarget *= 0.985;
      const lvl = engine.ctx && engine.ctx.state === "running" ? engine.level() : 0;
      pulse += (lvl - pulse) * 0.3;
      uniforms.uPulse.value = pulse;
      bloom.strength = 0.8 + pulse * 0.9;
      if (!reduced) points.rotation.y = Math.sin(t * 0.08) * 0.12;
      composer.render();
    };
    raf = requestAnimationFrame(tick);
    void current;

    return () => {
      cancelAnimationFrame(raf);
      tl.kill();
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      geo.dispose();
      mat.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <div className={className}>
      <div ref={host} className="absolute inset-0" />
      <div className="pointer-events-none absolute bottom-6 right-5 z-[2] text-right sm:bottom-10 sm:right-10" aria-live="off">
        <div className="text-[12px] font-medium text-ink-3">This surface, right now</div>
        <div key={active} className="surface-tex tex-glow mt-1 text-ink">
          <Tex latex={SURFACES[active].latex} display={false} className="text-[17px] sm:text-[20px]" />
        </div>
      </div>
    </div>
  );
}
