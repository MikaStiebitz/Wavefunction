"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { crossfadeGains, engine, waveBus } from "@/lib/audio/engine";
import { computePeaks } from "@/lib/audio/renderer";
import { LAYER_HUES, type Layer, type Project } from "@/lib/project";
import { useStudio } from "@/store/studio";

const COLS = 360;
const PER = 8;
const WIDTH = 9;
const HEIGHT = 0.95;
const LANE = 0.7;

const vert = /* glsl */ `
uniform float uTime;
uniform float uPlay;
uniform float uLevel;
uniform float uSize;
uniform float uOpacity;
uniform float uLaneZ;
uniform float uSelected;
uniform float uPixel;
uniform float uMotion;
attribute float aCol;
attribute float aRow;
attribute float aSeed;
attribute float aMin;
attribute float aMax;
varying float vAlpha;
varying float vGlow;
void main() {
  float x = (aCol - 0.5) * ${WIDTH.toFixed(1)};
  float a = mix(aMin, aMax, aRow);
  float d = abs(fract(aCol - uPlay + 0.5) - 0.5);
  float g = exp(-d * d * 2200.0) * uLevel;
  float y = a * ${HEIGHT.toFixed(2)} * (1.0 + g * 0.6);
  y += sin(uTime * 0.8 + aCol * 12.0 + aSeed * 6.0) * 0.018 * uMotion;
  float z = uLaneZ + (aSeed - 0.5) * 0.2 + g * sin(uTime * 9.0 + aSeed * 40.0) * 0.22 * uMotion;
  vec4 mv = modelViewMatrix * vec4(x, y, z, 1.0);
  gl_Position = projectionMatrix * mv;
  float env = abs(aMax - aMin);
  gl_PointSize = uSize * uPixel * (0.6 + g * 0.9 + uSelected * 0.25) * (6.0 / -mv.z);
  vAlpha = min(0.85, uOpacity * (0.16 + 0.34 * smoothstep(0.0, 0.6, env) + g * 0.45 + uSelected * 0.12));
  vGlow = g;
}
`;

const frag = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
varying float vGlow;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5) discard;
  float a = smoothstep(0.5, 0.0, r);
  gl_FragColor = vec4(uColor * (0.8 + min(vGlow, 1.0) * 0.6), a * vAlpha);
}
`;

interface LayerViz {
  points: THREE.Points;
  mat: THREE.ShaderMaterial;
  geo: THREE.BufferGeometry;
  peaks: Float32Array | null;
  unsub: () => void;
  bars: number;
  lane: number;
  opacity: number;
}

function oklchToColor(hue: number) {
  // Render-side approximation of the layer colour (OKLCH L .8 C .14).
  const c = new THREE.Color();
  const tmp = document.createElement("div");
  tmp.style.color = `oklch(0.8 0.14 ${hue})`;
  document.body.appendChild(tmp);
  const rgb = getComputedStyle(tmp).color;
  tmp.remove();
  const m = rgb.match(/[\d.]+/g);
  if (m && rgb.startsWith("rgb")) c.setRGB(+m[0] / 255, +m[1] / 255, +m[2] / 255, THREE.SRGBColorSpace);
  else c.setHSL(hue / 360, 0.7, 0.68);
  return c;
}
const colorCache = new Map<number, THREE.Color>();
function hueColor(hueIndex: number) {
  const hue = LAYER_HUES[hueIndex % LAYER_HUES.length];
  let c = colorCache.get(hue);
  if (!c) colorCache.set(hue, (c = oklchToColor(hue)));
  return c;
}

export function Visualizer3D() {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{ sync: (p: Project, sel: string | null) => void } | null>(null);
  const project = useStudio((s) => s.project);
  const selectedId = useStudio((s) => s.selectedId);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "high-performance" });
    } catch {
      el.innerHTML =
        '<p style="display:grid;place-items:center;height:100%;padding:24px;text-align:center;font-size:14px;color:var(--ink-3)">The 3D view needs WebGL, which isn\'t available here. Everything else still works.</p>';
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("aria-hidden", "true");

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x060708, 0.045);
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(-3.6, 2.5, 9.4);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 4.5;
    controls.maxDistance = 17;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.autoRotate = !reduced;
    controls.autoRotateSpeed = 0.35;
    controls.target.set(0, -0.15, 0);

    const group = new THREE.Group();
    scene.add(group);

    // floor grid
    const grid = new THREE.GridHelper(26, 52, 0x3a4250, 0x1d222b);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.35;
    grid.position.y = -1.45;
    scene.add(grid);

    // dust
    const dustGeo = new THREE.BufferGeometry();
    const dustN = 1400;
    const dust = new Float32Array(dustN * 3);
    for (let i = 0; i < dustN; i++) {
      const r = 12 + Math.random() * 20;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      dust.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.6, r * Math.sin(ph) * Math.sin(th)], i * 3);
    }
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dust, 3));
    const dustPts = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: 0x8fa3c4, size: 0.05, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    scene.add(dustPts);

    // spectrum ring
    const RING = 192;
    const ringPos = new Float32Array(RING * 3);
    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute("position", new THREE.BufferAttribute(ringPos, 3));
    const ring = new THREE.Points(
      ringGeo,
      new THREE.PointsMaterial({
        color: hueColor(0),
        size: 0.07,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    scene.add(ring);
    const fft = new Uint8Array(1024);

    // post-processing
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.12);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const layers = new Map<string, LayerViz>();

    function makeLayer(layer: Layer): LayerViz {
      const n = COLS * PER;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(n * 3);
      const col = new Float32Array(n);
      const row = new Float32Array(n);
      const seed = new Float32Array(n);
      const mn = new Float32Array(n);
      const mx = new Float32Array(n);
      for (let c = 0; c < COLS; c++) {
        for (let k = 0; k < PER; k++) {
          const i = c * PER + k;
          col[i] = (c + Math.random() * 0.9) / COLS;
          row[i] = k / (PER - 1);
          seed[i] = Math.random();
          pos[i * 3] = (col[i] - 0.5) * WIDTH;
        }
      }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("aCol", new THREE.BufferAttribute(col, 1));
      geo.setAttribute("aRow", new THREE.BufferAttribute(row, 1));
      geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
      geo.setAttribute("aMin", new THREE.BufferAttribute(mn, 1));
      geo.setAttribute("aMax", new THREE.BufferAttribute(mx, 1));
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);
      const mat = new THREE.ShaderMaterial({
        vertexShader: vert,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPlay: { value: -1 },
          uLevel: { value: 0 },
          uSize: { value: 7 },
          uOpacity: { value: 1 },
          uLaneZ: { value: 0 },
          uSelected: { value: 0 },
          uPixel: { value: dpr },
          uMotion: { value: reduced ? 0 : 1 },
          uColor: { value: hueColor(layer.hue).clone() },
        },
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      group.add(points);
      const viz: LayerViz = { points, mat, geo, peaks: null, unsub: () => {}, bars: layer.bars, lane: 0, opacity: 1 };
      const apply = (data: Float32Array | null) => {
        if (!data) return;
        const peaks = computePeaks(data, COLS);
        viz.peaks = peaks;
        const amn = geo.getAttribute("aMin") as THREE.BufferAttribute;
        const amx = geo.getAttribute("aMax") as THREE.BufferAttribute;
        for (let c = 0; c < COLS; c++) {
          for (let k = 0; k < PER; k++) {
            amn.array[c * PER + k] = peaks[c * 2];
            amx.array[c * PER + k] = peaks[c * 2 + 1];
          }
        }
        amn.needsUpdate = true;
        amx.needsUpdate = true;
      };
      apply(waveBus.get(layer.id));
      viz.unsub = waveBus.subscribe(layer.id, apply);
      return viz;
    }

    function sync(p: Project, sel: string | null) {
      const xf = crossfadeGains(p.crossfader);
      const ordered = [
        ...p.decks.A.layers.map((l) => ({ l, deck: "A" as const })),
        ...p.decks.B.layers.map((l) => ({ l, deck: "B" as const })),
      ];
      const anySolo = ordered.some(({ l }) => l.solo);
      const seen = new Set<string>();
      ordered.forEach(({ l, deck }, i) => {
        seen.add(l.id);
        let v = layers.get(l.id);
        if (!v) layers.set(l.id, (v = makeLayer(l)));
        const lane = (i - (ordered.length - 1) / 2) * LANE;
        v.lane = lane;
        v.bars = l.bars;
        const audible = anySolo ? l.solo && !l.mute : !l.mute;
        const deckGain = xf[deck] * p.decks[deck].volume;
        const crowd = 1 / Math.sqrt(Math.max(1, ordered.length / 4));
        v.opacity = (audible ? 0.45 + 0.55 * Math.min(1, l.volume * deckGain * 1.1) : 0.14) * crowd;
        v.mat.uniforms.uLaneZ.value = lane;
        v.mat.uniforms.uSelected.value = l.id === sel ? 1 : 0;
        (v.mat.uniforms.uColor.value as THREE.Color).copy(hueColor(l.hue));
      });
      for (const [id, v] of layers) {
        if (!seen.has(id)) {
          v.unsub();
          group.remove(v.points);
          v.geo.dispose();
          v.mat.dispose();
          layers.delete(id);
        }
      }
    }
    api.current = { sync };

    // click a trace to select its layer
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      let best: { id: string; dist: number } | null = null;
      for (const [id, v] of layers) {
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -v.lane);
        const hit = new THREE.Vector3();
        if (!ray.ray.intersectPlane(plane, hit)) continue;
        if (Math.abs(hit.x) > WIDTH / 2) continue;
        const c = Math.min(COLS - 1, Math.max(0, Math.floor((hit.x / WIDTH + 0.5) * COLS)));
        const top = (v.peaks ? v.peaks[c * 2 + 1] : 0.1) * HEIGHT + 0.18;
        const bot = (v.peaks ? v.peaks[c * 2] : -0.1) * HEIGHT - 0.18;
        if (hit.y > top || hit.y < bot) continue;
        const dist = hit.distanceTo(camera.position);
        if (!best || dist < best.dist) best = { id, dist };
      }
      if (best) useStudio.getState().select(best.id);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    // sizing
    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = `${w}px`;
      renderer.domElement.style.height = `${h}px`;
      composer.setSize(w, h);
      bloom.resolution.set(w / 2, h / 2);
      camera.aspect = w / h;
      camera.position.z = w / h < 1.2 ? 12.5 : 9.4;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let visible = true;
    const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    io.observe(el);

    let raf = 0;
    const clock = new THREE.Clock();
    let smoothLevel = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) return;
      const time = clock.getElapsedTime();
      const playing = engine.playing;
      const beat = engine.beat();
      const lvl = playing ? engine.level() : 0;
      smoothLevel += (lvl - smoothLevel) * 0.25;
      for (const v of layers.values()) {
        const u = v.mat.uniforms;
        u.uTime.value = time;
        const loopBeats = v.bars * 4;
        u.uPlay.value = playing ? (beat % loopBeats) / loopBeats : -1;
        u.uLevel.value = playing ? 0.55 + smoothLevel * 0.55 : 0;
        u.uOpacity.value += (v.opacity - u.uOpacity.value) * 0.15;
      }
      // spectrum
      const an = engine.analyser;
      if (an && playing) an.getByteFrequencyData(fft);
      else fft.fill(0);
      for (let i = 0; i < RING; i++) {
        const bin = Math.floor(Math.pow(i / RING, 1.8) * 420) + 2;
        const val = fft[bin] / 255;
        const ang = (i / RING) * Math.PI * 2 + time * 0.05;
        const r = 5.4 + val * 1.4;
        ringPos[i * 3] = Math.cos(ang) * r;
        ringPos[i * 3 + 1] = -1.4 + val * 0.9;
        ringPos[i * 3 + 2] = Math.sin(ang) * r;
      }
      ringGeo.attributes.position.needsUpdate = true;
      if (!reduced) dustPts.rotation.y = time * 0.01;
      bloom.strength = 0.6 + smoothLevel * 0.3;
      controls.update();
      composer.render();
    };
    raf = requestAnimationFrame(tick);

    const stopAuto = () => (controls.autoRotate = false);
    controls.addEventListener("start", stopAuto);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      controls.removeEventListener("start", stopAuto);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      for (const v of layers.values()) {
        v.unsub();
        v.geo.dispose();
        v.mat.dispose();
      }
      dustGeo.dispose();
      ringGeo.dispose();
      controls.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    api.current?.sync(project, selectedId);
  }, [project, selectedId]);

  return <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />;
}
