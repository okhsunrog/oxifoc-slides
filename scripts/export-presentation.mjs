import { readFile, writeFile, rename } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parser } from "@slidev/cli";

const root = new URL("../", import.meta.url);
const idPattern = /^[A-Za-z0-9_-]{1,96}$/;

function collectCues(markdown) {
  const entries = new Map();
  let current;
  let step = 0;
  let paragraph = [];
  function flush() {
    if (paragraph.length) {
      current.steps[step] ??= [];
      current.steps[step].push(paragraph.join(" "));
      paragraph = [];
    }
  }
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    const speech = /^>\s*(.+)$/.exec(line);
    if (current && speech?.[1].trim()) {
      paragraph.push(speech[1].trim());
      continue;
    }
    flush();
    const marker = /<!--\s*presentation:\s*(\S+)\s*-->$/.exec(line);
    const stepMarker = /<!--\s*step:\s*(\d+)\s*-->$/.exec(line);
    if (marker) {
      const id = marker[1];
      if (!idPattern.test(id) || entries.has(id))
        throw new Error(`Invalid or duplicate scenario ID: ${id}`);
      current = { optional: line.includes("⏭"), steps: { 0: [] } };
      entries.set(id, current);
      step = 0;
    } else if (stepMarker) {
      if (!current) throw new Error(`Step outside a slide: ${line}`);
      const next = Number(stepMarker[1]);
      if (!Number.isSafeInteger(next) || next <= step)
        throw new Error(`Steps must increase: ${line}`);
      step = next;
      current.steps[step] = [];
    } else if (line.startsWith("#") || line.startsWith("**Слайд ")) {
      current = undefined;
    } else if (/^<!--\s*step:/.test(line)) {
      throw new Error(`Invalid step marker: ${line}`);
    }
  }
  flush();
  return entries;
}

function seconds(minutes, rest) {
  return Number(minutes) * 60 + Number(rest);
}

async function exportPresentation() {
  const deckPath = new URL("slides.md", root);
  const [markdown, draft] = await Promise.all([
    readFile(deckPath, "utf8"),
    readFile(new URL("talk-draft.md", root), "utf8"),
  ]);
  const deck = parser.parseSync(markdown, fileURLToPath(deckPath));
  const { duration, sttKeyterms: keyterms = [] } = deck.slides[0]?.frontmatter ?? {};
  if (typeof duration !== "string" && typeof duration !== "number")
    throw new Error("Set duration in the Slidev frontmatter");
  const durationSeconds = parser.parseTimeString(duration).seconds;
  if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1)
    throw new Error(`Set a valid duration in the Slidev frontmatter: ${duration}`);
  if (
    !Array.isArray(keyterms) ||
    keyterms.length > 72 ||
    keyterms.some(
      (term) =>
        typeof term !== "string" ||
        !term.trim() ||
        [...term].length > 50 ||
        term.trim().split(/\s+/).length > 5,
    )
  )
    throw new Error("sttKeyterms must contain up to 72 short terms");
  const script = collectCues(draft);
  let previousEnd = 0;
  const slides = deck.slides.map((slide, index) => {
    const { presentationId: id, chapter, clicks = 0 } = slide.frontmatter;
    const label = `Slide ${index + 1} (${id ?? "no ID"})`;
    const cue = script.get(id);
    if (!cue) throw new Error(`${label}: missing or duplicate scenario ID`);
    script.delete(id);
    const timing = /^(\d+):([0-5]\d)\s*[–—-]\s*(\d+):([0-5]\d)(?:\s*·\s*(.*))?$/.exec(
      slide.note?.trim().split("\n")[0] ?? "",
    );
    if (!timing)
      throw new Error(`${label}: expected a time range on the first line of the speaker notes`);
    const startSeconds = seconds(timing[1], timing[2]);
    const endSeconds = seconds(timing[3], timing[4]);
    if (startSeconds !== previousEnd || endSeconds <= startSeconds || endSeconds > durationSeconds)
      throw new Error(`${label}: plan must be contiguous and fit the talk duration`);
    previousEnd = endSeconds;
    if (typeof chapter !== "string" || !chapter.trim())
      throw new Error(`${label}: missing chapter`);
    if (!Number.isSafeInteger(clicks) || clicks < 0)
      throw new Error(`${label}: use an explicit numeric clicks count`);
    for (const [step, lines] of Object.entries(cue.steps)) {
      if (+step > clicks || !lines.length)
        throw new Error(`${label}: invalid or empty step ${step}`);
    }
    if (Object.keys(cue.steps).length !== clicks + 1)
      throw new Error(`${label}: every step needs scenario text`);
    return {
      id,
      title: slide.title || id,
      chapter,
      startSeconds,
      endSeconds,
      optional: cue.optional || (timing[5]?.includes("можно пропустить") ?? false),
      steps: cue.steps,
    };
  });
  if (script.size)
    throw new Error(`Scenario IDs absent from the deck: ${[...script.keys()].join(", ")}`);
  if (previousEnd !== durationSeconds)
    throw new Error("The final slide must end at the planned duration");
  const output = new URL("presentation.json", root);
  const temporary = new URL(`presentation.json.${process.pid}.local`, root);
  await writeFile(
    temporary,
    `${JSON.stringify({ version: 1, deckId: "oxifoc", durationSeconds, keyterms, slides }, null, 2)}\n`,
  );
  await rename(temporary, output);
  console.log(`presentation.json: ${slides.length} slides, ${durationSeconds} seconds`);
}

await exportPresentation();
