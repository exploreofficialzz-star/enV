import { useEffect, useRef, type ButtonHTMLAttributes } from "react";

/** One undo checkpoint per press; repeat stops on release, cancellation or blur. */
export function StudioRepeatButton({ action, begin, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { action: () => void; begin: () => void }) {
  const latest = useRef({ action, begin });
  latest.current = { action, begin };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressed = useRef(false);
  const activePointer = useRef<number | null>(null);

  function stop(pointerId?: number) {
    if (pointerId !== undefined && activePointer.current !== pointerId) return;
    pressed.current = false;
    activePointer.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }

  useEffect(() => {
    const stopOnBlur = () => stop();
    const stopForPointer = (event: PointerEvent) => stop(event.pointerId);
    window.addEventListener("blur", stopOnBlur);
    // Capture the release before it reaches a child or another control. This also
    // handles a pointer released outside the button or after capture is interrupted.
    window.addEventListener("pointerup", stopForPointer, true);
    window.addEventListener("pointercancel", stopForPointer, true);
    return () => {
      stop();
      window.removeEventListener("blur", stopOnBlur);
      window.removeEventListener("pointerup", stopForPointer, true);
      window.removeEventListener("pointercancel", stopForPointer, true);
    };
  }, []);

  function tick() {
    if (!pressed.current) return;
    latest.current.action();
    timer.current = setTimeout(tick, 75);
  }

  function start(pointerId?: number) {
    if (pressed.current || props.disabled) return false;
    pressed.current = true;
    activePointer.current = pointerId ?? null;
    latest.current.begin();
    latest.current.action();
    timer.current = setTimeout(tick, 330);
    return true;
  }

  return <button {...props} type="button" style={{ ...props.style, touchAction: "none" }}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      if (start(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerUp={(event) => stop(event.pointerId)}
    onPointerCancel={(event) => stop(event.pointerId)}
    onLostPointerCapture={(event) => stop(event.pointerId)}
    onBlur={() => stop()}
    onContextMenu={(event) => event.preventDefault()}
    onKeyDown={(event) => {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        if (!event.repeat) start();
      }
    }}
    onKeyUp={(event) => {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        stop();
      }
    }}
    onClick={(event) => {
      if (event.detail === 0 && !pressed.current) {
        latest.current.begin();
        latest.current.action();
      }
    }} />;
}
