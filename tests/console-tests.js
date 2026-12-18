/* Tests for the operating console (index.html). Run: node tests/console-tests.js
   Pure helpers are checked directly; the UI is driven in jsdom with a mocked Supabase. */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let passed = 0, failed = 0;
function assert(c, name){ if(c){ passed++; console.log('  PASS ' + name); } else { failed++; console.log('  FAIL ' + name); } }
const tick = () => new Promise(r => setTimeout(r, 0));
async function settle(){ for(let i=0;i<8;i++) await tick(); }

const ME = { id: 'me1', email: 'rodney@example.com' };
function makeDb(){
  return {
    op_areas: [], op_captures: [], op_items: [], op_threads: [],
    transactions: [
      { id:'t1', ledger_owner_id:'me1', person_id:'br1', type:'float', amount:'100', currency:'USD', description:'Float', created_at:'2026-12-01T10:00:00Z', person:{display_name:'Brandon'} },
      { id:'t2', ledger_owner_id:'me1', person_id:'br1', type:'spend', amount:'30.50', currency:'USD', description:'Fuel <b>x</b>', created_at:'2026-12-02T10:00:00Z', person:{display_name:'Brandon'} }
    ],
    calls: []
  };
}
function mockFetch(db){
  let n = 0;
  return async (url, opts) => {
    opts = opts || {};
    const method = (opts.method || 'GET').toUpperCase();
    const u = new URL(url);
    const table = u.pathname.replace('/rest/v1/', '');
    const body = opts.body ? JSON.parse(opts.body) : null;
    db.calls.push({ method, table, search: u.search, body, prefer: opts.headers && opts.headers.Prefer });
    const ok = (d) => ({ ok: true, status: 200, text: async () => d === null ? '' : JSON.stringify(d), json: async () => d });
    if(method === 'GET') return ok(db[table] || []);
    if(method === 'POST'){
      const rows = (Array.isArray(body) ? body : [body]).map(r => Object.assign({ id: table + '_' + (++n), created_at: new Date().toISOString(), status: table === 'op_captures' ? 'inbox' : (table === 'op_items' || table === 'op_threads' ? 'open' : r.status) }, r));
      if(db[table]) db[table].push(...rows);
      return ok(opts.headers.Prefer === 'return=minimal' ? null : rows);
    }
    if(method === 'PATCH'){
      const id = (u.searchParams.get('id') || '').replace('eq.', '');
      (db[table] || []).forEach(r => { if(r.id === id) Object.assign(r, body); });
      return ok(null);
    }
    return ok(null);
  };
}
function boot(db, signedIn){
  const dom = new JSDOM(html.replace('if(!window.__TEST__) boot();', 'window.__boot=boot;'), {
    runScripts: 'dangerously', url: 'https://gtd.forgiatus.com/',
    beforeParse(w){
      w.__TEST__ = true;
      w.fetch = mockFetch(db);
      w.prompt = () => 'Go with option B';
      if(signedIn) w.localStorage.setItem('gtdcc-cloud', JSON.stringify({ access_token:'a', refresh_token:'r', user: ME }));
    }
  });
  return dom;
}

(async () => {
  // ---------- Pure helpers ----------
  console.log('Helpers');
  const dom0 = boot(makeDb(), false); const w0 = dom0.window;
  const areas = [{id:'lh',name:'Langham Hall'},{id:'mw',name:'Mullway'},{id:'jt',name:'JumbiTech'},{id:'trj',name:'TRJ Farms'},{id:'sr',name:'Supply Relay'},{id:'old',name:'Old',archived:true}];
  assert(w0.suggestArea('Need to chase Ekco about the Azure invoice', areas) === 'lh', 'Ekco and Azure suggest Langham Hall');
  assert(w0.suggestArea('Ivy has two more Kenya candidates for the placement', areas) === 'jt', 'Ivy and Kenya suggest JumbiTech');
  assert(w0.suggestArea('check the cattle weights at Mvuma', areas) === 'trj', 'cattle and Mvuma suggest TRJ Farms');
  assert(w0.suggestArea('Update the fractional CISO pitch for Mullway', areas) === 'mw', 'Mullway pitch suggests Mullway');
  assert(w0.suggestArea('buy milk', areas) === null, 'no match gives no suggestion');
  assert(w0.suggestArea('trjx planning', areas) === null, 'keywords match whole words only');
  assert(w0.titleFrom('First sentence here. Second one follows.') === 'First sentence here.', 'title is the first sentence');
  assert(w0.titleFrom('x'.repeat(200)).length === 110, 'long titles are trimmed');
  assert(w0.esc('<img src=x onerror=1>') === '&lt;img src=x onerror=1&gt;', 'esc neutralises markup');
  const b = w0.balances(makeDb().transactions);
  assert(b.length === 1 && b[0].balance === 69.5 && b[0].floats === 100 && b[0].spends === 30.5, 'balance is floats minus spends');

  // ---------- Signed out ----------
  console.log('Signed out');
  w0.__boot(); await settle();
  assert(!!w0.document.getElementById('liGo'), 'sign in form shown when signed out');
  assert(w0.document.body.innerHTML.includes('legacy.html'), 'link to the old console offered');

  // ---------- Signed in ----------
  console.log('Signed in');
  const db = makeDb(); const dom = boot(db, true); const w = dom.window; const d = w.document;
  w.__boot(); await settle();
  assert(db.op_areas.length === 5, 'five starting areas created on first sign in');
  assert(db.calls.some(c => c.method === 'POST' && c.table === 'op_areas' && Array.isArray(c.body) && c.body.every(a => a.owner_id === 'me1')), 'areas owned by the signed in user');
  // Mock returns areas in insertion order which matches sort order
  const cards = [...d.querySelectorAll('.grid .card h3')].map(h => h.textContent);
  assert(cards[0] === 'Langham Hall', 'Langham Hall is first on the home page');
  assert(d.querySelector('.grid .card.top') && d.querySelector('.grid .card.top').textContent.includes('Top priority'), 'Langham Hall marked top priority');
  assert(d.body.textContent.includes('$69.50'), 'home shows Brandon balance');
  const ledgerGet = db.calls.find(c => c.table === 'transactions' && c.method === 'GET');
  assert(ledgerGet && ledgerGet.search.includes('ledger_owner_id=eq.me1'), 'ledger read is scoped to Rodney as ledger owner');

  // Inbox capture and one click filing
  w.location.hash = '#inbox'; await settle();
  d.getElementById('cap').value = 'Chase Ekco about the Azure costs before Friday.';
  d.getElementById('capSave').click(); await settle();
  const cap = db.op_captures[0];
  const lh = db.op_areas.find(a => a.name === 'Langham Hall');
  assert(cap && cap.raw_text.startsWith('Chase Ekco') && cap.suggested_area_id === lh.id, 'capture saved raw with Langham Hall suggested');
  assert(d.body.textContent.includes('Suggested: Langham Hall'), 'suggested tag shown in inbox');
  const fileBtn = d.querySelector(`[data-file="${cap.id}"]`);
  assert(fileBtn && fileBtn.textContent === 'File to Langham Hall', 'one click file button offered');
  fileBtn.click(); await settle();
  assert(db.op_items.length === 1 && db.op_items[0].area_id === lh.id && db.op_items[0].kind === 'action' && db.op_items[0].capture_id === cap.id, 'filing creates an action in Langham Hall linked to the capture');
  assert(cap.status === 'filed' && cap.area_id === lh.id && cap.filed_at, 'capture marked filed');
  assert(d.body.textContent.includes('Inbox is clear'), 'inbox clears after filing');

  // Capture with no suggestion, filed elsewhere as a decision
  d.getElementById('cap').value = 'Agreed the new rota';
  d.getElementById('capSave').click(); await settle();
  const cap2 = db.op_captures[1];
  assert(cap2.suggested_area_id === null && d.body.textContent.includes('No suggestion'), 'unmatched capture shows no suggestion');
  const mw = db.op_areas.find(a => a.name === 'Mullway');
  d.querySelector(`[data-kind="${cap2.id}"]`).value = 'decision';
  const pick = d.querySelector(`[data-area-pick="${cap2.id}"]`); pick.value = mw.id; pick.dispatchEvent(new w.Event('change', { bubbles: true })); await settle();
  assert(db.op_items.some(i => i.area_id === mw.id && i.kind === 'decision'), 'other area picker files as the chosen kind');

  // XSS: capture with markup is escaped
  d.getElementById('cap').value = '<img src=x onerror="window.__pwned=1">';
  d.getElementById('capSave').click(); await settle();
  assert(!d.querySelector('#app img') && !w.__pwned, 'capture markup is shown as text');

  // Area page
  w.location.hash = '#area/' + lh.id; await settle();
  assert(d.querySelector('h2').textContent === 'Langham Hall' && d.body.textContent.includes('Chase Ekco'), 'area page lists its items');
  d.querySelector('[data-done]').click(); await settle();
  assert(db.op_items[0].status === 'done', 'ticking an action marks it done');

  // Threads
  w.location.hash = '#threads'; await settle();
  d.getElementById('thTitle').value = 'Rebuild personal app';
  d.getElementById('thUrl').value = 'javascript:alert(1)';
  d.getElementById('thAdd').click(); await settle();
  assert(db.op_threads.length === 1 && db.op_threads[0].title === 'Rebuild personal app', 'thread added');
  assert(!d.querySelector('#app a[href^="javascript"]'), 'non https thread links are not clickable');
  d.querySelector('[data-thdecision]').click(); await settle();
  assert(db.op_threads[0].decision === 'Go with option B' && db.op_threads[0].status === 'decided', 'recording a decision marks the thread decided');

  // Money: float body matches the ledger rules Brandon's app relies on
  w.location.hash = '#money'; await settle();
  assert(d.body.textContent.includes('Fuel <b>x</b>') && !d.querySelector('#app b'), 'ledger descriptions escaped');
  d.getElementById('flAmount').value = '50'; d.getElementById('flAdd').click(); await settle();
  const fl = db.calls.find(c => c.method === 'POST' && c.table === 'transactions');
  assert(fl && fl.body.type === 'float' && fl.body.ledger_owner_id === 'me1' && fl.body.created_by === 'me1' && fl.body.person_id === 'br1' && fl.body.amount === 50, 'float written with the fields the ledger policy requires');
  assert(!db.calls.some(c => c.table === 'transactions' && (c.method === 'PATCH' || c.method === 'DELETE')), 'ledger is never edited or deleted');
  assert(!db.calls.some(c => c.table === 'cloud_tasks' && c.method !== 'GET'), 'Brandon task records untouched');

  // ---------- Brandon's app and old console preserved ----------
  console.log('Preserved');
  let tasksChanged = '';
  try { tasksChanged = execSync('git diff --name-only HEAD -- tasks/', { cwd: ROOT }).toString().trim(); } catch(e) { tasksChanged = 'error'; }
  assert(tasksChanged === '', "Brandon's tasks app is unchanged");
  assert(fs.existsSync(path.join(ROOT, 'legacy.html')), 'old console kept as legacy.html');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const build = (html.match(/APP_BUILD = "op-(\d+)"/) || [])[1];
  assert(build && sw.includes(`'gtdcc-op${build}'`), 'service worker cache matches APP_BUILD');

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
