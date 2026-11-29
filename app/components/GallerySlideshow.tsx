"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

/* ---------- Tuning knobs ---------- */
const SHOW_FOR = 4500; // ms each image stays on screen
const FADE = 1.1; // seconds for the crossfade
/* ---------------------------------- */

export default function GallerySlideshow({ className = "" }: { className?: string }) {
  const [images, setImages] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();

  // Get the list of images from public/gallery (see app/api/gallery/route.ts)
  useEffect(() => {
    let off = false;
    fetch("/api/gallery")
      .then((r) => r.json())
      .then((list: unknown) => {
        if (!off && Array.isArray(list)) setImages(list as string[]);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);

  // Advance on a timer, loop forever, pause while the tab is hidden
  useEffect(() => {
    if (images.length < 2) return;
    const id = setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % images.length);
    }, SHOW_FOR);
    return () => clearInterval(id);
  }, [images]);

  // Preload the next image so the crossfade never shows a blank frame
  useEffect(() => {
    if (images.length < 2) return;
    const img = new Image();
    img.src = images[(index + 1) % images.length];
  }, [index, images]);

  return (
    <div
      aria-roledescription="carousel"
      aria-label="Gallery"
      className={`relative w-full overflow-hidden rounded-xl bg-neutral-900 ${className}`}
    >
      <AnimatePresence initial={false}>
        {images.length > 0 && (
          // eslint-disable-next-line @next/next/no-img-element
          <motion.img
            key={images[index]}
            src={images[index]}
            alt=""
            draggable={false}
            className="absolute inset-0 h-full w-full select-none object-cover"
            initial={{ opacity: 0, scale: reduced ? 1 : 1.06 }}
            animate={{ opacity: 1, scale: 1 }}
            // keep the old image underneath until the new one has fully faded in
            exit={{ opacity: 0, transition: { duration: 0.01, delay: FADE } }}
            transition={{
              opacity: { duration: FADE, ease: "easeOut" },
              scale: { duration: SHOW_FOR / 1000 + FADE, ease: "linear" },
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}