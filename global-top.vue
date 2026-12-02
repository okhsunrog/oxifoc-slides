<script setup lang="ts">
import { useNav } from "@slidev/client";
import { computed } from "vue";

import MotorLab from "./components/MotorLab.vue";
import { useInterloquarium } from "./lib/interloquarium";

import { applyPose, slidePoses, type PoseSlide } from "./lib/motorPose";

if (import.meta.env.DEV) useInterloquarium();

const { currentFrontmatter, currentRoute, currentSlideNo, slides, clicks, isPrintMode } = useNav();
const demo = computed(() => currentFrontmatter.value.motor === "demo");
const editing = computed(
  () =>
    !isPrintMode.value && currentSlideNo.value === 1 && currentRoute.value.query.editPose === "1",
);
const poseSlides = computed<PoseSlide[]>(() =>
  slides.value.flatMap((route) => {
    const slide = route.meta.slide;
    const fm = slide.frontmatter;
    if (fm.motor === "demo") return [];
    const defaults = fm.motorPose === "cover" ? slidePoses.cover : slidePoses.text;
    return [
      {
        no: route.no,
        id: String(fm.motorPoseId ?? `slide-${route.no}`),
        title: slide.title || `Слайд ${route.no}`,
        defaults: applyPose(defaults, fm.motorPose),
      },
    ];
  }),
);
const demoNo = computed(
  () => slides.value.find((route) => route.meta.slide.frontmatter.motor === "demo")?.no,
);
</script>

<template>
  <MotorLab
    :demo="demo"
    :link-lost="currentFrontmatter.motor === 'link-loss'"
    :slide-no="currentSlideNo"
    :pose-slides="poseSlides"
    :demo-no="demoNo"
    :editing="editing"
    :step="clicks"
    :static-frame="isPrintMode"
  />
  <div v-if="!editing" class="folio" :class="{ 'folio-demo': demo }">
    <span>{{ currentFrontmatter.chapter }}</span> {{ String(currentSlideNo).padStart(2, "0") }}
  </div>
</template>

<style>
.slidev-slide-content {
  background: radial-gradient(ellipse at 74% 45%, #143e64, #071726 74%);
}
.slidev-layout.motor-stage {
  background: transparent;
}
#slideshow {
  isolation: isolate;
}
#slideshow:has(~ .lab .controls) {
  visibility: hidden;
}
.slidev-layout.motor-cover,
.slidev-layout.motor-intro,
.motor-cover .slidev-layout,
.motor-intro .slidev-layout {
  background: transparent;
  color: #edf7ff;
  padding: 52px 60px;
}
.slidev-layout.motor-intro > *,
.motor-intro .slidev-layout > * {
  max-width: 49%;
}
.slidev-layout.motor-intro h1,
.motor-intro .slidev-layout h1 {
  margin-top: 80px;
  font-size: 42px;
  letter-spacing: -0.04em;
}
.slidev-layout.motor-cover h1,
.motor-cover .slidev-layout h1 {
  font-size: 80px;
  letter-spacing: -0.07em;
}
.slidev-layout.motor-cover p,
.motor-cover .slidev-layout p,
.slidev-layout.motor-intro p,
.motor-intro .slidev-layout p {
  color: #b9d7ee;
  opacity: 1;
}
.slidev-layout.motor-intro code,
.motor-intro .slidev-layout code {
  color: #d0ebff;
  background: #163854;
}
</style>
