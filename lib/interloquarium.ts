import { useNav } from "@slidev/client";
import { showOverview, disableTransition } from "@slidev/client/state/index.ts";
import { computed, onMounted, watch } from "vue";

const key = "oxifoc.interloquarium.v1";
function tabSession(optIn: boolean) {
  const stored = sessionStorage.getItem(key);
  let saved = stored ? JSON.parse(stored) : null;
  // window.open can copy the opener's sessionStorage into a new tab.
  try {
    const opener = window.opener?.sessionStorage.getItem(key);
    if (saved && opener && JSON.parse(opener).sessionId === saved.sessionId) {
      sessionStorage.removeItem(key);
      saved = null;
    }
  } catch {
    /* A cross-origin opener cannot share this storage. */
  }
  if (saved?.enabled && typeof saved.sessionId === "string" && Number.isSafeInteger(saved.seq))
    return saved as { enabled: boolean; sessionId: string; seq: number };
  if (!optIn) return;
  return { enabled: true, sessionId: crypto.randomUUID(), seq: 0 };
}

export function useInterloquarium() {
  const nav = useNav();
  const eligible = computed(
    () =>
      window.self === window.top &&
      nav.isPlaying.value &&
      !nav.isEmbedded.value &&
      !nav.isPrintMode.value &&
      nav.currentRoute.value.query.editPose !== "1" &&
      !showOverview.value &&
      !disableTransition.value &&
      nav.currentRoute.value.query.mode !== "preview" &&
      !("preview" in nav.currentRoute.value.query),
  );
  onMounted(() => {
    watch(
      [eligible, () => nav.currentRoute.value.query.interloquarium === "1"],
      ([active, optIn], _, cleanup) => {
        if (!active) return;
        let session;
        try {
          session = tabSession(optIn);
        } catch {
          return;
        }
        if (!session) return;
        const state = session;
        let inFlight = false;
        let dirty = false;
        const scope = new AbortController();
        async function send() {
          dirty = true;
          if (inFlight || scope.signal.aborted) return;
          inFlight = true;
          try {
            while (dirty && eligible.value && !scope.signal.aborted) {
              dirty = false;
              const slideId = nav.currentFrontmatter.value.presentationId;
              state.seq++;
              sessionStorage.setItem(key, JSON.stringify(state));
              try {
                await fetch("/__interloquarium/slide", {
                  method: "POST",
                  mode: "same-origin",
                  // Firefox sends Origin: null with no-referrer on this POST.
                  referrerPolicy: "origin",
                  credentials: "omit",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    version: 1,
                    deckId: "oxifoc",
                    sessionId: state.sessionId,
                    seq: state.seq,
                    slideId: typeof slideId === "string" ? slideId : null,
                    slideNo: nav.currentSlideNo.value,
                    step: nav.clicks.value,
                    stepsTotal: nav.clicksTotal.value,
                  }),
                  signal: AbortSignal.any([scope.signal, AbortSignal.timeout(1800)]),
                });
              } catch {
                /* The next position or heartbeat will retry. */
              }
            }
          } catch {
            /* Unavailable session storage must not interrupt the slides. */
          } finally {
            inFlight = false;
          }
        }
        const stop = watch(
          [
            nav.currentSlideNo,
            nav.clicks,
            nav.clicksTotal,
            () => nav.currentFrontmatter.value.presentationId,
          ],
          send,
          { immediate: true, flush: "post" },
        );
        const timer = setInterval(send, 2000);
        cleanup(() => {
          stop();
          clearInterval(timer);
          scope.abort();
        });
      },
      { immediate: true, flush: "post" },
    );
  });
}
