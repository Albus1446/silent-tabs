const test = require('node:test');
const assert = require('node:assert/strict');
const {refOf, checkedTasks, changeTask, taskPlans} = require('../src/tasks');
const a = '1:ABCD2345', b = '1:BCD23456', c = '1:CDE23456', d = '2:ABCD2345';
const one = changeTask([], 'first', '  科研  ', [a,b,a]);
const two = changeTask(one,'second','组会',[d,c,a]);

test('save in tab order, collapse duplicate views, preserve overlapping memberships', () => {
  assert.deepEqual(one,[{id:'first',name:'科研',refs:[a,b]}]);
  assert.deepEqual(checkedTasks(JSON.stringify(two)),two);
  assert.deepEqual(two[0].refs,[d,c,a]);
  assert.equal(two[1],one[0]);
});
test('a shared document offers separate tasks without transitive grouping', () => {
  const plans = taskPlans(two,[{ref:a,current:true},{ref:b}]);
  assert.deepEqual(plans.map(p => p.related),[true,true]);
  assert.deepEqual(plans.map(p => p.missing),[[d,c],[]]);
  const fromB = taskPlans(two,[{ref:b,current:true}]);
  assert.deepEqual(fromB.filter(p=>p.related).map(p=>p.missing),[[a]]);
});
test('same key in different libraries stays distinct', () => {
  assert.equal(refOf({libraryID:2,key:'ABCD2345'}),d);
  assert.equal(refOf(null),'');
  assert.deepEqual(taskPlans(one,[{ref:d,current:true}])[0].missing,[a,b]);
});
test('all closed, one already open, and all open', () => {
  assert.deepEqual(taskPlans(one,[])[0].missing,[a,b]);
  assert.deepEqual(taskPlans(one,[{ref:b},{ref:b}])[0].missing,[a]);
  assert.deepEqual(taskPlans(one,[{ref:a},{ref:b}])[0].missing,[]);
});
test('edit does not overwrite other tasks or silently accept invalid records', () => {
  const next = changeTask(two,'first','新任务',[a,c]);
  assert.deepEqual(next[0].refs,[a,c]);
  assert.equal(next[1],two[0]);
  assert.throws(()=>changeTask(two,'x','组会',[a]));
  assert.throws(()=>changeTask(two,'x',' ',[a]));
  assert.throws(()=>changeTask(two,'x','新任务',[]));
  for(const bad of ['{}','[null]','bad', JSON.stringify([...one,...one]),JSON.stringify([{id:'a',name:'b',refs:['bad']}])]) {
    assert.throws(()=>checkedTasks(bad));
  }
});
