import { ReviewLink } from "./learning-today-panel";
import type { LearningPathCard as PathCard } from "@cediah/contracts";
import { LearningPathCard } from "./learning-path-card";
import { isV2Card, type V2Card, type V2State } from "./v2/model";

export function LearningFallback({ paths, unavailable, states = [] }: {
  paths: Array<PathCard | V2Card>;
  unavailable: boolean;
  states?: V2State[];
}) {
  return (
    <main className="learning-main" id="learning-main">
      <div className="learning-section-heading">
        <h1>Rutas de aprendizaje</h1>
        <ReviewLink className="learning-secondary-button" />
      </div>
      {unavailable ? <p role="alert">No pudimos cargar todas las rutas. <a href="/aprendizaje">Reintentar</a></p> : null}
      {!unavailable && !paths.length ? <p role="status">Aún no hay rutas publicadas.</p> : null}
      <div className="learning-path-grid">
        {paths.map((path, index) => (
          <LearningPathCard key={path.id} path={path} priority={index === 0}
            v2State={isV2Card(path) ? states.find(state => state.enrollmentId === path.enrollmentId && state.pathVersionId === path.pathVersionId) : null} />
        ))}
      </div>
    </main>
  );
}
