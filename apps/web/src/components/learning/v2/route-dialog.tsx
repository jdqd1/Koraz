"use client";

import { useId, useRef, type ReactNode } from "react";
import { X } from "@phosphor-icons/react/dist/ssr";
import styles from "./path-screen.module.css";

export function RouteDialog({ title, trigger, children, className }: {
  title: string; trigger: ReactNode; children: ReactNode; className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  return <>
    <button type="button" className={className} aria-haspopup="dialog" aria-controls={id}
      onClick={() => dialog.current?.showModal()}>{trigger}</button>
    <dialog ref={dialog} id={id} className={styles.dialog} aria-labelledby={id + "-title"}>
      <header>
        <h2 id={id + "-title"}>{title}</h2>
        <button type="button" aria-label="Cerrar" onClick={() => dialog.current?.close()}><X size={20} aria-hidden /></button>
      </header>
      <div className={styles.dialogBody} onClick={event => {
        if ((event.target as Element).closest('a:not([target="_blank"])')) dialog.current?.close();
      }}>{children}</div>
    </dialog>
  </>;
}
