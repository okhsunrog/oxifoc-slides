<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { renderSVG } from "uqr";

const repo = "https://github.com/okhsunrog/oxifoc-slides";
const url = ref(import.meta.env.VITE_TALK_URL || repo);
onMounted(() => {
  if (
    !import.meta.env.VITE_TALK_URL &&
    location.protocol.startsWith("http") &&
    !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
  )
    url.value = new URL(import.meta.env.BASE_URL, location.origin).href;
});
const code = computed(() => renderSVG(url.value, { border: 4, pixelSize: 4 }));
</script>
<template>
  <div class="paired">
    <a class="qr" :href="url" aria-label="Слайды" v-html="code" />
    <div>
      <p><a :href="url">{{ url === repo ? "Исходники слайдов" : "Открыть слайды" }}</a></p>
      <p><a href="https://github.com/okhsunrog/oxifoc">github.com/okhsunrog/oxifoc</a></p>
    </div>
  </div>
</template>
<style scoped>
.qr {
  border: 0;
  flex: none;
}
.qr :deep(svg) {
  width: 150px;
  height: 150px;
  display: block;
}
</style>
