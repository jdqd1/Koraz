"use client";
import { memo, useEffect, useRef } from "react";
import { Popover } from "radix-ui";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { ArrowRight, DotsThree, DotsSixVertical, Info, Palette } from "@phosphor-icons/react";
import type { MapItem } from "@cediah/contracts";
import { MedicalMapIcon } from "../medical-map-icon";
import styles from "../learning-map.module.css";
import { v2MapItem, v2MapGroup, v2MapSummary } from "../v2-adapter";
import { V2MapStatus } from "../v2-status";
export type MapItemAction = "info" | "color";
export type ItemData = {
  item: MapItem;
  iconColor?: string;
  mobile?: boolean;
  selected: boolean;
  selecting: boolean;
  organizing: boolean;
  onOpen: (item: MapItem) => void;
  onAction: (item: MapItem, action: MapItemAction) => void;
  onPrefetch: (item: MapItem) => () => void;
};
export type FlowMapNode = Node<ItemData>;
export const statusLabels = {
  not_started: "No iniciado",
  in_progress: "En progreso",
  completed: "Completado",
  empty: "Sin actividades",
  unavailable: "Progreso no disponible",
};
export const LearningMapItem = memo(function LearningMapItem({
  data,
  handles = false,
}: {
  data: ItemData;
  handles?: boolean;
}) {
  const { item } = data;
  const v2 = v2MapItem(item), group = v2MapGroup(item);
  const { percentage, status } = item.progress;
  const hasChildren = item.kind !== "lesson" && item.childCount > 0;
  const stateLabel = v2 ? v2MapSummary(v2) : group ? "Práctica por objetivos"
    : status === "empty" && item.kind === "node" && hasChildren ? null : statusLabels[status];
  const compact = !handles && hasChildren && (group || !v2 && (status === "not_started" || !stateLabel));
  const trigger = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    cancel = useRef<(() => void) | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    cancel.current?.();
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      cancel.current?.();
    },
    [],
  );
  const prefetch = () => {
    clear();
    timer.current = setTimeout(() => {
      cancel.current = data.onPrefetch(item);
    }, 120);
  };
  return (
    <article
      className={styles.card}
      data-kind={item.kind}
      data-selected={data.selected}
      data-status={item.progress.status}
      aria-label={[item.title, stateLabel, item.childCountLabel].filter(Boolean).join(", ")}
    >
      {handles ? (
        <>
          <Handle
            type="target"
            position={Position.Left}
            isConnectable={false}
            style={{ opacity: 0 }}
          />
          <Handle
            type="source"
            position={Position.Right}
            isConnectable={false}
            style={{ opacity: 0 }}
          />
        </>
      ) : null}
      {data.organizing ? (
        <span className={`${styles.drag} map-drag-handle`} aria-hidden="true">
          <DotsSixVertical size={18} />
        </span>
      ) : null}
      <button
        type="button"
        className={`${styles.openButton} nodrag nopan`}
        data-map-open={item.occurrenceId}
        onMouseEnter={prefetch}
        onFocus={prefetch}
        onMouseLeave={clear}
        onBlur={clear}
        onClick={() => data.onOpen(item)}
        aria-pressed={data.selecting ? data.selected : undefined}
        aria-label={`${data.selecting ? "Seleccionar" : "Abrir"} ${item.title}`}
      >
        {data.selecting ? (
          <span aria-hidden="true">{data.selected ? "☑" : "☐"}</span>
        ) : null}
        <span className={styles.cardTop}>
          <span className={styles.iconWell} style={data.iconColor ? { color: data.iconColor } : undefined}>
            <MedicalMapIcon iconKey={item.iconKey} />
          </span>
          <span className={styles.cardHeading}>
            <strong title={item.title}>{item.title}</strong>
            {hasChildren && !compact ? <span>{item.childCountLabel}</span> : null}
          </span>
        </span>
        {compact ? <span className={styles.cardMetric}>{item.childCountLabel}</span> : <span className={styles.cardContent}>
          {v2 && !v2.unitKey ? <V2MapStatus meta={v2} /> : null}
          <span className={styles.cardMetric}>
            {v2 && !v2.unitKey ? null : stateLabel ? (
              <span className={styles.badge} title={stateLabel}>{stateLabel}</span>
            ) : <span className={styles.openHint}>Ver {item.childCount === 1 ? "ruta" : "rutas"}</span>}
            {percentage !== null ? <>
              <span className={styles.progressTrack} aria-hidden="true">
                <span data-status={status} style={{ width: `${percentage}%` }} />
              </span>
              <span className={styles.percentage}>{percentage} %</span>
            </> : null}
            <ArrowRight className={styles.cardChevron} size={17} weight="bold" aria-hidden="true" />
          </span>
        </span>}
      </button>
      <Popover.Root>
        <Popover.Trigger ref={trigger} className={`${styles.menu} nodrag nopan`} aria-label={`Opciones de ${item.title}`}>
          <DotsThree size={24} weight="bold" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className={styles.menuItems} align="end" collisionPadding={12} aria-label={`Acciones de ${item.title}`}
            onEscapeKeyDown={event => event.stopPropagation()}>
            {(["info", "color"] as const).map(action => (
              <Popover.Close key={action} onClick={() => {
                trigger.current?.focus({ preventScroll: true });
                data.onAction(item, action);
              }}>
                {action === "info" ? <><Info size={18} />Ver información</> : <><Palette size={18} />Cambiar color del icono</>}
              </Popover.Close>
            ))}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </article>
  );
});
export const LearningNode = memo(function LearningNode({
  data,
}: NodeProps<FlowMapNode>) {
  return <LearningMapItem data={data} handles />;
});
export const BlockNode = LearningNode;
export const LessonNode = LearningNode;
