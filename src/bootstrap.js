// Entry points for Zotero 10 and 11. Task membership is stored in profile preferences.
const controllers = new Map();
let observerID = null;
let active = false;

function safe(get, fallback = '') {
  try { return get() ?? fallback; } catch (_) { return fallback; }
}
function plain(s) {
  return safe(() => Zotero.Utilities.Internal.renderItemTitle(String(s || '')), String(s || ''))
    .replace(/\s+/g, ' ').trim();
}
function inPDF(win) {
  const tabs = win.Zotero_Tabs;
  if (!tabs || !/^reader(?:-|$)/.test(tabs.selectedType || '')) return false;
  const reader = Zotero.Reader.getByTabID(tabs.selectedID);
  return (reader?.type || safe(() => tabs.getTabInfo().subType)) === 'pdf';
}
function tabList(ctrl) {
  const tabs = ctrl.win.Zotero_Tabs;
  const docs = [];
  const titles = new Map();
  for (const tab of tabs._tabs) {
    if (!/^(reader|note)(?:-|$)/.test(tab.type)) continue;
    const reader = Zotero.Reader.getByTabID(tab.id);
    const item = safe(() => Zotero.Items.get(tab.data.itemID), null);
    const note = tab.type.startsWith('note');
    const kind = note ? 'note' : reader?.type || safe(() => item.attachmentReaderType) || 'file';
    const parent = note ? null : safe(() => item?.parentItem, null);
    const file = note ? '' : safe(() => item.attachmentFilename);
    const tabTitle = plain(tab.title);
    const itemTitle = plain(safe(() => item.getDisplayTitle()));
    const title = plain(safe(() => parent?.getDisplayTitle())) ||
      (itemTitle && !/^(pdf|full text|全文|附件)$/i.test(itemTitle) ? itemTitle : '') ||
      (file && file.replace(/\.[^.]+$/, '')) || tabTitle || '未命名文档';
    const authors = plain(safe(() => parent?.getField('firstCreator')));
    const names = safe(() => parent?.getCreators().map(c => [c.firstName, c.lastName].join(' ')).join(' '));
    const year = safe(() => parent?.getField('year'));
    const yearText = year && year !== '0000' ? year : '';
    const journal = safe(() => parent?.getField('publicationTitle'));
    const label = ({pdf:'PDF', epub:'EPUB', snapshot:'网页快照', note:'笔记'})[kind] || '文档';
    const pageIndex = kind === 'pdf' ? safe(() => {
      const state = reader?._internalReader?._state;
      const stats = state?.primary === false ? state.secondaryViewStats : state?.primaryViewStats;
      return stats?.pageIndex ?? item?.getAttachmentLastPageIndex?.();
    }, null) : null;
    const page = Number.isInteger(pageIndex) && pageIndex >= 0 ? pageIndex + 1 : 0;
    const meta = [authors, yearText].filter(Boolean).join(' · ') || label;
    const doc = {
      id:tab.id, pinned:!!tab.pinned, ref:refOf(item), title, kind, file, meta, page, label, reader,
      current:tab.id === tabs.selectedID,
      used:ctrl.used.get(tab.id) || (tab.timeUnselected || 0) * 1000,
      search:normalize([title, file, tabTitle, itemTitle, authors, names, yearText, journal, label].join(' ')),
      index:docs.length + 1
    };
    titles.set(title, (titles.get(title) || 0) + 1);
    docs.push(doc);
  }
  for (const doc of docs) {
    // Identify duplicate views and different attachments under the same parent.
    if (titles.get(doc.title) > 1) {
      doc.duplicate = true;
    }
  }
  return docs;
}

// Render at most 288 × 360 pixels using the open reader's own PDF.js.
// The print rendering mode permits drawing in background tabs where Gecko
// suspends animation frames. This does not print, navigate or open any files.
async function renderCover(reader) {
  const view = reader._internalReader?._primaryView;
  const cached = view?._pdfThumbnails?._thumbnails?.[0]?.image;
  if (cached && /^data:image\/(png|jpeg|webp);base64,/i.test(cached)) return cached;
  const frame = view?._iframeWindow;
  const pdf = frame?.PDFViewerApplication?.pdfDocument;
  if (!pdf) return '';
  const page = Components.utils.waiveXrays(await pdf.getPage(1));
  const copy = obj => Components.utils.cloneInto(obj, frame);
  const size = page.getViewport(copy({scale:1}));
  const scale = Math.min(288 / size.width, 360 / size.height);
  if (!Number.isFinite(scale) || scale <= 0) return '';
  const canvas = frame.document.createElement('canvas');
  const args = Components.utils.waiveXrays(copy({intent:'print', annotationMode:0}));
  args.viewport = page.getViewport(copy({scale}));
  canvas.width = Math.ceil(size.width * scale);
  canvas.height = Math.ceil(size.height * scale);
  args.canvasContext = canvas.getContext('2d');
  try {
    await page.render(args).promise;
    return canvas.toDataURL('image/png');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

// Keep a bounded in-memory cache per window. Pending requests are shared when typing.
async function cover(ctrl, doc) {
  if (doc.kind !== 'pdf') return '';
  if (ctrl.covers.has(doc.id)) return ctrl.covers.get(doc.id);
  if (!doc.reader) return '';
  const job = (async () => {
    for (let i = 0; i < 8 && ctrl.panel; i++) {
      const image = await renderCover(doc.reader);
      if (image) return image;
      await Zotero.Promise.delay(120);
    }
    return '';
  })().catch(e => {
    Zotero.debug('silent-tabs preview unavailable: ' + e, 4);
    return '';
  });
  ctrl.covers.set(doc.id, job);
  const image = await job;
  if (ctrl.covers.get(doc.id) === job) {
    if (!image || image.length > 1200000) ctrl.covers.delete(doc.id);
    else {
      ctrl.covers.set(doc.id, image);
      while (ctrl.covers.size > 40) ctrl.covers.delete(ctrl.covers.keys().next().value);
    }
  }
  return image;
}

function attach(win) {
  if (!active || !win || win.closed || controllers.has(win)) return;
  const ctrl = { win, panel:null, used:new Map(), covers:new Map(), order:Date.now(), timer:0 };
  ctrl.key = event => {
    try {
      if (isShelfKey(event, Zotero.isMac) && (ctrl.panel || inPDF(win) || canShowTasks(win))) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat) return;
        if (ctrl.panel) ctrl.panel.close();
        else {
          const docs = tabList(ctrl);
          if (!docs.length && !canShowTasks(win)) return;
          ctrl.panel = new ShelfPanel(ctrl);
          ctrl.panel.open(docs);
        }
      } else if (ctrl.panel) ctrl.panel.handleKey(event);
    } catch (e) {
      ctrl.panel?.close();
      Zotero.logError(e);
    }
  };
  ctrl.unload = () => detach(win);
  controllers.set(win, ctrl);
  win.addEventListener('keydown', ctrl.key, true);
  win.addEventListener('unload', ctrl.unload, { once:true });
}
function detach(win) {
  const ctrl = controllers.get(win);
  if (!ctrl) return;
  controllers.delete(win);
  ctrl.panel?.close(false);
  ctrl.covers.clear();
  ctrl.used.clear();
  if (!win.closed) {
    win.clearTimeout(ctrl.timer);
    win.removeEventListener('keydown', ctrl.key, true);
    win.removeEventListener('unload', ctrl.unload);
  }
}
function notify(action, type, ids, extraData) {
  if (type !== 'tab') return;
  for (const ctrl of controllers.values()) {
    const {win} = ctrl;
    if (win.closed || !win.Zotero_Tabs) continue;
    // Zotero 11 shares a notifier across multiple main windows.
    if (win.Zotero_Tabs.isOwnTabEvent?.(extraData, ids.flat()[0]) === false) continue;
    if (action === 'select') {
      const id = win.Zotero_Tabs.selectedID;
      ctrl.order = Math.max(Date.now(), ctrl.order + 1);
      ctrl.used.set(id, ctrl.order);
      if (ctrl.panel && !ctrl.panel.closingTab && ctrl.panel.readerID !== id) ctrl.panel.close(false);
    }
    if (action === 'close') {
      // Zotero unloads a tab via close + add with the same ID.
      win.setTimeout(() => {
        if (win.closed || !controllers.has(win)) return;
        const open = new Set(win.Zotero_Tabs._tabs.map(tab => tab.id));
        for (const id of ids.flat()) {
          if (open.has(id)) continue;
          ctrl.used.delete(id);
          ctrl.covers.delete(id);
        }
      }, 0);
    }
    if (ctrl.panel && ['add','close','load'].includes(action)) {
      win.clearTimeout(ctrl.timer);
      ctrl.timer = win.setTimeout(() => {
        if (ctrl.panel) ctrl.panel.refresh(tabList(ctrl));
      }, 60);
    }
  }
}

function install() {}
function uninstall() {}
function startup() {
  active = true;
  for (const win of Zotero.getMainWindows()) attach(win);
  observerID = Zotero.Notifier.registerObserver({ notify }, ['tab'], 'tab-shelf');
}
function onMainWindowLoad({window}) { attach(window); }
function onMainWindowUnload({window}) { detach(window); }
function shutdown() {
  active = false;
  if (observerID != null) Zotero.Notifier.unregisterObserver(observerID);
  observerID = null;
  for (const win of controllers.keys()) detach(win);
}
