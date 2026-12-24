const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const mongoose = require('mongoose');

// Always launch our own server on an ephemeral loopback port. No external URI is accepted.
test('blog database integration', { timeout: 50000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'blog-mongo-'));
  const child = spawn(process.env.MONGOD_BIN || 'mongod', [
    '--dbpath', dir, '--bind_ip', '127.0.0.1', '--port', '0',
    '--nounixsocket', '--wiredTigerCacheSizeGB', '0.25', '--setParameter', 'diagnosticDataCollectionEnabled=false'
  ], { stdio: ['ignore','pipe','inherit'] });
  const stopped = new Promise(resolve => child.once('close', resolve));
  let server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    if (child.exitCode == null) child.kill('SIGTERM');
    await stopped;
    await rm(dir, {recursive:true,force:true});
  });
  const port = await new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(Error('Timed out starting temporary mongod')), 18000);
    child.once('error', reject);
    child.once('close', code => {clearTimeout(timer); reject(Error('Temporary mongod stopped: '+code));});
    let buffer = '';
    child.stdout.on('data', chunk => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('{')) continue;
        const entry = JSON.parse(line);
        if (entry.msg === 'Waiting for connections') {
          clearTimeout(timer);
          resolve(entry.attr.port);
        }
        if (entry.s === 'F' || entry.s === 'E') console.error(entry.msg, entry.attr?.error);
      }
    });
  });
  assert.ok(Number.isInteger(port) && port > 0);
  const config = require.resolve('../app.config.js');
  require.cache[config] = {loaded:true,exports:{MONGODB:{uri:'mongodb://127.0.0.1:'+port+'/blog_test'}}};
  const app = require('../app');
  await mongoose.connection.asPromise();
  assert.equal(mongoose.connection.port,port);
  assert.equal(mongoose.connection.name,'blog_test');
  const Tag = require('../models/tag');
  const Article = require('../models/article');
  const counters = mongoose.connection.collection('identitycounters');
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  let cookie;
  async function api(route, data) {
    const resp = await fetch('http://127.0.0.1:'+server.address().port+'/'+route, {
      ...(data && {method:'POST',body:JSON.stringify(data),headers:{'content-type':'application/json', ...(cookie && {cookie})}}),
      redirect:'error',signal:AbortSignal.timeout(4000)
    });
    assert.equal(resp.status,200,route);
    if (resp.headers.has('set-cookie')) cookie = resp.headers.get('set-cookie').split(';')[0];
    const body = await resp.json();
    assert.equal(body.code,0,route);
    return body.data;
  }
  await t.test('legacy counter, concurrent inserts, explicit ID and stable saves',async()=>{
    await counters.insertOne({model:'Tag',field:'id',count:40});
    const docs = await Promise.all(Array.from({length:8},(_,i)=>Tag.create({name:'tag'+i})));
    assert.deepEqual(docs.map(d=>d.id).sort((a,b)=>a-b),[41,42,43,44,45,46,47,48]);
    const prev=docs[0].id;
    docs[0].desc='edited';
    await docs[0].save();
    assert.equal(docs[0].id,prev);
    await Tag.create({name:'explicit',id:60});
    assert.equal((await Tag.create({name:'next'})).id,61);
    assert.equal(await counters.countDocuments({model:'Tag'}),1);
  });
  await t.test('list and pagination handlers',async()=>{
    for (const path of ['Tag','Article','ArticleListAdmin','Category','Link','Comment','TimeAxis','Project','Message','User']) {
      const list = await api('get'+path+(path.endsWith('Admin')?'':'List')+'?pageSize=2');
      assert.ok(Array.isArray(list.list) && list.list.length<=2,path);
    }
  });
  await t.test('HTTP CRUD, ObjectId, populate, view counter and deletion results',async()=>{
    const tag=await api('addTag',{name:'demo'});
    assert.equal(tag.id,62);
    const fields={title:'First',author:'Demo',content:'Sample',tags:tag._id,type:1};
    const post=await api('addArticle',fields);
    assert.equal(post.id,1);
    assert.ok(mongoose.isObjectIdOrHexString(post._id));
    const id=post._id;
    await api('updateArticle',{...fields,id,title:'Edited'});
    const detail=await api('getArticleDetail',{id});
    assert.equal(detail.title,'Edited');
    assert.equal(detail.tags[0].name,'demo');
    assert.equal((await Article.findById(id)).meta.views,1);
    await api('delArticle',{id});
    assert.equal(await Article.findById(id),null);
    await api('delTag',{id:tag._id});
    assert.equal(await Tag.findById(tag._id),null);
  });
  await t.test('links, local account, comments and replies',async()=>{
    const link = await api('addLink',{name:'sample',url:'https://example.invalid/'});
    await api('updateLink',{id:link._id,state:0});
    assert.equal((await mongoose.model('Link').findById(link._id)).state,0);
    await api('delLink',{id:link._id});
    const user={name:'Local',email:'test@example.invalid',password:require('node:crypto').randomUUID()};
    await api('register',user);
    const account=await api('login',user);
    const user_id=account._id;
    const post=await api('addArticle',{title:'Test',author:'Local',content:'example'});
    const comment=await api('addComment',{article_id:post._id,user_id,content:'Comment'});
    const detail=await api('getArticleDetail',{id:post._id,filter:2});
    assert.equal(detail.comments[0]._id,comment._id);
    assert.equal(detail.meta.comments,1);
    const message=await api('addMessage',{user_id,content:'Message'});
    await api('addReplyMessage',{id:message._id,state:1,content:'Reply'});
    const saved=await mongoose.model('Message').findById(message._id);
    assert.equal(saved.reply_list[0].content,'Reply');
    assert.equal(saved.state,1);
    await api('delMessage',{id:message._id});
    await api('delUser',{id:user_id});
  });
});
