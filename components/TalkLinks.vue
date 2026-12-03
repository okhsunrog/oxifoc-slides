<script setup lang="ts">
import { renderSVG } from "uqr";

/** The QR code always points to the firmware repository. */
const repo = "https://github.com/okhsunrog/oxifoc";
const slides = "https://okhsunrog.github.io/oxifoc-slides/";
const code = renderSVG(repo, { border: 4, pixelSize: 4 });
</script>
<template>
  <div class="paired">
    <a class="qr" :href="repo" aria-label="Репозиторий oxifoc" v-html="code" />
    <div>
      <p><a :href="repo">github.com/okhsunrog/oxifoc</a></p>
      <p><a :href="slides">Слайды: okhsunrog.github.io/oxifoc-slides</a></p>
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
