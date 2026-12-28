export function isPlatformPath(pathname: string) {
  return pathname === "/cursos" || /^\/(dashboard|flashcards|aprendizaje|asignaturas|contenido|guias|panel|biblioteca)(\/|$)/.test(pathname);
}
