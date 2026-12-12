import Link from "next/link";

export function ReviewLink({ className }: { className: string | undefined }) {
  return <Link prefetch={false} className={className} href="/aprendizaje/repaso">Repasos</Link>;
}
