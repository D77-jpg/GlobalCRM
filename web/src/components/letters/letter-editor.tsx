/**
 * 富文本编辑器（React Quill 封装）
 * ------------------------------------------------------------------
 * - 对外暴露 insertAtCursor / focus 两个命令，供占位符按钮在光标处插入 {{token}}
 * - modules 必须用 useMemo 固定引用：React Quill 检测到 modules 变化会重建编辑器，
 *   导致光标丢失、输入卡顿
 * - 深色模式样式已在 index.css 中覆盖 quill.snow.css
 */
import * as React from 'react';
import type ReactQuillType from 'react-quill-new';
import { ImagePlus, Loader2, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

const LazyReactQuill = React.lazy(async () => {
  await import('react-quill-new/dist/quill.snow.css');
  const mod = await import('react-quill-new');
  return { default: mod.default };
});

/**
 * Quill 实例的最小接口。
 * 不直接 import 'quill' 的类型：react-quill 依赖的 quill@1 类型来自可选的 @types/quill，
 * 缺失时会导致编译失败，这里只声明真正用到的方法。
 */
interface QuillLike {
  getSelection(focus?: boolean): { index: number; length: number } | null;
  getLength(): number;
  insertText(index: number, text: string, source?: string): unknown;
  deleteText(index: number, length: number, source?: string): unknown;
  setSelection(index: number, length?: number, source?: string): void;
  getText(): string;
}

export interface LetterEditorHandle {
  /** 在光标处插入文本；无选区时追加到末尾 */
  insertAtCursor: (token: string) => void;
  focus: () => void;
  /** 纯文本长度，用于「正文是否为空」的即时判断 */
  getTextLength: () => number;
  /** 在编辑器中定位并选中指定句子（仅高亮选区并滚动到视野，不写入 HTML 样式） */
  locateText: (excerpt: string) => boolean;
}

export interface LetterEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  /** 校验失败时给编辑器加红色描边 */
  invalid?: boolean;
  readOnly?: boolean;
  /** 编辑器最小高度（Tailwind 类，默认 min-h-[240px] 由 index.css 控制） */
  className?: string;
  id?: string;
  onBlur?: () => void;
  quotationReply?: boolean;
}

/** 工具栏配置：邮件正文常用的那几组，去掉图片上传等用不上的能力 */
const TOOLBAR_OPTIONS: unknown[][] = [
  [{ header: [1, 2, 3, false] }],
  ['bold', 'italic', 'underline', 'strike'],
  [{ color: [] }, { background: [] }],
  [{ list: 'ordered' }, { list: 'bullet' }],
  [{ align: [] }],
  ['blockquote', 'link'],
  ['clean'],
];

const FORMATS = [
  'header',
  'bold',
  'italic',
  'underline',
  'strike',
  'color',
  'background',
  'list',
  'align',
  'blockquote',
  'link',
];

const REPLY_FORMATS = [...FORMATS, 'table', 'image'];
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
type EditorDelta = ReturnType<ReturnType<ReactQuillType['getEditor']>['getContents']>;

async function productImage(file: File): Promise<string> {
  if (!IMAGE_TYPES.includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Invalid image file');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image canvas unavailable');
    for (const maxDimension of [720, 540, 400]) {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/webp', 0.8);
      if (url.length <= 64 * 1024 && /^data:image\/(png|webp);base64,/.test(url)) return url;
    }
    throw new Error('Image exceeds the inline limit');
  } finally {
    bitmap.close();
  }
}

export const LetterEditor = React.forwardRef<LetterEditorHandle, LetterEditorProps>(function LetterEditor(
  { value, onChange, placeholder, invalid = false, readOnly = false, className, id, onBlur, quotationReply = false },
  ref,
) {
  const { t } = useI18n();
  const quillRef = React.useRef<ReactQuillType | null>(null);
  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const imageInput = React.useRef<HTMLInputElement | null>(null);
  const [imageError, setImageError] = React.useState(false);

  // Quill's generated icon controls do not supply descriptive names by default.
  // Only accessibility attributes are added; formats, clipboard and change handlers stay intact.
  React.useEffect(() => {
    const root = wrapRef.current;
    if (!root) return;
    const editor = root.querySelector('.ql-editor');
    editor?.setAttribute('role', 'textbox');
    editor?.setAttribute('aria-label', '正文编辑器');
    editor?.setAttribute('aria-multiline', 'true');
    editor?.setAttribute('aria-readonly', String(readOnly));
    editor?.setAttribute('aria-invalid', String(invalid));
    const labels: Record<string, string> = {
      '.ql-bold': '加粗', '.ql-italic': '斜体', '.ql-underline': '下划线',
      '.ql-strike': '删除线', '.ql-list[value="ordered"]': '编号列表',
      '.ql-list[value="bullet"]': '项目列表', '.ql-blockquote': '引用',
      '.ql-link': '插入链接', '.ql-clean': '清除格式',
      '.ql-header .ql-picker-label': '段落样式', '.ql-color .ql-picker-label': '文字颜色',
      '.ql-background .ql-picker-label': '文字背景色', '.ql-align .ql-picker-label': '文字对齐',
    };
    for (const [selector, label] of Object.entries(labels)) {
      root.querySelectorAll(`.ql-toolbar ${selector}`).forEach((control) => {
        control.setAttribute('aria-label', label);
        control.setAttribute('title', label);
      });
    }
  }, [readOnly, invalid]);

  // modules / formats 引用必须稳定
  const modules = React.useMemo(
    () => ({
      toolbar: { container: TOOLBAR_OPTIONS },
      clipboard: {
        matchVisual: false,
        ...(quotationReply ? {
          matchers: [['IMG', (node: Element, delta: EditorDelta) => {
            const src = node.getAttribute('src') ?? '';
            return src.length <= 64 * 1024 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(src)
              ? delta : delta.slice(0, 0);
          }]],
        } : {}),
      },
      ...(quotationReply ? { table: true, uploader: { mimetypes: [] } } : {}),
    }),
    [quotationReply],
  );

  async function insertImage(file: File) {
    const instance = quillRef.current;
    if (!instance) return;
    setImageError(false);
    try {
      const url = await productImage(file);
      if (quillRef.current !== instance) return;
      const editor = instance.getEditor();
      if (!editor.isEnabled()) return;
      if (editor.getSemanticHTML().length + url.length + 120 > 100000) throw new Error('Message exceeds the body limit');
      const index = editor.getSelection(true)?.index ?? editor.getLength() - 1;
      editor.insertEmbed(index, 'image', url, 'user');
      editor.setSelection(index + 1, 0, 'silent');
    } catch {
      setImageError(true);
    }
  }

  const getEditor = React.useCallback((): QuillLike | null => {
    const instance = quillRef.current;
    if (!instance) return null;
    try {
      return instance.getEditor() as unknown as QuillLike;
    } catch {
      return null;
    }
  }, []);

  /**
   * Quill handles the clipboard inside its own editable region, including rich text.
   * Fall back to plain text only when this editor's dialog itself holds focus.
   */
  React.useEffect(() => {
    if (readOnly) return;
    const onPaste = (event: ClipboardEvent): void => {
      if (event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
      const target = event.target;
      const dialog = wrapRef.current?.closest('[role="dialog"]');
      if (!dialog || target.closest('[role="dialog"]') !== dialog) return;
      if (target.closest('input, textarea, select, button, a, [role="combobox"], [contenteditable]')) return;
      if (dialog.querySelectorAll('.ql-editor[contenteditable="true"]').length !== 1) return;
      const editor = getEditor();
      if (!editor) return;
      const text = event.clipboardData?.getData('text/plain');
      if (!text) return;
      event.preventDefault();
      event.stopPropagation();
      const selection = editor.getSelection(true);
      const index = selection?.index ?? Math.max(0, editor.getLength() - 1);
      if (selection?.length) editor.deleteText(index, selection.length, 'user');
      editor.insertText(index, text, 'user');
      editor.setSelection(index + text.length, 0, 'user');
    };
    document.addEventListener('paste', onPaste, true);
    return () => document.removeEventListener('paste', onPaste, true);
  }, [getEditor, readOnly]);

  React.useImperativeHandle(
    ref,
    (): LetterEditorHandle => ({
      insertAtCursor: (token: string) => {
        const editor = getEditor();
        if (!editor) {
          // 编辑器还没就绪时退化为「追加到末尾」，保证按钮永远有效
          onChange(value ? `${value}${token}` : token);
          return;
        }
        const selection = editor.getSelection(true);
        const index = selection ? selection.index : editor.getLength();
        editor.insertText(index, token, 'user');
        editor.setSelection(index + token.length, 0, 'user');
      },
      focus: () => {
        getEditor()?.getSelection(true);
        quillRef.current?.focus();
      },
      getTextLength: () => (getEditor()?.getText() ?? '').trim().length,
      locateText: (excerpt: string) => {
        const editor = getEditor();
        const needle = excerpt.replace(/\s+/g, ' ').trim();
        if (!editor || !needle) return false;
        const fullText = editor.getText();
        const lowerFull = fullText.toLowerCase();
        const lowerNeedle = needle.toLowerCase();
        let startIndex = lowerFull.indexOf(lowerNeedle);
        let matchLen = needle.length;
        if (startIndex < 0) {
          // Whitespace-tolerant regex match using first 60 chars to handle line-wraps
          const probe = needle.slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
          const match = new RegExp(probe, 'i').exec(fullText);
          if (match) {
            startIndex = match.index;
            matchLen = Math.min(needle.length, fullText.length - startIndex);
          }
        }
        if (startIndex < 0) return false;
        quillRef.current?.focus();
        editor.setSelection(startIndex, matchLen, 'user');
        window.requestAnimationFrame(() => {
          const sel = window.getSelection();
          const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
          const node = range?.startContainer;
          const el = node ? (node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement) : null;
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        return true;
      },
    }),
    [getEditor, onChange, value],
  );

  return (
    <div
      ref={wrapRef}
      id={id}
      className={cn(
        'letter-editor rounded-md transition-shadow',
        invalid && '[&_.ql-container]:border-destructive [&_.ql-toolbar]:border-destructive',
        readOnly && 'pointer-events-none opacity-70',
        className,
      )}
      onBlur={onBlur}
    >
      {quotationReply && !readOnly && (
        <div className="flex flex-wrap items-center gap-2 pb-2">
          <Button type="button" size="sm" variant="outline" onClick={() => {
            const editor = quillRef.current?.getEditor();
            if (!editor) return;
            editor.focus();
            (editor.getModule('table') as { insertTable: (rows: number, columns: number) => void }).insertTable(2, 2);
          }}>
            <Table2 className="h-4 w-4" aria-hidden />{t('inbox.insertSpecTable')}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => imageInput.current?.click()}>
            <ImagePlus className="h-4 w-4" aria-hidden />{t('inbox.insertProductImage')}
          </Button>
          <input ref={imageInput} type="file" accept={IMAGE_TYPES.join(',')} hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void insertImage(file);
          }} />
          {imageError && <p role="alert" className="w-full text-sm text-destructive">{t('inbox.productImageError')}</p>}
        </div>
      )}
      <React.Suspense fallback={<LetterEditorSkeleton />}>
        <LazyReactQuill
          ref={quillRef}
          theme="snow"
          value={value}
          onChange={onChange}
          modules={modules}
          formats={quotationReply ? REPLY_FORMATS : FORMATS}
          placeholder={placeholder}
          readOnly={readOnly}
          preserveWhitespace
        />
      </React.Suspense>
    </div>
  );
});

/** 编辑器加载占位（首屏动态 import 时使用） */
export function LetterEditorSkeleton(): React.JSX.Element {
  return (
    <div className="flex min-h-[240px] items-center justify-center rounded-md border text-sm text-muted-foreground">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
      正在加载编辑器…
    </div>
  );
}
