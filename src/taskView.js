class TaskView {
  constructor(panel) {
    this.p = panel;
    this.el = panel.el.bind(panel);
    this.bar = this.el('div','taskbar');
    this.status = this.el('div','task-status');
    this.status.setAttribute('role','status');
    this.view = this.el('div','task-view');
    this.view.hidden = true;
    panel.grid.before(this.bar,this.status);
    panel.panel.append(this.view);
    this.view.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const focusable = [...this.view.querySelectorAll('button:not([disabled]),input')];
      const at = focusable.indexOf(panel.root.activeElement);
      e.preventDefault();
      focusable[(at+(e.shiftKey ? -1 : 1)+focusable.length)%focusable.length]?.focus();
    });
  }
  button(cls,label,click) {
    const button = this.el('button','task-button '+cls,label);
    button.type = 'button';
    button.addEventListener('click',click);
    return button;
  }
  get library() { return this.p.win.Zotero_Tabs.selectedType === 'library'; }
  get showing() { return !this.view.hidden; }
  get available() { return this.p.docs.some(doc => doc.ref); }
  plans() {
    try { return taskPlans(getTasks(),this.p.docs); }
    catch (_) {
      this.message('任务记录无法读取，已保留原数据。');
      return [];
    }
  }
  message(text) {
    this.status.textContent = text;
    this.status.title = text;
  }
  toolbar() {
    const plans = this.plans();
    const related = plans.filter(plan => plan.related && plan.missing.length);
    this.bar.replaceChildren();
    const links = this.el('div','related');
    if (related.length) {
      this.bar.append(this.el('span','task-caption','相关任务'));
      for (const {task,missing} of related) {
        const button = this.button('resume','',() => this.restore(task));
        button.disabled = !!this.p.ctrl.restoring;
        button.append(this.el('span','task-name',task.name), this.el('span','plus','+'+missing.length));
        button.title = task.name+' · 补开 '+missing.length+' 份文档\n'+missing.map(savedTitle).join('\n');
        button.setAttribute('aria-label',task.name+'，补开 '+missing.length+' 份文档');
        links.append(button);
      }
    } else {
      links.append(this.el('span','task-caption',plans.length ? '任务记忆' : '将常用文档保存为任务，下次一起打开'));
    }
    this.bar.append(links);
    if (plans.length) this.bar.append(this.button('browse','全部任务 '+plans.length,() => this.list()));
    const create = this.button('create','＋ 保存任务',() => this.edit());
    create.disabled = !this.available;
    this.bar.append(create);
    this.p.panel.classList.toggle('has-related',!!related.length);
  }
  show(title,back) {
    this.p.endDrag();
    this.view.hidden = false;
    this.p.panel.classList.add('task-mode');
    const head = this.el('div','task-head');
    const exit = this.button('task-back','',back);
    exit.setAttribute('aria-label','返回');
    exit.append(this.p.icon('cross',19));
    head.append(this.el('strong','',title),exit);
    this.view.replaceChildren(head);
    this.back = back;
    return head;
  }
  home() {
    if (this.library || !this.p.docs.length) return this.p.close();
    this.view.hidden = true;
    this.view.replaceChildren();
    this.p.panel.classList.remove('task-mode');
    this.p.refresh(tabList(this.p.ctrl));
    this.p.input.focus();
  }
  list() {
    const head = this.show('任务记忆',() => this.home());
    if (this.available) head.children[0].after(this.button('create','＋ 保存任务',() => this.edit(null,true)));
    const list = this.el('div','task-scroll');
    const plans = this.plans();
    if (!plans.length) list.append(this.el('div','empty','还没有保存的任务'));
    for (const {task,related,missing} of plans) {
      const row = this.el('div','task-row');
      const text = this.el('div','task-info');
      const label = this.el('div','task-label');
      label.append(this.el('strong','task-name',task.name));
      if (related) label.append(this.el('span','tag','与当前文档相关'));
      const titles = task.refs.map(savedTitle);
      const summary = this.el('div','summary',titles.join('  ·  '));
      summary.title = titles.join('\n');
      text.append(label,summary);
      const verb = missing.length === task.refs.length ? '打开 ' : '补开 ';
      const action = this.button('open-task', missing.length ? verb+missing.length+' 份' :
        (this.library ? '前往文档' : '已全部打开'),() => this.restore(task));
      action.disabled = !!this.p.ctrl.restoring || (!this.library && !missing.length);
      row.append(text,action,this.button('edit','编辑',() => this.edit(task,true)));
      list.append(row);
    }
    this.view.append(list);
    (list.querySelector('.open-task:enabled') || head.querySelector('button')).focus();
  }
  edit(task = null, fromList = false) {
    const back = () => fromList ? this.list() : this.home();
    this.show(task?'编辑任务':'保存任务',back);
    const field = this.el('input','task-field');
    field.placeholder = '任务名称，例如「激光光学复习」';
    field.setAttribute('aria-label','任务名称');
    field.maxLength = 60;
    field.value = task?.name || '';
    const docs = new Map();
    for (const doc of this.p.docs) if (doc.ref && !docs.has(doc.ref)) docs.set(doc.ref,doc);
    // Editing includes closed members so renaming never drops them.
    const all = [...new Set([...(task?.refs || []), ...docs.keys()])];
    const selected = new Set(task?.refs || all);
    const list = this.el('div','task-scroll choices');
    const tools = this.el('div','task-tools');
    const count = this.el('span','');
    const error = this.el('span','task-error');
    error.setAttribute('role','alert');
    const save = this.button('save primary','保存',() => {
      let tasks;
      try { tasks = getTasks(); }
      catch (_) { error.textContent='无法读取已有任务'; return; }
      let updated;
      try {
        updated = changeTask(tasks,task?.id || Zotero.Utilities.randomString(16),field.value,all.filter(k => selected.has(k)));
      } catch (e) { error.textContent=e.message; return; }
      try { setTasks(updated); }
      catch (_) { error.textContent='保存失败，请检查本机存储空间'; return; }
      this.message('已保存「'+updated[0].name+'」 · '+selected.size+' 份文档');
      back();
    });
    const toggle = this.button('toggle','',() => {
      const select = selected.size !== all.length;
      selected.clear();
      if (select) for (const key of all) selected.add(key);
      update();
    });
    const update = () => {
      error.textContent = '';
      count.textContent = '已选 '+selected.size+' / '+all.length+' 份文档';
      toggle.textContent = selected.size === all.length ? '清空选择':'全选';
      save.disabled = !selected.size || !field.value.trim();
      [...list.children].forEach((row,i) => row.setAttribute('aria-checked',String(selected.has(all[i]))));
    };
    for (const ref of all) {
      const doc = docs.get(ref);
      const row = this.button('choice','',() => {
        if (selected.has(ref)) selected.delete(ref);
        else selected.add(ref);
        update();
      });
      row.setAttribute('role','checkbox');
      const title = doc?.title || savedTitle(ref);
      const caption = doc ? (doc.duplicate && doc.file || doc.meta) : '未打开';
      row.title = [title, doc?.file].filter(Boolean).join(' · ');
      row.append(this.el('span','tick','✓'),this.el('span','task-name',title),this.el('span','item-meta',caption));
      list.append(row);
    }
    field.addEventListener('input',update);
    field.addEventListener('keydown', e => {
      if (e.key==='Enter' && !e.isComposing && e.keyCode!==229 && !e.repeat) {
        e.preventDefault();
        save.click();
      }
    });
    tools.append(count,toggle);
    const actions = this.el('div','task-actions');
    if (task) {
      const remove = this.button('forget','删除任务',() => {
        if (!remove.dataset.confirm) {
          remove.dataset.confirm='1';
          remove.textContent='确认删除任务';
          error.textContent='文档和标签会保留';
          return;
        }
        try { setTasks(getTasks().filter(t => t.id !== task.id)); }
        catch (_) { error.textContent='删除失败'; return; }
        this.message('已删除任务「'+task.name+'」');
        if (!getTasks().length && this.library) this.p.close();
        else back();
      });
      actions.append(remove);
    }
    actions.append(error,this.button('cancel','取消',back),save);
    this.view.append(field,tools,list,actions);
    update();
    field.focus();
    field.select();
  }
  async restore(task) {
    const p = this.p, ctrl = p.ctrl;
    if (ctrl.restoring) return;
    ctrl.restoring = true;
    const wasLibrary = this.library;
    this.message('正在打开「'+task.name+'」…');
    for (const btn of p.root.querySelectorAll('.resume,.open-task')) btn.disabled = true;
    let message, success = false;
    try {
      const {count,failed} = await restoreTask(ctrl,task);
      success = failed.length === 0;
      message = '「'+task.name+'」'+(count ? '已补开 '+count+' 份文档':'没有新增标签');
      if (failed.length) message += ' · 跳过 '+failed.length+' 份不可用文档：'+failed.join('、');
    } catch (_) { message='打开任务时遇到问题，请检查文档是否可用。'; }
    finally { ctrl.restoring=false; }
    if (!ctrl.panel) return;
    const view = ctrl.panel.tasks;
    view.message(message);
    if (ctrl.panel !== p) { view.toolbar(); return; }
    if (this.library) {
      this.list();
      const error = this.el('div','task-status',message);
      this.view.append(error);
      return;
    }
    if (wasLibrary && success) return p.close(false);
    p.docs = tabList(ctrl);
    p.input.value='';
    this.home();
  }
}
