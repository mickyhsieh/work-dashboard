/* ============================================================
   工作儀錶板 v1.8 — 程式碼工作箱模組
   整合「AI 跑流程專案工作箱」與「程式碼工作箱」兩個 VAULT FORMAT v1 工作箱：
   檔案樹／編輯器／貼上新增／修改區／新舊比對／架構流程／打包 HTML。
   資料存於 state.vaults（localStorage wd-v1-state + Supabase 同步），
   透過 window.WDVaultBridge 與 app.js 溝通；零依賴、無 build。
   ============================================================ */
(function(){
'use strict';

/* ================= 小工具 ================= */
var root = null, S = null;
function bridge(){ return window.WDVaultBridge || {}; }
function $(s){ return root ? root.querySelector(s) : null; }
function $$(s){ return root ? Array.prototype.slice.call(root.querySelectorAll(s)) : []; }
function $d(s){ return document.querySelector(s); }
function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
function uid(){ return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }
function nowIso(){ return new Date().toISOString(); }
function pad2(n){ return (n < 10 ? '0' : '') + n; }
function fmtShort(iso){ return String(iso || '').replace('T', ' ').slice(0, 16); }
function toast(msg){ if(bridge().toast) bridge().toast(msg); }
function copyText(text, msg){
  if(bridge().copyText){ bridge().copyText(text, msg || '已複製'); return; }
  try{ navigator.clipboard.writeText(text).then(function(){ toast(msg || '已複製'); }); }
  catch(e){ toast('複製失敗，請手動選取'); }
}
function openModal(html){ if(bridge().openModal) bridge().openModal(html); }
function closeModal(){ if(bridge().closeModal) bridge().closeModal(); }
function confirmBox(msg, cb){
  if(bridge().confirmBox){ bridge().confirmBox(msg, cb); return; }
  if(window.confirm(msg)) cb();
}
function saveState(){ if(bridge().save) bridge().save(); }
function clone(o){ return JSON.parse(JSON.stringify(o)); }

/* ================= 語言 ================= */
var LANGS = {
  lotusscript:{label:'LotusScript',ext:'lss',ic:'LS'}, java:{label:'Java',ext:'java',ic:'JV'}, javascript:{label:'JavaScript',ext:'js',ic:'JS'},
  python:{label:'Python',ext:'py',ic:'PY'}, bash:{label:'Shell',ext:'sh',ic:'SH'}, powershell:{label:'PowerShell',ext:'ps1',ic:'PS'},
  html:{label:'HTML',ext:'html',ic:'HT'}, css:{label:'CSS',ext:'css',ic:'CS'}, json:{label:'JSON',ext:'json',ic:'{}'}, sql:{label:'SQL',ext:'sql',ic:'SQ'},
  xml:{label:'XML',ext:'xml',ic:'XM'}, ini:{label:'設定檔 (ini/properties)',ext:'properties',ic:'IN'}, yaml:{label:'YAML',ext:'yml',ic:'YM'},
  markdown:{label:'Markdown',ext:'md',ic:'MD'}, text:{label:'純文字',ext:'txt',ic:'TX'}
};
var HINT = {
  vb:'lotusscript', vbs:'lotusscript', vbscript:'lotusscript', lss:'lotusscript', lotusscript:'lotusscript', basic:'lotusscript',
  java:'java', js:'javascript', javascript:'javascript', node:'javascript', ts:'javascript', py:'python', python:'python',
  sh:'bash', bash:'bash', shell:'bash', zsh:'bash', console:'bash', ps1:'powershell', powershell:'powershell', pwsh:'powershell',
  html:'html', htm:'html', css:'css', json:'json', sql:'sql', xml:'xml', ini:'ini', properties:'ini', conf:'ini',
  yaml:'yaml', yml:'yaml', md:'markdown', markdown:'markdown', text:'text', txt:'text', plaintext:'text'
};

/* ================= 模組 UI 狀態（不寫進 state） ================= */
var VKEY = 'wd-vault-id';
var V = {
  vaultId: '',
  view: 'file',
  sel: {},              // vaultId -> fileId
  open: {},             // "vaultId|folderPath" -> false 表示收起
  q: {},                // vaultId -> 搜尋字串
  pfilter: 'pending',
  pform: false,
  paste: {},            // vaultId -> { text, folder, split, items }
  cmp: { a:'', b:'', only:true, blank:true, paste:'', at:-1 },
  arch: 'arch'
};
try{ V.vaultId = localStorage.getItem(VKEY) || ''; }catch(e){}
var saveT = null;

/* ================= 狀態存取 ================= */
function fixVault(v){
  if(!v || typeof v !== 'object') return v;
  if(!v.meta || typeof v.meta !== 'object') v.meta = {};
  if(!v.id) v.id = v.meta.uid || uid();
  if(v.meta.uid == null || v.meta.uid === '') v.meta.uid = v.id;
  if(v.meta.title == null) v.meta.title = '未命名工作箱';
  if(v.meta.exportedAt == null) v.meta.exportedAt = '';
  v.meta.rev = parseInt(v.meta.rev, 10) || 1;
  if(!Array.isArray(v.files)) v.files = [];
  if(!Array.isArray(v.patches)) v.patches = [];
  if(!Array.isArray(v.history)) v.history = [];
  if(typeof v.dirty !== 'boolean') v.dirty = !!v.dirty;
  return v;
}
function seedClone(){
  var seed = (window.WDVaultSeed && Array.isArray(window.WDVaultSeed)) ? window.WDVaultSeed : [];
  return clone(seed).map(fixVault);
}
function getVaults(){
  var vs = bridge().getVaults ? bridge().getVaults() : null;
  if(vs === undefined || vs === null || !Array.isArray(vs)){
    vs = seedClone();
    if(bridge().seedVaults) bridge().seedVaults(vs);
    else if(bridge().setVaults) bridge().setVaults(vs);
  }
  vs.forEach(fixVault);
  return vs;
}
function saveNow(){
  if(saveT){ clearTimeout(saveT); saveT = null; }
  saveState();
}
function touch(now){
  if(!S) return;
  S.dirty = true;
  paintDirty();
  if(now){ saveNow(); return; }
  if(saveT) clearTimeout(saveT);
  saveT = setTimeout(function(){ saveT = null; saveState(); }, 450);
}
function flush(){ if(saveT) saveNow(); }
window.addEventListener('beforeunload', flush);
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', function(){ if(document.visibilityState === 'hidden') flush(); });

function getDocs(v){
  v = v || S;
  if(!v) return [];
  var uid2 = (v.meta && v.meta.uid) || v.id;
  var d = window.WDVaultDocs && window.WDVaultDocs[uid2];
  return Array.isArray(d) ? d : [];
}
function hasDocs(){ return getDocs().length > 0; }
function vaultById(id){
  var vs = getVaults();
  for(var i = 0; i < vs.length; i++) if(vs[i].id === id) return vs[i];
  return null;
}
function curSel(){
  if(!S) return null;
  var id = V.sel[S.id];
  if(id && fileById(id)) return id;
  return S.files.length ? S.files[0].id : null;
}
function fileById(id){ if(!S) return null; for(var i = 0; i < S.files.length; i++) if(S.files[i].id === id) return S.files[i]; return null; }
function fileByPath(p){ if(!S) return null; for(var i = 0; i < S.files.length; i++) if(S.files[i].path === p) return S.files[i]; return null; }
function uniquePath(p){
  var base = p, n = 2, ext = '', m = p.match(/^(.*)(\.[^./]+)$/);
  if(m){ base = m[1]; ext = m[2]; }
  while(fileByPath(p)){ p = base + '-' + n + ext; n++; }
  return p;
}
function normPath(p){ return String(p || '').replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '').trim(); }
function slug(t){ return String(t || '').replace(/[\\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || '未命名'; }
function langOf(f){ return LANGS[f.lang] || LANGS.text; }

/* ================= 自動分析：語言、標題 ================= */
function detectLang(code, hint){
  var h = HINT[String(hint || '').toLowerCase()];
  if(h) return h;
  var t = String(code || '').trim();
  if(!t) return 'text';
  if(/^[\[{]/.test(t)){ try{ JSON.parse(t); return 'json'; }catch(x){} }
  if(/^\s*<!doctype html|^\s*<html[\s>]/i.test(t)) return 'html';
  if(/^\s*<\?xml/i.test(t)) return 'xml';
  var sc = { lotusscript:0, java:0, javascript:0, python:0, bash:0, powershell:0, css:0, sql:0, ini:0, yaml:0, markdown:0, html:0 };
  if(/^\s*Option\s+(Public|Declare)/mi.test(t)) sc.lotusscript += 4;
  if(/^\s*End\s+(Sub|Function|If|Class|Select)\b/mi.test(t)) sc.lotusscript += 3;
  if(/\bDim\s+\w+\s+As\s+(New\s+)?\w+/i.test(t)) sc.lotusscript += 2;
  if(/\bNotes(Session|Database|Document|View)\b/.test(t)) sc.lotusscript += 3;
  if(/^\s*Use\s+"/m.test(t)) sc.lotusscript += 2;
  if(/^\s*Sub\s+\w+/mi.test(t) || /^\s*(Public\s+|Private\s+)?Function\s+\w+.*\bAs\b/mi.test(t)) sc.lotusscript += 2;
  if(/\b(public|private|protected)\s+(static\s+)?(final\s+)?(class|interface|void|int|String)\b/.test(t)) sc.java += 3;
  if(/^\s*import\s+(java|javax|lotus)\./m.test(t)) sc.java += 4;
  if(/System\.out\.print/.test(t)) sc.java += 2;
  if(/\b(const|let|var)\s+\w+\s*=|=>|\bfunction\s*\w*\s*\(|document\.|console\.log/.test(t)) sc.javascript += 3;
  if(/^\s*(def\s+\w+\(|import\s+\w+|from\s+\w+\s+import|class\s+\w+(\(.*\))?:)/m.test(t)) sc.python += 4;
  if(/^\s*if\s+__name__\s*==/m.test(t)) sc.python += 3;
  if(/^#!\/(usr\/)?bin\/(env\s+)?(ba|z)?sh/.test(t)) sc.bash += 6;
  if(/^\s*(\$\s+)?(sudo|apt(-get)?|systemctl|journalctl|cd|ls|cat|chmod|chown|grep|curl|wget|pct|cp|mv|mkdir|runuser|export|ps|ss|echo|install|tail|head|sed|awk)\s/m.test(t)) sc.bash += 3;
  if(/\bfi\b|\bdone\b|\besac\b|\$\{?\w+\}?/.test(t) && sc.bash) sc.bash += 1;
  if(/^\s*\$\w+\s*=|\bGet-\w+|\bNew-Object\b|\[IO\.File\]|\bSet-\w+|Write-Host/m.test(t)) sc.powershell += 4;
  if(/^[.#]?[\w-]+(\s*[>,:]\s*[\w.#-]+)*\s*\{[^}]*:[^}]*\}/m.test(t) || /^\s*@media\b/m.test(t)) sc.css += 3;
  if(/^\s*(select\b.+\bfrom|insert\s+into|update\s+\w+\s+set|delete\s+from|create\s+table|alter\s+table)/im.test(t)) sc.sql += 5;
  var lines = t.split('\n').filter(function(l){ return l.trim(); });
  var kv = lines.filter(function(l){ return /^\s*[\w.\-\[\]]+\s*=\s*.*$/.test(l) || /^\s*[#;]/.test(l); }).length;
  if(lines.length && kv / lines.length > 0.75 && lines.length > 1) sc.ini += 4;
  var ym = lines.filter(function(l){ return /^\s*[\w.-]+:(\s|$)/.test(l) || /^\s*-\s/.test(l); }).length;
  if(lines.length > 2 && ym / lines.length > 0.8) sc.yaml += 3;
  if(/^#{1,6}\s+\S/m.test(t) && !/^\s*#!/.test(t) && lines.length > 2) sc.markdown += 1;
  if(/<(div|section|span|table|p|ul|body|head|script|style)[\s>]/i.test(t)) sc.html += 3;
  var best = 'text', bv = 2;
  Object.keys(sc).forEach(function(k){ if(sc[k] > bv){ bv = sc[k]; best = k; } });
  return best;
}
function stripCmt(l){ return l.replace(/^\s*(\/\/+|\/\*+|\*+|#+|'+|--+|;+|REM\s|\x3c!--)\s*/i, '').replace(/(\*\/|-->)\s*$/, '').trim(); }
function autoTitle(code, lang){
  var lines = code.split('\n'), i, m;
  for(i = 0; i < Math.min(lines.length, 15); i++){
    m = lines[i].match(/(?:檔名|檔案|File(?:name)?|Title|標題|Name)\s*[:：]\s*(.{2,60})$/i);
    if(m) return m[1].trim();
  }
  if(lang === 'html'){ m = code.match(/<title>([^<]{1,60})<\/title>/i); if(m) return m[1].trim(); }
  if(lang === 'java'){ m = code.match(/\b(?:class|interface)\s+(\w+)/); if(m) return m[1]; }
  if(lang === 'lotusscript'){
    m = code.match(/^\s*(?:Public\s+|Private\s+)?Class\s+(\w+)/mi); if(m) return m[1] + '（Class）';
    var fn = code.match(/^\s*(?:Public\s+|Private\s+)?(?:Function|Sub)\s+(\w+)/mi);
    if(fn && !/^initialize$/i.test(fn[1])) return fn[1];
  }
  if(lang === 'python'){ m = code.match(/^\s*(?:class|def)\s+(\w+)/m); if(m) return m[1]; }
  if(lang === 'javascript'){ m = code.match(/\bfunction\s+(\w+)/); if(m) return m[1]; }
  if(lang === 'markdown'){ m = code.match(/^#{1,6}\s+(.{2,60})$/m); if(m) return m[1].trim(); }
  var first = '';
  for(i = 0; i < lines.length; i++){
    var raw = lines[i];
    if(!raw.trim()) continue;
    if(/^\s*(\/\/|\/\*|\*|#(?!!)|'|--|;|REM\s|\x3c!--)/i.test(raw)){
      var c = stripCmt(raw);
      if(c.length >= 3 && !/^[=\-#*_~\s]+$/.test(c)) return c.length > 50 ? c.slice(0, 50) + '…' : c;
    } else { if(!first) first = raw.trim(); break; }
  }
  if(lang === 'lotusscript'){ m = code.match(/^\s*Sub\s+Initialize/mi); if(m) return 'Agent（Sub Initialize）'; }
  first = first || lines[0] || '未命名';
  return first.length > 40 ? first.slice(0, 40) + '…' : first;
}
function cleanLabel(s){
  s = String(s || '').replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').replace(/`/g, '').replace(/[:：]\s*$/, '').trim();
  if(!s || s.length > 60) return '';
  return s;
}

/* ================= 貼上分析 ================= */
function splitFences(text){
  var lines = text.replace(/\r\n?/g, '\n').split('\n'), items = [], i = 0, last = '', has = false;
  while(i < lines.length){
    var m = lines[i].match(/^\s*(`{3,}|~{3,})\s*([\w+#.\-]*)\s*$/);
    if(m){
      has = true;
      var ch = m[1].charAt(0), len = m[1].length, buf = [];
      i++;
      while(i < lines.length){
        var cl = lines[i].match(/^\s*(`{3,}|~{3,})\s*$/);
        if(cl && cl[1].charAt(0) === ch && cl[1].length >= len) break;
        buf.push(lines[i]); i++;
      }
      i++;
      items.push({ code: buf.join('\n').replace(/\s+$/, ''), hint: m[2], label: last });
      last = '';
    } else {
      var t = lines[i].trim();
      if(t) last = t;
      i++;
    }
  }
  if(has) return items.filter(function(x){ return x.code.trim(); });
  var all = text.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  return all.trim() ? [{ code: all, hint: '', label: '' }] : [];
}

/* ================= 差異比對工具 ================= */
function diffLines(a, b){
  var A = a.split('\n'), B = b.split('\n'), s = 0;
  while(s < A.length && s < B.length && A[s] === B[s]) s++;
  var ea = A.length, eb = B.length;
  while(ea > s && eb > s && A[ea - 1] === B[eb - 1]){ ea--; eb--; }
  var a2 = A.slice(s, ea), b2 = B.slice(s, eb), ops = [], i, j;
  for(i = 0; i < s; i++) ops.push([' ', A[i]]);
  var n = a2.length, m = b2.length;
  if(n * m > 3000000){
    a2.forEach(function(x){ ops.push(['-', x]); });
    b2.forEach(function(x){ ops.push(['+', x]); });
  } else {
    var dp = [];
    for(i = 0; i <= n; i++) dp.push(new Uint16Array(m + 1));
    for(i = n - 1; i >= 0; i--) for(j = m - 1; j >= 0; j--) dp[i][j] = a2[i] === b2[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    i = 0; j = 0;
    while(i < n && j < m){
      if(a2[i] === b2[j]){ ops.push([' ', a2[i]]); i++; j++; }
      else if(dp[i + 1][j] >= dp[i][j + 1]){ ops.push(['-', a2[i++]]); }
      else { ops.push(['+', b2[j++]]); }
    }
    while(i < n) ops.push(['-', a2[i++]]);
    while(j < m) ops.push(['+', b2[j++]]);
  }
  for(i = ea; i < A.length; i++) ops.push([' ', A[i]]);
  return ops;
}
function diffHtml(a, b){
  var ops = diffLines(a, b), keep = new Array(ops.length), i, k, ad = 0, de = 0;
  for(i = 0; i < ops.length; i++){
    if(ops[i][0] !== ' '){
      if(ops[i][0] === '+') ad++; else de++;
      for(k = Math.max(0, i - 3); k <= Math.min(ops.length - 1, i + 3); k++) keep[k] = 1;
    }
  }
  if(!ad && !de) return '<div class="v-hint">兩邊內容完全相同。</div>';
  var out = ['<div class="v-hint" style="margin-bottom:4px">＋' + ad + ' 行　－' + de + ' 行</div><div class="v-diff">'], skip = 0;
  for(i = 0; i < ops.length; i++){
    if(!keep[i]){ skip++; continue; }
    if(skip){ out.push('<div class="v-c">… ' + skip + ' 行相同 …</div>'); skip = 0; }
    var o = ops[i];
    out.push('<div class="' + (o[0] === '+' ? 'v-a' : o[0] === '-' ? 'v-d' : '') + '">' + esc(o[0] + ' ' + o[1]) + '</div>');
  }
  if(skip) out.push('<div class="v-c">… ' + skip + ' 行相同 …</div>');
  out.push('</div>');
  return out.join('');
}

/* ================= 外殼 ================= */
function paintDirty(){
  var d = $('#v-dirty');
  if(!d || !S) return;
  d.className = 'v-dirty' + (S.dirty ? '' : ' clean');
  d.textContent = S.dirty ? '● 有尚未打包的變更' : '已是最新打包狀態';
}
function pendingCount(){ return S ? S.patches.filter(function(p){ return p.status === 'pending'; }).length : 0; }
function renderShell(){
  var vs = getVaults();
  var tabs = vs.map(function(v){
    return '<button type="button" class="v-vtab' + (v.id === S.id ? ' on' : '') + '" data-vt="' + esc(v.id) + '" role="tab" aria-selected="' + (v.id === S.id ? 'true' : 'false') + '">' + esc(v.meta.title || '未命名工作箱') + '</button>';
  }).join('');
  var bar = '<button type="button" class="v-btn pri" data-vb="paste">＋ 貼上新增</button>' +
    '<button type="button" class="v-btn" data-vb="patches">修改區 <span class="v-pbadge" id="v-pbadge">0</span></button>' +
    '<button type="button" class="v-btn" data-vb="cmp">新舊比對</button>' +
    (hasDocs() ? '<button type="button" class="v-btn" data-vb="arch">架構流程</button>' : '') +
    '<span class="v-sp"></span>' +
    '<button type="button" class="v-btn" data-vb="list">目錄清單</button>' +
    '<button type="button" class="v-btn pri" data-vb="export">打包 HTML</button>' +
    '<button type="button" class="v-btn" data-vb="help">說明</button>';
  root.innerHTML =
    '<div class="vault">' +
      '<div class="v-head">' +
        '<div class="v-tabs" id="v-tabs" role="tablist" aria-label="選擇工作箱">' + tabs + '</div>' +
        '<div class="v-meta">' +
          '<input type="text" id="v-title" class="v-title" value="' + esc(S.meta.title) + '" placeholder="工作箱名稱" aria-label="工作箱名稱" autocomplete="off">' +
          '<span class="v-rev" id="v-rev"></span>' +
          '<span class="v-dirty" id="v-dirty"></span>' +
        '</div>' +
      '</div>' +
      '<div class="v-bar" id="v-bar">' + bar + '</div>' +
      '<div class="v-wrap">' +
        '<aside class="v-side">' +
          '<div class="v-srch"><input type="text" id="v-q" placeholder="搜尋路徑、標題、程式碼…" autocomplete="off" spellcheck="false" value="' + esc(V.q[S.id] || '') + '"></div>' +
          '<div class="v-cnt" id="v-cnt"></div>' +
          '<div id="v-tree"></div>' +
        '</aside>' +
        '<main class="v-main" id="v-main"></main>' +
      '</div>' +
    '</div>';

  $('#v-title').oninput = function(){
    S.meta.title = this.value;
    var b = $('#v-tabs [data-vt="' + cssEsc(S.id) + '"]');
    if(b) b.textContent = this.value || '未命名工作箱';
    touch();
  };
  $$('#v-tabs [data-vt]').forEach(function(b){
    b.onclick = function(){ switchVault(b.dataset.vt); };
  });
  $$('#v-bar [data-vb]').forEach(function(b){
    b.onclick = function(){ barAction(b.dataset.vb); };
  });
  $('#v-q').oninput = function(){ V.q[S.id] = this.value; paintTree(); };
  $('#v-tree').onclick = onTreeClick;
}
function cssEsc(s){ return String(s).replace(/["\\]/g, '\\$&'); }
function barAction(a){
  if(!S) return;
  if(a === 'paste'){ V.view = 'paste'; paintAll(); }
  else if(a === 'patches'){ V.view = 'patches'; paintAll(); }
  else if(a === 'cmp'){ V.view = 'cmp'; V.cmp.a = ''; V.cmp.b = ''; V.cmp.at = -1; paintAll(); }
  else if(a === 'arch'){ V.view = 'arch'; paintAll(); }
  else if(a === 'list'){ copyText(treeText(), '已複製目錄清單'); }
  else if(a === 'export'){ doExport(); }
  else if(a === 'help'){ showHelp(); }
}
function paintChrome(){
  if(!S) return;
  var vs = getVaults();
  $$('#v-tabs [data-vt]').forEach(function(b){
    var v = null;
    for(var i = 0; i < vs.length; i++) if(vs[i].id === b.dataset.vt) v = vs[i];
    if(v) b.textContent = v.meta.title || '未命名工作箱';
    var on = b.dataset.vt === S.id;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  var t = $('#v-title');
  if(t && t.value !== S.meta.title) t.value = S.meta.title;
  var rev = $('#v-rev');
  if(rev) rev.textContent = 'r' + (parseInt(S.meta.rev, 10) || 1) + (S.meta.exportedAt ? ' · 打包 ' + fmtShort(S.meta.exportedAt) : '');
  var pc = pendingCount(), pb = $('#v-pbadge');
  if(pb){ pb.textContent = pc; pb.className = 'v-pbadge' + (pc ? ' pending' : ''); }
  $$('#v-bar [data-vb]').forEach(function(b){
    var vb = b.dataset.vb;
    var on = (vb === 'paste' && V.view === 'paste') || (vb === 'patches' && V.view === 'patches') || (vb === 'cmp' && V.view === 'cmp') || (vb === 'arch' && V.view === 'arch');
    b.classList.toggle('on', on);
  });
  paintDirty();
}

/* ================= 檔案樹 ================= */
function buildTree(){
  var rt = { f:{}, files:[] }, q = (V.q[S.id] || '').trim().toLowerCase();
  S.files.forEach(function(f){
    if(q && (f.path || '').toLowerCase().indexOf(q) < 0 && (f.title || '').toLowerCase().indexOf(q) < 0 && (f.code || '').toLowerCase().indexOf(q) < 0) return;
    var parts = f.path.split('/'), node = rt;
    for(var i = 0; i < parts.length - 1; i++){
      var p = parts[i];
      if(!node.f[p]) node.f[p] = { f:{}, files:[], name:p, path:parts.slice(0, i + 1).join('/') };
      node = node.f[p];
    }
    node.files.push(f);
  });
  return rt;
}
function pendingFor(path){ return S.patches.filter(function(p){ return p.status === 'pending' && p.target === path; }).length; }
function folderKey(path){ return S.id + '|' + path; }
function treeHtml(node, depth){
  var h = '', q = (V.q[S.id] || '').trim();
  Object.keys(node.f).sort().forEach(function(k){
    var c = node.f[k], open = q ? true : (V.open[folderKey(c.path)] !== false);
    h += '<div class="v-fo" data-act="fold" data-p="' + esc(c.path) + '">' +
      '<span class="v-ar">' + (open ? '▼' : '▶') + '</span><span class="v-nm">📁 ' + esc(k) + '</span>' +
      '<span class="v-facts"><button type="button" class="v-mini" data-act="renfolder" data-p="' + esc(c.path) + '">改名</button>' +
      '<button type="button" class="v-mini dng" data-act="delfolder" data-p="' + esc(c.path) + '">刪</button></span></div>';
    if(open) h += '<div class="v-kids">' + treeHtml(c, depth + 1) + '</div>';
  });
  node.files.sort(function(a, b){ return a.path < b.path ? -1 : 1; }).forEach(function(f){
    var nm = f.path.split('/').pop(), pc = pendingFor(f.path), sel = (f.id === curSel() && V.view === 'file');
    h += '<div class="v-fi' + (sel ? ' sel' : '') + '" data-act="sel" data-id="' + esc(f.id) + '">' +
      '<span class="v-ic">' + esc(langOf(f).ic) + '</span>' +
      '<span class="v-tx"><span class="v-fnm">' + esc(nm) + '</span>' + (f.title ? '<span class="v-sub">' + esc(f.title) + '</span>' : '') + '</span>' +
      (pc ? '<span class="v-pb">修改 ' + pc + '</span>' : '') + '</div>';
  });
  return h;
}
function paintTree(){
  if(!S) return;
  var t = $('#v-tree');
  if(!t) return;
  t.innerHTML = treeHtml(buildTree(), 0) || '<div class="v-hint" style="padding:12px">' + (V.q[S.id] ? '沒有符合的檔案' : '還沒有檔案。按上方「＋ 貼上新增」開始。') + '</div>';
  var cnt = $('#v-cnt');
  if(cnt) cnt.textContent = S.files.length + ' 個檔案　' + pendingCount() + ' 個待套用修改';
  var pc = pendingCount(), b = $('#v-pbadge');
  if(b){ b.textContent = pc; b.className = 'v-pbadge' + (pc ? ' pending' : ''); }
}
function onTreeClick(e){
  var b = e.target.closest('[data-act]');
  if(!b) return;
  var a = b.dataset.act;
  if(a === 'sel'){ V.sel[S.id] = b.dataset.id; V.view = 'file'; paintAll(); }
  else if(a === 'fold'){
    var p = b.dataset.p;
    V.open[folderKey(p)] = (V.open[folderKey(p)] === false);
    paintTree();
  }
  else if(a === 'renfolder'){
    e.stopPropagation();
    var o = b.dataset.p;
    promptModal('重新命名資料夾', '資料夾新名稱（可含 / 移到別層）', o, function(val){
      var n = normPath(val);
      if(!n || n === o) return;
      S.files.forEach(function(f){ if(f.path.indexOf(o + '/') === 0) f.path = n + f.path.slice(o.length); });
      S.patches.forEach(function(p2){ if((p2.target || '').indexOf(o + '/') === 0) p2.target = n + p2.target.slice(o.length); });
      touch(true);
      V.sel[S.id] = curSel();
      paintAll();
    });
  }
  else if(a === 'delfolder'){
    e.stopPropagation();
    var d = b.dataset.p, ids = S.files.filter(function(f){ return f.path.indexOf(d + '/') === 0; });
    confirmBox('刪除資料夾「' + d + '」和裡面 ' + ids.length + ' 個檔案？', function(){
      var idSet = {};
      ids.forEach(function(f){ idSet[f.id] = 1; });
      S.files = S.files.filter(function(f){ return !idSet[f.id]; });
      S.history = S.history.filter(function(h){ return !idSet[h.of]; });
      if(!fileById(V.sel[S.id])) V.sel[S.id] = S.files.length ? S.files[0].id : null;
      touch(true);
      V.view = 'file';
      paintAll();
      toast('已刪除資料夾');
    });
  }
}

/* ================= 檔案檢視 ================= */
function paintFile(){
  var f = fileById(curSel()), m = $('#v-main');
  if(!m) return;
  if(!f){
    m.innerHTML = '<div class="v-empty"><h2>' + esc(S.meta.title || '程式碼工作箱') + '</h2>' +
      '<ol><li>按「＋ 貼上新增」，把程式碼貼進去（可以一次貼好幾段，用三個反引號分隔會自動拆開）</li>' +
      '<li>自動分析語言、標題、檔名，確認後加入左邊的資料夾</li>' +
      '<li>直接點左邊的檔案修改內容；修改區可接收 Claude 給的新程式碼並套用</li>' +
      '<li>按「打包 HTML」下載可獨立開啟的 VAULT FORMAT v1 檔案，傳給 Claude 或留存備份</li></ol>' +
      '<p class="v-hint">工作箱資料會自動存在儀錶板資料中，並隨雲端同步。</p></div>';
    return;
  }
  var langOpts = Object.keys(LANGS).map(function(k){ return '<option value="' + k + '"' + (k === f.lang ? ' selected' : '') + '>' + esc(LANGS[k].label) + '</option>'; }).join('');
  var pc = S.patches.filter(function(p){ return p.status === 'pending' && p.target === f.path; }).length;
  var hc = S.history.filter(function(h){ return h.of === f.id; }).length;
  m.innerHTML =
    '<div class="v-card">' +
      '<div class="v-frow">' +
        '<div class="v-g v-grow"><label class="v-l" for="v-fpath">路徑（用 / 分資料夾）</label><input type="text" id="v-fpath" autocomplete="off" spellcheck="false"></div>' +
        '<div class="v-g v-grow"><label class="v-l" for="v-ftitle">標題</label><input type="text" id="v-ftitle" autocomplete="off"></div>' +
        '<div class="v-g v-glang"><label class="v-l" for="v-flang">語言</label><select id="v-flang">' + langOpts + '</select></div>' +
      '</div>' +
      '<label class="v-l" for="v-fnote">備註</label><input type="text" id="v-fnote" placeholder="這段程式的用途、注意事項…" autocomplete="off">' +
      '<div class="v-row v-facts-row">' +
        '<button type="button" class="v-btn pri" id="v-fcopy">複製程式碼</button>' +
        '<button type="button" class="v-btn" id="v-fhist">歷史版本' + (hc ? '（' + hc + '）' : '') + '</button>' +
        (pc ? '<button type="button" class="v-btn warn" id="v-fpatch">有 ' + pc + ' 個待套用修改 →</button>' : '') +
        '<span class="v-sp"></span>' +
        '<button type="button" class="v-btn dng" id="v-fdel">刪除這個檔案</button>' +
      '</div>' +
    '</div>' +
    '<div class="v-edwrap"><div class="v-gut" id="v-gut" aria-hidden="true"></div><textarea class="v-code" id="v-fcode" spellcheck="false" wrap="off" aria-label="程式碼"></textarea></div>' +
    '<div class="v-stat" id="v-fstat"></div>';

  $('#v-fpath').value = f.path;
  $('#v-ftitle').value = f.title;
  $('#v-fnote').value = f.note;
  $('#v-fcode').value = f.code;
  gut();
  stat(f);

  $('#v-fpath').onchange = function(){
    var p = normPath(this.value);
    if(!p){ this.value = f.path; return; }
    var o = fileByPath(p);
    if(o && o !== f){ toast('已經有同名路徑，請換一個'); this.value = f.path; return; }
    S.patches.forEach(function(x){ if(x.target === f.path) x.target = p; });
    f.path = p; this.value = p; f.updated = nowIso();
    touch(true); paintTree(); paintFile();
  };
  $('#v-ftitle').oninput = function(){ f.title = this.value; touch(); paintTree(); };
  $('#v-fnote').oninput = function(){ f.note = this.value; touch(); };
  $('#v-flang').onchange = function(){ f.lang = this.value; touch(); paintTree(); };
  var ta = $('#v-fcode');
  ta.oninput = function(){ f.code = ta.value; f.updated = nowIso(); gut(); stat(f); touch(); };
  ta.onscroll = function(){ var g = $('#v-gut'); if(g) g.scrollTop = ta.scrollTop; };
  ta.onkeydown = function(e){
    if(e.key === 'Tab'){
      e.preventDefault();
      var s = ta.selectionStart, en = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + '\t' + ta.value.slice(en);
      ta.selectionStart = ta.selectionEnd = s + 1;
      ta.oninput();
    }
  };
  $('#v-fcopy').onclick = function(){ copyText(f.code, '已複製程式碼'); };
  $('#v-fhist').onclick = function(){ showHistory(f); };
  var fp = $('#v-fpatch');
  if(fp) fp.onclick = function(){ V.pfilter = 'pending'; V.view = 'patches'; paintAll(); };
  $('#v-fdel').onclick = function(){
    confirmBox('確定刪除「' + f.path + '」？此動作無法復原，建議先按「打包 HTML」或匯出 JSON 備份。', function(){
      S.files = S.files.filter(function(x){ return x !== f; });
      S.history = S.history.filter(function(h){ return h.of !== f.id; });
      if(V.sel[S.id] === f.id) V.sel[S.id] = S.files.length ? S.files[0].id : null;
      touch(true);
      V.view = 'file';
      paintAll();
      toast('已刪除檔案');
    });
  };
}
function gut(){
  var f = fileById(curSel());
  if(!f) return;
  var n = f.code.split('\n').length, a = [];
  for(var i = 1; i <= n; i++) a.push(i);
  var g = $('#v-gut');
  if(g){
    g.textContent = a.join('\n');
    g.style.minWidth = (String(n).length * 9 + 22) + 'px';
    g.scrollTop = 0;
  }
}
function stat(f){
  var e = $('#v-fstat');
  if(e) e.textContent = f.code.split('\n').length + ' 行　' + f.code.length + ' 字元　' + (f.updated ? '最後更新 ' + fmtShort(f.updated) : '');
}
function pushHist(f, label){
  S.history.push({ of:f.id, time:nowIso(), label:label, code:f.code });
}

/* ================= 歷史版本彈窗 ================= */
function showHistory(f){
  var hs = S.history.filter(function(h){ return h.of === f.id; }).reverse();
  var h = '<div class="modal v-modal" style="max-width:760px">' +
    '<div class="modal-h"><span>歷史版本：' + esc(f.path) + '</span><button type="button" class="ibtn" data-action="close-modal" aria-label="關閉">✕</button></div>' +
    '<div class="modal-b">';
  if(!hs.length) h += '<div class="v-hint">還沒有歷史版本。套用修改或還原時，舊版本會自動存在這裡。</div>';
  hs.forEach(function(x, i){
    h += '<div class="v-hcard">' +
      '<div class="v-row"><b>' + esc(x.label || '舊版本') + '</b><span class="v-hint">' + esc(fmtShort(x.time)) + '　' + x.code.split('\n').length + ' 行</span><span class="v-sp"></span>' +
      '<button type="button" class="v-btn sm" data-h="copy" data-i="' + i + '">複製</button>' +
      '<button type="button" class="v-btn sm" data-h="diff" data-i="' + i + '">與目前比較</button>' +
      '<button type="button" class="v-btn sm pri" data-h="rest" data-i="' + i + '">還原成這版</button></div>' +
      '<div id="v-hd' + i + '"></div></div>';
  });
  h += '</div><div class="modal-f"><span class="v-sp"></span><button type="button" class="btn btn-ghost" data-action="close-modal">關閉</button></div></div>';
  openModal(h);
  var btns = document.querySelectorAll('#modal-root [data-h]');
  Array.prototype.slice.call(btns).forEach(function(b){
    b.onclick = function(){
      var x = hs[+b.dataset.i];
      if(!x) return;
      if(b.dataset.h === 'copy') copyText(x.code, '已複製舊版本');
      else if(b.dataset.h === 'diff'){
        var box = $d('#v-hd' + b.dataset.i);
        if(box) box.innerHTML = box.innerHTML ? '' : diffHtml(x.code, f.code);
      } else if(b.dataset.h === 'rest'){
        confirmBox('把目前內容換成這個舊版本？目前內容會先存進歷史。', function(){
          pushHist(f, '還原前的版本');
          f.code = x.code;
          f.updated = nowIso();
          closeModal();
          touch(true);
          paintAll();
          toast('已還原');
        });
      }
    };
  });
}

/* ================= 提示輸入彈窗 ================= */
function promptModal(title, message, value, onOk){
  openModal('<form class="modal v-modal" id="v-prompt-form" style="max-width:460px">' +
    '<div class="modal-h"><span>' + esc(title) + '</span><button type="button" class="ibtn" data-action="close-modal" aria-label="關閉">✕</button></div>' +
    '<div class="modal-b"><label class="v-l" for="v-prompt-input">' + esc(message) + '</label><input type="text" id="v-prompt-input" autocomplete="off" value="' + esc(value) + '"></div>' +
    '<div class="modal-f"><span class="v-sp"></span><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="submit" class="btn btn-primary">確定</button></div>' +
  '</form>');
  var f = $d('#v-prompt-form');
  if(!f) return;
  f.onsubmit = function(e){
    e.preventDefault();
    var v = $d('#v-prompt-input').value;
    closeModal();
    onOk(v);
  };
  setTimeout(function(){ var i = $d('#v-prompt-input'); if(i){ i.focus(); i.select(); } }, 30);
}

/* ================= 貼上新增 ================= */
function pasteState(){
  if(!V.paste[S.id]) V.paste[S.id] = { text:'', folder:'未分類', split:true, items:[] };
  return V.paste[S.id];
}
function folderList(){
  var o = {};
  S.files.forEach(function(f){
    var p = f.path.split('/');
    for(var i = 1; i < p.length; i++) o[p.slice(0, i).join('/')] = 1;
  });
  return Object.keys(o).sort();
}
function analyzePaste(ui){
  var parts = ui.split ? splitFences(ui.text) : (ui.text.trim() ? [{ code:ui.text.replace(/\r\n?/g, '\n').replace(/\s+$/, ''), hint:'', label:'' }] : []);
  var folder = normPath(ui.folder) || '未分類', taken = {};
  ui.items = parts.map(function(p){
    var lang = detectLang(p.code, p.hint), title = cleanLabel(p.label) || autoTitle(p.code, lang);
    var path = folder + '/' + slug(title) + '.' + LANGS[lang].ext, base = path, n = 2;
    while(fileByPath(path) || taken[path]){ path = base.replace(/(\.[^./]+)$/, '-' + n + '$1'); n++; }
    taken[path] = 1;
    return { code:p.code, lang:lang, title:title, path:path, on:true };
  });
}
function paintPaste(){
  var m = $('#v-main'), ui = pasteState();
  m.innerHTML =
    '<div class="v-card">' +
      '<h3 class="v-h3">貼上程式碼</h3>' +
      '<div class="v-hint">可以貼單一段程式碼，也可以把整段回覆（含程式碼區塊和前面的說明文字）一起貼；會自動切成多個檔案，區塊上一行文字當標題。</div>' +
      '<textarea id="v-ptext" class="v-mono v-pastearea" rows="12" placeholder="在這裡貼上…" spellcheck="false"></textarea>' +
      '<div class="v-row" style="margin-top:8px">' +
        '<div class="v-g" style="width:240px;max-width:100%"><label class="v-l" for="v-pfolder">放進哪個資料夾</label><input type="text" id="v-pfolder" list="v-folders" autocomplete="off"></div>' +
        '<label class="v-chk"><input type="checkbox" id="v-psplit"> 依程式碼區塊自動拆成多個檔案</label>' +
        '<span class="v-sp"></span>' +
        '<button type="button" class="v-btn pri" id="v-pana">分析</button>' +
      '</div>' +
      '<datalist id="v-folders">' + folderList().map(function(x){ return '<option value="' + esc(x) + '">'; }).join('') + '</datalist>' +
    '</div><div id="v-pres"></div>';
  var ta = $('#v-ptext');
  ta.value = ui.text;
  $('#v-pfolder').value = ui.folder;
  $('#v-psplit').checked = ui.split;
  ta.oninput = function(){ ui.text = this.value; };
  $('#v-pfolder').oninput = function(){ ui.folder = this.value; };
  $('#v-psplit').onchange = function(){ ui.split = this.checked; };
  ta.onpaste = function(){
    var t = this;
    setTimeout(function(){ ui.text = t.value; ui.folder = $('#v-pfolder').value; analyzePaste(ui); paintPasteRes(ui); }, 30);
  };
  $('#v-pana').onclick = function(){ ui.folder = $('#v-pfolder').value; analyzePaste(ui); paintPasteRes(ui); };
  paintPasteRes(ui);
}
function paintPasteRes(ui){
  var r = $('#v-pres');
  if(!r) return;
  if(!ui.items.length){
    r.innerHTML = ui.text.trim() ? '<div class="v-hint">按「分析」看結果。</div>' : '';
    return;
  }
  var h = '<div class="v-card"><div class="v-row"><b>分析結果：' + ui.items.length + ' 個項目</b><span class="v-sp"></span>' +
    '<button type="button" class="v-btn sm" id="v-pall">全選／全不選</button><button type="button" class="v-btn pri" id="v-padd">加入選取的項目</button></div>';
  ui.items.forEach(function(it, i){
    var lo = Object.keys(LANGS).map(function(k){ return '<option value="' + k + '"' + (k === it.lang ? ' selected' : '') + '>' + esc(LANGS[k].label) + '</option>'; }).join('');
    var lines = it.code.split('\n'), pv = lines.slice(0, 4).join('\n');
    h += '<div class="v-pitem"><div class="v-row">' +
      '<label class="v-chk"><input type="checkbox" data-i="' + i + '" data-k="on"' + (it.on ? ' checked' : '') + '> 加入</label>' +
      '<div class="v-g v-grow" style="flex:2"><input type="text" data-i="' + i + '" data-k="path" value="' + esc(it.path) + '" aria-label="檔案路徑"></div>' +
      '<div class="v-g v-grow"><input type="text" data-i="' + i + '" data-k="title" value="' + esc(it.title) + '" aria-label="標題"></div>' +
      '<div class="v-g v-glang"><select data-i="' + i + '" data-k="lang" aria-label="語言">' + lo + '</select></div>' +
      '</div><div class="v-hint">' + lines.length + ' 行</div><div class="v-pv">' + esc(pv) + (lines.length > 4 ? '\n…' : '') + '</div></div>';
  });
  h += '</div>';
  r.innerHTML = h;
  $$('#v-pres [data-k]').forEach(function(e){
    e.onchange = e.oninput = function(){
      var it = ui.items[+e.dataset.i];
      if(!it) return;
      it[e.dataset.k] = e.type === 'checkbox' ? e.checked : e.value;
    };
  });
  $('#v-pall').onclick = function(){
    var any = ui.items.some(function(x){ return x.on; });
    ui.items.forEach(function(x){ x.on = !any; });
    paintPasteRes(ui);
  };
  $('#v-padd').onclick = function(){ addPasted(ui); };
}
function addPasted(ui){
  var n = 0, last = null;
  ui.items.forEach(function(it){
    if(!it.on) return;
    var p = normPath(it.path);
    if(!p) return;
    p = uniquePath(p);
    var f = { id:uid(), path:p, title:it.title || '', lang:it.lang || 'text', note:'', updated:nowIso(), code:it.code || '' };
    S.files.push(f);
    last = f; n++;
  });
  if(!n){ toast('沒有選取任何項目'); return; }
  ui.text = ''; ui.items = [];
  if(last) V.sel[S.id] = last.id;
  V.view = 'file';
  touch(true);
  paintAll();
  toast('已加入 ' + n + ' 個檔案');
}

/* ================= 修改區 ================= */
function paintPatches(){
  var m = $('#v-main');
  var L = S.patches.slice().reverse().filter(function(p){ return V.pfilter === 'all' || p.status === V.pfilter; });
  var cnt = function(s){ return S.patches.filter(function(p){ return p.status === s; }).length; };
  var h = '<div class="v-tabs2">' +
    [['pending', '待套用 ' + cnt('pending')], ['applied', '已套用 ' + cnt('applied')], ['dismissed', '不採用 ' + cnt('dismissed')], ['all', '全部']].map(function(t){
      return '<button type="button" class="v-btn sm' + (V.pfilter === t[0] ? ' on' : '') + '" data-pf="' + t[0] + '">' + t[1] + '</button>';
    }).join('') +
    '<span class="v-sp"></span><button type="button" class="v-btn pri sm" id="v-pnew">＋ 新增修改</button></div>';
  h += '<div class="v-hint" style="margin-bottom:10px">Claude 給的新程式碼會放在這裡。「整份取代」按套用就會換掉該檔案（舊版自動存進歷史）；「片段」只能複製，貼到對應的位置。</div>';
  if(V.pform){
    h += '<div class="v-card"><h3 class="v-h3">新增修改</h3>' +
      '<div class="v-frow">' +
        '<div class="v-g v-grow"><label class="v-l" for="v-ntarget">要修改的檔案路徑（不存在就會建立新檔案）</label><input type="text" id="v-ntarget" list="v-plist" autocomplete="off"></div>' +
        '<div class="v-g v-grow"><label class="v-l" for="v-ntitle">標題</label><input type="text" id="v-ntitle" autocomplete="off"></div>' +
        '<div class="v-g" style="width:150px"><label class="v-l" for="v-nmode">方式</label><select id="v-nmode"><option value="full">整份取代</option><option value="snippet">片段（只複製）</option></select></div>' +
      '</div>' +
      '<label class="v-l" for="v-nnote">說明</label><input type="text" id="v-nnote" autocomplete="off">' +
      '<label class="v-l" for="v-ncode">新程式碼</label><textarea id="v-ncode" class="v-mono" rows="10" spellcheck="false"></textarea>' +
      '<datalist id="v-plist">' + S.files.map(function(f){ return '<option value="' + esc(f.path) + '">'; }).join('') + '</datalist>' +
      '<div class="v-row" style="margin-top:8px"><button type="button" class="v-btn pri" id="v-nok">加入修改區</button><button type="button" class="v-btn" id="v-nno">取消</button></div></div>';
  }
  if(!L.length) h += '<div class="v-empty" style="margin:30px auto"><p>這個分類目前沒有修改。</p></div>';
  L.forEach(function(p){
    var f = fileByPath(p.target), isNew = !f;
    h += '<div class="v-card" data-pid="' + esc(p.id) + '">' +
      '<div class="v-row">' +
        '<span class="v-badge ' + esc(p.status) + '">' + ({ pending:'待套用', applied:'已套用', dismissed:'不採用' }[p.status] || p.status) + '</span>' +
        '<b>' + esc(p.title || '(無標題)') + '</b>' +
        (isNew ? '<span class="v-badge new">新檔案</span>' : '') +
        '<span class="v-badge">' + (p.mode === 'snippet' ? '片段' : '整份取代') + '</span>' +
        '<span class="v-hint">' + (p.author === 'claude' ? 'Claude' : '我') + (p.created ? '　' + esc(fmtShort(p.created)) : '') + '</span>' +
      '</div>' +
      '<div class="v-hint" style="margin:4px 0">→ ' + esc(p.target || '(未指定)') + '</div>' +
      (p.note ? '<div style="margin:4px 0">' + esc(p.note) + '</div>' : '') +
      '<div class="v-row">' +
        '<button type="button" class="v-btn sm" data-pa="copy">複製新程式碼</button>' +
        '<button type="button" class="v-btn sm" data-pa="diff">' + (isNew || p.mode === 'snippet' ? '看程式碼' : '看差異') + '</button>' +
        (p.status === 'pending' && p.mode !== 'snippet' ? '<button type="button" class="v-btn sm pri" data-pa="apply">套用</button>' : '') +
        (p.status === 'pending' && p.mode === 'snippet' ? '<button type="button" class="v-btn sm" data-pa="done">標示已處理</button>' : '') +
        (p.status === 'pending' ? '<button type="button" class="v-btn sm" data-pa="skip">不採用</button>' : '<button type="button" class="v-btn sm" data-pa="again">改回待套用</button>') +
        '<button type="button" class="v-btn sm dng" data-pa="del">刪除</button>' +
      '</div><div data-box style="margin-top:8px"></div></div>';
  });
  m.innerHTML = h;

  $$('#v-main [data-pf]').forEach(function(b){
    b.onclick = function(){ V.pfilter = b.dataset.pf; paintPatches(); };
  });
  $('#v-pnew').onclick = function(){ V.pform = !V.pform; paintPatches(); };
  if(V.pform){
    $('#v-nno').onclick = function(){ V.pform = false; paintPatches(); };
    $('#v-nok').onclick = function(){
      var t = normPath($('#v-ntarget').value), c = $('#v-ncode').value.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
      if(!t || !c){ toast('請填路徑和新程式碼'); return; }
      S.patches.push({ id:uid(), target:t, title:$('#v-ntitle').value, mode:$('#v-nmode').value, status:'pending', author:'me', note:$('#v-nnote').value, created:nowIso(), code:c });
      V.pform = false; V.pfilter = 'pending';
      touch(true);
      paintAll();
      toast('已加入修改區');
    };
  }
  $$('#v-main [data-pa]').forEach(function(b){
    b.onclick = function(){
      var card = b.closest('[data-pid]');
      if(!card) return;
      var p = S.patches.filter(function(x){ return x.id === card.dataset.pid; })[0];
      if(!p) return;
      var f = fileByPath(p.target), a = b.dataset.pa;
      if(a === 'copy') copyText(p.code, '已複製新程式碼');
      else if(a === 'diff'){
        var box = card.querySelector('[data-box]');
        if(!box) return;
        box.innerHTML = box.innerHTML ? '' : (f && p.mode !== 'snippet' ? diffHtml(f.code, p.code) : '<div class="v-pv" style="max-height:420px">' + esc(p.code) + '</div>');
      }
      else if(a === 'apply'){
        confirmBox('用這個修改整份取代「' + (p.target || '') + '」？' + (f ? '舊版會自動存進歷史。' : '將會建立新檔案。'), function(){
          if(f){
            pushHist(f, '套用修改前：' + (p.title || ''));
            f.code = p.code;
            f.updated = nowIso();
          } else {
            var lang = detectLang(p.code, '');
            var nf = { id:uid(), path:uniquePath(p.target), title:p.title || autoTitle(p.code, lang), lang:lang, note:p.note || '', updated:nowIso(), code:p.code };
            S.files.push(nf);
            V.sel[S.id] = nf.id;
          }
          p.status = 'applied';
          touch(true);
          paintAll();
          toast('已套用');
        });
      }
      else if(a === 'done'){ p.status = 'applied'; touch(true); paintAll(); }
      else if(a === 'skip'){ p.status = 'dismissed'; touch(true); paintAll(); }
      else if(a === 'again'){ p.status = 'pending'; touch(true); paintAll(); }
      else if(a === 'del'){
        confirmBox('刪除這筆修改？', function(){
          S.patches = S.patches.filter(function(x){ return x !== p; });
          touch(true);
          paintAll();
          toast('已刪除修改');
        });
      }
    };
  });
}

/* ================= 新舊比對 ================= */
function cBase(p){ return p.split('/').pop().replace(/\.[^.]+$/, ''); }
function cOld(f){ return /舊版_/.test(f.path); }
function cFunc(code){
  var i = code.indexOf('Function FlowCore(');
  if(i < 0) return code;
  var j = code.indexOf('\nEnd Function', i);
  return code.slice(i, j < 0 ? code.length : j + 13);
}
function cPairs(){
  var L = [], core = S.files.filter(function(x){ return cBase(x.path) === 'DCTFlowCore'; })[0];
  S.files.filter(cOld).forEach(function(o){
    var n = cBase(o.path), f;
    if(/^btn_(run|ok|conf|no|opin|back)$/.test(n) && core){
      L.push({ a:o.id, b:'fn:' + core.id, n:(o.title || n).replace('（原始按鈕）', '') + '按鈕 → FlowCore' });
      return;
    }
    f = S.files.filter(function(x){ return !cOld(x) && cBase(x.path) === n; })[0];
    if(f && f.code !== o.code) L.push({ a:o.id, b:f.id, n:n });
  });
  S.patches.forEach(function(p){
    var f = fileByPath(p.target);
    if(f && p.status === 'pending') L.push({ a:f.id, b:'pt:' + p.id, n:'待套用：' + (p.title || cBase(p.target)) });
  });
  return L;
}
function cCode(k){
  if(k === 'paste') return V.cmp.paste;
  if(k.indexOf('fn:') === 0){ var g = fileById(k.slice(3)); return g ? cFunc(g.code) : ''; }
  if(k.indexOf('pt:') === 0){ var p = S.patches.filter(function(x){ return 'pt:' + x.id === k; })[0]; return p ? p.code : ''; }
  var f = fileById(k);
  return f ? f.code : '';
}
function cMyers(a, b){
  var s = 0, n = a.length, m = b.length, out = [], i;
  while(s < n && s < m && a[s] === b[s]) s++;
  var e = 0;
  while(e < n - s && e < m - s && a[n - 1 - e] === b[m - 1 - e]) e++;
  var N = n - s - e, M = m - s - e, max = Math.min(N + M, 5000), Vv = new Int32Array(2 * max + 3), o = max + 1, T = [], D = -1, d, k, x, y;
  for(d = 0; d <= max && D < 0; d++){
    T.push(Vv.slice(o - d - 1, o + d + 2));
    for(k = -d; k <= d; k += 2){
      x = (k === -d || (k !== d && Vv[o + k - 1] < Vv[o + k + 1])) ? Vv[o + k + 1] : Vv[o + k - 1] + 1;
      y = x - k;
      while(x < N && y < M && a[s + x] === b[s + y]){ x++; y++; }
      Vv[o + k] = x;
      if(x >= N && y >= M){ D = d; break; }
    }
  }
  for(i = 0; i < s; i++) out.push(['=', i, i]);
  var mid = [];
  if(D < 0){
    for(i = 0; i < N; i++) mid.push(['-', s + i]);
    for(i = 0; i < M; i++) mid.push(['+', null, s + i]);
  } else {
    x = N; y = M;
    for(d = D; d > 0; d--){
      var t = T[d], g = function(kk){ return t[kk + d + 1]; };
      k = x - y;
      var down = k === -d || (k !== d && g(k - 1) < g(k + 1)), pk = down ? k + 1 : k - 1, px = g(pk), py = px - pk;
      while(x > px && y > py && a[s + x - 1] === b[s + y - 1]){ x--; y--; mid.push(['=', s + x, s + y]); }
      if(down){ y--; mid.push(['+', null, s + y]); }
      else { x--; mid.push(['-', s + x]); }
    }
    while(x > 0 && y > 0){ x--; y--; mid.push(['=', s + x, s + y]); }
    mid.reverse();
  }
  out = out.concat(mid);
  for(i = 0; i < e; i++) out.push(['=', n - e + i, m - e + i]);
  return out;
}
function cLines(t){
  return String(t == null ? '' : t).replace(/\r\n?/g, '\n').split('\n').map(function(l, i){ return { t:l, n:i + 1 }; }).filter(function(l){ return !V.cmp.blank || l.t.trim(); });
}
function cMark(x, y){
  var p = 0, q = 0;
  while(p < x.length && p < y.length && x[p] === y[p]) p++;
  while(q < x.length - p && q < y.length - p && x[x.length - 1 - q] === y[y.length - 1 - q]) q++;
  return p + q ? esc(x.slice(0, p)) + '<em>' + esc(x.slice(p, x.length - q)) + '</em>' + esc(x.slice(x.length - q)) : esc(x);
}
function cRow(l, r, h){
  var ch = h != null;
  return '<div class="v-cr' + (ch ? ' v-ch' : '') + '"' + (ch ? ' data-h="' + h + '"' : '') + '>' +
    (l ? '<b>' + l.n + '</b><span class="' + (ch ? 'v-del' : '') + '">' + (ch && r ? cMark(l.t, r.t) : esc(l.t)) + '</span>' : '<b></b><span class="v-nil"></span>') +
    (r ? '<b>' + r.n + '</b><span class="' + (ch ? 'v-add' : '') + '">' + (ch && l ? cMark(r.t, l.t) : esc(r.t)) + '</span>' : '<b></b><span class="v-nil"></span>') + '</div>';
}
function paintCmp(){
  var C = V.cmp, P = cPairs(), m = $('#v-main');
  m.className = 'v-main v-cmp';
  if(!C.a){
    var cur = fileById(curSel());
    var pr = P.filter(function(p){ return p.a === curSel() || p.b === curSel(); })[0] || (cur ? null : P[0]);
    if(pr){ C.a = pr.a; C.b = pr.b; }
    else { C.a = cur ? cur.id : 'paste'; C.b = 'paste'; }
  }
  function opts(){
    var h = '<option value="paste">貼上的程式碼</option>';
    S.files.slice().sort(function(a, b){ return a.path < b.path ? -1 : 1; }).forEach(function(f){ h += '<option value="' + esc(f.id) + '">' + esc(f.path) + '</option>'; });
    P.forEach(function(p, i){
      if(/^(fn|pt):/.test(p.b) && P.map(function(q){ return q.b; }).indexOf(p.b) === i){
        h += '<option value="' + esc(p.b) + '">' + (p.b.indexOf('fn:') ? esc(p.n) : 'DCTFlowCore 的 FlowCore 函式') + '（新）</option>';
      }
    });
    return h;
  }
  m.innerHTML =
    '<div class="v-cbar">' +
      '<select id="v-cP" aria-label="快速選擇新舊對照"><option value="">快速選擇新舊對照（' + P.length + '）</option>' + P.map(function(p, i){ return '<option value="' + i + '">' + esc(p.n) + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="v-btn sm" id="v-cPrev">上一處</button>' +
      '<button type="button" class="v-btn sm" id="v-cNext">下一處</button>' +
      '<span id="v-cSum"></span>' +
      '<label class="v-chk"><input type="checkbox" id="v-cOnly"> 只看差異</label>' +
      '<label class="v-chk"><input type="checkbox" id="v-cBlank"> 忽略空行</label>' +
    '</div>' +
    '<div class="v-chead">' +
      '<div><i>舊</i><select id="v-cA" aria-label="舊版程式碼">' + opts() + '</select></div>' +
      '<button type="button" class="v-btn sm" id="v-cSwap" title="左右交換" aria-label="左右交換">⇄</button>' +
      '<div><i>新</i><select id="v-cB" aria-label="新版程式碼">' + opts() + '</select></div>' +
    '</div>' +
    (C.a === 'paste' || C.b === 'paste' ? '<div class="v-cpaste"><textarea id="v-cText" class="v-mono" placeholder="把擬修改的新程式碼貼在這裡，下面會立刻比對"></textarea><button type="button" class="v-btn pri" id="v-cSave">存到修改區</button></div>' : '') +
    '<div class="v-cbody"><div id="v-cRows"></div><div id="v-cMap"></div></div>';

  $('#v-cA').value = C.a;
  $('#v-cB').value = C.b;
  $('#v-cOnly').checked = C.only;
  $('#v-cBlank').checked = C.blank;
  var L = cLines(cCode(C.a)), R = cLines(cCode(C.b));
  var ops = cMyers(L.map(function(l){ return l.t.replace(/\s+$/, ''); }), R.map(function(l){ return l.t.replace(/\s+$/, ''); }));
  var rows = [], hunks = [], i = 0, add = 0, del = 0;
  while(i < ops.length){
    if(ops[i][0] === '='){ rows.push({ l:L[ops[i][1]], r:R[ops[i][2]] }); i++; continue; }
    var d = [], a = [];
    while(i < ops.length && ops[i][0] !== '='){
      if(ops[i][0] === '-') d.push(L[ops[i][1]]); else a.push(R[ops[i][2]]);
      i++;
    }
    var h = hunks.length;
    hunks.push({ at:rows.length, text:a.map(function(x){ return x.t; }).join('\n') });
    del += d.length; add += a.length;
    for(var j = 0; j < Math.max(d.length, a.length); j++) rows.push({ l:d[j], r:a[j], h:h });
  }
  var near = rows.map(function(){ return !C.only || !hunks.length; });
  if(C.only) rows.forEach(function(x, idx){ if(x.h != null) for(var j = Math.max(0, idx - 3); j <= Math.min(rows.length - 1, idx + 3); j++) near[j] = true; });
  var out = '', folds = [], done = {};
  for(i = 0; i < rows.length;){
    if(!near[i]){
      var s = i;
      while(i < rows.length && !near[i]) i++;
      folds.push([s, i]);
      out += '<button type="button" class="v-cfold" data-f="' + (folds.length - 1) + '">展開 ' + (i - s) + ' 行沒有變更的程式碼</button>';
      continue;
    }
    var x = rows[i];
    if(x.h != null && !done[x.h]){
      done[x.h] = 1;
      out += '<div class="v-chunk">差異 ' + (x.h + 1) + (hunks[x.h].text ? '<button type="button" class="v-btn sm" data-c="' + x.h + '">複製新版這段</button>' : '（新版刪除）') + '</div>';
    }
    out += cRow(x.l, x.r, x.h);
    i++;
  }
  var box = $('#v-cRows');
  box.innerHTML = out;
  $('#v-cSum').textContent = hunks.length ? hunks.length + ' 處差異　+' + add + ' −' + del : '兩邊內容相同';
  $('#v-cMap').innerHTML = hunks.map(function(h, idx){ return '<i data-g="' + idx + '" style="top:' + (rows.length ? h.at / rows.length * 100 : 0) + '%"></i>'; }).join('');
  C.at = -1;
  function go(n){
    if(!hunks.length) return;
    C.at = (n + hunks.length) % hunks.length;
    var e = box.querySelector('[data-h="' + C.at + '"]');
    if(e) box.scrollTop += e.getBoundingClientRect().top - box.getBoundingClientRect().top - 60;
  }
  box.onclick = function(e){
    var b = e.target.closest('button');
    if(!b) return;
    if(b.dataset.c != null) copyText(hunks[b.dataset.c].text, '已複製新版這段');
    else {
      var f = folds[b.dataset.f];
      if(f) b.outerHTML = rows.slice(f[0], f[1]).map(function(x){ return cRow(x.l, x.r); }).join('');
    }
  };
  $('#v-cMap').onclick = function(e){ if(e.target.dataset.g != null) go(+e.target.dataset.g); };
  $('#v-cPrev').onclick = function(){ go(C.at < 0 ? -1 : C.at - 1); };
  $('#v-cNext').onclick = function(){ go(C.at + 1); };
  $('#v-cP').onchange = function(){ var p = P[this.value]; if(p){ C.a = p.a; C.b = p.b; paintCmp(); } };
  $('#v-cA').onchange = function(){ C.a = this.value; paintCmp(); };
  $('#v-cB').onchange = function(){ C.b = this.value; paintCmp(); };
  $('#v-cSwap').onclick = function(){ var t = C.a; C.a = C.b; C.b = t; paintCmp(); };
  $('#v-cOnly').onchange = function(){ C.only = this.checked; paintCmp(); };
  $('#v-cBlank').onchange = function(){ C.blank = this.checked; paintCmp(); };
  var ta = $('#v-cText');
  if(ta){
    ta.value = C.paste;
    ta.onchange = function(){ C.paste = ta.value; paintCmp(); };
    ta.onpaste = function(){ setTimeout(ta.onchange, 0); };
    $('#v-cSave').onclick = function(){
      var f = fileById(C.a === 'paste' ? C.b : C.a);
      if(!f || !C.paste.trim()){ toast('請先選一個檔案並貼上程式碼'); return; }
      S.patches.push({ id:uid(), target:f.path, title:'比對區貼上的修改', mode:'full', status:'pending', author:'me', note:'', created:nowIso(), code:C.paste });
      touch(true);
      paintChrome();
      paintTree();
      toast('已存到修改區');
    };
  }
}

/* ================= 架構流程 ================= */
function paintArch(){
  var m = $('#v-main');
  m.className = 'v-main v-cmp';
  var docs = getDocs();
  var tabs = [['arch', '架構與流程'], ['chg', '改了哪些'], ['step', '上線步驟']];
  m.innerHTML =
    '<div class="v-cbar v-archbar">' +
      '<div class="v-seg" role="tablist">' + tabs.map(function(t){ return '<button type="button" data-t="' + t[0] + '" class="' + (V.arch === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<span class="v-sp"></span>' +
      '<button type="button" class="v-btn sm" id="v-adoc-open" hidden>另開分頁</button>' +
    '</div>' +
    '<div id="v-aBody" class="v-abody"></div>';
  $$('#v-main [data-t]').forEach(function(b){ b.onclick = function(){ V.arch = b.dataset.t; paintArch(); }; });
  var box = $('#v-aBody');
  if(V.arch === 'chg'){
    var P = cPairs(), C = V.cmp;
    C.blank = true;
    box.innerHTML = '<div class="v-atable-wrap"><table class="v-atable"><thead><tr><th>項目</th><th>差異處</th><th>新增行</th><th>刪除行</th></tr></thead><tbody>' + P.map(function(p, i){
      var k = function(x){ return cLines(cCode(x)).map(function(l){ return l.t.replace(/\s+$/, ''); }); }, h = 0, a = 0, d = 0, last = true;
      cMyers(k(p.a), k(p.b)).forEach(function(o){
        var eq = o[0] === '=';
        if(o[0] === '+') a++;
        if(o[0] === '-') d++;
        if(!eq && last) h++;
        last = eq;
      });
      return h ? '<tr data-i="' + i + '"><td>' + esc(p.n) + '</td><td>' + h + '</td><td>+' + a + '</td><td>−' + d + '</td></tr>' : '';
    }).join('') + '</tbody></table>' + (P.length ? '' : '<div class="v-empty"><p>目前沒有可對照的新舊版本。</p></div>') + '</div>';
    box.onclick = function(e){
      var r = e.target.closest('tr[data-i]');
      if(!r) return;
      var p = P[r.dataset.i];
      if(!p) return;
      C.a = p.a; C.b = p.b;
      V.view = 'cmp';
      paintAll();
    };
    return;
  }
  var doc = null;
  for(var i = 0; i < docs.length; i++) if(docs[i].key === V.arch) doc = docs[i];
  if(!doc){ box.innerHTML = '<div class="v-empty"><p>這個工作箱沒有放這份說明。</p></div>'; return; }
  var openBtn = $('#v-adoc-open');
  if(openBtn){
    openBtn.hidden = false;
    openBtn.onclick = function(){ openDocNewTab(doc); };
  }
  var f = document.createElement('iframe');
  f.className = 'v-docframe';
  f.setAttribute('sandbox', 'allow-scripts allow-modals allow-forms allow-popups allow-downloads');
  f.setAttribute('title', S.meta.title + ' - ' + (V.arch === 'arch' ? '架構與流程' : '上線步驟'));
  f.srcdoc = doc.html || '';
  box.appendChild(f);
}
function openDocNewTab(doc){
  try{
    var blob = new Blob([doc.html || ''], { type:'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var w = window.open(url, '_blank');
    if(!w) toast('瀏覽器封鎖了彈出視窗，請允許後再試');
    setTimeout(function(){ URL.revokeObjectURL(url); }, 60000);
  }catch(e){ toast('無法另開分頁'); }
}

/* ================= 打包 HTML / 目錄清單 ================= */
function treeText(){
  var L = ['# ' + (S.meta.title || '程式碼工作箱') + '（r' + (parseInt(S.meta.rev, 10) || 1) + '）', '', '## 檔案'];
  S.files.slice().sort(function(a, b){ return a.path < b.path ? -1 : 1; }).forEach(function(f){
    L.push('- ' + f.path + '  [' + langOf(f).label + ', ' + f.code.split('\n').length + ' 行]' + (f.title ? '  ' + f.title : ''));
  });
  var pend = S.patches.filter(function(p){ return p.status === 'pending'; });
  L.push('', '## 待套用修改 ' + pend.length);
  pend.forEach(function(p){ L.push('- ' + p.target + '  ' + (p.title || '') + '  [' + (p.mode === 'snippet' ? '片段' : '整份取代') + ']'); });
  return L.join('\n');
}
function doExport(){
  if(!S) return;
  if(!window.WDVaultStandalone || !window.WDVaultStandalone.build){ toast('找不到獨立 HTML 匯出模板'); return; }
  var t = nowIso(), rev = (parseInt(S.meta.rev, 10) || 1) + 1;
  var payload = {
    meta:{ title:S.meta.title || '程式碼工作箱', uid:S.meta.uid || S.id, rev:rev, exportedAt:t },
    files:S.files, patches:S.patches, history:S.history, docs:getDocs(S)
  };
  var html;
  try{ html = window.WDVaultStandalone.build(payload, t); }
  catch(e){ toast('打包失敗：' + ((e && e.message) || e)); return; }
  var d = new Date();
  var name = slug(S.meta.title || '程式碼工作箱') + '_' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + '.html';
  if(bridge().downloadText){
    bridge().downloadText(name, html, 'text/html;charset=utf-8');
  } else {
    var blob = new Blob([html], { type:'text/html;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1000);
  }
  S.meta.rev = rev;
  S.meta.exportedAt = t;
  S.dirty = false;
  saveNow();
  paintChrome();
  toast('已下載 ' + name);
}

/* ================= 使用說明 ================= */
function showHelp(){
  openModal('<div class="modal v-modal" style="max-width:620px">' +
    '<div class="modal-h"><span>工作箱怎麼用</span><button type="button" class="ibtn" data-action="close-modal" aria-label="關閉">✕</button></div>' +
    '<div class="modal-b v-help">' +
      '<ol>' +
        '<li><b>貼上新增</b>：貼程式碼 → 自動判斷語言、標題、檔名 → 加入左邊的資料夾。整段回覆（含程式碼區塊）可一次拆成多個檔案。</li>' +
        '<li><b>編輯</b>：點左邊檔案，直接改程式碼、標題、路徑（路徑用 / 分資料夾）。</li>' +
        '<li><b>修改區</b>：Claude 給的新程式碼放這裡，可看差異、複製、套用；套用前的舊版存進歷史。也可以在「新舊比對」把貼上的程式碼存到修改區。</li>' +
        '<li><b>新舊比對</b>：左右並排、只顯示差異、忽略空行、跳到上一處／下一處，快速確認改了哪裡。</li>' +
        '<li><b>架構流程</b>：AI 跑流程工作箱內附的架構說明、差異統計與上線步驟。</li>' +
        '<li><b>打包 HTML</b>：下載一個可獨立開啟的 VAULT FORMAT v1 HTML（含工具與全部資料），可傳給 Claude 或留存備份。</li>' +
      '</ol>' +
      '<p class="v-hint">工作箱資料儲存在儀錶板的 state.vaults（localStorage 與 Supabase 同步）；編輯會自動保存，「● 有尚未打包的變更」只代表還沒下載獨立 HTML 備份。</p>' +
      '<h3 class="v-h3">給 Claude 讀的格式（VAULT FORMAT v1）</h3>' +
      '<p class="v-hint">每個檔案是 <code>&lt;script type="text/plain" class="vault-file" data-path=…&gt;</code> 標籤，裡面是原始程式碼，沒有跳脫，可以直接逐行讀、直接改。完整規則寫在打包後 HTML 最上面的註解。</p>' +
    '</div>' +
    '<div class="modal-f"><span class="v-sp"></span><button type="button" class="btn btn-ghost" data-action="close-modal">關閉</button></div>' +
  '</div>');
}

/* ================= 工作箱切換 / 掛載 ================= */
function paintAll(){
  if(!S) return;
  paintChrome();
  paintTree();
  var m = $('#v-main');
  if(!m) return;
  m.className = 'v-main';
  m.onclick = null;
  if(V.view === 'arch') paintArch();
  else if(V.view === 'cmp') paintCmp();
  else if(V.view === 'patches') paintPatches();
  else if(V.view === 'paste') paintPaste();
  else paintFile();
}
function switchVault(id){
  var v = vaultById(id);
  if(!v || (S && v.id === S.id)) return;
  V.vaultId = v.id;
  try{ localStorage.setItem(VKEY, v.id); }catch(e){}
  S = v;
  V.view = 'file';
  V.pform = false;
  V.cmp = { a:'', b:'', only:true, blank:true, paste:'', at:-1 };
  V.arch = 'arch';
  renderShell();
  paintAll();
}
function renderNoVaults(){
  root.innerHTML = '<div class="vault"><div class="v-card v-empty" style="margin:24px auto;max-width:560px">' +
    '<h2>目前沒有工作箱</h2><p>工作箱資料已被清除，或是匯入的資料沒有包含工作箱。</p>' +
    '<p><button type="button" class="btn btn-primary" id="v-reseed">載入內建工作箱</button></p></div></div>';
  var b = $('#v-reseed');
  if(b) b.onclick = function(){
    var vs = seedClone();
    if(!vs.length){ toast('沒有內建工作箱資料'); return; }
    if(bridge().setVaults) bridge().setVaults(vs);
    else if(bridge().seedVaults) bridge().seedVaults(vs);
    V.vaultId = vs[0].id;
    V.view = 'file';
    V.pform = false;
    V.cmp = { a:'', b:'', only:true, blank:true, paste:'', at:-1 };
    try{ localStorage.setItem(VKEY, V.vaultId); }catch(e){}
    mount(root);
    toast('已載入內建工作箱');
  };
}
function mount(el){
  if(!el) return;
  root = el;
  var vs = getVaults();
  if(!vs.length){ S = null; renderNoVaults(); return; }
  var v = null;
  if(V.vaultId){
    for(var i = 0; i < vs.length; i++) if(vs[i].id === V.vaultId){ v = vs[i]; break; }
  }
  if(!v) v = vs[0];
  S = v;
  V.vaultId = v.id;
  try{ localStorage.setItem(VKEY, v.id); }catch(e){}
  renderShell();
  paintAll();
}
function openView(name){
  V.view = name || 'file';
  if(V.view === 'cmp'){ V.cmp.a = ''; V.cmp.b = ''; V.cmp.at = -1; }
  if(root && S) paintAll();
}
function openFile(vaultId, fileId){
  if(vaultId){
    V.vaultId = vaultId;
    try{ localStorage.setItem(VKEY, vaultId); }catch(e){}
  }
  if(vaultId && fileId) V.sel[vaultId] = fileId;
  V.view = 'file';
  if(root){
    var vs = getVaults(), v = null;
    for(var i = 0; i < vs.length; i++) if(vs[i].id === V.vaultId){ v = vs[i]; break; }
    if(!v) v = vs[0];
    if(v){
      S = v;
      V.vaultId = v.id;
      renderShell();
      paintAll();
    }
  }
}

function openPaste(){
  if(!root || !document.body.contains(root)){
    var r = document.getElementById('vault-root');
    if(r) mount(r);
  }
  if(!S) return;
  V.view = 'paste';
  paintAll();
  var ta = $('#v-ptext');
  if(ta) setTimeout(function(){ try{ ta.focus(); }catch(e){} }, 30);
}
function refreshFromState(){
  if(saveT){ clearTimeout(saveT); saveT = null; }
  if(root && document.body.contains(root)){
    mount(root);
  } else {
    S = null;
  }
}
function isEditing(){
  if(!root || !document.body.contains(root)) return false;
  var ae = document.activeElement;
  return !!(ae && root.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName));
}

window.WDVault = {
  version: '1.8',
  mount: mount,
  openView: openView,
  openFile: openFile,
  openPaste: openPaste,
  refreshFromState: refreshFromState,
  isEditing: isEditing,
  flush: flush
};
})();
