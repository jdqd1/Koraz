import { useState } from "react";
import { EditorContent, Mark, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Highlight from "@tiptap/extension-highlight";
import { Highlighter, ListBullets, ListNumbers, TextB, TextItalic, TextUnderline, Eraser } from "@phosphor-icons/react";
import { markup, prefix } from "./card-content";
import styles from "./flashcards.module.css";

const sizes = ["small", "big"] as const;
const extensions = [
  StarterKit.configure({ link: false, heading: false, horizontalRule: false, blockquote: false, code: false, codeBlock: false }),
  Highlight,
  ...sizes.map(name => Mark.create({
    name, parseHTML: () => [{ tag: name }], renderHTML: () => [name, {}, 0],
  })),
];

function serialize(editor: Editor) {
  if (editor.isEmpty) return "";
  const html = editor.getHTML();
  return /<(?!\/?p>)/.test(html) ? prefix + html : editor.getText({ blockSeparator: "\n" });
}

export default function CardField({ name, label, value = "", disabled }: {
  name: "front" | "back"; label: string; value?: string; disabled: boolean;
}) {
  const [content, setContent] = useState(value);
  const editor = useEditor({
    immediatelyRender: false, extensions, shouldRerenderOnTransaction: true,
    content: markup(value) ?? { type: "doc", content: value.split("\n").map(text => ({
      type: "paragraph", content: text ? [{ type: "text", text }] : [],
    })) },
    editorProps: { attributes: { role: "textbox", "aria-label": label, "aria-multiline": "true" } },
    onUpdate: ({ editor }) => { setContent(serialize(editor)); },
  });
  const tools = [
    ["Negrita", TextB, "bold"], ["Cursiva", TextItalic, "italic"], ["Subrayado", TextUnderline, "underline"],
    ["Resaltar", Highlighter, "highlight"], ["Viñetas", ListBullets, "bulletList"], ["Lista numerada", ListNumbers, "orderedList"],
  ] as const;
  return <div inert={disabled}>
    <input type="hidden" name={name} value={content} />
    <strong>{label}</strong>
    <div className={styles.field}>
      {editor && <div className={styles.format} role="group" aria-label={`Formato de ${label}`}>
        <select aria-label="Tamaño de letra" value={sizes.find(size => editor.isActive(size)) ?? ""}
          onChange={event => {
            const chain = editor.chain().focus().unsetMark("big").unsetMark("small");
            if (event.target.value) chain.setMark(event.target.value);
            chain.run();
          }}>
          <option value="small">Pequeña</option><option value="">Normal</option><option value="big">Grande</option>
        </select>
        {tools.map(([title, Icon, type]) => <button type="button" key={type} title={title} aria-label={title}
          aria-pressed={editor.isActive(type)} onMouseDown={e => e.preventDefault()} onClick={() => {
            const chain = editor.chain().focus();
            if (type === "bulletList") chain.toggleBulletList();
            else if (type === "orderedList") chain.toggleOrderedList();
            else chain.toggleMark(type);
            chain.run();
          }}><Icon size={18} /></button>)}
        <button type="button" title="Quitar formato" aria-label="Quitar formato" onMouseDown={e => e.preventDefault()}
          onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}><Eraser size={18} /></button>
      </div>}
      <EditorContent className={styles.rich} editor={editor} />
    </div>
  </div>;
}
