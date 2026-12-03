<script setup lang="ts">
import * as T from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from "vue";

import MotorPoseControls from "./MotorPoseControls.vue";
import {
  demoFov,
  slidePoses,
  storageKey,
  readPose,
  type PoseSlide,
  type MotorPose,
} from "../lib/motorPose";
import { StripChart, renderScale } from "../lib/chart";
import { FocSim, type Sample, initSim, unpack } from "../lib/foc";
import { createMotor } from "../lib/motor3d";

const CHART_WINDOW_S = 3.5;
const DEMO_TIME_SCALE = 0.35;
const SPEED_LOOP_TIME_SCALE = 1 / 12;
const SPEED_LOOP_ROTOR_DIVISOR = 24;
const AMBIENT_MODEL_RPM = 700;
const AMBIENT_VISIBLE_RPM = 2;
const AMBIENT_FRAME_MS = 1000 / 20;
const COMMAND_TIMES = [0, 0.35, 1.5, 2.6, CHART_WINDOW_S];
const VELOCITY_RPM = [700, 1700, 1700, 700];
const VELOCITY_LOAD_NM = [0, 0, 0.2, 0];
const CURRENT_IQ = [2, 5, -4, 2];
const CURRENT_LOAD_NM = 0.05;
const HOLD_LOAD_NM = 0.05;
/** Aim for about this many points per chart window. */
const CHART_POINTS = 800;
const PHASE_WINDOW_S = 0.018;
const PHASE_DECIMATION = 5;
const CHART_INTERVAL_MS = 1000 / 30;

const props = defineProps<{
  demo: boolean;
  linkLost: boolean;
  editing: boolean;
  slideNo: number;
  poseSlides: PoseSlide[];
  demoNo?: number;
  step: number;
  staticFrame: boolean;
}>();
const interior = computed(() => props.demo && props.step >= 1);
const showCharts = computed(() => props.demo && props.step >= 2);
const currentMode = computed(() => props.demo && props.step === 3);
const sensorless = computed(() => props.demo && props.step >= 4);
const speedLoop = computed(() => props.demo && props.step === 2);
const speedCue = ref("");
const stageTitle = computed(() =>
  sensorless.value
    ? "Без датчиков Холла"
    : currentMode.value
      ? "Контур тока"
      : showCharts.value
        ? "Контур скорости"
        : "Flipsky 5065",
);
const failed = ref("");
const editorSlot = ref("text");
const overrides = ref<Record<string, MotorPose>>({});
const selectedSlide = computed(
  () =>
    props.poseSlides.find((slide) =>
      props.editing ? slide.id === editorSlot.value : slide.no === props.slideNo,
    ) ?? props.poseSlides[0],
);
const slot = computed(() => selectedSlide.value?.id ?? "text");
const defaults = computed(() => selectedSlide.value?.defaults ?? slidePoses.text);
const pose = computed({
  get: () => overrides.value[slot.value] ?? defaults.value,
  set: (p: MotorPose) => {
    overrides.value[slot.value] = p;
    const json = JSON.stringify(p);
    try {
      localStorage.setItem(storageKey(slot.value), json);
    } catch {
      /* Links still work. */
    }
    const url = new URL(location.href);
    if (url.searchParams.has("pose")) {
      url.searchParams.set("pose", json);
      url.searchParams.set("slot", slot.value);
      window.history.replaceState(window.history.state, "", url);
    }
  },
});
let previewMotion = false;

const now = shallowRef<Sample>();
/** The model between experiments: the dial and phase chart keep following it. */
const liveNow = shallowRef<Sample>();
const dialSample = computed(() => liveNow.value ?? now.value);
/** Electrical turn of the drawn rotor relative to the model (speed-loop slow-down). */
const dialOffset = ref(0);
/** Pole pairs of the simulated Flipsky 5065 (wasm/src/sim.rs). */
const POLE_PAIRS = 7;
const speedReadout = shallowRef<Sample>();
const readout = computed(() => (speedLoop.value ? speedReadout.value : now.value));
const focHz = ref(0);
const history: Sample[] = [];

const viewport = useTemplateRef<HTMLDivElement>("viewport");
const phasesCanvas = useTemplateRef<HTMLCanvasElement>("phases");
const dqCanvas = useTemplateRef<HTMLCanvasElement>("dq");
const speedCanvas = useTemplateRef<HTMLCanvasElement>("speed");

let disposed = false;

const deg = (rad: number) => (rad * 180) / Math.PI;
const wrap = (rad: number) => Math.atan2(Math.sin(rad), Math.cos(rad));
const angleError = computed(() =>
  dialSample.value ? deg(wrap(dialSample.value.estAngle - dialSample.value.elecAngle)) : 0,
);
/** Unit-circle point for the dial (SVG y points down, so angles run CCW). */
const tip = (rad: number, r: number) => ({ x: 60 + r * Math.cos(rad), y: 60 - r * Math.sin(rad) });
const trueTip = computed(() => tip((dialSample.value?.elecAngle ?? 0) + dialOffset.value, 44));
const estTip = computed(() => tip((dialSample.value?.estAngle ?? 0) + dialOffset.value, 36));
const hallSectors = Array.from({ length: 6 }, (_, i) => tip((i * Math.PI) / 3 + Math.PI / 6, 50));

const fmt = (v: number | undefined, digits = 0) =>
  v === undefined
    ? "–"
    : (Math.abs(v) < 10 ** -digits / 2 ? 0 : v).toFixed(digits).replace(".", ",").replace("-", "−");

let cleanup = () => {};

onMounted(async () => {
  const host = viewport.value!;
  const params = new URL(location.href).searchParams;
  const playTransitions = params.get("motion") === "on";
  const requestedSlot = params.get("slot") ?? "text";
  editorSlot.value =
    props.poseSlides.find((slide) => slide.id === requestedSlot)?.id ??
    props.poseSlides[0]?.id ??
    "text";
  for (const slide of props.poseSlides) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(storageKey(slide.id));
    } catch {
      /* Links still work. */
    }
    if (slide.id === slot.value) raw = params.get("pose") ?? raw;
    if (raw) overrides.value[slide.id] = readPose(raw, slide.defaults);
  }
  const charts = [
    new StripChart(
      phasesCanvas.value!,
      [
        { key: "ia", color: "#3cc7ae" },
        { key: "ib", color: "#f0a653" },
        { key: "ic", color: "#a892f2" },
      ],
      2,
    ),
    new StripChart(
      dqCanvas.value!,
      [
        { key: "iq", color: "#3cc7ae" },
        { key: "id", color: "#a892f2" },
        { key: "targetIq", color: "#8fa6b8", dashed: true },
      ],
      2,
    ),
    new StripChart(
      speedCanvas.value!,
      [
        { key: "targetRpm", color: "#8fa6b8", dashed: true },
        { key: "rpm", color: "#6cb8f5" },
      ],
      500,
    ),
  ];

  try {
    focHz.value = await initSim();
  } catch (error) {
    console.error(error);
    failed.value = "Не удалось загрузить wasm-модуль";
    return;
  }
  if (disposed) return;

  let renderer: T.WebGLRenderer;
  try {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  } catch (error) {
    console.error(error);
    failed.value = "Нужен WebGL 2 — включите аппаратное ускорение";
    return;
  }
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.35;
  host.appendChild(renderer.domElement);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(demoFov, 1, 0.1, 60);
  const orthoCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  const towardEye = new T.Vector3();
  const cameraOffset = new T.Vector3();
  const referenceTan = Math.tan(T.MathUtils.degToRad(demoFov / 2));
  camera.position.set(5.6, 4.4, 9.2);
  camera.lookAt(0, 0.1, 0);

  const pmrem = new T.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.85;
  room.dispose();
  pmrem.dispose();
  scene.add(new T.HemisphereLight(0xe0edff, 0x647080, 1.65));
  const key = new T.DirectionalLight(0xfff3e6, 3.5);
  key.position.set(-3.5, 6, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 6, bottom: -5 });
  key.shadow.normalBias = 0.025;
  scene.add(key);
  const rim = new T.DirectionalLight(0xb8d2ff, 2);
  rim.position.set(4, 2, -3);
  scene.add(rim);

  const motor = createMotor();
  motor.root.rotation.z = -0.22;
  const demoRotation = motor.root.quaternion.clone();
  const viewRotation = camera.quaternion.clone();
  const draftRotation = new T.Quaternion();
  const euler = new T.Euler();
  let assemblyMix = Number(props.demo);
  let lens = props.demo ? demoFov : pose.value.fov;
  let phase = 1;
  let stage = props.demo ? "demo" : slot.value;
  let draftStyle = pose.value.style;
  const start = {
    rotation: new T.Quaternion(),
    position: new T.Vector3(),
    scale: 1,
    lens,
    light: assemblyMix,
  };
  const destination = new T.Vector3();
  scene.add(motor.root);
  const ground = new T.Mesh(
    new T.PlaneGeometry(200, 200),
    new T.ShadowMaterial({ color: 0x00060d, opacity: 0.3 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.85;
  ground.receiveShadow = true;
  scene.add(ground);

  let renderedSize: [number, number, number] | undefined;
  let sceneDirty = true;
  let chartsDirty = true;
  const invalidateScene = () => {
    sceneDirty = true;
    chartsDirty = true;
  };
  const stopPose = watch(pose, invalidateScene);
  const syncPose = (event: StorageEvent) => {
    const slide = props.poseSlides.find((s) => event.key === storageKey(s.id));
    if (!slide) return;
    if (event.newValue) overrides.value[slide.id] = readPose(event.newValue, slide.defaults);
    else delete overrides.value[slide.id];
  };
  window.addEventListener("storage", syncPose);
  renderer.domElement.addEventListener("webglcontextrestored", invalidateScene);
  const resize = () => {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    const scale = renderScale(host);
    if (renderedSize?.[0] === width && renderedSize[1] === height && renderedSize[2] === scale)
      return;
    renderedSize = [width, height, scale];
    renderer.setDrawingBufferSize(width, height, scale);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    sceneDirty = true;
    chartsDirty = true;
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  // The slide's CSS scale changes without a layout resize (window resize,
  // presenter view) — re-check the render scale occasionally.
  const rescale = setInterval(resize, 1000);

  const sim = new FocSim(false);
  sim.setTargetRpm(AMBIENT_MODEL_RPM);
  for (let i = 0; i < 3; i++) sim.advance(focHz.value, focHz.value);
  now.value = unpack(sim.sample(), history);
  let live = now.value;
  let lastAmbientTick = -1;
  let holdingChart = false;
  let recovering = false;
  let pendingSteps = 0;
  let previous: number | undefined;
  let elapsedSteps = 0;
  let command = -1;
  let opening = 0;
  let chartFraming = Number(showCharts.value);
  const localEye = new T.Vector3();
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const commandEnds = COMMAND_TIMES.slice(1).map((seconds) => Math.round(seconds * focHz.value));
  const trendStride = Math.max(
    1,
    Math.round((CHART_WINDOW_S * focHz.value) / (CHART_POINTS * PHASE_DECIMATION)),
  );
  const phaseHistory: Sample[] = [];
  let displayedAngle = live?.mechAngle ?? 0;
  let lastRotorSample = displayedAngle;
  let angleOffset = 0;

  function applyCommand() {
    const nextCommand = showCharts.value ? commandEnds.findIndex((end) => elapsedSteps < end) : 0;
    if (command === nextCommand) return;
    command = nextCommand;
    if (speedLoop.value) {
      speedCue.value = [
        "Исходная скорость · 700 об/мин",
        "Поднимаем задание до 1700 об/мин",
        "Подключаем нагрузку · 0,2 Н·м",
        "Снимаем нагрузку и возвращаем 700 об/мин",
      ][command]!;
    }
    if (currentMode.value) {
      sim.setLoad(CURRENT_LOAD_NM);
      sim.setTargetIq(CURRENT_IQ[command]!);
    } else {
      sim.setLoad(VELOCITY_LOAD_NM[command]!);
      sim.setTargetRpm(VELOCITY_RPM[command]!);
    }
  }

  const demoSteps = commandEnds.at(-1)!;
  function advanceDemo(steps: number) {
    let remaining = Math.min(steps, demoSteps - elapsedSteps);
    while (remaining > 0) {
      applyCommand();
      const count = Math.min(remaining, focHz.value, commandEnds[command]! - elapsedSteps);
      const batch: Sample[] = [];
      now.value = unpack(sim.advance(count, PHASE_DECIMATION), batch) ?? now.value;
      for (const point of batch) {
        if (speedLoop.value && !props.staticFrame) {
          // Accumulate actual shaft travel before decimation can alias a full turn.
          displayedAngle += wrap(point.mechAngle - lastRotorSample) / SPEED_LOOP_ROTOR_DIVISOR;
          lastRotorSample = point.mechAngle;
          angleOffset = wrap(displayedAngle - point.mechAngle);
        }
        phaseHistory.push(point);
        if (Math.round((point.time * focHz.value) / PHASE_DECIMATION) % trendStride === 0)
          history.push(point);
      }
      const capacity = Math.ceil((PHASE_WINDOW_S * focHz.value) / PHASE_DECIMATION) + 1;
      if (phaseHistory.length > capacity) phaseHistory.splice(0, phaseHistory.length - capacity);
      elapsedSteps += count;
      remaining -= count;
    }
  }

  const stopStage = watch(
    [() => props.demo, () => props.step, () => props.linkLost],
    (_, previousStage) => {
      if (previousStage?.[2] && !props.linkLost) recovering = true;
      sim.setLinkLost(props.linkLost);
      sim.setSensorless(sensorless.value);
      holdingChart = false;
      elapsedSteps = 0;
      command = -1;
      history.length = 0;
      phaseHistory.length = 0;
      liveNow.value = undefined;
      pendingSteps = 0;
      previous = undefined;
      if (!props.linkLost) applyCommand();
      if (props.staticFrame && props.linkLost) sim.advance(focHz.value, focHz.value);
      now.value = unpack(sim.sample(), history);
      lastRotorSample = now.value!.mechAngle;
      displayedAngle = lastRotorSample + angleOffset;
      if (props.demo && !interior.value && now.value) {
        camera.position.set(5.6, 4.4, 9.2);
        localEye.copy(camera.position).applyAxisAngle(new T.Vector3(0, 0, 1), 0.22);
        motor.faceLabel(Math.atan2(localEye.x, localEye.z), now.value.mechAngle);
      }
      if (props.staticFrame && showCharts.value) advanceDemo(demoSteps);
      speedReadout.value = now.value;
      live = now.value;
      invalidateScene();
    },
    { immediate: true },
  );
  const resetClock = () => {
    previous = undefined;
  };
  document.addEventListener("visibilitychange", resetClock);

  let renderedSample: Sample | undefined;
  let chartSample: Sample | undefined;
  let liveChartSample: Sample | undefined;
  let renderedChartTick = -1;
  let nextReadoutAt = 0;
  const frame = (wallTime: number) => {
    // Catch up through ordinary frame drops, but bound each WASM batch to one second.
    const wallDt = Math.min(Math.max((wallTime - (previous ?? wallTime)) / 1000, 0), 1);
    previous = wallTime;
    const chartTick = Math.floor(wallTime / CHART_INTERVAL_MS);
    const target = interior.value ? 1 : 0;
    const nextOpening =
      reducedMotion.matches || props.staticFrame
        ? target
        : T.MathUtils.damp(opening, target, 3.8, wallDt);
    const progress = Math.abs(nextOpening - target) < 0.002 ? target : nextOpening;
    const nextStage = props.demo ? "demo" : slot.value;
    const changingStage = stage !== nextStage;
    if (changingStage) {
      stage = nextStage;
      phase = 0;
      start.rotation.copy(motor.root.quaternion);
      start.position.copy(motor.root.position);
      start.scale = motor.root.scale.x;
      start.lens = lens;
      start.light = assemblyMix;
    }
    const moving = phase < 1;
    if (moving) {
      // Bound visual time per rendered frame: a shader compile or a missed frame
      // should not jump straight past the rotation.
      phase =
        props.staticFrame || (reducedMotion.matches && !previewMotion && !playTransitions)
          ? 1
          : Math.min(1, phase + Math.min(wallDt, 0.14) / 1.7);
      if (phase === 1) previewMotion = false;
    }
    const chartRunning = showCharts.value && elapsedSteps < demoSteps;
    const ambientMotion = !reducedMotion.matches || playTransitions;
    const ambientTick = Math.floor(wallTime / AMBIENT_FRAME_MS);
    const boost =
      T.MathUtils.smoothstep(phase, 0, 0.3) * (1 - T.MathUtils.smoothstep(phase, 0.7, 1));
    // If a demo ends at high rpm, keep the background gentle while the
    // velocity controller brings the same physical rotor back to its setpoint.
    const ambientScale =
      AMBIENT_VISIBLE_RPM / Math.max(AMBIENT_MODEL_RPM, Math.abs(live?.rpm ?? 0));
    if (Math.abs(live?.rpm ?? 0) > AMBIENT_MODEL_RPM * 0.9) recovering = false;
    const timeScale = chartRunning
      ? speedLoop.value
        ? SPEED_LOOP_TIME_SCALE
        : DEMO_TIME_SCALE
      : props.linkLost || recovering
        ? 0.08
        : ambientScale * (1 + boost);
    if (
      !props.staticFrame &&
      !document.hidden &&
      (chartRunning || props.linkLost || ambientMotion)
    ) {
      pendingSteps += wallDt * timeScale * focHz.value;
      if (moving || chartRunning || ambientTick !== lastAmbientTick) {
        const steps = Math.min(focHz.value, Math.floor(pendingSteps));
        if (steps) {
          pendingSteps -= steps;
          if (chartRunning) {
            advanceDemo(steps);
            live = now.value;
          } else {
            if (showCharts.value && !holdingChart) {
              // A light load keeps the phase currents visible while the
              // rotor turns slowly between experiments.
              sim.setLoad(HOLD_LOAD_NM);
              sim.setTargetRpm(AMBIENT_MODEL_RPM);
              // Settle the velocity loop on the new load at full speed: in slow
              // motion that would take minutes of the talk.
              sim.advance(focHz.value / 2, 0xffffffff);
              holdingChart = true;
            }
            if (showCharts.value) {
              const batch: Sample[] = [];
              live = unpack(sim.advance(steps, PHASE_DECIMATION), batch) ?? live;
              phaseHistory.push(...batch);
              const capacity = Math.ceil((PHASE_WINDOW_S * focHz.value) / PHASE_DECIMATION) + 1;
              if (phaseHistory.length > capacity)
                phaseHistory.splice(0, phaseHistory.length - capacity);
              liveNow.value = live;
            } else {
              sim.advance(steps, 0xffffffff);
              live = unpack(sim.sample(), []);
            }
            if (props.linkLost) now.value = live;
          }
        }
        lastAmbientTick = ambientTick;
      }
    }
    const chartTarget = Number(showCharts.value);
    const nextFraming =
      reducedMotion.matches || props.staticFrame
        ? chartTarget
        : T.MathUtils.damp(chartFraming, chartTarget, 7, wallDt);
    const framing = Math.abs(nextFraming - chartTarget) < 0.001 ? chartTarget : nextFraming;
    const s = live;
    if (
      s &&
      (sceneDirty ||
        s !== renderedSample ||
        progress !== opening ||
        framing !== chartFraming ||
        moving)
    ) {
      const t = T.MathUtils.smoothstep(phase, 0, 1);
      const p = pose.value;
      if (!props.demo) draftStyle = p.style;
      const rad = T.MathUtils.degToRad;
      draftRotation
        .setFromEuler(euler.set(rad(p.rx), rad(p.ry), rad(p.rz), "ZXY"))
        .premultiply(viewRotation);
      destination.set(p.x, p.y, p.z).applyQuaternion(viewRotation);
      if (props.demo) destination.set(0, 0, 0);
      motor.root.quaternion.slerpQuaternions(
        start.rotation,
        props.demo ? demoRotation : draftRotation,
        t,
      );
      motor.root.position.lerpVectors(start.position, destination, t);
      motor.root.scale.setScalar(T.MathUtils.lerp(start.scale, props.demo ? 1 : p.scale, t));
      lens = T.MathUtils.lerp(start.lens, props.demo ? demoFov : p.fov, t);
      assemblyMix = T.MathUtils.lerp(start.light, Number(props.demo), t);
      const mix = T.MathUtils.smoothstep(assemblyMix, 0.32, 1);
      host.parentElement!.style.setProperty("--stage-light", String(mix));
      const physical = draftStyle === "solid" ? 1 : mix;
      chartFraming = framing;
      ground.visible = mix > 0;
      ground.material.opacity = 0.3 * mix;
      opening = progress;
      const spread = 1.27 * T.MathUtils.smoothstep(opening, 0, 0.85);
      const reveal = T.MathUtils.smoothstep(opening, 0.36, 1);
      motor.rotor.position.y = -spread;
      ground.position.y = -1.65 - spread;
      camera.position.set(5.6, T.MathUtils.lerp(4.4, 2.2, reveal), 9.2);
      camera.position.multiplyScalar(T.MathUtils.lerp(0.84, 0.94, framing));
      camera.lookAt(-0.25 * framing, 0.24 - 0.72 * opening, 0);
      // Balance lens angle and camera distance around the motor's centre plane.
      // Its position and scale on that plane stay fixed while foreshortening changes.
      towardEye.set(0, 0, 1).applyQuaternion(camera.quaternion);
      const depth = cameraOffset.subVectors(camera.position, motor.root.position).dot(towardEye);
      const halfHeight = depth * referenceTan;
      const fov = lens;
      const zoom = 1 - 0.16 * assemblyMix;
      camera.zoom = orthoCamera.zoom = zoom;
      const activeCamera = fov < 0.01 ? orthoCamera : camera;
      if (activeCamera === orthoCamera) {
        orthoCamera.position.copy(camera.position);
        orthoCamera.quaternion.copy(camera.quaternion);
        orthoCamera.top = halfHeight;
        orthoCamera.bottom = -halfHeight;
        orthoCamera.right = halfHeight * camera.aspect;
        orthoCamera.left = -orthoCamera.right;
        localEye.copy(motor.root.position).add(towardEye);
      } else {
        const lensDepth = halfHeight / Math.tan(rad(fov / 2));
        camera.position.addScaledVector(towardEye, lensDepth - depth);
        camera.fov = fov;
        camera.near = Math.max(0.1, lensDepth - 25);
        camera.far = Math.max(60, lensDepth + 25);
        localEye.copy(camera.position);
      }
      // Pan the projection inside a fixed-size drawing buffer. Resizing the
      // canvas between animation frames clears the last presented motor.
      const { width, height } = renderer.domElement;
      activeCamera.setViewOffset(
        width,
        height,
        width * 0.175 * framing,
        -height * 0.05 * framing,
        width,
        height,
      );
      motor.root.worldToLocal(localEye);
      if (!speedLoop.value) {
        // Return smoothly to the physical angular reference on the following view.
        angleOffset = T.MathUtils.damp(angleOffset, 0, 4, wallDt);
      }
      // The dial turns with the drawn rotor; the estimate keeps its true error.
      dialOffset.value = speedLoop.value ? POLE_PAIRS * angleOffset : 0;
      motor.update({
        angle: s.mechAngle + angleOffset,
        currents: [s.ia, s.ib, s.ic],
        glowFullScale: speedLoop.value ? Infinity : undefined,
        cameraAzimuth: Math.atan2(localEye.x, localEye.z),
        reveal,
      });
      motor.drawing.render(
        renderer,
        scene,
        activeCamera,
        draftStyle,
        physical,
        localEye.y / localEye.length(),
      );
      sceneDirty = false;
    }
    if (
      showCharts.value &&
      s &&
      (chartsDirty ||
        ((now.value !== chartSample || liveNow.value !== liveChartSample) &&
          chartTick !== renderedChartTick))
    ) {
      const windowEnd = history[0]!.time + CHART_WINDOW_S;
      if (!speedLoop.value)
        charts[0]!.draw(phaseHistory, (liveNow.value ?? now.value)!.time, PHASE_WINDOW_S);
      charts[1]!.draw(history, windowEnd, CHART_WINDOW_S, speedLoop.value ? 15 : undefined);
      charts[2]!.draw(history, windowEnd, CHART_WINDOW_S, speedLoop.value ? 2500 : undefined);
      chartsDirty = false;
      chartSample = now.value;
      liveChartSample = liveNow.value;
    }
    if (
      speedLoop.value &&
      (wallTime >= nextReadoutAt || !chartRunning) &&
      speedReadout.value !== now.value
    ) {
      speedReadout.value = now.value;
      nextReadoutAt = wallTime + 250;
    }
    if (speedLoop.value && !chartRunning) speedCue.value = "Опыт завершён · отклик на графиках";
    renderedChartTick = chartTick;
    renderedSample = s;
  };

  renderer.setAnimationLoop(frame);

  cleanup = () => {
    stopStage();
    stopPose();
    window.removeEventListener("storage", syncPose);
    motor.drawing.dispose();
    document.removeEventListener("visibilitychange", resetClock);
    clearInterval(rescale);
    observer.disconnect();
    renderer.setAnimationLoop(null);
    renderer.domElement.removeEventListener("webglcontextrestored", invalidateScene);
    scene.traverse((object) => {
      if (object instanceof T.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          if (material instanceof T.MeshStandardMaterial) {
            material.map?.dispose();
            material.bumpMap?.dispose();
          }
          material.dispose();
        }
      }
    });
    env.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    sim.free();
  };
});

onBeforeUnmount(() => {
  disposed = true;
  cleanup();
});
</script>

<template>
  <div class="lab" :class="{ demo, 'show-charts': showCharts }">
    <div ref="viewport" class="viewport" />
    <MotorPoseControls
      v-if="editing"
      v-model="pose"
      v-model:slot="editorSlot"
      :slides="poseSlides"
      :defaults="defaults"
      :demo-no="demoNo"
      @preview="previewMotion = true"
    />
    <header v-if="demo">
      <h1>{{ stageTitle }}</h1>
      <p v-if="showCharts">
        {{
          sensorless
            ? "Угол по противо-ЭДС · входы Холла отключены"
            : currentMode
              ? "Задание тока Iq"
              : speedCue
        }}
      </p>
      <p v-else>
        {{ interior ? "Статор, обмотки и ротор" : "12 зубцов статора · 14 полюсов ротора" }}
      </p>
    </header>

    <output v-if="linkLost && now" class="brake-speed"
      >{{ fmt(now.rpm, 0) }} об/мин · модель</output
    >
    <div v-if="failed" class="failed">{{ failed }}</div>
    <div v-if="showCharts" class="dial">
      <svg viewBox="0 0 120 120" aria-label="Электрический угол: ротор и оценка">
        <circle cx="60" cy="60" r="50" class="ring" />
        <line
          v-for="(p, i) in hallSectors"
          :key="i"
          x1="60"
          y1="60"
          :x2="p.x"
          :y2="p.y"
          class="sector"
        />
        <line x1="60" y1="60" :x2="trueTip.x" :y2="trueTip.y" class="true" />
        <line x1="60" y1="60" :x2="estTip.x" :y2="estTip.y" class="est" />
        <circle cx="60" cy="60" r="3" class="hub" />
      </svg>
      <div class="dial-legend">
        <span class="k-true">угол ротора</span>
        <span class="k-est">оценка: {{ sensorless ? "наблюдатель" : "Холлы" }}</span>
        <span class="err">Δ {{ fmt(angleError, 1) }}°</span>
      </div>
    </div>
    <div v-show="showCharts" class="signals" :class="{ 'speed-loop': speedLoop }">
      <section v-show="!speedLoop">
        <h3>
          Фазы · 18 мс <span class="key" style="--c: #3cc7ae">A</span
          ><span class="key" style="--c: #f0a653">B</span
          ><span class="key" style="--c: #a892f2">C</span>
          <em>{{ fmt(dialSample?.ia, 1) }} A</em>
        </h3>
        <canvas ref="phases" />
      </section>
      <section>
        <h3>
          dq <span class="key" style="--c: #3cc7ae">Iq</span
          ><span class="key" style="--c: #a892f2">Id</span>
          <span v-if="currentMode" class="key dashed">задание Iq</span>
          <em>{{ fmt(readout?.iq, 1) }} A</em>
        </h3>
        <canvas ref="dq" />
      </section>
      <section>
        <h3>
          Скорость <span class="key" style="--c: #6cb8f5">факт</span
          ><span v-if="!currentMode" class="key dashed">задание</span>
          <em>{{ fmt(readout?.rpm) }} об/мин</em>
        </h3>
        <canvas ref="speed" />
      </section>
      <p class="window" v-if="speedLoop">
        3,5 с модели · графики замедлены в 12 раз<br />Вращение вала дополнительно замедлено в 24
        раза
      </p>
      <p class="window" v-else>{{ fmt(CHART_WINDOW_S, 1) }} с · ток dq и скорость</p>
    </div>
  </div>
</template>

<style scoped>
.lab {
  --ink: #e6f2fb;
  --muted: #9cb5c9;
  --line: rgb(150 190 220 / 22%);
  --accent: #5fc3ff;
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  color: var(--ink);
  font-family: "Inter", system-ui, sans-serif;
  line-height: 1.2;
}
.lab::before {
  content: "";
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at 32% 45%, #1b4a70, #071726 78%);
  opacity: var(--stage-light, 0);
}
header {
  opacity: var(--stage-light, 1);
  position: absolute;
  top: 24px;
  left: 32px;
}
header h1 {
  margin: 0;
  font-size: 33px;
  font-weight: 650;
  letter-spacing: -0.04em;
}
header p {
  margin: 5px 0 0;
  color: var(--muted);
  font-size: 16px;
}
.viewport {
  position: absolute;
  inset: 0;
}
.viewport :deep(canvas) {
  display: block;
  width: 100%;
  height: 100%;
}
.brake-speed {
  position: absolute;
  right: 35px;
  bottom: 54px;
  color: #b5dbeb;
  font:
    16px ui-monospace,
    monospace;
}
.failed {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--muted);
}
.dial {
  position: absolute;
  left: 28px;
  bottom: 20px;
  display: flex;
  gap: 8px;
  align-items: center;
  pointer-events: none;
}
.dial svg {
  width: 112px;
  height: 112px;
}
.ring {
  fill: rgb(9 27 43 / 72%);
  stroke: var(--line);
  stroke-width: 1.5;
}
.sector {
  stroke: rgb(150 190 220 / 18%);
  stroke-width: 1;
}
.true {
  stroke: var(--ink);
  stroke-width: 3.5;
  stroke-linecap: round;
}
.est {
  stroke: var(--accent);
  stroke-width: 3.5;
  stroke-linecap: round;
}
.hub {
  fill: var(--ink);
}
.dial-legend {
  display: grid;
  gap: 3px;
  font-family: ui-monospace, monospace;
  font-size: 11px;
}
.k-true::before,
.k-est::before {
  content: "";
  display: inline-block;
  width: 12px;
  height: 3px;
  margin-right: 5px;
  vertical-align: middle;
  background: var(--ink);
}
.k-est::before {
  background: var(--accent);
}
.err {
  color: var(--muted);
}
.signals {
  position: absolute;
  inset: 95px 28px 22px auto;
  width: 33%;
  display: grid;
  grid-template-rows: 1fr 1fr 1fr auto;
  gap: 6px;
  min-height: 0;
}
section {
  display: grid;
  grid-template-rows: auto 1fr;
  min-height: 0;
  padding: 6px 8px 4px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: rgb(9 27 43 / 78%);
}
.signals.speed-loop {
  grid-template-rows: 1fr 1fr auto;
}
.speed-loop section:nth-of-type(3) {
  grid-row: 1;
}
h3 {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 0 0 2px;
  font-size: 12px;
  font-weight: 600;
}
h3 em {
  margin-left: auto;
  font-style: normal;
  font-family: ui-monospace, monospace;
}
.key {
  color: var(--muted);
  font-weight: 400;
  font-size: 11px;
}
.key::before {
  content: "";
  display: inline-block;
  width: 10px;
  height: 2px;
  margin-right: 4px;
  vertical-align: middle;
  background: var(--c);
}
.key.dashed::before {
  --c: #8fa6b8;
  background: repeating-linear-gradient(90deg, var(--c) 0 3px, transparent 3px 5px);
}
canvas {
  width: 100%;
  height: 100%;
  min-height: 0;
}
.window {
  margin: 0;
  color: var(--muted);
  text-align: right;
  font-size: 10px;
}
footer {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 56px;
}
button,
select {
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: white;
  color: var(--ink);
  font: inherit;
  cursor: pointer;
}
button.on {
  border-color: var(--ink);
  background: var(--ink);
  color: white;
}
button.icon {
  width: 32px;
  padding: 5px 0;
}
.slider {
  display: grid;
  flex: 1;
  min-width: 0;
  height: auto;
  gap: 6px;
  padding: 6px 10px;
  overflow: visible;
  color: var(--muted);
}
.slider span {
  display: flex;
  justify-content: space-between;
}
.slider output {
  color: var(--ink);
  font-family: ui-monospace, monospace;
}
.slider input {
  appearance: none;
  display: block;
  width: 100%;
  height: 20px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.slider input::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 2px;
  background: #aab7c2;
}
.slider input::-webkit-slider-thumb {
  appearance: none;
  width: 16px;
  height: 16px;
  margin-top: -6px;
  border: 2px solid white;
  border-radius: 50%;
  background: var(--ink);
  box-shadow: 0 0 0 1px var(--line);
}
.slider input::-moz-range-track {
  height: 4px;
  border-radius: 2px;
  background: #aab7c2;
}
.slider input::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border: 2px solid white;
  border-radius: 50%;
  background: var(--ink);
  box-shadow: 0 0 0 1px var(--line);
}
.slider input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.segmented {
  display: flex;
}
.segmented button:first-child {
  border-radius: 7px 0 0 7px;
}
.segmented button:last-child {
  border-left: 0;
  border-radius: 0 7px 7px 0;
}
</style>
