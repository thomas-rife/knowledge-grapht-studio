"use client";

import { useEffect, useRef } from "react";
import { useStoreApi } from "@xyflow/react";
import {
  fragmentSource,
  GRAPH_FRAME_MS,
  MAX_NODES,
  MIN_LIQUID_ZOOM,
  vertexSource,
  visibleDrops,
} from "@/lib/graph/liquid-drops";

/** Decorative only: React Flow retains nodes, labels, handles, edges and events. */
export function LiquidGraphLayer({enabled = true}: {enabled?: boolean}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const store = useStoreApi();
  const enabledRef = useRef(enabled);
  const redraw = useRef<() => void>(() => {});
  enabledRef.current = enabled;
  useEffect(() => { redraw.current(); },[enabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = canvas?.parentElement;
    if (!canvas || !root) return;
    let disposed = false;
    let contextLost = false;
    let pendingFrame = 0;
    let visible = true;
    let lastFrame = "";
    let lastDrawAt = -Infinity;
    const mode = (value: string) => {
      root.dataset.liquidNodes = value;
      canvas.hidden = value !== "on";
    };
    mode("unavailable");
    const gl = canvas.getContext("webgl", { antialias: false, alpha: false });
    if (!gl) return;
    const shaders: WebGLShader[] = [];
    const program = gl.createProgram();
    const buffer = gl.createBuffer();
    const release = () => {
      if (buffer) gl.deleteBuffer(buffer);
      if (program) gl.deleteProgram(program);
      shaders.forEach((shader) => gl.deleteShader(shader));
    };
    try {
      if (!program || !buffer)
        throw new Error("Unable to allocate liquid graph renderer");
      for (const [type, source] of [
        [gl.VERTEX_SHADER, vertexSource],
        [gl.FRAGMENT_SHADER, fragmentSource],
      ] as const) {
        const shader = gl.createShader(type);
        if (!shader) throw new Error("Unable to allocate graph shader");
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw new Error(
            gl.getShaderInfoLog(shader) || "Graph shader unavailable",
          );
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(
          gl.getProgramInfoLog(program) || "Graph shader unavailable",
        );
    } catch (error) {
      console.warn("Liquid graph unavailable; using flat nodes.", error);
      release();
      return;
    }
    const attribute = gl.getAttribLocation(program!, "a");
    const uniforms = Object.fromEntries(
      ["uRes", "uB[0]", "uM[0]", "uE[0]", "uDpr", "uCount", "uView"].map(
        (name) => [name, gl.getUniformLocation(program!, name)],
      ),
    );
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    const blobs = new Float32Array(MAX_NODES * 3);
    // Missing progress uses the light-blue baseline; never invent mastery scores.
    const masteries = new Float32Array(MAX_NODES);
    const emphases = new Float32Array(MAX_NODES);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const emphasisFades = new Map<
      string,
      { value: number; from: number; target: number; startedAt: number }
    >();
    const draw = (now: number) => {
      pendingFrame = 0;
      if (disposed || contextLost || !visible || document.hidden) return;
      if (now - lastDrawAt < GRAPH_FRAME_MS - 0.1) {
        pendingFrame = requestAnimationFrame(draw);
        return;
      }
      if (!enabledRef.current) { mode("paused"); lastFrame=""; return; }
      const { width, height, transform, nodeLookup } = store.getState();
      if (!width || !height) return;
      let drops = visibleDrops(nodeLookup.values(), transform, width, height);
      if (
        transform[2] < MIN_LIQUID_ZOOM ||
        drops.length > MAX_NODES ||
        !drops.length
      ) {
        mode(
          transform[2] < MIN_LIQUID_ZOOM
            ? "zoomed-out"
            : drops.length > MAX_NODES
              ? "node-limit"
              : "empty",
        );
        lastFrame = "";
        return;
      }
      let fading = false;
      drops = drops.map((drop, index) => {
        const key = drop.id ?? String(index);
        let fade = emphasisFades.get(key);
        if (!fade) {
          fade = { value: 1, from: 1, target: drop.emphasis, startedAt: now };
          emphasisFades.set(key, fade);
        } else if (fade.target !== drop.emphasis) {
          fade.from = fade.value;
          fade.target = drop.emphasis;
          fade.startedAt = now;
        }
        const progress = reducedMotion.matches
          ? 1
          : Math.min(1, (now - fade.startedAt) / 240);
        const eased = progress * progress * (3 - 2 * progress);
        fade.value = fade.from + (fade.target - fade.from) * eased;
        if (progress < 1 && fade.from !== fade.target) fading = true;
        return { ...drop, emphasis: fade.value };
      });
      // Bound GPU work on Retina displays and wide monitors to about 1.5M pixels.
      const dpr = Math.min(
        window.devicePixelRatio || 1,
        1.5,
        Math.sqrt(1_500_000 / (width * height)),
      );
      const signature = JSON.stringify([width, height, transform, drops, dpr]);
      if (signature === lastFrame) {
        if (fading) pendingFrame = requestAnimationFrame(draw);
        return;
      }
      lastFrame = signature;
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      gl.viewport(0, 0, pixelWidth, pixelHeight);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 0, 0);
      blobs.fill(0);
      masteries.fill(0);
      emphases.fill(1);
      drops.forEach((drop, index) => {
        blobs.set([drop.x * dpr, drop.y * dpr, drop.radius * dpr], index * 3);
        masteries[index] = drop.mastery;
        emphases[index] = drop.emphasis;
      });
      gl.uniform2f(uniforms.uRes, pixelWidth, pixelHeight);
      gl.uniform3fv(uniforms["uB[0]"], blobs);
      gl.uniform1fv(uniforms["uM[0]"], masteries);
      gl.uniform1fv(uniforms["uE[0]"], emphases);
      gl.uniform1i(uniforms.uCount, drops.length);
      gl.uniform3f(uniforms.uView, ...transform);
      gl.uniform1f(uniforms.uDpr, dpr);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      lastDrawAt = now;
      mode("on");
      if (fading) pendingFrame = requestAnimationFrame(draw);
    };
    // Coalesce store updates into the next frame and read the latest positions then.
    // No perpetual animation loop: a stationary graph consumes no rendering work.
    const schedule = () => {
      if (!disposed && !contextLost && !pendingFrame)
        pendingFrame = requestAnimationFrame(draw);
    };
    redraw.current = schedule;
    const unsubscribe = store.subscribe(schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) schedule();
    });
    intersection.observe(root);
    const loseContext = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      mode("unavailable");
      if (pendingFrame) cancelAnimationFrame(pendingFrame);
      pendingFrame = 0;
    };
    // Keep the fully functional flat view after context loss; remount retries WebGL.
    canvas.addEventListener("webglcontextlost", loseContext);
    reducedMotion.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      disposed = true;
      redraw.current = () => {};
      cancelAnimationFrame(pendingFrame);
      unsubscribe();
      observer.disconnect();
      intersection.disconnect();
      canvas.removeEventListener("webglcontextlost", loseContext);
      reducedMotion.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", schedule);
      release();
      delete root.dataset.liquidNodes;
    };
  }, [store]);

  return (
    <canvas
      ref={canvasRef}
      className="instructor-graph-liquid"
      aria-hidden="true"
      hidden
    />
  );
}
