"use client";

import type { ReactNode } from "react";
import { Eye, PencilSimple } from "@phosphor-icons/react";
import { activityLabelV2 } from "./activity-model";
import { ActivityStudentPreviewV2 } from "./activity-student-preview";
import styles from "../route-editor.module.css";
import { ActivityTitleV2, ActivityPromptV2, ActivitySettingsV2, ActivityFeedbackV2, type ActivityFieldsPropsV2 } from "./activity-fields";
import { ActivityStudyV2, ActivityChoiceOptionsV2, ActivityChoiceSolutionV2, ActivityShortSolutionV2, ActivityConstructedSolutionV2 } from "./activity-payloads";
import { VisualActivityV2 } from "./visual-activity";
import local from "./styles.module.css";

export function ActivityDetailV2({ fields, disabled, mode, setMode, back, children }: {
  fields: ActivityFieldsPropsV2; disabled: boolean; mode: "edit" | "preview"; setMode: (mode: "edit" | "preview") => void;
  back?: ReactNode; children?: ReactNode;
}) {
  const { activity, pkg } = fields;
  return <div className={local.activityDetail} data-activity-form={activity.key}>
    <div className={local.activityToolbar}>
      {back}
      <h3>{activityLabelV2(activity)}</h3>
      <div className={local.modeSwitch} aria-label="Modo de actividad">
        <button type="button" aria-pressed={mode === "edit"} onClick={() => setMode("edit")}><PencilSimple size={16} aria-hidden /> Editar</button>
        <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}><Eye size={17} aria-hidden /> Vista previa</button>
      </div>
    </div>
    <div className={local.activityColumns} data-preview={mode === "preview"}>
      {mode === "edit" && <aside className={local.activityInspector} aria-label={back ? "Configuración de la pregunta" : "Configuración de la actividad"}>
        <fieldset disabled={disabled} className={styles.fieldset}>
          <ActivityContentV2 {...fields} question={!!back} />
          {!back && <ActivitySettingsV2 {...fields} />}
        </fieldset>
        {children}
      </aside>}
      <div className={local.activityCanvas} key={mode}>
        <ActivityStudentPreviewV2 activity={activity} activities={pkg.activities} assets={pkg.assets} interactive={mode === "preview"} />
      </div>
    </div>
  </div>;
}

function ActivityContentV2(props: ActivityFieldsPropsV2 & { question: boolean }) {
  const { activity } = props;
  return <><section className={local.configurationSection} aria-label="Contenido de la actividad"><div className={local.stack}>
    {!props.question && <ActivityTitleV2 {...props} />}
    <ActivityPromptV2 {...props} />
    {activity.kind === "study" ? <ActivityStudyV2 {...props} activity={activity} /> : null}
    {activity.kind === "single_choice" ? <ActivityChoiceOptionsV2 {...props} activity={activity} /> : null}
    <VisualActivityV2 {...props} />
  </div></section><section className={local.configurationSection} aria-label="Respuesta y explicación">{activity.kind !== "study" && <h4>Respuesta y explicación</h4>}<div className={local.stack}>
    {activity.kind === "single_choice" && !props.question ? <ActivityChoiceSolutionV2 {...props} activity={activity} /> : null}
    {activity.kind === "short_answer" ? <ActivityShortSolutionV2 {...props} activity={activity} /> : null}
    {activity.kind === "constructed_response" ? <ActivityConstructedSolutionV2 {...props} activity={activity} /> : null}
    <VisualActivityV2 {...props} solution />
    <ActivityFeedbackV2 {...props} />
  </div></section></>;
}
