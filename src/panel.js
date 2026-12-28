const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  search:'M20 20l-5.25-5.25 M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
  cross:'M6 6l12 12M6 18L18 6',
  tabs:'M3 5h18v14H3z M3 10h18 M10 5v5',
  empty:'M4 4l16 16 M14.8 14.8A7 7 0 0 1 5 5 M9 3a7 7 0 0 1 8 8',
  book:'M4 5q4-2 8 1 4-3 8-1v14q-4-2-8 1-4-3-8-1z M12 6v14'
};

class ShelfPanel {
  constructor(ctrl) {
    this.ctrl = ctrl;
    this.win = ctrl.win;
    this.doc = this.win.document;
    this.index = -1;
    this.results = [];
    this.buttons = [];
    this.prevFocus = this.doc.activeElement;
    this.readerID = this.win.Zotero_Tabs.selectedID;
  }
  el(tag, cls, text) {
    const node = this.doc.createElementNS(HTML_NS, tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  icon(name, size = 18) {
    const svg = this.doc.createElementNS(SVG_NS, 'svg');
    for (const [attr, val] of Object.entries({
      viewBox:'0 0 24 24', width:size, height:size, fill:'none', stroke:'currentColor',
      'stroke-width':1.8, 'stroke-linecap':'round', 'stroke-linejoin':'round', 'aria-hidden':true
    })) svg.setAttribute(attr, val);
    const path = this.doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }
  open(docs) {
    const host = this.host = this.el('div');
    host.id = 'tab-shelf-overlay';
    host.style.cssText = 'all:initial!important;display:block!important;position:fixed!important;inset:0!important;z-index:2147483646!important;-moz-window-dragging:no-drag!important;';
    const root = this.root = host.attachShadow({ mode:'open' });
    const veil = this.el('div', 'veil');
    const panel = this.panel = this.el('section', 'panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '标签速览');
    panel.setAttribute('aria-modal', 'true');
    const head = this.el('div','head');
    const input = this.input = this.el('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = '搜索标题、作者、年份或文件名';
    input.setAttribute('aria-label', input.placeholder);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', 'shelf-tabs');
    const count = this.count = this.el('span','count');
    count.setAttribute('aria-live','polite');
    const clear = this.clear = this.el('button','clear');
    clear.setAttribute('aria-label','清空搜索');
    clear.tabIndex = -1;
    clear.append(this.icon('cross',14));
    clear.addEventListener('click', () => {
      input.value = '';
      this.render();
      input.focus();
    });
    const dismiss = this.el('button','dismiss','esc');
    dismiss.setAttribute('aria-label','关闭标签速览');
    dismiss.tabIndex = -1;
    dismiss.addEventListener('click', () => this.close());
    head.append(this.icon('search',23), input, clear, count, dismiss);
    const grid = this.grid = this.el('div','grid');
    grid.id = 'shelf-tabs';
    grid.setAttribute('role','listbox');
    grid.setAttribute('aria-label','已打开的标签页');
    const foot = this.el('div','foot');
    const detail = this.detail = this.el('span','detail');
    const keys = this.el('div','keys');
    this.hint = this.el('kbd','','↑↓←→');
    keys.append(this.el('span','sort-help','拖动排序'), this.hint, this.el('span','','选择'),
      this.el('kbd','','↵'), this.el('span','','切换'));
    this.deleteHint = this.el('span','delete-hint');
    this.deleteHint.append(this.el('kbd','','Delete'), this.el('span','','关闭标签'));
    keys.append(this.deleteHint);
    foot.append(this.icon('tabs',16), detail, keys);
    panel.append(head, grid, foot);
    this.tasks = new TaskView(this);
    veil.append(panel);
    root.append(this.el('style','',STYLE), veil);
    veil.addEventListener('click', e => { if (e.target === veil) this.close(); });
    veil.addEventListener('pointerdown', () => { this.skipClick = false; }, true);
    veil.addEventListener('click', e => {
      if (this.skipClick && e.detail) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);
    veil.addEventListener('pointermove', e => this.moveDrag(e));
    veil.addEventListener('pointerup', e => {
      if (this.drag?.pointer !== e.pointerId) return;
      if (this.drag.ghost) this.moveDrag(e);
      this.endDrag(true);
    });
    for (const type of ['pointercancel','lostpointercapture']) {
      veil.addEventListener(type, e => {
        if (this.drag?.pointer === e.pointerId) this.endDrag();
      });
    }
    // Keep keyboard focus in the search field when navigating by mouse.
    panel.addEventListener('mousedown', e => { if (e.target !== input && !this.tasks.showing) e.preventDefault(); });
    input.addEventListener('input', () => this.render());
    this.doc.documentElement.append(host);
    this.docs = docs;
    if (this.tasks.library) this.tasks.list();
    else {
      this.refresh(docs);
      input.focus({preventScroll:true});
    }
    // Zotero may refocus the newly selected reader after loading a dormant PDF.
    this.reclaim = () => {
      if (this.ctrl.panel === this && !this.tasks.showing && this.root.activeElement !== input && this.doc.hasFocus()) {
        input.focus({preventScroll:true});
      }
    };
    input.addEventListener('blur', () => this.win.setTimeout(this.reclaim, 0));
    this.win.addEventListener('focusin', this.reclaim, true);
    this.blur = () => this.close(false);
    this.win.addEventListener('blur', this.blur);
  }
  refresh(docs) {
    if (this.tasks.showing) {
      this.docs = docs;
      return;
    }
    if (!docs.length) return this.close();
    const selectedID = this.results[this.index]?.id;
    this.docs = docs;
    this.render(selectedID);
    this.reclaim?.();
  }
  render(selectedID) {
    this.endDrag();
    this.tasks.toolbar();
    this.panel.classList.toggle('solo', this.docs.length < 2);
    this.results = filterTabs(this.docs, this.input.value);
    const n = this.results.length;
    this.panel.style.setProperty('--slots', Math.min(4, Math.max(2, n)));
    this.grid.classList.toggle('single', n === 1);
    this.clear.hidden = !this.input.value;
    this.deleteHint.hidden = !!this.input.value;
    this.hint.textContent = this.input.value ? '↑↓' : '↑↓←→';
    this.count.textContent = (n === this.docs.length ? n : n + ' / ' + this.docs.length) + ' 个标签页';
    this.grid.replaceChildren();
    this.grid.scrollTop = 0;
    this.buttons = [];
    this.index = -1;
    this.input.removeAttribute('aria-activedescendant');
    if (!n) {
      const empty = this.el('div','empty');
      empty.append(this.icon('empty',30), this.el('strong','','没有匹配的标签页'),
        this.el('span','','试试作者姓氏、年份或更短的关键词'));
      this.grid.append(empty);
      this.detail.textContent = '已打开 ' + this.docs.length + ' 个标签页';
      return;
    }
    this.results.forEach((doc, i) => {
      const button = this.el('button','card');
      button.id = 'shelf-tab-' + i;
      button.type = 'button';
      button.tabIndex = -1;
      button.setAttribute('role','option');
      button.setAttribute('aria-selected','false');
      button.title = [doc.title, doc.meta, doc.file].filter(Boolean).join(' · ');
      button.setAttribute('aria-label',[doc.title, doc.meta, doc.duplicate && '#' + doc.index,
        doc.duplicate && doc.file, doc.page && '第 ' + doc.page + ' 页',
        doc.current && '正在阅读'].filter(Boolean).join('，'));
      const tray = this.el('div','tray');
      const fallback = this.el('div','cover tone' + (doc.index % 4));
      fallback.append(this.el('span','format',doc.label), this.icon(doc.kind === 'epub' ? 'book' : 'tabs',22),
        this.el('span','monogram',doc.title.slice(0,58)));
      tray.append(fallback);
      if (doc.current) {
        const flag = this.el('span','current','正在阅读');
        tray.append(flag);
        button.setAttribute('aria-current', 'page');
      }
      if (doc.pinned) tray.append(this.el('span','pin-badge','固定'));
      if (doc.page) tray.append(this.el('span','page','第 ' + doc.page + ' 页'));
      const title = this.el('div','title',doc.title);
      const meta = this.el('div','meta',doc.meta);
      if (doc.duplicate) {
        meta.textContent = '';
        meta.append(this.el('span','serial','#' + doc.index), this.el('span','file',doc.file || doc.meta));
      }
      button.append(tray, title, meta);
      button.addEventListener('pointerdown', e => this.startDrag(e, i));
      button.addEventListener('click', () => this.choose(i));
      button.addEventListener('mousemove', e => {
        if (!this.drag && this.index !== i && (e.movementX || e.movementY)) this.highlight(i, false);
      });
      this.buttons.push(button);
      this.grid.append(button);
      cover(this.ctrl, doc).then(url => {
        if (!url || !button.isConnected || this.ctrl.panel !== this) return;
        const image = this.el('img','paper');
        image.alt = '';
        image.draggable = false;
        image.addEventListener('load', () => {
          if (button.isConnected) fallback.replaceWith(image);
        }, { once:true });
        image.src = url;
      });
    });
    const previous = this.results.findIndex(doc => doc.id === selectedID);
    this.highlight(previous === -1 ? initialIndex(this.results, this.input.value) : previous);
  }
  startDrag(e, index) {
    if (e.button !== 0 || !e.isPrimary || this.results.length < 2) return;
    this.endDrag();
    const button = this.buttons[index];
    this.drag = {index, button, pointer:e.pointerId, x:e.clientX, y:e.clientY};
    if (this.win.PointerEvent) {
      try { button.setPointerCapture(e.pointerId); } catch (_) {}
    }
  }
  moveDrag(e) {
    const drag = this.drag;
    if (!drag || drag.pointer !== e.pointerId) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX-drag.x, e.clientY-drag.y) < 5) return;
      this.skipClick = true;
      drag.ghost = this.el('div','ghost',this.results[drag.index].title);
      this.root.querySelector('.veil').append(drag.ghost);
      this.grid.classList.add('dragging');
      drag.button.classList.add('source');
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.ghost.style.left = Math.min(drag.x+12, this.win.innerWidth-drag.ghost.offsetWidth-6)+'px';
    drag.ghost.style.top = Math.min(drag.y+14, this.win.innerHeight-44)+'px';
    this.markDrop();
  }
  markDrop() {
    const drag = this.drag;
    const {x,y} = drag;
    const box = this.grid.getBoundingClientRect();
    this.win.cancelAnimationFrame(drag.frame || 0);
    drag.target?.classList.remove('before','after');
    drag.target = null;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    const speed = y < box.top+32 ? -9 : y > box.bottom-32 ? 9 : 0;
    if (speed && (speed < 0 ? this.grid.scrollTop > 0 :
        this.grid.scrollTop + this.grid.clientHeight < this.grid.scrollHeight)) {
      drag.frame = this.win.requestAnimationFrame(() => {
        if (this.drag !== drag) return;
        this.grid.scrollTop += speed;
        this.markDrop();
      });
    }
    // Nearest card also covers the gutters and unused space in a short final row.
    let best = Infinity;
    for (let i=0; i<this.buttons.length; i++) {
      const rect = this.buttons[i].getBoundingClientRect();
      const distance = Math.hypot(x-rect.left-rect.width/2, y-rect.top-rect.height/2);
      if (distance >= best) continue;
      best = distance;
      drag.to = i;
      const fraction = (x-rect.left)/rect.width;
      drag.after = fraction > .65 || (fraction >= .35 && drag.index < i);
    }
    if (drag.to === drag.index) return;
    drag.target = this.buttons[drag.to];
    drag.target.classList.add(drag.after ? 'after':'before');
  }
  endDrag(commit = false) {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.win.cancelAnimationFrame(drag.frame || 0);
    drag.ghost?.remove();
    drag.button.classList.remove('source');
    this.grid.classList.remove('dragging');
    drag.target?.classList.remove('before','after');
    if (drag.button.hasPointerCapture(drag.pointer)) drag.button.releasePointerCapture(drag.pointer);
    if (!commit || !drag.target) return;
    const tabs = this.win.Zotero_Tabs;
    const id = this.results[drag.index].id;
    const target = this.results[drag.to].id;
    // Zotero.move takes a gap in the original, unfiltered list including the library.
    const pos = tabs._tabs.findIndex(tab => tab.id === target);
    const from = tabs._tabs.findIndex(tab => tab.id === id);
    if (from >= 0 && pos >= 0 && tabs._tabs[from].movable !== false) {
      if (!!tabs._tabs[from].pinned !== !!tabs._tabs[pos].pinned) {
        this.tasks.message('固定标签和普通标签只能在各自区域内排序');
        return;
      }
      const gap = pos + Number(drag.after);
      if (gap !== from && gap !== from+1) {
        tabs.move(id, gap);
        Zotero.Session.debounceSave();
      }
    }
    this.docs = tabList(this.ctrl);
    this.render(id);
  }
  highlight(index, scroll = true) {
    const doc = this.results[index];
    if (!doc) return;
    this.buttons[this.index]?.setAttribute('aria-selected', 'false');
    this.index = index;
    const button = this.buttons[index];
    button.setAttribute('aria-selected', 'true');
    this.input.setAttribute('aria-activedescendant',button.id);
    this.detail.textContent = [doc.title, doc.duplicate && doc.meta, doc.duplicate && doc.file].filter(Boolean).join(' · ');
    if (scroll) button.scrollIntoView({block:'nearest', inline:'nearest'});
  }
  choose(index) {
    const doc = this.results[index];
    if (!doc) return;
    const tabs = this.win.Zotero_Tabs;
    if (!tabs._tabs.some(tab => tab.id === doc.id)) return this.refresh(tabList(this.ctrl));
    const current = tabs.selectedID === doc.id;
    this.close(current);
    if (!current) tabs.select(doc.id, false, {keepTabFocused:false});
  }
  closeSelectedTab() {
    const selected = this.results[this.index];
    const tabs = this.win.Zotero_Tabs;
    if (!selected?.id || !tabs._tabs.some(t => t.id === selected.id && t.type !== 'library')) return;
    if (tabs.canClose?.(selected.id) === false) {
      this.tasks.message(selected.pinned ? '请先取消固定，再关闭标签' : '当前标签无法关闭');
      return;
    }
    const next = this.results[this.index+1] || this.results[this.index-1];
    // Notifier delivery can happen either during close() or shortly afterwards.
    this.closingTab = true;
    try {
      tabs.close(selected.id);
      this.readerID = tabs.selectedID;
    } finally {
      this.closingTab = false;
    }
    if (this.ctrl.panel !== this) return;
    this.docs = tabList(this.ctrl);
    if (!this.docs.length || tabs.selectedType === 'library') return this.close(false);
    this.render(next?.id);
    this.input.focus({preventScroll:true});
  }
  handleKey(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (this.tasks.showing) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.tasks.back();
      }
      return;
    }
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const key = e.key;
    if (key === 'Delete' || (Zotero.isMac && key === 'Backspace')) {
      if (e.shiftKey || this.input.value) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && !this.drag) this.closeSelectedTab();
      return;
    }
    if (!['Escape','Enter','Tab','ArrowDown','ArrowUp','ArrowRight','ArrowLeft'].includes(key)) return;
    if (this.input.value && ['ArrowRight','ArrowLeft'].includes(key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (this.drag) {
      if (key === 'Escape') this.endDrag();
      return;
    }
    if (key === 'Escape') return this.close();
    if (key === 'Enter') return this.choose(this.index);
    if (!this.results.length) return;
    const columns = this.input.value ? 1 : this.win.getComputedStyle(this.grid).gridTemplateColumns.split(/\s+/).length;
    const direction = key === 'Tab' ? (e.shiftKey ? 'ArrowLeft' : 'ArrowRight') : key;
    this.highlight(stepIndex(this.index, this.results.length, columns, direction));
  }
  close(restore = true) {
    if (this.ctrl.panel !== this) return;
    this.endDrag();
    this.ctrl.panel = null;
    if (this.reclaim) this.win.removeEventListener('focusin', this.reclaim, true);
    if (this.blur) this.win.removeEventListener('blur', this.blur);
    this.host?.remove();
    if (restore && !this.win.closed) {
      const reader = Zotero.Reader.getByTabID(this.win.Zotero_Tabs.selectedID);
      if (this.prevFocus?.isConnected && this.prevFocus.localName !== 'browser'
          && this.prevFocus !== this.doc.documentElement) {
        this.prevFocus.focus({preventScroll:true});
      } else if (reader) {
        Promise.resolve(reader.focus()).catch(() => {});
      }
    }
  }
}
