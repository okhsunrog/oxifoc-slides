<template>
  <svg
    viewBox="0 0 480 160"
    width="480"
    height="160"
    role="img"
    aria-label="Ось d идёт вдоль магнитов ротора, ток Iq направлен перпендикулярно вдоль q; обе оси вращаются вместе с ротором"
  >
    <g fill="none" stroke="#496c80" stroke-width="1.5">
      <circle cx="108" cy="85" r="68" stroke-dasharray="3 6" />
      <path d="M26 85h165 M108 159V11" />
    </g>
    <!-- The d/q frame turns with the rotor and keeps its right angle. -->
    <g
      class="rotor-frame"
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="3"
    >
      <path stroke="#ebb994" d="M108 85l65 30 m-9-11 9 11-15 1" />
      <path stroke="#8bd6e8" d="M108 85l31-66 m-11 10 11-10 1 15" />
      <path stroke="#abc3d2" stroke-width="1.4" d="m113 74 10 5-5 10" />
    </g>
    <g style="font-size: 18px; font-family: system-ui">
      <text x="211" y="64" fill="#ebb994">d · вдоль магнитов</text>
      <text x="211" y="96" fill="#8bd6e8">q · поперёк, даёт момент</text>
    </g>
  </svg>
</template>

<style scoped>
.rotor-frame {
  transform-box: view-box;
  transform-origin: 108px 85px;
  animation: rotor-turn 10s linear infinite;
}
@keyframes rotor-turn {
  to {
    transform: rotate(-360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .rotor-frame {
    animation: none;
  }
}
</style>
