import styles from "./flashcards.module.css";

// Only the editor's fixed set of tags can reach the reader. Legacy text stays literal.
export const prefix = "koraz:rich:1:";
export function markup(value: string) {
  if (!value.startsWith(prefix)) return;
  const html = value.slice(prefix.length);
  if (!html.replace(/<\/?(?:p|strong|em|u|s|br|mark|ul|li|ol|small|big)>|<ol start="[0-9]+">/g, "").includes("<")) return html;
}

export function cardText(value: string) {
  const html = markup(value);
  if (!html) return value;
  const template = document.createElement("template");
  template.innerHTML = html.replace(/<br>|<\/p>/g, " ");
  return template.content.textContent?.trim() ?? "";
}

export function CardContent({ value }: { value: string }) {
  const html = markup(value);
  return html ? <span className={styles.rich} dangerouslySetInnerHTML={{ __html: html }} /> : <span>{value}</span>;
}

