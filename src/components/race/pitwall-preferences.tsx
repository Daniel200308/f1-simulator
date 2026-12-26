"use client";

import { Accessibility, ArrowRight, Contrast, Gauge, HelpCircle, SlidersHorizontal, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef } from "react";

import styles from "./pitwall-preferences.module.css";

export interface PitwallPreferencesState {
  audioEnabled: boolean;
  volume: number;
  reducedMotion: boolean;
  highContrast: boolean;
}

export function PitwallPreferences({ value, onChange, onClose, onReplayTour }: { value: PitwallPreferencesState; onChange: (value: PitwallPreferencesState) => void; onClose: () => void; onReplayTour: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
      if (event.key !== "Tab") return;
      const controls = closeRef.current?.closest("section")?.querySelectorAll<HTMLElement>("button, input:enabled");
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => { document.removeEventListener("keydown", handleKeyDown); opener?.focus(); };
  }, []);
  return (
    <div className={styles.backdrop} onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
      <section aria-label="Pitwall preferences" aria-modal="true" className={styles.panel} role="dialog">
        <header>
          <SlidersHorizontal aria-hidden="true" size={24} />
          <div><h2 className="formula-title">Pitwall settings</h2></div>
          <button aria-label="Close settings" onClick={onClose} ref={closeRef} type="button"><X aria-hidden="true" size={18} /></button>
        </header>
        <div className={styles.options}>
          <fieldset><legend><Volume2 size={15} /> Audio</legend>
          <label><span>{value.audioEnabled ? <Volume2 aria-hidden="true" size={19} /> : <VolumeX aria-hidden="true" size={19} />}<strong>Alert audio</strong><small>Radio priority and Race Control tones</small></span><input checked={value.audioEnabled} onChange={(event) => onChange({ ...value, audioEnabled: event.target.checked })} type="checkbox" /></label>
          <label className={styles.range}><span><Volume2 aria-hidden="true" size={19} /><strong>Volume</strong><small>{Math.round(value.volume * 100)}%</small></span><input aria-label="Alert volume" disabled={!value.audioEnabled} max="1" min="0" onChange={(event) => onChange({ ...value, volume: Number(event.target.value) })} step="0.05" type="range" value={value.volume} /></label>
          </fieldset>
          <fieldset><legend><Accessibility size={15} /> Display</legend>
          <label><span><Gauge aria-hidden="true" size={19} /><strong>Reduced motion</strong><small>Stops decorative pulses and transitions</small></span><input checked={value.reducedMotion} onChange={(event) => onChange({ ...value, reducedMotion: event.target.checked })} type="checkbox" /></label>
          <label><span><Contrast aria-hidden="true" size={19} /><strong>High contrast</strong><small>Raises borders and secondary text</small></span><input checked={value.highContrast} onChange={(event) => onChange({ ...value, highContrast: event.target.checked })} type="checkbox" /></label>
          </fieldset>
          <button className={styles.replayTour} onClick={onReplayTour} type="button"><HelpCircle aria-hidden="true" size={19} /><span><strong>Replay quick start</strong><small>Reopen the weekend guide</small></span><ArrowRight size={18} /></button>
        </div>
      </section>
    </div>
  );
}
