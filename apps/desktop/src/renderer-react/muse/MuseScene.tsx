import { useEffect, useRef, type ReactNode } from "react";
import {
  solveMusePose,
  stepOrbitAngle,
} from "../../../../../packages/core/src/muse-3d/kinematics.ts";
import type {
  MuseCursor,
  MuseDragState,
  MuseMaterialFinish,
  MuseMoodState,
  MusePetSkin,
  MuseSpringState,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import type { MuseRenderer } from "./muse-renderer.ts";
import { createMuseRenderer } from "./muse-renderer.ts";
import { readDocumentMusePalette } from "./muse-tokens.ts";

export interface MuseSceneProps {
  finish?: MuseMaterialFinish;
  mood?: MuseMoodState;
  skin?: MusePetSkin;
  /** Increments on every poke/pet so the sprite can play its jelly impulse. */
  impulse?: number;
  reducedMotion?: boolean;
  orbitLocked?: boolean;
  className?: string;
  onPoke?: () => void;
  onPet?: () => void;
  children?: ReactNode;
}

const TAU = Math.PI * 2;
const TAP_MOVE_PX = 6;
const TAP_MS = 400;
const PET_HOLD_MS = 450;
const SLOW_DRAW_MS = 28;
const FAST_DRAW_MS = 14;
const SLOW_FRAME_MS = 125;
const CANVAS2D_FRAME_MS = 100;

export function MuseScene({
  finish = "porcelain",
  mood = "idle",
  skin = "red-panda",
  impulse,
  reducedMotion,
  orbitLocked = false,
  className,
  onPoke,
  onPet,
  children,
}: MuseSceneProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MuseRenderer | null>(null);
  const moodRef = useRef<MuseMoodState>(mood);
  const skinRef = useRef<MusePetSkin>(skin);
  const lastImpulseRef = useRef<number | undefined>(impulse);
  const lockRef = useRef<boolean>(orbitLocked);
  const reducedRef = useRef<boolean>(false);
  const cursorRef = useRef<MuseCursor>({ x: 0, y: 0 });
  const dragRef = useRef<MuseDragState>({ active: false, deltaX: 0, velocity: 0 });
  const orbitRef = useRef<MuseSpringState>({ position: 0, velocity: 0 });
  const pokeRef = useRef<(() => void) | undefined>(onPoke);
  const petRef = useRef<(() => void) | undefined>(onPet);
  const dirtyRef = useRef<boolean>(true);

  moodRef.current = mood;
  skinRef.current = skin;
  lockRef.current = orbitLocked;
  pokeRef.current = onPoke;
  petRef.current = onPet;

  useEffect(() => {
    dirtyRef.current = true;
    rendererRef.current?.setSkin?.(skin);
  }, [skin]);

  useEffect(() => {
    if (impulse === undefined || lastImpulseRef.current === impulse) return;
    lastImpulseRef.current = impulse;
    dirtyRef.current = true;
    rendererRef.current?.triggerPulse?.();
  }, [impulse]);

  useEffect(() => {
    if (reducedMotion !== undefined) {
      reducedRef.current = reducedMotion;
      dirtyRef.current = true;
      return;
    }
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedRef.current = query.matches;
    dirtyRef.current = true;
    const onChange = (event: MediaQueryListEvent) => {
      reducedRef.current = event.matches;
      dirtyRef.current = true;
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [reducedMotion]);

  useEffect(() => {
    dirtyRef.current = true;
  }, [mood, finish, reducedMotion, orbitLocked]);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;

    const palette = readDocumentMusePalette(canvas.ownerDocument);
    const renderer: MuseRenderer = createMuseRenderer(canvas, palette, finish, skinRef.current);
    rendererRef.current = renderer;
    canvas.dataset.museBackend = renderer.backend;
    canvas.dataset.museVrm = renderer.vrmStatus;
    host.dataset.museFinish = finish;

    // Applied at the top of the next frame, never straight from the observer:
    // resizing reallocates (and clears) the drawing buffer, and ResizeObserver
    // callbacks run after the frame was already drawn, which would leave the
    // canvas blank for every frame of a CSS geometry transition.
    let pendingWidth = 1;
    let pendingHeight = 1;
    let resizePending = true;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      pendingWidth = Math.max(1, rect.width);
      pendingHeight = Math.max(1, rect.height);
      resizePending = true;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    measure();

    let slowRender = false;
    let lastDrawAt = 0;
    let needsImmediateDraw = true;

    const toCursor = (event: PointerEvent): MuseCursor => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
      return {
        x: Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1)),
        y: Math.max(-1, Math.min(1, 1 - ((event.clientY - rect.top) / rect.height) * 2)),
      };
    };

    let lastPointerX = 0;
    let pressTimer = 0;
    interface PressState { x: number; y: number; at: number; moved: boolean; petted: boolean }
    let press: PressState | null = null;
    const clearPressTimer = () => {
      if (pressTimer) window.clearTimeout(pressTimer);
      pressTimer = 0;
    };
    const onPointerMove = (event: PointerEvent) => {
      cursorRef.current = toCursor(event);
      needsImmediateDraw = true;
      if (!dragRef.current.active) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0) return;
      if (press && !press.moved) {
        const dx = event.clientX - press.x;
        const dy = event.clientY - press.y;
        if (Math.hypot(dx, dy) > TAP_MOVE_PX) {
          press.moved = true;
          clearPressTimer();
        }
      }
      dragRef.current.deltaX += ((event.clientX - lastPointerX) / rect.width) * TAU;
      lastPointerX = event.clientX;
    };
    const onPointerDown = (event: PointerEvent) => {
      needsImmediateDraw = true;
      dragRef.current.active = true;
      lastPointerX = event.clientX;
      press = { x: event.clientX, y: event.clientY, at: performance.now(), moved: false, petted: false };
      clearPressTimer();
      pressTimer = window.setTimeout(() => {
        if (press && !press.moved && !press.petted) {
          press.petted = true;
          petRef.current?.();
        }
      }, PET_HOLD_MS);
      if (!canvas.hasPointerCapture?.(event.pointerId)) {
        try {
          canvas.setPointerCapture?.(event.pointerId);
        } catch (error) {
          // Synthetic Playwright/Xvfb pointers can reject capture changes; orbit
          // still works without capture, so this must never abort the gesture.
          void error;
        }
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      needsImmediateDraw = true;
      clearPressTimer();
      if (press && !press.moved && !press.petted && performance.now() - press.at < TAP_MS) {
        pokeRef.current?.();
      }
      press = null;
      dragRef.current.active = false;
      if (canvas.hasPointerCapture?.(event.pointerId)) {
        try {
          canvas.releasePointerCapture?.(event.pointerId);
        } catch (error) {
          // The pointer may already be gone (e.g. synthetic Xvfb events).
          void error;
        }
      }
    };
    const onPointerLeave = () => {
      needsImmediateDraw = true;
      clearPressTimer();
      press = null;
      cursorRef.current = { x: 0, y: 0 };
    };

    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);

    let elapsedMs = 0;
    let last = performance.now();
    let raf = 0;
    const scheduleNextFrame = () => {
      if (raf === 0 && !document.hidden) raf = requestAnimationFrame(loop);
    };
    const loop = (now: number) => {
      raf = 0;
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      elapsedMs += dt * 1000;

      if (resizePending) {
        resizePending = false;
        renderer.resize(pendingWidth, pendingHeight, window.devicePixelRatio || 1);
        needsImmediateDraw = true;
      }

      const drag = dragRef.current;
      if (drag.active) needsImmediateDraw = true;

      orbitRef.current = stepOrbitAngle(orbitRef.current, drag.deltaX, drag.active, {
        locked: lockRef.current,
        reducedMotion: reducedRef.current,
        dtSeconds: dt,
      });
      drag.deltaX = 0;

      const frame = solveMusePose({
        state: moodRef.current,
        elapsedMs,
        cursor: cursorRef.current,
        drag: { active: drag.active, deltaX: 0, velocity: orbitRef.current.velocity },
        reducedMotion: reducedRef.current,
        orbitAngle: orbitRef.current.position,
      });

      if (dirtyRef.current) {
        dirtyRef.current = false;
        needsImmediateDraw = true;
      }

      const minFrameMs = renderer.backend === "canvas2d" ? CANVAS2D_FRAME_MS : slowRender ? SLOW_FRAME_MS : 0;
      const throttled = minFrameMs > 0 && !needsImmediateDraw && now - lastDrawAt < minFrameMs;
      if (!document.hidden && !throttled) {
        const t0 = performance.now();
        renderer.draw(frame, dt, reducedRef.current);
        const drawMs = performance.now() - t0;
        if (drawMs > SLOW_DRAW_MS) slowRender = true;
        else if (drawMs < FAST_DRAW_MS) slowRender = false;
        lastDrawAt = now;
        needsImmediateDraw = false;

        if (canvas.dataset.museBackend !== renderer.backend) {
          canvas.dataset.museBackend = renderer.backend;
        }
        if (canvas.dataset.museVrm !== renderer.vrmStatus) {
          canvas.dataset.museVrm = renderer.vrmStatus;
        }

        const moodValue = frame.state;
        const gazeValue = frame.gaze.x.toFixed(2);
        const orbitValue = frame.orbitAngle.toFixed(3);
        const coreValue = frame.chestCore.glow.toFixed(2);
        const ringValue = frame.pedestal.ringScale.toFixed(2);
        if (host.dataset.museMood !== moodValue) host.dataset.museMood = moodValue;
        if (host.dataset.museGazeX !== gazeValue) host.dataset.museGazeX = gazeValue;
        if (host.dataset.museOrbit !== orbitValue) host.dataset.museOrbit = orbitValue;
        if (host.dataset.museCore !== coreValue) host.dataset.museCore = coreValue;
        if (host.dataset.museRing !== ringValue) host.dataset.museRing = ringValue;
      }
      scheduleNextFrame();
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (raf !== 0) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
        return;
      }
      last = performance.now();
      needsImmediateDraw = true;
      scheduleNextFrame();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    scheduleNextFrame();

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearPressTimer();
      observer.disconnect();
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      renderer.dispose();
      if (rendererRef.current === renderer) rendererRef.current = null;
      delete canvas.dataset.museVrm;
      delete canvas.dataset.museBackend;
    };
  }, [finish]);

  return (
    <div
      ref={hostRef}
      className={`muse-stage${className ? ` ${className}` : ""}`}
      data-muse-stage
      data-muse-skin={skin}
    >
      <canvas
        ref={canvasRef}
        className="muse-canvas"
        role="img"
        aria-label="Muse 3D 伙伴"
        data-muse-canvas
      />
      {children}
    </div>
  );
}
