"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

/* ---------- Tuning knobs ---------- */
const SILVER = 0xd6d9de; // base tint, the texture map darkens the recesses
const ROUGHNESS = 0.78; // multiplier on the roughness map (lower = shinier overall)
const RIM = 0.55; // height of the rolled edge around each stroke
const PUFF = 13; // how raised and rounded the letters feel
const SOFTNESS = 0.006; // roundness radius as a fraction of width (bigger = pillowier)
const HAMMER = 0.6; // 0 = smooth, 1 = strongly hammered
const MAP_WIDTH = 1800; // resolution of the relief map
const GUST_EVERY: [number, number] = [2.5, 5]; // seconds between wind gusts
const GUST_STRENGTH = 0.75; // keep small, it should only breathe
const CLICK_STRENGTH = 0.6;
const PAD = 0.05; // empty margin around the writing (fraction of width)
/* ---------------------------------- */

type Props = {
  /** Path to your SVG inside /public */
  src?: string;
  label?: string;
  className?: string;
};

/** Dark studio with a few bright strip lights: gives crisp, high-contrast chrome reflections */
function makeStudioEnv() {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x1c1e22);
  const strip = (w: number, h: number, x: number, y: number, z: number, v: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide })
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  strip(10, 1.8, 0, 6, 4, 6); // top softbox
  strip(2, 10, -7, 0, 3, 5); // left strip
  strip(2, 10, 7, 0, -2, 3.5); // right strip
  strip(12, 3, 0, -5, 3, 1.6); // low fill
  strip(14, 4, 0, 0, 8, 0.9); // soft front fill
  return env;
}

/** Separable box blur, edges clamped */
function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / d;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / d;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function blur3(src: Float32Array, w: number, h: number, r: number) {
  let a = boxBlur(src, w, h, r);
  a = boxBlur(a, w, h, r);
  return boxBlur(a, w, h, r);
}

function toCanvasTexture(data: Uint8ClampedArray, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  const imageData = ctx.createImageData(w, h);
  imageData.data.set(data);
  ctx.putImageData(imageData, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

/** Turn a rendered SVG into an alpha cutout and a puffy, hammered normal map */
function buildMaps(img: HTMLImageElement, W: number, H: number, iw: number, ih: number) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, (W - iw) / 2, (H - ih) / 2, iw, ih);
  const px = ctx.getImageData(0, 0, W, H).data;

  const n = W * H;
  const mask = new Float32Array(n);
  let coverage = 0;
  for (let i = 0; i < n; i++) {
    mask[i] = px[i * 4 + 3] / 255;
    coverage += mask[i];
  }
  // SVG had a solid background: treat dark pixels as the ink instead
  if (coverage / n > 0.85) {
    for (let i = 0; i < n; i++) {
      const lum = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
      mask[i] = 1 - lum;
    }
  }

  const norm = (arr: Float32Array) => {
    let lo = 1e9;
    let hi = -1e9;
    for (let i = 0; i < arr.length; i++) {
      lo = Math.min(lo, arr[i]);
      hi = Math.max(hi, arr[i]);
    }
    const span = hi - lo || 1;
    for (let i = 0; i < arr.length; i++) arr[i] = (arr[i] - lo) / span;
    return arr;
  };
  const randomField = (r: number) => {
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = Math.random();
    return norm(blur3(f, W, H, r));
  };

  // Rolled rim: a raised ridge along every edge, with a calmer centre
  const soft = blur3(mask, W, H, Math.max(2, Math.round(W * SOFTNESS)));
  const ridge = new Float32Array(n);
  const height = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, soft[i]);
    ridge[i] = 4 * v * (1 - v);
    height[i] = 0.5 * v + RIM * ridge[i];
  }

  // Hand-hammered dents (coarse) and tool grain (fine)
  const coarse = randomField(Math.round(W * 0.005));
  const fine = randomField(1);
  for (let i = 0; i < n; i++) {
    height[i] += (coarse[i] - 0.5) * HAMMER * 0.22 + (fine[i] - 0.5) * HAMMER * 0.06;
  }

  // Height -> normal map, plus alpha cutout, roughness and tone maps
  const normal = new Uint8ClampedArray(n * 4);
  const alpha = new Uint8ClampedArray(n * 4);
  const rough = new Uint8ClampedArray(n * 4);
  const tone = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const xl = x > 0 ? i - 1 : i;
      const xr = x < W - 1 ? i + 1 : i;
      const yu = y > 0 ? i - W : i;
      const yd = y < H - 1 ? i + W : i;
      const gx = (height[xr] - height[xl]) * PUFF;
      const gy = (height[yd] - height[yu]) * PUFF;
      const len = Math.hypot(gx, gy, 1);
      normal[i * 4] = ((-gx / len) * 0.5 + 0.5) * 255;
      normal[i * 4 + 1] = ((gy / len) * 0.5 + 0.5) * 255;
      normal[i * 4 + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      normal[i * 4 + 3] = 255;

      const a = Math.min(1, Math.max(0, mask[i])) * 255;
      alpha[i * 4] = alpha[i * 4 + 1] = alpha[i * 4 + 2] = a;
      alpha[i * 4 + 3] = 255;

      // Polished, bright ridges; duller, darker, slightly pitted recesses
      const pit = fine[i] > 0.84 ? 1 : 0;
      const rg = Math.min(1, ridge[i]);
      let lum = 0.7 + 0.14 * rg + (coarse[i] - 0.5) * 0.16;
      if (pit) lum *= 0.6;
      lum = Math.min(1, Math.max(0, lum));
      let r = 0.4 - 0.12 * rg + (coarse[i] - 0.5) * 0.18 + pit * 0.15;
      r = Math.min(1, Math.max(0.12, r));
      rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = r * 255;
      rough[i * 4 + 3] = 255;
      tone[i * 4] = tone[i * 4 + 1] = tone[i * 4 + 2] = lum * 255;
      tone[i * 4 + 3] = 255;
    }
  }
  const colorMap = toCanvasTexture(tone, W, H);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  return {
    normalMap: toCanvasTexture(normal, W, H),
    alphaMap: toCanvasTexture(alpha, W, H),
    roughMap: toCanvasTexture(rough, W, H),
    colorMap,
  };
}

export default function MetalText({
  src = "/bygrandeur.svg",
  label = "ByGrandeur",
  className = "",
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const fallbackRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    let disposed = false;
    let raf = 0;
    let visible = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      return; // no WebGL: the fallback text stays visible
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    const canvas = renderer.domElement;
    canvas.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;display:block;cursor:pointer;touch-action:manipulation;";
    wrap.appendChild(canvas);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(makeStudioEnv(), 0.04).texture;
    scene.environment = envTex;

    const key = new THREE.DirectionalLight(0xffffff, 0.5);
    key.position.set(-1, 1.2, 1.5);
    scene.add(key);

    const glint = new THREE.PointLight(0xffffff, 0, 0, 2);
    glint.position.set(-1, 0.1, 0.5);
    scene.add(glint);

    const tilt = new THREE.Group();
    scene.add(tilt);

    let material: THREE.MeshStandardMaterial | null = null;
    let geometry: THREE.PlaneGeometry | null = null;
    let maps: ReturnType<typeof buildMaps> | null = null;
    let camera: THREE.OrthographicCamera | null = null;
    let mesh: THREE.Mesh | null = null;
    let halfW = 0.5;
    let objectUrl = "";

    /* ---------- Load the SVG and bake the relief ---------- */
    (async () => {
      try {
        const text = await (await fetch(src)).text();
        if (disposed) return;

        const doc = new DOMParser().parseFromString(text, "image/svg+xml");
        const svg = doc.documentElement;
        let vb = svg
          .getAttribute("viewBox")
          ?.trim()
          .split(/[\s,]+/)
          .map(Number);
        if (!vb || vb.length !== 4 || vb.some(isNaN)) {
          const w = parseFloat(svg.getAttribute("width") || "") || 1000;
          const h = parseFloat(svg.getAttribute("height") || "") || 300;
          vb = [0, 0, w, h];
          svg.setAttribute("viewBox", vb.join(" "));
        }
        const aspect = vb[2] / vb[3];
        const W = MAP_WIDTH;
        const iw = W * (1 - 2 * PAD);
        const ih = iw / aspect;
        const H = Math.round(ih + 2 * W * PAD);
        svg.setAttribute("width", String(iw));
        svg.setAttribute("height", String(ih));

        objectUrl = URL.createObjectURL(
          new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" })
        );
        const img = new Image();
        await new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error("SVG failed to render"));
          img.src = objectUrl;
        });
        if (disposed) return;

        maps = buildMaps(img, W, H, iw, ih);
        material = new THREE.MeshStandardMaterial({
          color: SILVER,
          metalness: 1,
          roughness: ROUGHNESS,
          map: maps.colorMap,
          roughnessMap: maps.roughMap,
          normalMap: maps.normalMap,
          alphaMap: maps.alphaMap,
          alphaTest: 0.5,
          envMapIntensity: 1,
        });
        geometry = new THREE.PlaneGeometry(1, H / W);
        mesh = new THREE.Mesh(geometry, material);
        tilt.add(mesh);

        halfW = 0.5;
        const halfH = H / W / 2;
        camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 10);
        camera.position.z = 2;
        wrap.style.aspectRatio = `${W} / ${H}`;

        resize();
        if (fallbackRef.current) fallbackRef.current.style.opacity = "0";
      } catch {
        /* load failed: fallback text stays */
      }
    })();

    /* ---------- Motion: a damped spring driven by gusts and clicks ---------- */
    const s = { rx: 0, ry: 0, vx: 0, vy: 0 };
    const flash = { p: 1, amp: 0 };
    let nextGust = 1.2;

    const startFlash = (amp: number) => {
      flash.p = 0;
      flash.amp = amp;
    };

    const gust = () => {
      const dir = Math.random() < 0.5 ? -1 : 1;
      s.vy += dir * GUST_STRENGTH * (0.7 + Math.random() * 0.6);
      s.vx += (Math.random() - 0.5) * GUST_STRENGTH * 0.6;
      startFlash(0.55);
    };

    const onPointerDown = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      s.vy += nx * CLICK_STRENGTH;
      s.vx -= ny * CLICK_STRENGTH;
      startFlash(1);
    };
    canvas.addEventListener("pointerdown", onPointerDown);

    /* ---------- Sizing & visibility ---------- */
    function resize() {
      const w = wrap!.clientWidth;
      const h = wrap!.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
    }
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    io.observe(wrap);

    /* ---------- Render loop ---------- */
    const clock = new THREE.Clock();
    let elapsed = 0;

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (!visible || document.hidden || !camera || !mesh || !material) return;
      elapsed += dt;

      if (!reduced && elapsed > nextGust) {
        gust();
        nextGust = elapsed + GUST_EVERY[0] + Math.random() * (GUST_EVERY[1] - GUST_EVERY[0]);
      }

      s.vx += (-40 * s.rx - 6 * s.vx) * dt;
      s.vy += (-40 * s.ry - 6 * s.vy) * dt;
      s.rx += s.vx * dt;
      s.ry += s.vy * dt;

      const breathe = reduced ? 0 : 1;
      tilt.rotation.y = s.ry + Math.sin(elapsed * 0.6) * 0.012 * breathe;
      tilt.rotation.x = s.rx + Math.sin(elapsed * 0.45) * 0.008 * breathe;

      if (flash.p < 1) {
        flash.p = Math.min(1, flash.p + dt / 0.9);
        const e = 1 - Math.pow(1 - flash.p, 3);
        glint.position.x = THREE.MathUtils.lerp(-halfW * 1.3, halfW * 1.3, e);
        glint.intensity = Math.sin(Math.PI * flash.p) * 5 * flash.amp * (reduced ? 0.4 : 1);
        material.envMapIntensity = 1 + Math.sin(Math.PI * flash.p) * 0.7 * flash.amp;
      } else if (glint.intensity !== 0) {
        glint.intensity = 0;
        material.envMapIntensity = 1;
      }

      renderer.render(scene, camera);
    };
    frame();

    /* ---------- Cleanup ---------- */
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      geometry?.dispose();
      material?.dispose();
      maps?.normalMap.dispose();
      maps?.alphaMap.dispose();
      maps?.roughMap.dispose();
      maps?.colorMap.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [src]);

  return (
    <div
      ref={wrapRef}
      role="img"
      aria-label={label}
      className={`relative select-none ${className}`}
      style={{ aspectRatio: "4 / 1" }}
    >
      {/* Shown until the metal text is ready, or if WebGL is unavailable */}
      <span
        ref={fallbackRef}
        aria-hidden="true"
        className="absolute inset-0 flex items-center text-[clamp(2rem,8vw,4rem)] italic text-neutral-300 transition-opacity duration-700"
        style={{ fontFamily: "cursive" }}
      >
        {label}
      </span>
    </div>
  );
}