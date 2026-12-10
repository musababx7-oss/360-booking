"use client";
// The black hole after signing in: it opens behind the planet and the form in the sign-in scene, pulls them and
// the stars into it, then grows over the whole screen while the member's own page loads.
// Only transform and opacity move (black-hole.module.css), so it stays smooth on phones and laptops.
// The scene marks its parts with data-bh="sky" | "planet" | "card"; enterBlackHole() switches the scene on.
import styles from "./black-hole.module.css";

/** The scene root class: put it on the element that holds the data-bh parts and <BlackHole />. */
export const blackHoleScene = styles.scene;

export function BlackHole() {
  return (
    <div aria-hidden className={styles.hole}>
      <div className={styles.lens} />
      <div className={styles.disk} />
      <div className={styles.core} />
    </div>
  );
}

const DURATION_MS = 2500;

/** Plays the black hole in the open sign-in scene and resolves when the screen is covered. */
export function enterBlackHole(): Promise<void> {
  const scene = document.querySelector<HTMLElement>(`.${styles.scene}`);
  if (!scene || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
  scene.dataset.blackhole = "on";
  return new Promise((resolve) => setTimeout(resolve, DURATION_MS));
}
