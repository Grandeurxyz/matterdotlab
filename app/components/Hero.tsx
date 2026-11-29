"use client";

import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import MetalText from "./MetalText";

const EASE = [0.22, 1, 0.36, 1] as const;
const INTRO = "An independent creative studio making things at the intersection of art, design and code.";

/* ---------- Tuning knobs ---------- */
const MOVE_DISTANCE = 0.9; // scroll distance (in screen heights) the name takes to reach the corner
const FINAL_WIDTH_DESKTOP = 0.22; // name width in the corner, as a fraction of screen width
const FINAL_WIDTH_MOBILE = 0.5;
/* ---------------------------------- */

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export default function Hero() {
  const runwayRef = useRef<HTMLElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const runway = runwayRef.current;
    const sticky = stickyRef.current;
    const name = nameRef.current;
    const text = textRef.current;
    if (!runway || !sticky || !name || !text) return;

    let raf = 0;

    const update = () => {
      raf = 0;
      const vw = sticky.clientWidth;
      const vh = sticky.clientHeight;
      const w = name.offsetWidth; // layout size, unaffected by the transform below
      const h = name.offsetHeight;
      if (!w || !h) return;

      const mobile = vw < 768;
      const padX = mobile ? 12 : 28;
      const padY = mobile ? 16 : 28;

      // 0 at the top of the page, 1 once the name has reached the corner
      const scrolled = -runway.getBoundingClientRect().top;
      const e = easeInOut(clamp(scrolled / (vh * MOVE_DISTANCE)));

      const targetW = mobile ? vw * FINAL_WIDTH_MOBILE : Math.max(200, vw * FINAL_WIDTH_DESKTOP);
      const s1 = targetW / w;
      const s = 1 + (s1 - 1) * e;

      // The name starts centred and ends at the top left. The metal canvas has a
      // small built-in margin, so pull it back slightly to line up with the padding.
      const inset = 0.045 * targetW;
      const x = -w / 2 + (-vw / 2 + padX - inset + w / 2) * e;
      const y = -h / 2 + (-vh / 2 + padY - inset + h / 2) * e;
      name.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`;
      name.style.visibility = "visible";

      // Push the subtext down so the shrunken name never covers it
      const finalNameH = h * s1;
      text.style.paddingTop = `${padY + e * (finalNameH + padY * 0.4)}px`;
    };

    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const ro = new ResizeObserver(schedule); // also catches the name finishing loading
    ro.observe(name);
    ro.observe(sticky);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      ro.disconnect();
    };
  }, []);

  return (
    // The tall runway gives you room to scroll while the screen stays pinned
    <section ref={runwayRef} id="home" className="relative h-[290svh] w-full bg-black">
      <div ref={stickyRef} className="sticky top-0 h-[100svh] w-full overflow-hidden bg-black">
        {/* Subtext: big, fills the screen, sits underneath the name */}
        <div
          ref={textRef}
          className="absolute inset-0 z-10 px-3 pb-6 pt-4 md:px-7 md:pb-8 md:pt-7"
        >
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1, ease: EASE, delay: 0.5 }}
            className="max-w-[18ch] break-words font-medium leading-[0.98] tracking-tight text-neutral-100 [font-size:min(12.5vw,10svh)] md:max-w-none md:[font-size:min(9.5vw,13svh)]"
          >
            {INTRO}
          </motion.p>
        </div>

        {/* Name: starts big and centred, moves to the top left as you scroll */}
        <div
          ref={nameRef}
          style={{ visibility: "hidden", transformOrigin: "top left" }}
          className="absolute left-1/2 top-1/2 z-20 w-[96vw] max-w-[1700px] will-change-transform md:w-[88vw]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1.2, ease: EASE, delay: 0.1 }}
          >
            <MetalText src="/bygrandeur.svg" label="ByGrandeur" className="w-full" />
          </motion.div>
        </div>
      </div>
    </section>
  );
}