"use client";

import { useEffect } from "react";
import { Plugin } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import { ListBullets, TextB, TextItalic, TextUnderline, TextH } from "@phosphor-icons/react";
import { ReadingBlocksSchema, type RouteActivity } from "@cediah/contracts";
import type { ActivityFieldsPropsV2 } from "./activity-fields";
import { ImageLibrary } from "./image-library";
import local from "./styles.module.css";

const extensions = [
  StarterKit.configure({heading:{levels:[2]}, link:false, strike:false, code:false, codeBlock:false, blockquote:false,
    horizontalRule:false, orderedList:false}),
  Image.extend({ addAttributes: () => ({src:{default:null},alt:{default:null}}), parseHTML: () => [],
    addProseMirrorPlugins() {
      return [new Plugin({filterTransaction(tr) {
        return !tr.docChanged || ReadingBlocksSchema.safeParse(tr.doc.toJSON().content).success;
      }})];
    } }),
];

export function ActivityStudyV2({activity, path, onChange, disabled}:ActivityFieldsPropsV2<Extract<RouteActivity,{kind:"study"}>> & {disabled:boolean}) {
  const {payload} = activity;
  const editor = useEditor({
    extensions, editable:!disabled, immediatelyRender:false, shouldRerenderOnTransaction:true,
    editorProps:{ attributes: {role:"textbox","aria-required":"true","aria-label":"Lección","aria-multiline":"true","data-field-path":path+".payload.body"} },
    content:{type:"doc",content:payload.blocks ?? payload.body.split("\n").map(text=>({type:"paragraph",content:text?[{type:"text",text}]:[]}))},
    onUpdate: ({editor}) => {
      const blocks = ReadingBlocksSchema.parse(editor.getJSON().content);
      onChange({...activity,payload:{...payload,body:editor.getText({blockSeparator:"\n"}),blocks,focusSpans:[]}});
    },
  },[activity.key]);
  useEffect(()=>{editor?.setEditable(!disabled,false);},[editor,disabled]);
  if (!editor) return null;
  return <div className={local.reading}><strong>Lección<span aria-hidden="true" className={local.required}> *</span></strong>
    <div className={local.formatBar}>
      {([
        ["Subtítulo",TextH,"heading",()=>editor.chain().focus().toggleHeading({level:2}).run()],
        ["Negrita",TextB,"bold",()=>editor.chain().focus().toggleBold().run()],
        ["Cursiva",TextItalic,"italic",()=>editor.chain().focus().toggleItalic().run()],
        ["Viñetas",ListBullets,"bulletList",()=>editor.chain().focus().toggleBulletList().run()],
        ["Subrayado",TextUnderline,"underline",()=>editor.chain().focus().toggleUnderline().run()],
      ] as const).map(([name,Icon,mark,run])=><button type="button" key={mark} title={name} aria-label={name}
        aria-pressed={editor.isActive(mark)} onMouseDown={e=>e.preventDefault()} onClick={run}><Icon size={18}/></button>)}
      <ImageLibrary onSelect={figure=>editor.chain().focus().setImage(figure).run()}/>
    </div>
    <EditorContent editor={editor}/>
    {payload.body.length>10000 && <p role="alert">Reduce el texto a 10 000 caracteres.</p>}
  </div>;
}
