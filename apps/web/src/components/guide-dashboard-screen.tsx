"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, BookOpen, CaretRight, File, Folder, LockSimple } from "@phosphor-icons/react";
import type { StudyCatalogItem, Subject } from "@cediah/contracts";
import { useMemo, useState } from "react";
import { applyContentIdOrder } from "@/lib/content-order";
import { publishedContentHref } from "@/lib/content-navigation";
import { studyItemTopics } from "@/lib/study-catalog";
import { orderTopicGroups, useSubjectContentOrder } from "@/lib/use-subject-content-order";
import { AppShell } from "./app-shell";
import styles from "./guide-dashboard.module.css";

const UNASSIGNED = "sin-asignatura";

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es");
}

function groupGuides(slug: string, guides: StudyCatalogItem[]) {
  const topics = new Map<string, { key: string; name: string; guides: StudyCatalogItem[] }>();
  const ungrouped: StudyCatalogItem[] = [];
  for (const guide of guides) {
    const names = studyItemTopics(guide);
    if (!names.length) ungrouped.push(guide);
    for (const name of names) {
      const key = slug + "/" + normalize(name);
      const current = topics.get(key);
      if (current) current.guides.push(guide);
      else topics.set(key, { key, name, guides: [guide] });
    }
  }
  return { topics: [...topics.values()], ungrouped };
}

function FolderButton({ name, expanded, onClick }: {
  name: string;
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={styles.row} aria-expanded={expanded} onClick={onClick}>
      <Folder aria-hidden size={22} />
      <strong>{name}</strong>
      <CaretRight aria-hidden size={17} />
    </button>
  );
}

function SubjectContents({ id, slug, topics, ungrouped, open, toggle, canReadPaid }: ReturnType<typeof groupGuides> & {
  id: string;
  slug: string;
  open: Set<string>;
  toggle: (key: string) => void;
  canReadPaid?: boolean | undefined;
}) {
  const order = useSubjectContentOrder(id === UNASSIGNED ? undefined : id);

  function guideLinks(items: StudyCatalogItem[], topic?: string) {
    return items.map((guide) => (
      <li key={guide.id}>
        <Link className={styles.row} href={publishedContentHref(guide, {
          origin: "guias", subjectSlug: slug === UNASSIGNED ? undefined : slug, topic,
        })}>
          <File aria-hidden size={21} />
          <span>
            {guide.title}
            {guide.requiresSubscription && canReadPaid === false && (
              <small><LockSimple aria-hidden size={15} /> Solo con suscripción</small>
            )}
          </span>
          <ArrowRight aria-hidden size={19} />
        </Link>
      </li>
    ));
  }

  return (
    <ul>
      {orderTopicGroups([...topics], order?.topicOrder).map(({ key, name, guides }) => {
        const expanded = open.has(key);
        const ids = order?.topics.find((entry) => normalize(entry.topic) === normalize(name))?.contentIds;
        return (
          <li key={key}>
            <FolderButton name={name} expanded={expanded} onClick={() => toggle(key)} />
            {expanded && <ul>{guideLinks(applyContentIdOrder(guides, ids ?? []), name)}</ul>}
          </li>
        );
      })}
      {guideLinks(ungrouped)}
    </ul>
  );
}

export function GuideDashboardScreen({
  available, guides, canReadPaid, isAdministrator = false, subjects,
}: {
  available: boolean;
  guides: StudyCatalogItem[];
  canReadPaid?: boolean | undefined;
  isAdministrator?: boolean;
  subjects: Subject[];
}) {
  const params = useSearchParams();
  const buckets = useMemo(() => {
    const all = [...subjects, { id: UNASSIGNED, slug: UNASSIGNED, name: "Sin materia" }];
    return all.flatMap(({ id, slug, name }) => {
      const items = guides.filter((guide) => id === UNASSIGNED ? !guide.subjectIds.length : guide.subjectIds.includes(id));
      return items.length ? [{ id, slug, name, ...groupGuides(slug, items) }] : [];
    });
  }, [guides, subjects]);
  const [open, setOpen] = useState(() => {
    const slug = params.get("asignatura")?.trim();
    const topic = params.get("tema")?.trim();
    return new Set(slug ? [slug, ...(topic ? [slug + "/" + normalize(topic)] : [])] : []);
  });
  function toggle(key: string) {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpen(next);
  }
  const expanded = buckets.some(({ slug }) => open.has(slug));

  return (
    <AppShell activeKey="guides" isAdministrator={isAdministrator} headerTitle="Guías" mainClassName="guide-catalog-main">
      <nav className={styles.directory} aria-label="Temario de guías">
        <header>
          <h2>Temario</h2>
          {buckets.length > 0 && (
            <button type="button" onClick={() => setOpen(new Set(expanded ? [] :
              buckets.flatMap(({ slug, topics }) => [slug, ...topics.map(({ key }) => key)])
            ))}>
              {expanded ? "Contraer todo" : "Expandir todo"}
            </button>
          )}
        </header>
        {buckets.length ? (
          <ul>
            {buckets.map(({ name, ...bucket }) => (
              <li key={bucket.id}>
                <FolderButton name={name} expanded={open.has(bucket.slug)} onClick={() => toggle(bucket.slug)} />
                {open.has(bucket.slug) && (
                  <SubjectContents {...bucket} open={open} toggle={toggle} canReadPaid={canReadPaid} />
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="guide-catalog-empty" role="status">
            <BookOpen size={34} aria-hidden />
            <h3>{available ? "Aún no hay guías en esta selección." : "No pudimos cargar las guías."}</h3>
          </div>
        )}
      </nav>
    </AppShell>
  );
}
