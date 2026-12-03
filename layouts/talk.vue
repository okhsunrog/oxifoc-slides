<template>
  <div class="slidev-layout talk">
    <main class="talk-copy"><slot /></main>
  </div>
</template>

<style>
.slidev-layout.talk {
  height: 100%;
  padding: 40px 54px 64px;
  display: flex;
  align-items: center;
  background: transparent;
  color: #e4f2f9;
  font-family: Inter, system-ui, sans-serif;
}
.talk-copy {
  width: 62%;
}
/* Code and diagram slides: the motor behind them stays faint. */
.wide .talk-copy {
  width: 76%;
}
.talk h1 {
  font-size: 45px;
  line-height: 1.06;
  font-weight: 510;
  letter-spacing: -0.045em;
  margin: 0 0 22px;
  text-wrap: balance;
}
.talk p,
.talk li {
  font-size: 22px;
  line-height: 1.37;
  color: #c4dae7;
}
.talk p {
  margin: 12px 0;
  opacity: 1;
}
.talk strong {
  color: #edf8ff;
}
.talk ul,
.talk ol {
  padding-left: 1em;
}
.talk li {
  margin: 10px 0;
}
.slidev-layout.talk :not(pre) > code {
  font-size: 0.9em;
  color: #b3e9f4;
  background: #163447;
}
.talk .figure {
  display: block;
  margin: 8px 0 0;
  color: #b0e6f2;
  font-size: 70px;
  font-weight: 450;
  line-height: 1.09;
  letter-spacing: -0.055em;
  font-variant-numeric: tabular-nums;
}
.talk .figure small {
  font-size: 0.45em;
  letter-spacing: -0.025em;
}
.talk .spec {
  color: #90b2c7;
  font-size: 15px;
  line-height: 1.4;
  margin: 14px 0 0;
}
.talk .eyeline {
  margin-bottom: 18px;
  font-size: 17px;
  color: #9cc5d6;
}
.talk .title-line {
  font-size: 66px;
  line-height: 0.99;
  font-weight: 500;
}
.talk table {
  display: table;
  width: 100%;
  font-size: 18px;
  margin: 16px 0;
}
.talk tr {
  background: transparent;
  border: 0;
}
.talk td,
.talk th {
  padding: 6px 7px;
  text-align: left;
  border: 0;
  border-bottom: 1px solid #3a5667;
}
.talk th {
  color: #92cad9;
  font-weight: 500;
}
.talk pre {
  font-size: 15px !important;
  line-height: 1.38 !important;
  padding: 11px 14px !important;
}
.talk .paired {
  display: flex;
  gap: 22px;
  align-items: center;
}
.talk .hardware {
  width: 152px;
  height: 150px;
  object-fit: contain;
  background: white;
}
.talk .wordmark {
  width: 54px;
  height: 54px;
}
.talk .steps {
  display: grid;
  gap: 6px;
  margin: 15px 0;
  border-left: 2px solid #6691aa;
  padding-left: 16px;
  font-size: 22px;
  color: #cde0e9;
}
/* Two blocks in one place: a click hides the first and reveals the second. */
.talk .swap {
  display: grid;
}
.talk .swap > * {
  grid-area: 1 / 1;
}
.talk .feedback {
  margin-top: 14px;
}
.talk .feedback img {
  display: block;
  width: 150px;
  height: 150px;
}
.talk .feedback p {
  margin: 4px 0;
}
.board-gallery {
  display: grid;
  grid-template-columns: 1.76fr 1fr;
  grid-template-rows: repeat(2, 142px);
  gap: 8px;
}
.board-gallery img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.board-gallery .board-portrait {
  grid-column: 2;
  grid-row: 1 / span 2;
}
.talk .board-photo {
  width: 224px;
  height: 145px;
  object-fit: cover;
}
.talk .histogram {
  width: 100%;
}
.slidev-layout.talk h1 + p {
  opacity: 1;
}
.slidev-layout.talk .slidev-code {
  --slidev-code-background: #152d40;
}
html .slidev-layout.talk .shiki span {
  color: var(--shiki-dark, #c4dae7);
}
.folio {
  position: absolute;
  left: 54px;
  bottom: 20px;
  color: #88aabd;
  font:
    14px/1.2 ui-monospace,
    monospace;
  pointer-events: none;
}
.folio span {
  padding-right: 15px;
}
.folio-demo {
  top: 22px;
  bottom: auto;
  right: 25px;
  left: auto;
}
</style>
