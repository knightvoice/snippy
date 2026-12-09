import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';
import { sanitizeHtml, cleanHtml, readFileAsDataUrl, escapeHtml, imageFilesFrom, embedWebImages, htmlToText } from './richtext.js';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // keep the library file a sane size

// Rich-text editing surface for a snippet: bold/italic/underline, links, lists
// and images (PNG/JPEG/WebP and GIF, embedded so the snippet is self-contained).
// Controlled loosely: the DOM is only rewritten when `value` changes from the
// outside (switching snippets, undo), so typing never loses the caret.
const RichEditor = forwardRef(function RichEditor({ value, onChange, spellCheck, onError, placeholder }, ref) {
  const el = useRef(null);
  const lastEmitted = useRef(null);
  const savedRange = useRef(null);
  const fileRef = useRef(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [state, setState] = useState({});

  useLayoutEffect(() => {
    if (el.current && value !== lastEmitted.current) {
      // Stored HTML may come from an imported library: show a cleaned copy.
      el.current.innerHTML = cleanHtml(value || '');
      lastEmitted.current = value;
      savedRange.current = null; // the old caret pointed into nodes that no longer exist
    }
  }, [value]);

  function emit() {
    const html = el.current.innerHTML === '<br>' ? '' : el.current.innerHTML;
    lastEmitted.current = html;
    onChange(html);
  }
  function saveSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && el.current && el.current.contains(sel.anchorNode)) savedRange.current = sel.getRangeAt(0).cloneRange();
    refreshState();
  }
  function restoreSelection() {
    const node = el.current; if (!node) return;
    node.focus();
    const sel = window.getSelection();
    const r = savedRange.current;
    if (r && node.contains(r.startContainer) && node.contains(r.endContainer)) { sel.removeAllRanges(); sel.addRange(r); }
    else { const r = document.createRange(); r.selectNodeContents(node); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
  }
  function refreshState() {
    try {
      setState({
        bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        ul: document.queryCommandState('insertUnorderedList'), ol: document.queryCommandState('insertOrderedList')
      });
    } catch {}
  }
  function exec(cmd, arg) { restoreSelection(); document.execCommand(cmd, false, arg); saveSelection(); emit(); }

  useImperativeHandle(ref, () => ({
    insertText(text) { exec('insertText', text); },
    focus() { restoreSelection(); }
  }));

  async function insertImageFile(file) {
    if (!file || !/^image\//.test(file.type)) return;
    if (file.size > MAX_IMAGE_BYTES) { onError && onError('That image is over 8 MB. Use a smaller one.'); return; }
    const url = await readFileAsDataUrl(file);
    exec('insertHTML', `<img src="${url}" alt="${escapeHtml(file.name || 'image')}">`);
  }

  async function onPaste(e) {
    const cd = e.clipboardData;
    e.preventDefault();
    saveSelection();
    const files = imageFilesFrom(cd);
    const html = cd.getData('text/html');
    const text = cd.getData('text/plain');

    if (html) {
      const before = (html.match(/<img/gi) || []).length;
      let { html: clean, failed } = await embedWebImages(sanitizeHtml(html));
      // Pictures the HTML couldn't carry (local files, blocked downloads) come
      // from the image data on the clipboard instead, when there is some.
      const kept = (clean.match(/<img/gi) || []).length - failed;
      const missing = before - kept;
      if (missing > 0 && files.length) clean = clean.replace(/<img[^>]*data-failed="1"[^>]*>/gi, '');
      else clean = clean.replace(/\sdata-failed="1"/gi, '');
      const hasContent = htmlToText(clean).replace(/\[image\]/g, '').trim() || /<img/i.test(clean);
      if (hasContent) exec('insertHTML', clean);
      if ((missing > 0 || !hasContent) && files.length) { for (const f of files) await insertImageFile(f); }
      if (hasContent || files.length) return;
    }
    if (files.length) { for (const f of files) await insertImageFile(f); return; }
    if (text) { exec('insertText', text); return; }
    // Nothing the page could read — ask the OS clipboard for a picture.
    const url = window.api && window.api.readClipboardImage ? await window.api.readClipboardImage() : null;
    if (url) exec('insertHTML', `<img src="${url}" alt="image">`);
    else onError && onError('There’s nothing on the clipboard to paste.');
  }
  async function onDrop(e) {
    const files = Array.from(e.dataTransfer.files || []).filter((f) => /^image\//.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    const pos = document.caretRangeFromPoint && document.caretRangeFromPoint(e.clientX, e.clientY);
    if (pos) savedRange.current = pos;
    for (const f of files) await insertImageFile(f);
  }

  function applyLink() {
    const url = linkUrl.trim();
    setLinkOpen(false);
    if (!url) return;
    const href = /^(https?:|mailto:|tel:)/i.test(url) ? url : (url.includes('@') && !url.includes('/') ? 'mailto:' + url : 'https://' + url);
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.isCollapsed) exec('insertHTML', `<a href="${escapeHtml(href)}">${escapeHtml(url)}</a>`);
    else exec('createLink', href);
  }

  const Tool = ({ cmd, icon, label, on, onClick }) => (
    <button type="button" className={`rt-btn${on ? ' on' : ''}`} aria-label={label} title={label} aria-pressed={on ? 'true' : undefined}
            onMouseDown={(e) => e.preventDefault()} onClick={onClick || (() => exec(cmd))}>
      <Icon name={icon} size={15} stroke={2.1} />
    </button>
  );

  return (
    <>
      <div className="rt-bar" role="toolbar" aria-label="Formatting">
        <Tool cmd="bold" icon="bold" label="Bold (Ctrl+B)" on={state.bold} />
        <Tool cmd="italic" icon="italic" label="Italic (Ctrl+I)" on={state.italic} />
        <Tool cmd="underline" icon="underline" label="Underline (Ctrl+U)" on={state.underline} />
        <span className="rt-sep" />
        <Tool icon="link" label="Add link" on={linkOpen} onClick={() => { saveSelection(); setLinkUrl(''); setLinkOpen((v) => !v); }} />
        <Tool cmd="insertUnorderedList" icon="list" label="Bulleted list" on={state.ul} />
        <Tool cmd="insertOrderedList" icon="listOrdered" label="Numbered list" on={state.ol} />
        <Tool icon="image" label="Insert image or GIF" onClick={() => { saveSelection(); fileRef.current && fileRef.current.click(); }} />
        <span className="rt-sep" />
        <Tool cmd="removeFormat" icon="clearFormat" label="Clear formatting" />
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden
               onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; insertImageFile(f); }} />
        {linkOpen && (
          <span className="rt-link">
            <input autoFocus placeholder="https://example.com" value={linkUrl} aria-label="Link address"
                   onChange={(e) => setLinkUrl(e.target.value)}
                   onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLink(); } if (e.key === 'Escape') { e.stopPropagation(); setLinkOpen(false); } }} />
            <button type="button" className="btn primary sm" onClick={applyLink}>Add</button>
          </span>
        )}
      </div>
      <div ref={el} className="rt-area" contentEditable suppressContentEditableWarning spellCheck={!!spellCheck}
           role="textbox" aria-multiline="true" aria-label="Expansion" data-placeholder={placeholder}
           onInput={() => { emit(); saveSelection(); }} onKeyUp={saveSelection} onMouseUp={saveSelection}
           onBlur={saveSelection} onPaste={onPaste} onDrop={onDrop} />
    </>
  );
});

export default RichEditor;
