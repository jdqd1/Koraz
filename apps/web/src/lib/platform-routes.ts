export function isPlatformPath(pathname: string) {
  return pathname === "/cursos" || /^\/(dashboard|banco-de-preguntas|flashcards|aprendizaje|asignaturas|contenido|guias|panel|biblioteca)(\/|$)/.test(pathname);
}
