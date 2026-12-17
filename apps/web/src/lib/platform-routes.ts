export function isPlatformPath(pathname: string) {
  return pathname === "/cursos" || /^\/(dashboard|aprendizaje|asignaturas|contenido|guias|panel|biblioteca)(\/|$)/.test(pathname);
}
