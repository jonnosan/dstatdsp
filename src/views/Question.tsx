/** The question of asking.ts, over everything else. Escape means no. */
import { useLayoutEffect, useRef } from "preact/hooks";
import type { Asking, Question as Q } from "../asking.js";

export function Question({ asking, now }: { asking: Asking; now: Q }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { const d = ref.current; d?.showModal(); return () => d?.close(); }, [now]);
  return (
    <dialog ref={ref} id="question" aria-labelledby="question-text" onCancel={(e) => (e.preventDefault(), asking.answer(false))}>
      <div id="question-text">{now.lines.map((l, i) => <p key={i}>{i ? l : <b>{l}</b>}</p>)}</div>
      <div class="row">
        <button id="answer-no" autofocus onClick={() => asking.answer(false)}>{now.no}</button>
        <button id="answer-yes" class="main" onClick={() => asking.answer(true)}>{now.yes}</button>
        {now.extra && <button class="small" onClick={now.extra.act}>{now.extra.label}</button>}
      </div>
    </dialog>
  );
}
