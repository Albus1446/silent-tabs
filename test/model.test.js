const test = require('node:test');
const assert = require('node:assert/strict');
const {normalize, isShelfKey, filterTabs, stepIndex, initialIndex} = require('../src/model.js');

const docs = [
  {current:false, used:80, search:normalize('激光物理 李 2023 optics.PDF')},
  {current:true, used:100, search:normalize('Fresnel García 2021 light-waves.pdf')},
  {current:false, used:95, search:normalize('Huygens 1678 light-waves.pdf')}
];

test('Cmd+T and Ctrl+T are platform-specific and do not steal restore-tab or IME shortcuts', () => {
  const t = { key:'t', metaKey:true, code:'KeyT' };
  assert.ok(isShelfKey(t, true));
  assert.ok(!isShelfKey(t, false));
  assert.ok(isShelfKey({key:'T',ctrlKey:true},false));
  assert.ok(isShelfKey({...t,key:'τ'},true));
  for (const key of ['ctrlKey','shiftKey','altKey','isComposing']) assert.ok(!isShelfKey({...t,[key]:true}, true));
  assert.ok(!isShelfKey({metaKey:true, key:'a',code:'KeyA'}, true));
});
test('search matches multiple words, Chinese, full-width digits, accents, and filenames', () => {
  assert.deepEqual(filterTabs(docs,' ２０２３  激光'),[docs[0]]);
  assert.deepEqual(filterTabs(docs,'garcia FRESNEL'),[docs[1]]);
  assert.deepEqual(filterTabs(docs,'light-waves.PDF'),docs.slice(1));
  assert.deepEqual(filterTabs(docs,'light 李'),[]);
  assert.deepEqual(filterTabs(docs,'  '),docs);
});
test('previous tab by most recent time, first match when searching', () => {
  assert.equal(initialIndex(docs,''),2);
  assert.equal(initialIndex(docs,'light'),0);
  assert.equal(initialIndex([docs[1]],''),0);
  assert.equal(initialIndex([],''),-1);
  assert.equal(initialIndex([{current:true},{}],''),1);
});
test('movement wraps, including incomplete final rows', () => {
  assert.equal(stepIndex(0,2,4,'ArrowDown'),1);
  assert.equal(stepIndex(0,7,4,'ArrowLeft'),6);
  assert.equal(stepIndex(6,7,4,'ArrowRight'),0);
  assert.equal(stepIndex(3,7,4,'ArrowDown'),6);
  assert.equal(stepIndex(2,7,4,'ArrowUp'),6);
  assert.equal(stepIndex(6,7,4,'ArrowDown'),2);
  assert.equal(stepIndex(-1,0,4,'ArrowRight'),-1);
  for (let n=1;n<=24;n++) for (let i=0;i<n;i++) for (let cols=1;cols<=4;cols++) {
    for (const key of ['ArrowUp','ArrowDown','ArrowRight','ArrowLeft']) {
      const k=stepIndex(i,n,cols,key);
      assert.ok(k>=0 && k<n);
    }
  }
});
