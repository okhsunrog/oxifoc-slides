export const styles = {
  soft: "Мягкое свечение",
  drawing: "Тонкий чертёж",
  trace: "Исчезающий контур",
  hologram: "Голограмма",
  solid: "Материалы",
} as const;

export const demoFov = 31;
export const axes = [
  { key: "scale", label: "Размер", min: 0.3, max: 2, step: 0.01 },
  { key: "x", label: "Вправо", min: -5, max: 5, step: 0.05 },
  { key: "y", label: "Вверх", min: -3, max: 3, step: 0.05 },
  { key: "z", label: "К зрителю", min: -3, max: 3, step: 0.05 },
  { key: "rx", label: "Поворот X", min: -180, max: 180, step: 1 },
  { key: "ry", label: "Поворот Y", min: -180, max: 180, step: 1 },
  { key: "rz", label: "Поворот Z", min: -180, max: 180, step: 1 },
  { key: "fov", label: "Перспектива", min: 0, max: 70, step: 1 },
] as const;
export type Style = keyof typeof styles;
export type MotorPose = Record<(typeof axes)[number]["key"], number> & { style: Style };
export const slidePoses = {
  cover: { scale: 1.8, x: 3.5, y: -0.75, z: 2, rx: 32, ry: 0, rz: 43, style: "drawing", fov: 0 },
  text: { scale: 2, x: 3.35, y: 0.17, z: 2, rx: 90, ry: 0, rz: -37, style: "drawing", fov: 0 },
} satisfies Record<string, MotorPose>;
export interface PoseSlide {
  no: number;
  id: string;
  title: string;
  defaults: MotorPose;
}
export function storageKey(id: string) {
  const base = "oxifoc.slides.motorPose.v1";
  return id === "text" ? base : base + "." + id;
}
export function applyPose(defaults: MotorPose, value: unknown): MotorPose {
  const pose = { ...defaults };
  if (!value || typeof value !== "object") return pose;
  const parsed = value as Partial<MotorPose>;
  for (const { key, min, max } of axes) {
    const n = parsed[key];
    if (typeof n === "number" && Number.isFinite(n)) pose[key] = Math.min(max, Math.max(min, n));
  }
  if (parsed.style && Object.hasOwn(styles, parsed.style)) pose.style = parsed.style;
  return pose;
}
export function readPose(raw: string, defaults: MotorPose): MotorPose {
  try {
    return applyPose(defaults, JSON.parse(raw));
  } catch {
    return { ...defaults };
  }
}
