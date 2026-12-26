// Task membership is many-to-many. Tab IDs only live for one session.
const TASK_PREF = 'extensions.zotero.silent-tabs.tasks.v1';
function refOf(item) {
  return item?.libraryID && item.key ? item.libraryID + ':' + item.key : '';
}
function checkedTasks(json) {
  const tasks = JSON.parse(json);
  const ids = new Set();
  if (!Array.isArray(tasks)) throw Error('Invalid list');
  for (const task of tasks) {
    if (!task || typeof task.id !== 'string' || !task.id || ids.has(task.id)
        || typeof task.name !== 'string' || !task.name.trim() || !Array.isArray(task.refs)
        || !task.refs.length || task.refs.some(k => typeof k !== 'string' || !/^[1-9]\d*:[A-Z0-9]{8}$/.test(k))
        || new Set(task.refs).size !== task.refs.length) throw Error('Invalid task');
    ids.add(task.id);
  }
  return tasks;
}
function getTasks() {
  return checkedTasks(Services.prefs.getStringPref(TASK_PREF, '[]'));
}
function setTasks(tasks) {
  const json = JSON.stringify(tasks);
  checkedTasks(json);
  if (new TextEncoder().encode(json).length > 900000) throw Error('Task list too large');
  Services.prefs.setStringPref(TASK_PREF, json);
}
function changeTask(tasks, id, name, refs) {
  const trimmed = name.trim();
  const members = Array.from(new Set(refs));
  if (!trimmed || trimmed.length > 60) throw Error('请输入不超过 60 个字符的任务名称');
  if (!members.length) throw Error('请至少选择一份文档');
  if (tasks.some(t => t.id !== id && t.name.normalize('NFKC').toLowerCase() === trimmed.normalize('NFKC').toLowerCase())) {
    throw Error('已有同名任务，请换一个名称');
  }
  return [{id, name:trimmed, refs:members}, ...tasks.filter(t => t.id !== id)];
}
function taskPlans(tasks, docs) {
  const current = docs.find(doc => doc.current)?.ref;
  const opened = new Set(docs.map(doc => doc.ref));
  return tasks.map(task => ({
    task, related:!!current && task.refs.includes(current),
    missing:task.refs.filter(ref => !opened.has(ref))
  })).sort((a,b) => Number(b.related)-Number(a.related) ||
    Number(!!b.missing.length)-Number(!!a.missing.length));
}
function savedItem(ref) {
  const [library, key] = ref.split(':');
  return Zotero.Items.getByLibraryAndKey(Number(library), key);
}
function savedTitle(ref) {
  const item = safe(() => savedItem(ref), null);
  if (!item || item.deleted) return '暂无可用条目 · ' + ref.split(':')[1];
  return plain(safe(() => item.parentItem?.getDisplayTitle()) ||
    safe(() => item.getDisplayTitle()) || ref);
}
function canShowTasks(win) {
  const tabs = win.Zotero_Tabs;
  if (!tabs) return false;
  const tasks = safe(() => getTasks(), []);
  if (tabs.selectedType === 'library') return tasks.length > 0;
  const current = tabs._tabs.find(tab => tab.id === tabs.selectedID);
  const ref = safe(() => refOf(Zotero.Items.get(current.data.itemID)));
  return !!ref && tasks.some(task => task.refs.includes(ref));
}

async function restoreTask(ctrl, task) {
  const win = ctrl.win, tabs = win.Zotero_Tabs;
  const fromLibrary = tabs.selectedType === 'library';
  const initial = tabs.selectedID;
  const missing = taskPlans([task],tabList(ctrl))[0].missing;
  const failed = [];
  let count = 0;
  const connected = () => !win.closed && controllers.get(win) === ctrl;
  for (const ref of missing) {
    if (!connected()) break;
    try {
      const [library,key] = ref.split(':');
      const libraryID = Number(library);
      await Zotero.Libraries.get(libraryID).waitForDataLoad('item');
      const item = await Zotero.Items.getByLibraryAndKeyAsync(libraryID,key);
      if (!item || item.deleted || item.parentItem?.deleted) throw Error('Unavailable');
      const note = item.isNote();
      if (!note && (!item.isAttachment() || !item.attachmentReaderType ||
          !await item.getFilePathAsync())) throw Error('Missing file');
      if (!connected()) break;
      if (tabs.getTabIDByItemID(item.id)) continue;
      // Restore like Zotero's own saved session. Dormant tabs load on selection,
      // so reopening a long list doesn't start a renderer for every PDF.
      tabs.add({type:note?'note-unloaded':'reader-unloaded',
        data:{itemID:item.id}, select:false});
      count++;
    } catch (_) {
      failed.push(savedTitle(ref));
    }
  }
  if (connected()) {
    if (count) Zotero.Session.debounceSave();
    if (fromLibrary && tabs.selectedID === initial) {
      for (const ref of task.refs) {
        const item = safe(() => savedItem(ref), null);
        const id = item && tabs.getTabIDByItemID(item.id);
        if (id) {
          if (ctrl.panel) ctrl.panel.readerID = id;
          tabs.select(id,false,{keepTabFocused:false});
          break;
        }
      }
    }
  }
  return {count,failed};
}

if (typeof module !== 'undefined') module.exports = {
  refOf,checkedTasks,changeTask,taskPlans
};
