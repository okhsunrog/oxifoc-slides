<script setup lang="ts">
import { useNav } from "@slidev/client";
import { ref, watch } from "vue";
import { axes, styles, type MotorPose, type PoseSlide, type Style } from "../lib/motorPose";

const pose = defineModel<MotorPose>({ required: true });
const slot = defineModel<string>("slot", { required: true });
const props = defineProps<{ slides: PoseSlide[]; defaults: MotorPose; demoNo?: number }>();
const emit = defineEmits<{ preview: [] }>();
const { go } = useNav();
const copied = ref<"link" | "yaml" | null>(null);
const fallback = ref("");
watch(
  pose,
  () => {
    copied.value = null;
    fallback.value = "";
  },
  { deep: true },
);
function displayValue(key: (typeof axes)[number]["key"]) {
  const value = pose.value[key];
  if (key === "fov" && value === 0) return "Орто";
  if (key === "fov" || key.startsWith("r")) return value + "°";
  return value.toFixed(2);
}
async function copy(format: "link" | "yaml") {
  const url = new URL(location.href);
  url.searchParams.set("slot", slot.value);
  url.searchParams.set("pose", JSON.stringify(pose.value));
  const content = format === "link" ? url.href : "motorPose: " + JSON.stringify(pose.value);
  try {
    await navigator.clipboard.writeText(content);
    copied.value = format;
    fallback.value = "";
  } catch {
    fallback.value = content;
  }
}
</script>
<template>
  <section class="controls" @keydown.stop @keyup.stop @pointerdown.stop @click.stop @wheel.stop>
    <h1>Поза мотора</h1>
    <label class="style"
      >Слайд
      <select v-model="slot">
        <option v-for="slide in slides" :key="slide.id" :value="slide.id">
          {{ slide.no }} · {{ slide.title }}
        </option>
      </select></label
    >
    <label class="style"
      >Отрисовка
      <select
        :value="pose.style"
        @change="pose = { ...pose, style: ($event.target as HTMLSelectElement).value as Style }"
      >
        <option v-for="(name, key) in styles" :key="key" :value="key">{{ name }}</option>
      </select></label
    >
    <label v-for="axis in axes" :key="axis.key" class="axis">
      <span>{{ axis.label }}</span
      ><input
        :value="pose[axis.key]"
        @input="pose = { ...pose, [axis.key]: ($event.target as HTMLInputElement).valueAsNumber }"
        type="range"
        :aria-valuetext="displayValue(axis.key)"
        :min="axis.min"
        :max="axis.max"
        :step="axis.step"
      />
      <output>{{ displayValue(axis.key) }}</output>
    </label>
    <div class="actions">
      <button @click="copy('link')">
        {{ copied === "link" ? "Скопировано" : "Скопировать ссылку" }}</button
      ><button @click="copy('yaml')">{{ copied === "yaml" ? "Скопировано" : "YAML" }}</button>
      <button @click="pose = { ...props.defaults }">Сбросить</button>
    </div>
    <button
      v-if="demoNo"
      class="preview"
      @click="
        emit('preview');
        go(demoNo!);
      "
    >
      Посмотреть переход →
    </button>
    <input
      v-if="fallback"
      class="fallback"
      aria-label="Значение для копирования"
      readonly
      :value="fallback"
      @focus="($event.target as HTMLInputElement).select()"
    />
  </section>
</template>
<style scoped>
.controls {
  position: absolute;
  left: 24px;
  top: 18px;
  width: 294px;
  padding: 16px;
  color: #d5e7f2;
  background: rgb(8 25 40 / 92%);
  border: 1px solid #294459;
  border-radius: 8px;
  pointer-events: auto;
  font:
    13px/1.35 Inter,
    system-ui,
    sans-serif;
}
h1 {
  font-size: 24px;
  margin: 0 0 14px;
}
.style,
.axis,
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.style select {
  min-width: 0;
  max-width: 72%;
}
.style {
  justify-content: space-between;
  margin-bottom: 8px;
}
select,
button,
.fallback {
  color: #d5e7f2;
  background: #123047;
  border: 1px solid #34566d;
  border-radius: 4px;
  padding: 5px;
  font: inherit;
}
.axis {
  display: grid;
  grid-template-columns: 83px 1fr 39px;
  margin: 5px 0;
}
.axis input {
  width: 100%;
  accent-color: #82bbd3;
}
.axis output {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.actions {
  margin-top: 16px;
}
button {
  cursor: pointer;
}
.preview {
  margin-top: 8px;
}
.fallback {
  width: 100%;
  margin-top: 8px;
}
</style>
