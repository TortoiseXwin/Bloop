const express = require('express');
const router = express.Router();

router.get('/', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'"
  );
  res.send(HTML);
});

const HTML = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bloop Admin</title>
<style>
  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
  :root{
    --bg:#0d0e14;--surface:#151722;--surface2:#1c1f2e;--border:#262a3d;--border2:#31364f;
    --text:#e2e8f0;--muted:#64748b;--dim:#475569;
    --accent:#7c3aed;--accent2:#6d28d9;--accent-glow:rgba(124,58,237,.18);
    --green:#22c55e;--yellow:#eab308;--red:#ef4444;--blue:#38bdf8;--orange:#f97316;
    --sidebar:230px;--topbar:52px;--r:10px;--font:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif
  }
  html,body{height:100%;background:var(--bg);color:var(--text);font-family:var(--font);font-size:13.5px;line-height:1.5;-webkit-font-smoothing:antialiased}
  a{color:inherit;text-decoration:none}
  button{font-family:inherit;cursor:pointer;border:none;background:none;color:inherit}
  input,select,textarea{font-family:inherit;color:var(--text);background:var(--surface2);border:1px solid var(--border2);border-radius:7px;padding:7px 11px;font-size:13px;outline:none;transition:border-color .15s}
  input:focus,select:focus,textarea:focus{border-color:var(--accent)}
  input::placeholder,textarea::placeholder{color:var(--muted)}
  select option{background:var(--surface2)}

  /* Layout */
  #app{display:flex;height:100vh;overflow:hidden}
  #sidebar{width:var(--sidebar);min-width:var(--sidebar);background:var(--surface);border-right:1px solid var(--border);display:flex;flex-direction:column;overflow-y:auto;z-index:20;transition:transform .22s}
  .brand{padding:16px 18px 14px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:10px}
  .brand-logo{width:30px;height:30px;border-radius:8px;background:linear-gradient(135deg,#7c3aed,#ec4899);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;color:#fff;flex-shrink:0}
  .brand-name{font-weight:700;font-size:15px;letter-spacing:-.2px}
  .brand-tag{font-size:10px;color:var(--muted);font-weight:500;letter-spacing:.4px;text-transform:uppercase}
  .nav-group{padding:12px 10px 4px}
  .nav-group-label{font-size:10px;font-weight:700;letter-spacing:.7px;text-transform:uppercase;color:var(--dim);padding:0 8px 6px}
  .nav-item{display:flex;align-items:center;gap:9px;padding:7.5px 10px;border-radius:7px;font-size:13px;font-weight:500;color:var(--muted);transition:background .13s,color .13s;width:100%;text-align:left}
  .nav-item:hover{background:var(--surface2);color:var(--text)}
  .nav-item.active{background:var(--accent-glow);color:#c4b5fd;font-weight:600}
  .nav-item .ico{font-size:15px;width:18px;text-align:center;flex-shrink:0}
  .nav-badge{margin-left:auto;background:var(--red);color:#fff;font-size:10px;font-weight:700;padding:1px 6px;border-radius:99px;display:none}
  .nav-badge.show{display:inline-block}
  #sidebar-footer{margin-top:auto;padding:12px 14px;border-top:1px solid var(--border);font-size:12px;color:var(--muted)}
  #admin-identity{font-weight:600;color:var(--text);margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

  #main{flex:1;display:flex;flex-direction:column;overflow:hidden}
  #topbar{height:var(--topbar);min-height:var(--topbar);background:var(--surface);border-bottom:1px solid var(--border);display:flex;align-items:center;gap:12px;padding:0 20px}
  #menu-btn{display:none;font-size:18px;padding:4px 7px;border-radius:6px}
  #page-title{font-weight:700;font-size:15px}
  .topbar-right{margin-left:auto;display:flex;align-items:center;gap:10px}
  .status-pill{display:flex;align-items:center;gap:6px;font-size:12px;padding:4px 10px;border-radius:99px;background:var(--surface2);border:1px solid var(--border)}
  .dot{width:7px;height:7px;border-radius:50%;background:var(--muted)}
  .dot.ok{background:var(--green);box-shadow:0 0 6px var(--green)}
  .dot.warn{background:var(--yellow)}
  .dot.err{background:var(--red)}

  #content{flex:1;overflow-y:auto;padding:22px}
  .page{display:none}
  .page.active{display:block}

  /* Grid & Cards */
  .tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:13px;margin-bottom:20px}
  .tile{background:var(--surface);border:1px solid var(--border);border-radius:var(--r);padding:15px 16px}
  .tile-label{font-size:11.5px;color:var(--muted);margin-bottom:6px}
  .tile-value{font-size:22px;font-weight:700;letter-spacing:-.5px}
  .tile-sub{font-size:11px;color:var(--muted);margin-top:4px}
  .tile.green .tile-value{color:var(--green)}
  .tile.yellow .tile-value{color:var(--yellow)}
  .tile.red .tile-value{color:var(--red)}
  .tile.blue .tile-value{color:var(--blue)}

  .card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r);overflow:hidden;margin-bottom:18px}
  .card-head{padding:13px 16px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .card-title{font-weight:600;font-size:13.5px}
  .card-sub{font-size:12px;color:var(--muted);margin-left:auto}
  .card-body{padding:16px}

  .two-col{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  @media(max-width:900px){.two-col{grid-template-columns:1fr}}

  /* Toolbar */
  .toolbar{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-bottom:14px}
  .toolbar input[type=search],.toolbar input[type=text]{min-width:210px}
  .toolbar .spacer{margin-left:auto}

  /* Buttons */
  .btn{display:inline-flex;align-items:center;gap:5px;padding:6.5px 13px;border-radius:7px;font-size:12.5px;font-weight:600;transition:opacity .13s,background .13s;border:1px solid var(--border2);background:var(--surface2);color:var(--text)}
  .btn:hover{background:#252940}
  .btn:disabled{opacity:.45;cursor:not-allowed}
  .btn-primary{background:var(--accent);border-color:var(--accent);color:#fff}
  .btn-primary:hover{background:var(--accent2)}
  .btn-success{background:rgba(34,197,94,.15);border-color:rgba(34,197,94,.35);color:var(--green)}
  .btn-success:hover{background:rgba(34,197,94,.25)}
  .btn-danger{background:rgba(239,68,68,.15);border-color:rgba(239,68,68,.35);color:var(--red)}
  .btn-danger:hover{background:rgba(239,68,68,.25)}
  .btn-warn{background:rgba(234,179,8,.15);border-color:rgba(234,179,8,.35);color:var(--yellow)}
  .btn-warn:hover{background:rgba(234,179,8,.25)}
  .btn-sm{padding:4px 9px;font-size:11.5px;border-radius:6px}
  .btn-row{display:flex;gap:5px;flex-wrap:nowrap}

  /* Table */
  .tbl-wrap{overflow-x:auto}
  table{width:100%;border-collapse:collapse;font-size:12.5px}
  th{padding:9px 12px;text-align:left;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.4px;color:var(--muted);border-bottom:1px solid var(--border);white-space:nowrap}
  td{padding:9.5px 12px;border-bottom:1px solid var(--border);vertical-align:middle}
  tr:last-child td{border-bottom:none}
  tbody tr:hover td{background:rgba(255,255,255,.02)}
  .mono{font-family:'SF Mono',Menlo,Consolas,monospace;font-size:11.5px}

  /* Badges */
  .badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:99px;font-size:11px;font-weight:600;white-space:nowrap}
  .badge-green{background:rgba(34,197,94,.14);color:var(--green)}
  .badge-yellow{background:rgba(234,179,8,.14);color:var(--yellow)}
  .badge-red{background:rgba(239,68,68,.14);color:var(--red)}
  .badge-blue{background:rgba(56,189,248,.14);color:var(--blue)}
  .badge-purple{background:rgba(124,58,237,.2);color:#c4b5fd}
  .badge-orange{background:rgba(249,115,22,.14);color:var(--orange)}
  .badge-gray{background:rgba(100,116,139,.18);color:var(--muted)}

  /* Pagination */
  .pager{display:flex;align-items:center;gap:8px;padding:11px 14px;border-top:1px solid var(--border);font-size:12px;color:var(--muted)}
  .pager .spacer{margin-left:auto}

  /* Tabs */
  .tabs{display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:16px}
  .tab{padding:8px 14px;font-size:13px;font-weight:500;color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1px;transition:color .13s,border-color .13s}
  .tab:hover{color:var(--text)}
  .tab.active{color:#c4b5fd;border-bottom-color:var(--accent);font-weight:600}
  .tab-pane{display:none}
  .tab-pane.active{display:block}
  .rep-pane{display:none}
  .rep-pane.active{display:block}
  .tab-count{display:none;margin-left:6px;background:var(--red);color:#fff;font-size:10px;font-weight:700;padding:1px 6px;border-radius:99px}
  .tab-count.show{display:inline-block}
  .tab.active .tab-count{background:var(--accent)}

  /* Reports queue */
  .seg{display:inline-flex;background:var(--surface2);border:1px solid var(--border2);border-radius:8px;padding:2px;gap:2px}
  .seg button{padding:5px 12px;border-radius:6px;font-size:12px;font-weight:500;color:var(--muted);transition:background .13s,color .13s}
  .seg button:hover{color:var(--text)}
  .seg button.active{background:var(--accent);color:#fff;font-weight:600}
  .chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
  .chip{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:99px;font-size:12px;font-weight:500;background:var(--surface2);border:1px solid var(--border2);color:var(--muted);transition:all .13s}
  .chip:hover{color:var(--text);border-color:var(--muted)}
  .chip.active{background:var(--accent-glow);border-color:var(--accent);color:#c4b5fd;font-weight:600}
  .chip-n{font-size:10.5px;padding:0 5px;border-radius:99px;background:rgba(255,255,255,.07)}
  .report-who{font-weight:600;font-size:13px;display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .report-by{font-weight:400;font-size:12px;color:var(--muted)}
  .report-reason{font-size:12.5px;margin-top:3px}
  .report-detail{font-size:12px;color:var(--muted);margin-top:3px;max-width:560px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  .report-meta{font-size:11.5px;color:var(--muted);margin-top:3px}
  .col-actions{text-align:right;white-space:nowrap}
  .col-actions .btn-row{justify-content:flex-end}

  /* Bar Chart */
  .bar-chart{display:flex;align-items:flex-end;gap:4px;height:130px;padding-top:10px}
  .bar-col{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end;min-width:0}
  .bar-fill{width:100%;background:var(--accent);border-radius:3px 3px 0 0;min-height:2px;transition:height .3s}
  .bar-fill.green{background:var(--green)}
  .bar-lbl{font-size:9.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}

  /* Log stream */
  .log-box{background:#090a0f;border:1px solid var(--border);border-radius:8px;padding:12px;font-family:'SF Mono',Menlo,Consolas,monospace;font-size:11.5px;line-height:1.65;max-height:500px;overflow-y:auto}
  .log-line{display:flex;gap:8px;padding:1.5px 0;border-bottom:1px solid rgba(255,255,255,.03)}
  .log-ts{color:var(--dim);flex-shrink:0}
  .log-lvl{font-weight:700;width:44px;flex-shrink:0}
  .log-lvl.INFO{color:var(--blue)}
  .log-lvl.WARN{color:var(--yellow)}
  .log-lvl.ERROR{color:var(--red)}
  .log-msg{color:var(--text);word-break:break-all}

  /* Alert banner */
  .alert{padding:11px 14px;border-radius:8px;font-size:12.5px;margin-bottom:14px;display:flex;align-items:flex-start;gap:10px}
  .alert-red{background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.3);color:#fca5a5}
  .alert-yellow{background:rgba(234,179,8,.1);border:1px solid rgba(234,179,8,.3);color:#fde047}
  .alert-icon{font-size:15px;flex-shrink:0;margin-top:1px}
  .alert-body{flex:1}
  .alert-dismiss{font-size:15px;opacity:.6;padding:0 3px}
  .alert-dismiss:hover{opacity:1}

  /* Modal & Drawer */
  .overlay{position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:100;display:none;align-items:center;justify-content:center;padding:16px}
  .overlay.open{display:flex}
  .modal{background:var(--surface);border:1px solid var(--border2);border-radius:12px;width:100%;max-width:440px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.6)}
  .modal-title{font-weight:700;font-size:15.5px;margin-bottom:6px}
  .modal-desc{font-size:12.5px;color:var(--muted);margin-bottom:14px}
  .modal textarea,.modal input{width:100%;margin-bottom:12px}
  .modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}

  #drawer-overlay{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:90;display:none}
  #drawer-overlay.open{display:block}
  #drawer{position:fixed;top:0;right:0;bottom:0;width:440px;max-width:95vw;background:var(--surface);border-left:1px solid var(--border2);z-index:95;transform:translateX(100%);transition:transform .24s;display:flex;flex-direction:column;overflow:hidden}
  #drawer.open{transform:translateX(0)}
  .drawer-head{padding:16px 18px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:10px}
  .drawer-body{flex:1;overflow-y:auto;padding:18px}
  .kv{display:grid;grid-template-columns:130px 1fr;gap:6px 10px;font-size:12.5px;margin-bottom:16px}
  .kv-k{color:var(--muted)}
  .kv-v{font-weight:500;word-break:break-all}

  /* Toast */
  #toast{position:fixed;bottom:20px;right:20px;z-index:200;display:flex;flex-direction:column;gap:8px;pointer-events:none}
  .toast-item{padding:10px 15px;border-radius:8px;font-size:13px;font-weight:500;background:#1e2235;border:1px solid var(--border2);box-shadow:0 8px 24px rgba(0,0,0,.5);animation:fadeUp .2s ease}
  .toast-item.green{border-color:rgba(34,197,94,.4);color:var(--green)}
  .toast-item.red{border-color:rgba(239,68,68,.4);color:var(--red)}
  @keyframes fadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}

  /* Login Gate */
  #login-overlay{position:fixed;inset:0;background:var(--bg);z-index:300;display:flex;align-items:center;justify-content:center;padding:16px}
  .login-box{background:var(--surface);border:1px solid var(--border2);border-radius:14px;padding:32px 28px;width:100%;max-width:360px;box-shadow:0 24px 64px rgba(0,0,0,.6)}
  .login-logo{display:flex;align-items:center;gap:10px;margin-bottom:20px}
  .login-title{font-size:18px;font-weight:700}
  .login-sub{font-size:12.5px;color:var(--muted);margin-bottom:20px}
  .form-field{margin-bottom:13px}
  .form-field label{display:block;font-size:12px;font-weight:600;color:var(--muted);margin-bottom:5px}
  .form-field input{width:100%}
  #login-err{color:var(--red);font-size:12px;margin-bottom:10px;display:none}

  /* Empty / Loading */
  .empty{text-align:center;padding:36px 16px;color:var(--muted);font-size:13px}
  .spinner{display:inline-block;width:16px;height:16px;border:2px solid var(--border2);border-top-color:var(--accent);border-radius:50%;animation:spin .65s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  .loading{display:flex;align-items:center;justify-content:center;gap:8px;padding:32px;color:var(--muted);font-size:13px}

  /* App Settings */
  .field-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px 18px}
  .field{display:flex;flex-direction:column;gap:4px}
  .field-label{font-size:11.5px;font-weight:600;color:var(--text)}
  .field-hint{font-size:11px;color:var(--muted);line-height:1.4}
  .field input[type=number],.field input[type=text]{width:100%;max-width:200px}
  .field-actions{margin-top:14px;display:flex;align-items:center;gap:10px}

  /* Feature Switches */
  .flag-group-row td{background:var(--surface2);font-size:11.5px;font-weight:700;letter-spacing:.2px;color:#c4b5fd;padding:9px 12px;border-top:1px solid var(--border2)}
  .flag-group-row td span{font-weight:400;color:var(--muted);margin-left:8px;font-size:11px}
  .flag-name{font-weight:600;font-size:13px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .flag-key{font-size:10.5px;color:var(--muted);margin-top:2px}

  /* Coin packs */
  .pack-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(295px,1fr));gap:14px}
  .pack{background:var(--surface2);border:1px solid var(--border2);border-radius:var(--r);padding:14px 15px;display:flex;flex-direction:column;gap:12px;transition:border-color .15s,opacity .15s}
  .pack.off{opacity:.62}
  .pack.dirty{border-color:var(--accent)}
  .pack-top{display:flex;align-items:center;gap:8px}
  .pack-top input[type=text]{flex:1;font-weight:600;font-size:13.5px;min-width:0}
  .pack-move{display:flex;flex-direction:column;gap:2px}
  .pack-move button{width:20px;height:15px;line-height:13px;font-size:10px;border:1px solid var(--border2);border-radius:4px;background:var(--surface);color:var(--muted);padding:0}
  .pack-move button:hover{color:var(--text);border-color:var(--muted)}
  .pack-live{display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--muted);white-space:nowrap;cursor:pointer;user-select:none}
  .pack-fields{display:grid;grid-template-columns:1fr 1fr;gap:9px 11px}
  .pack-fields .field{gap:3px}
  .pack-fields input,.pack-fields select{max-width:none;width:100%}
  .pack-summary{font-size:11.5px;color:var(--muted);background:var(--surface);border:1px solid var(--border);border-radius:7px;padding:8px 10px;line-height:1.45}
  .pack-summary b{color:var(--text)}
  .pack-summary.warn{border-color:rgba(234,179,8,.4);color:#fde047}
  .pack-foot{display:flex;align-items:center;gap:8px;padding-top:2px}
  .pack-stat{font-size:11px;color:var(--muted);margin-right:auto}

  /* Pack sales */
  .bar{height:5px;background:var(--surface2);border-radius:99px;overflow:hidden;margin-top:5px;min-width:80px}
  .bar span{display:block;height:100%;background:var(--accent);border-radius:99px}

  /* Money overview */
  .money-amt{text-align:right;font-family:'SF Mono',Menlo,Consolas,monospace;font-size:13px;font-weight:600;white-space:nowrap}
  .money-in{color:var(--green)}
  .money-out{color:var(--muted)}
  .money-sub td{background:rgba(255,255,255,.025);font-weight:600;border-top:1px solid var(--border2)}
  .money-final td{background:var(--accent-glow);font-weight:700;font-size:14px;border-top:2px solid var(--accent)}
  .money-detail{font-size:11.5px;color:var(--muted);margin-top:2px}

  @media(max-width:768px){
    #sidebar{position:fixed;top:0;bottom:0;left:0;transform:translateX(-100%)}
    #sidebar.open{transform:translateX(0)}
    #menu-btn{display:block}
  }
</style>
</head>
<body>

<!-- Login Gate -->
<div id="login-overlay">
  <div class="login-box">
    <div class="login-logo">
      <div class="brand-logo">B</div>
      <div>
        <div class="login-title">Bloop Admin</div>
        <div style="font-size:11px;color:var(--muted)">Operations &amp; Control Panel</div>
      </div>
    </div>
    <p class="login-sub">Sign in with your admin credentials to continue.</p>
    <div id="login-err">Invalid username or password.</div>
    <form id="login-form">
      <div class="form-field"><label>Username</label><input id="l-user" type="text" autocomplete="username" placeholder="admin" required></div>
      <div class="form-field"><label>Password</label><input id="l-pass" type="password" autocomplete="current-password" placeholder="••••••••" required></div>
      <button type="submit" class="btn btn-primary" style="width:100%;justify-content:center;padding:9px">Sign in</button>
    </form>
  </div>
</div>

<!-- App Shell -->
<div id="app">
  <aside id="sidebar">
    <div class="brand">
      <div class="brand-logo">B</div>
      <div>
        <div class="brand-name">Bloop</div>
        <div class="brand-tag">Admin Panel</div>
      </div>
    </div>

    <div class="nav-group">
      <div class="nav-group-label">Overview</div>
      <button class="nav-item active" data-page="health"><span class="ico">💓</span>System Health</button>
      <button class="nav-item" data-page="logs"><span class="ico">📋</span>Live Logs</button>
      <button class="nav-item" data-page="errors"><span class="ico">🚨</span>Error Feed<span class="nav-badge" id="badge-err"></span></button>
      <button class="nav-item" data-page="slow-queries"><span class="ico">🐢</span>Slow Queries</button>
      <button class="nav-item" data-page="analytics"><span class="ico">📊</span>Analytics</button>
    </div>

    <div class="nav-group">
      <div class="nav-group-label">Users &amp; Earners</div>
      <button class="nav-item" data-page="users"><span class="ico">👤</span>Users</button>
      <button class="nav-item" data-page="earners"><span class="ico">🎙️</span>Earners<span class="nav-badge" id="badge-kyc"></span></button>
      <button class="nav-item" data-page="reports"><span class="ico">🚩</span>Reports &amp; Safety<span class="nav-badge" id="badge-rep"></span></button>
    </div>

    <div class="nav-group">
      <div class="nav-group-label">Finance</div>
      <button class="nav-item" data-page="money"><span class="ico">🧾</span>Money Overview</button>
      <button class="nav-item" data-page="withdrawals"><span class="ico">💸</span>Earner Withdrawals<span class="nav-badge" id="badge-ew"></span></button>
      <button class="nav-item" data-page="commissions"><span class="ico">🤝</span>Commissions<span class="nav-badge" id="badge-cw"></span></button>
      <button class="nav-item" data-page="balances"><span class="ico">💰</span>Earner Balances</button>
      <button class="nav-item" data-page="pack-sales"><span class="ico">🛍️</span>Pack Sales</button>
    </div>

    <div class="nav-group">
      <div class="nav-group-label">Settings</div>
      <button class="nav-item" data-page="pricing"><span class="ico">🪙</span>Coins &amp; Prices</button>
      <button class="nav-item" data-page="earner-pay"><span class="ico">💎</span>Earner Pay &amp; Bonuses</button>
      <button class="nav-item" data-page="call-chat-rules"><span class="ico">💬</span>Calls &amp; Chat Rules</button>
      <button class="nav-item" data-page="matching-rules"><span class="ico">🎯</span>Matchmaking</button>
      <button class="nav-item" data-page="payout-safety"><span class="ico">🛡️</span>Payouts &amp; Safety</button>
      <button class="nav-item" data-page="flags"><span class="ico">⚡</span>Feature Switches</button>
    </div>

    <div id="sidebar-footer">
      <div id="admin-identity">—</div>
      <button id="logout-btn" style="font-size:11.5px;color:var(--muted);padding:2px 0">Sign out</button>
    </div>
  </aside>

  <div id="main">
    <header id="topbar">
      <button id="menu-btn">☰</button>
      <span id="page-title">System Health</span>
      <div class="topbar-right">
        <div class="status-pill"><span class="dot" id="hdr-dot"></span><span id="hdr-status">Checking...</span></div>
      </div>
    </header>

    <main id="content">
      <div id="alert-area"></div>

      <!-- 1. SYSTEM HEALTH -->
      <div class="page active" id="page-health">
        <div class="toolbar">
          <button class="btn" onclick="loadHealth()">↻ Refresh</button>
          <span style="font-size:12px;color:var(--muted)" id="health-updated"></span>
          <div class="spacer"></div>
          <label style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px">
            <input type="checkbox" id="health-auto" checked> Auto-refresh (15s)
          </label>
        </div>
        <div class="tiles" id="health-tiles"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        <div class="two-col">
          <div class="card">
            <div class="card-head"><span class="card-title">Live Marketplace</span></div>
            <div class="card-body" id="health-infra">—</div>
          </div>
          <div class="card">
            <div class="card-head"><span class="card-title">Matchmaking &amp; Queues</span></div>
            <div class="card-body" id="health-mm">—</div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Revenue &amp; Retention</span></div>
          <div class="card-body" id="health-proc">—</div>
        </div>
      </div>

      <!-- 2. LIVE LOGS -->
      <div class="page" id="page-logs">
        <div class="toolbar">
          <select id="log-level" onchange="loadLogs()">
            <option value="">All levels</option>
            <option value="INFO">INFO</option>
            <option value="WARN">WARN</option>
            <option value="ERROR">ERROR</option>
          </select>
          <input type="search" id="log-search" placeholder="Filter message..." oninput="debounce(loadLogs,300)()">
          <button class="btn" onclick="loadLogs()">↻ Refresh</button>
          <div class="spacer"></div>
          <label style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px">
            <input type="checkbox" id="log-auto" checked> Live (5s)
          </label>
        </div>
        <div class="log-box" id="log-box"><div class="loading"><div class="spinner"></div> Loading...</div></div>
      </div>

      <!-- 3. ERROR FEED -->
      <div class="page" id="page-errors">
        <div class="toolbar">
          <button class="btn" onclick="loadErrors()">↻ Refresh</button>
          <span style="font-size:12px;color:var(--muted)" id="err-summary"></span>
        </div>
        <div class="card">
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>Time</th><th>Route / Source</th><th>Status</th><th>Message</th></tr></thead>
              <tbody id="err-tbody"><tr><td colspan="4"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 3b. SLOW QUERIES -->
      <div class="page" id="page-slow-queries">
        <div class="toolbar">
          <select id="sq-min-ms" onchange="loadSlowQueries()">
            <option value="100">&gt; 100 ms</option>
            <option value="200" selected>&gt; 200 ms</option>
            <option value="500">&gt; 500 ms</option>
            <option value="1000">&gt; 1000 ms</option>
          </select>
          <button class="btn" onclick="loadSlowQueries()">↻ Refresh</button>
          <span style="font-size:12px;color:var(--muted)">In-memory ring buffer of slow PostgreSQL queries</span>
        </div>
        <div class="card">
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>Time</th><th>Duration</th><th>Query</th><th>Error</th></tr></thead>
              <tbody id="sq-tbody"><tr><td colspan="4"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 4. ANALYTICS -->
      <div class="page" id="page-analytics">
        <div class="toolbar">
          <button class="btn" onclick="loadAnalytics()">↻ Refresh</button>
          <select id="an-days" onchange="loadAnalytics()">
            <option value="1h">Last hour</option>
            <option value="6h">Last 6 hours</option>
            <option value="24h" selected>Last 24 hours</option>
            <option value="7d">Last 7 days</option>
          </select>
        </div>
        <div class="tiles" id="an-tiles"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        <div class="two-col">
          <div class="card">
            <div class="card-head"><span class="card-title">Revenue in Selected Window (INR)</span></div>
            <div class="card-body"><div class="bar-chart" id="chart-rev"></div></div>
          </div>
          <div class="card">
            <div class="card-head"><span class="card-title">Calls in Selected Window</span></div>
            <div class="card-body"><div class="bar-chart" id="chart-calls"></div></div>
          </div>
        </div>
        <div class="two-col">
          <div class="card">
            <div class="card-head"><span class="card-title">Call Outcomes</span></div>
            <div class="card-body" id="an-matching">—</div>
          </div>
          <div class="card">
            <div class="card-head"><span class="card-title">Marketplace Funnel</span></div>
            <div class="card-body" id="an-funnel">—</div>
          </div>
        </div>
      </div>

      <!-- 5. USERS -->
      <div class="page" id="page-users">
        <div class="toolbar">
          <input type="search" id="u-search" placeholder="Search name, email, phone..." oninput="debounce(loadUsers,350)()">
          <select id="u-status" onchange="loadUsers()">
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
          </select>
          <select id="u-role" onchange="loadUsers()">
            <option value="">All roles</option>
            <option value="user">User</option>
            <option value="earner">Earner</option>
            <option value="admin">Admin</option>
          </select>
          <div class="spacer"></div>
          <button class="btn" onclick="exportUsers()">⬇ Export CSV</button>
        </div>
        <div class="card">
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>User</th><th>Role</th><th>Status</th><th>Coins</th><th>Calls</th><th>Joined</th><th>Actions</th></tr></thead>
              <tbody id="u-tbody"><tr><td colspan="7"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
            </table>
          </div>
          <div class="pager" id="u-pager"></div>
        </div>
      </div>

      <!-- 6. EARNERS -->
      <div class="page" id="page-earners">
        <div class="toolbar">
          <input type="search" id="e-search" placeholder="Search earner name or email..." oninput="debounce(loadEarners,350)()">
          <select id="e-kyc" onchange="loadEarners()">
            <option value="">All KYC</option>
            <option value="pending">Pending KYC</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
            <option value="none">None</option>
          </select>
          <select id="e-tier" onchange="loadEarners()">
            <option value="">All tiers</option>
          </select>
          <select id="e-online" onchange="loadEarners()">
            <option value="">Online &amp; offline</option>
            <option value="true">Online now</option>
          </select>
        </div>
        <div class="card">
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>Earner</th><th>Tier</th><th>KYC</th><th>Online</th><th>Calls</th><th>Total Earned</th><th>Actions</th></tr></thead>
              <tbody id="e-tbody"><tr><td colspan="7"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
            </table>
          </div>
          <div class="pager" id="e-pager"></div>
        </div>
      </div>

      <!-- 7. REPORTS & SAFETY -->
      <div class="page" id="page-reports">
        <div class="tabs" id="rep-tabs" style="display:none">
          <button class="tab active" data-tab="user" onclick="repTab('user')">User reports<span class="tab-count" id="tab-count-user"></span></button>
          <button class="tab" data-tab="photo" onclick="repTab('photo')" style="display:none">Profile photos<span class="tab-count" id="tab-count-photo"></span></button>
          <button class="tab" data-tab="gender" onclick="repTab('gender')" style="display:none">Gender checks<span class="tab-count" id="tab-count-gender"></span></button>
        </div>

        <div class="rep-pane active" id="rep-pane-user">
          <div class="toolbar">
            <div class="seg" id="ur-status">
              <button class="active" data-v="pending">Waiting</button>
              <button data-v="actioned">Handled</button>
              <button data-v="dismissed">Dismissed</button>
            </div>
            <div class="spacer"></div>
            <button class="btn" onclick="loadUserReports()">↻ Refresh</button>
          </div>
          <div class="chips" id="ur-chips"></div>
          <div class="card">
            <div class="tbl-wrap">
              <table>
                <thead><tr><th>Where &amp; when</th><th>Who &amp; what happened</th><th class="col-actions">Decision</th></tr></thead>
                <tbody id="ur-tbody"><tr><td colspan="3"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="rep-pane" id="rep-pane-photo">
          <div class="toolbar">
            <div class="seg" id="pr-status">
              <button class="active" data-v="open">Waiting</button>
              <button data-v="removed">Removed</button>
              <button data-v="dismissed">Kept</button>
            </div>
            <div class="spacer"></div>
            <button class="btn" onclick="loadPhotoReports()">↻ Refresh</button>
          </div>
          <div class="card">
            <div class="tbl-wrap">
              <table>
                <thead><tr><th>Photo</th><th>Profile &amp; reason</th><th class="col-actions">Decision</th></tr></thead>
                <tbody id="pr-tbody"><tr><td colspan="3"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="rep-pane" id="rep-pane-gender">
          <div class="card">
            <div class="card-head"><span class="card-title">Flagged profiles</span><span class="card-sub">Callers flagged these profiles during calls</span></div>
            <div class="tbl-wrap">
              <table>
                <thead><tr><th>Earner</th><th>Caller votes</th><th class="col-actions">Decision</th></tr></thead>
                <tbody id="gi-tbody"><tr><td colspan="3"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
              </table>
            </div>
          </div>
          <div class="card" id="ga-block" style="display:none">
            <div class="card-head"><span class="card-title">Appeals from suspended earners</span></div>
            <div class="tbl-wrap">
              <table>
                <thead><tr><th>Earner</th><th>What she wrote</th><th class="col-actions">Decision</th></tr></thead>
                <tbody id="ga-tbody"></tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <!-- 8. EARNER WITHDRAWALS -->
      <div class="page" id="page-withdrawals">
        <div class="toolbar">
          <select id="ew-status" onchange="loadEW()">
            <option value="pending">Pending</option>
            <option value="processing">Processing</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
            <option value="failed">Failed</option>
            <option value="">All</option>
          </select>
          <button class="btn" onclick="loadEW()">↻ Refresh</button>
          <div class="spacer"></div>
          <button class="btn" onclick="exportEW()">⬇ Export CSV</button>
        </div>
        <div class="card">
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>ID</th><th>Earner</th><th>Gross</th><th>Fee</th><th>TDS</th><th>Net Payout</th><th>Status</th><th>Requested</th><th>Actions</th></tr></thead>
              <tbody id="ew-tbody"><tr><td colspan="9"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
            </table>
          </div>
          <div class="pager" id="ew-pager"></div>
        </div>
      </div>

      <!-- 9. COMMISSIONS -->
      <div class="page" id="page-commissions">
        <div class="toolbar">
          <select id="cw-status" onchange="loadCW()">
            <option value="pending">Pending</option>
            <option value="processing">Processing</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
            <option value="">All</option>
          </select>
          <button class="btn" onclick="loadCW()">↻ Refresh</button>
        </div>
        <div class="card">
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>ID</th><th>Referrer</th><th>Gross</th><th>TDS</th><th>Net Payout</th><th>Status</th><th>Requested</th><th>Actions</th></tr></thead>
              <tbody id="cw-tbody"><tr><td colspan="8"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
            </table>
          </div>
          <div class="pager" id="cw-pager"></div>
        </div>
      </div>

      <!-- 9b. EARNER BALANCES -->
      <div class="page" id="page-balances">
        <div id="ep-stuck-wrap"></div>

        <!-- Per-Earner Unpaid Minutes & Payout Balances -->
        <div class="card">
          <div class="card-head">
            <span class="card-title">Earner Balances &amp; Payouts</span>
            <span class="card-sub">Per-earner unpaid minutes and payout history</span>
          </div>
          <div class="card-body">
            <div class="toolbar">
              <input type="search" id="ep-search" placeholder="Search earner name/email..." oninput="debounce(loadEarnerPayouts,350)()">
              <select id="ep-tier-filter" onchange="loadEarnerPayouts()"><option value="">All tiers</option></select>
              <input type="number" id="ep-min-value" placeholder="Min unpaid (paise)" style="width:160px" onchange="loadEarnerPayouts()">
              <button class="btn" onclick="loadEarnerPayouts()">↻ Refresh</button>
            </div>
            <div class="tbl-wrap">
              <table>
                <thead><tr><th>Earner</th><th>Tier</th><th>Unpaid Audio</th><th>Unpaid Video</th><th>Est. Value</th><th>Last Withdrawal</th><th>Actions</th></tr></thead>
                <tbody id="ep-tbody"><tr><td colspan="7"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
              </table>
            </div>
            <div class="pager" id="ep-pager"></div>
          </div>
        </div>
      </div>

      <!-- 9c. PACK SALES -->
      <div class="page" id="page-pack-sales">
        <div class="toolbar">
          <div class="seg" id="ps-window">
            <button class="active" data-v="0">All time</button>
            <button data-v="30">Last 30 days</button>
            <button data-v="7">Last 7 days</button>
          </div>
          <div class="spacer"></div>
          <button class="btn" onclick="loadPackSales()">↻ Refresh</button>
        </div>
        <div class="tiles" id="ps-tiles"></div>
        <div class="card">
          <div class="tbl-wrap">
            <table>
              <thead>
                <tr>
                  <th>Pack</th>
                  <th>Payers</th>
                  <th>Purchases</th>
                  <th>New payers</th>
                  <th>Repeat buyers</th>
                  <th>Revenue</th>
                  <th>Last bought</th>
                  <th class="col-actions"></th>
                </tr>
              </thead>
              <tbody id="ps-tbody"><tr><td colspan="8"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 9d. MONEY OVERVIEW -->
      <div class="page" id="page-money">
        <div class="toolbar">
          <button class="btn" onclick="loadMoney()">↻ Refresh</button>
          <label style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px">
            Payment gateway fee (%)
            <input type="number" id="money-fee" min="0" max="20" step="0.1" value="0" style="width:74px" onchange="loadMoney()">
          </label>
          <span style="font-size:12px;color:var(--muted)" id="money-updated"></span>
          <div class="spacer"></div>
          <label style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px">
            <input type="checkbox" id="money-auto" checked> Live (30s)
          </label>
        </div>

        <div class="tiles" id="money-tiles">
          <div class="loading"><div class="spinner"></div> Loading...</div>
        </div>

        <div class="card">
          <div class="card-head">
            <span class="card-title">Where the money is</span>
            <span class="card-sub">All figures in Indian rupees</span>
          </div>
          <div class="tbl-wrap">
            <table>
              <tbody id="money-tbody">
                <tr><td colspan="2"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-body" id="money-notes"></div>
        </div>
      </div>

      <!-- 10. COINS & PRICES -->
      <div class="page" id="page-pricing">
        <div class="card">
          <div class="card-head">
            <span class="card-title">Coin Packs</span>
            <span class="card-sub">What users buy in the app. Changes go live as soon as you save.</span>
            <button class="btn btn-primary btn-sm" style="margin-left:10px" onclick="addPackDraft()">+ Add pack</button>
          </div>
          <div class="card-body"><div class="pack-grid" id="cfg-packs-grid"><div class="loading"><div class="spinner"></div> Loading...</div></div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Coins a Caller Pays</span><span class="card-sub">How many coins each minute or message costs. Busy (surge) rates apply automatically when many callers are waiting.</span></div>
          <div class="card-body" id="cfg-payer-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Peak-Hour Price Increase</span><span class="card-sub">Multiplies caller coin prices during busy evening hours (IST)</span></div>
          <div class="card-body" id="cfg-price-boost-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Coin Value &amp; Expiry</span></div>
          <div class="card-body">
            <div id="as-coin-value-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
            <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border2)" id="as-coin-expiry-body"></div>
            <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border2)" id="as-wallet-body"></div>
          </div>
        </div>
      </div>

      <!-- 11. EARNER PAY & BONUSES -->
      <div class="page" id="page-earner-pay">
        <div class="card">
          <div class="card-head">
            <span class="card-title">Earner Tiers &amp; Pay Rates</span>
            <span class="card-sub">Active tiers, minute thresholds, per-minute pay, and daily targets</span>
            <button class="btn btn-sm" style="margin-left:8px" onclick="loadTierEngine()">↻ Refresh</button>
          </div>
          <div class="card-body">
            <div class="tbl-wrap">
              <table>
                <thead><tr><th>Key</th><th>Display Name</th><th>Min Minutes</th><th>Color</th><th>Audio (paise/m)</th><th>Video (paise/m)</th><th>Promo Cap (min)</th><th>Daily Target (paise)</th><th>Sort</th><th>Quality Prior</th><th>Earners</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody id="te-tiers-tbody"><tr><td colspan="13"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
              </table>
            </div>
            <details style="margin-top:12px">
              <summary style="cursor:pointer;font-size:12px;color:var(--accent);font-weight:600">+ Add a new tier</summary>
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin-top:10px;padding:12px;background:var(--surface2);border-radius:8px">
                <div><div style="font-size:10px;color:var(--muted)">Key (e.g. diamond)</div><input id="te-new-key" placeholder="diamond" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Display name</div><input id="te-new-name" placeholder="Diamond" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Color</div><input id="te-new-color" type="color" value="#38bdf8" style="width:100%;height:30px"></div>
                <div><div style="font-size:10px;color:var(--muted)">Min minutes</div><input id="te-new-threshold" type="number" value="1000" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Audio paise/min</div><input id="te-new-audio" type="number" value="500" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Video paise/min</div><input id="te-new-video" type="number" value="900" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Msg paise</div><input id="te-new-msg" type="number" value="5" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Promo cap min</div><input id="te-new-promocap" type="number" value="0" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Daily target paise</div><input id="te-new-daily" type="number" value="40000" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Quality prior (0–1)</div><input id="te-new-prior" type="number" step="0.01" min="0" max="1" value="0.50" style="width:100%"></div>
                <div><div style="font-size:10px;color:var(--muted)">Sort order</div><input id="te-new-sort" type="number" value="40" style="width:100%"></div>
                <div style="display:flex;align-items:flex-end"><button class="btn btn-primary" style="width:100%" onclick="createTier()">Create tier</button></div>
              </div>
            </details>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><span class="card-title">Chat Pay &amp; Starter Rates</span><span class="card-sub">Flat chat pay across all tiers, and starting rates for new earners</span></div>
          <div class="card-body">
            <div id="cfg-earner-chat-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
            <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border2)" id="as-equal-pay-body"></div>
            <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border2)" id="as-tier-rules-body"></div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><span class="card-title">Happy-Hour Earner Boost</span><span class="card-sub">Multiplies earner pay during peak windows (IST)</span></div>
          <div class="card-body" id="cfg-boost-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>

        <div class="card">
          <div class="card-head"><span class="card-title">Weekly Call Milestones</span><span class="card-sub">Extra paise paid when an earner reaches a call count in a week</span></div>
          <div class="card-body" id="as-weekly-bonus-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>

        <div class="card">
          <div class="card-head"><span class="card-title">Referrals &amp; Platform Cut</span><span class="card-sub">Share kept by Bloop, new-user referral gift, and referrer commissions</span></div>
          <div class="card-body">
            <div id="as-bloop-cut-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
            <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border2)" id="cfg-bonus-body"></div>
            <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border2)" id="as-commission-policy-body"></div>
            <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border2)">
              <div style="font-size:12.5px;font-weight:600;margin-bottom:8px">Referrer Commission Levels</div>
              <div id="as-commission-tiers-body"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- 12. CALLS & CHAT RULES -->
      <div class="page" id="page-call-chat-rules">
        <div class="card">
          <div class="card-head"><span class="card-title">Call Lengths &amp; Billing</span><span class="card-sub">Free-call grace period, tier qualification, and max duration</span></div>
          <div class="card-body" id="as-call-billing-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Minimum Coins &amp; Message Unlocks</span><span class="card-sub">Coins and chat messages required before audio, video, or camera open</span></div>
          <div class="card-body" id="as-coin-gates-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Paid Chat Bundles &amp; VIP Messages</span></div>
          <div class="card-body" id="as-chat-pricing-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Free Chat Limits</span><span class="card-sub">How long a free chat stays open and how many free messages each pair gets</span></div>
          <div class="card-body" id="as-free-chat-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Live Photos</span></div>
          <div class="card-body" id="as-live-photo-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
      </div>

      <!-- 13. MATCHMAKING -->
      <div class="page" id="page-matching-rules">
        <div class="card">
          <div class="card-head"><span class="card-title">Core Matching &amp; Queue</span><span class="card-sub">Ring group size, search timeouts, rest breaks, and fairness caps</span></div>
          <div class="card-body" id="as-matching-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">Smarter Ranking (v2)</span><span class="card-sub">Used when the v2 switches are turned on under Feature Switches</span></div>
          <div class="card-body" id="as-matching-v2-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
      </div>

      <!-- 14. PAYOUTS & SAFETY -->
      <div class="page" id="page-payout-safety">
        <div class="card">
          <div class="card-head"><span class="card-title">Withdrawal Limits &amp; Cooling-Off</span><span class="card-sub">Daily payout caps, auto-approval threshold, and same-day fee</span></div>
          <div class="card-body" id="as-withdrawal-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
        <div class="card">
          <div class="card-head"><span class="card-title">PMLA &amp; Single-Payer Checks</span><span class="card-sub">Flags earners whose income comes mostly from one caller</span></div>
          <div class="card-body" id="as-pmla-body"><div class="loading"><div class="spinner"></div> Loading...</div></div>
        </div>
      </div>

      <!-- 15. FEATURE SWITCHES -->
      <div class="page" id="page-flags">
        <div class="toolbar">
          <input type="search" id="flags-search" placeholder="Search switch name or description..." oninput="filterFlags(this.value)" style="min-width:260px">
          <button class="btn" onclick="loadFlags()">↻ Refresh</button>
          <span style="font-size:12px;color:var(--muted)">Changes apply right away unless marked <b>needs restart</b></span>
        </div>
        <div class="card">
          <div class="tbl-wrap">
            <table>
              <thead><tr><th>Switch</th><th>Current</th><th>What it does</th><th>Change to</th><th></th></tr></thead>
              <tbody id="flags-tbody"><tr><td colspan="5"><div class="loading"><div class="spinner"></div> Loading...</div></td></tr></tbody>
            </table>
          </div>
        </div>
      </div>
    </main>
  </div>
</div>

<!-- User Detail Drawer -->
<div id="drawer-overlay" onclick="closeDrawer()"></div>
<div id="drawer">
  <div class="drawer-head">
    <strong id="drawer-title">User Details</strong>
    <button style="margin-left:auto;font-size:18px;color:var(--muted)" onclick="closeDrawer()">✕</button>
  </div>
  <div class="drawer-body" id="drawer-body"></div>
</div>

<!-- Confirmation / Reason Modal -->
<div class="overlay" id="modal-overlay">
  <div class="modal">
    <div class="modal-title" id="modal-title">Confirm Action</div>
    <div class="modal-desc" id="modal-desc"></div>
    <div id="modal-extra"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" id="modal-confirm">Confirm</button>
    </div>
  </div>
</div>

<!-- Toast Container -->
<div id="toast"></div>

<script>
// ─── Auth & State ───────────────────────────────────────────────────────────
let AUTH = sessionStorage.getItem('bloop_admin_auth') || '';
const state = { pages: { u: 1, e: 1, r: 1, ew: 1, cw: 1, ep: 1 } };

function hdrs(extra = {}) {
  return Object.assign({ 'Authorization': AUTH, 'Content-Type': 'application/json' }, extra);
}

async function api(path, opts = {}) {
  if (opts.needReason) {
    const r = await askReason(opts.needReason);
    if (r === null) throw 'Cancelled';
    opts.body = Object.assign({ reason: r }, opts.body || {});
  }
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: hdrs(opts.headers),
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401) { logout(); throw new Error('Unauthorized'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || ('HTTP ' + res.status)), data);
  return data;
}

function askReason(title) {
  return new Promise(resolve => {
    let settled = false;
    const done = val => { if (!settled) { settled = true; resolve(val); } };
    promptReason(title, 'This change is recorded in the admin audit log.', 'Apply', 'btn-primary',
      { placeholder: 'Reason (required)' },
      reason => { closeModal(); done(reason); }
    );
    const ov = document.getElementById('modal-overlay');
    const obs = new MutationObserver(() => {
      if (!ov.classList.contains('open')) { obs.disconnect(); done(null); }
    });
    obs.observe(ov, { attributes: true, attributeFilter: ['class'] });
  });
}

document.getElementById('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const u = document.getElementById('l-user').value.trim();
  const p = document.getElementById('l-pass').value;
  const tok = 'Basic ' + btoa(u + ':' + p);
  const res = await fetch('/api/admin/earner-tiers', { headers: { 'Authorization': tok } });
  if (res.ok) {
    AUTH = tok;
    sessionStorage.setItem('bloop_admin_auth', tok);
    document.getElementById('login-overlay').style.display = 'none';
    document.getElementById('login-err').style.display = 'none';
    boot();
  } else {
    document.getElementById('login-err').style.display = 'block';
  }
});

function logout() {
  AUTH = '';
  sessionStorage.removeItem('bloop_admin_auth');
  document.getElementById('login-overlay').style.display = 'flex';
}
document.getElementById('logout-btn').onclick = logout;

// ─── Navigation ─────────────────────────────────────────────────────────────
const PAGE_TITLES = {
  health: 'System Health', logs: 'Live Logs', errors: 'Error Feed', 'slow-queries': 'Slow Queries', analytics: 'Analytics',
  users: 'Users', earners: 'Earners', reports: 'Reports & Safety',
  money: 'Money Overview', withdrawals: 'Earner Withdrawals', commissions: 'Commissions', balances: 'Earner Balances', 'pack-sales': 'Pack Sales',
  pricing: 'Coins & Prices', 'earner-pay': 'Earner Pay & Bonuses', 'call-chat-rules': 'Calls & Chat Rules',
  'matching-rules': 'Matchmaking', 'payout-safety': 'Payouts & Safety', flags: 'Feature Switches',
};
const LOADERS = {
  health: loadHealth, logs: loadLogs, errors: loadErrors, 'slow-queries': loadSlowQueries, analytics: loadAnalytics,
  users: loadUsers, earners: loadEarners, reports: loadReports,
  money: loadMoney, withdrawals: loadEW, commissions: loadCW, balances: loadBalances, 'pack-sales': loadPackSales,
  pricing: loadSettings, 'earner-pay': loadSettings, 'call-chat-rules': loadAppSettings,
  'matching-rules': loadAppSettings, 'payout-safety': loadAppSettings, flags: loadFlags,
};

function go(page) {
  if (!PAGE_TITLES[page]) page = 'health';
  document.querySelectorAll('.page').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.page === page));
  document.getElementById('page-' + page).classList.add('active');
  document.getElementById('page-title').textContent = PAGE_TITLES[page];
  document.getElementById('sidebar').classList.remove('open');
  history.replaceState(null, '', '#' + page);
  if (LOADERS[page]) LOADERS[page]();
}

document.querySelectorAll('.nav-item').forEach(btn => btn.addEventListener('click', () => go(btn.dataset.page)));
document.getElementById('menu-btn').onclick = () => document.getElementById('sidebar').classList.toggle('open');

// ─── Helpers ────────────────────────────────────────────────────────────────
function esc(s) {
  return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function fmt(n) { return n == null ? '—' : Number(n).toLocaleString('en-IN'); }
function inr(n) { return n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function ts(v) {
  if (!v) return '—';
  const d = new Date(v);
  return isNaN(d) ? v : d.toLocaleString('en-IN', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', second:'2-digit' });
}
function ms(v) { return v == null ? '—' : v < 1000 ? v + ' ms' : (v / 1000).toFixed(2) + ' s'; }
function uptime(s) {
  if (!s) return '—';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return (d ? d + 'd ' : '') + h + 'h ' + m + 'm';
}
function debounce(fn, delay) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), delay); };
}
function toast(msg, type = 'green') {
  const el = document.createElement('div');
  el.className = 'toast-item ' + type;
  el.textContent = msg;
  document.getElementById('toast').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}
function closeModal() { document.getElementById('modal-overlay').classList.remove('open'); }
function confirm(title, desc, label, btnClass, onConfirm) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-desc').textContent = desc;
  document.getElementById('modal-extra').innerHTML = '';
  const btn = document.getElementById('modal-confirm');
  btn.textContent = label;
  btn.className = 'btn ' + (btnClass || 'btn-primary');
  btn.onclick = onConfirm;
  document.getElementById('modal-overlay').classList.add('open');
}
function promptReason(title, desc, label, btnClass, opts, onConfirm) {
  if (typeof opts === 'function') { onConfirm = opts; opts = {}; }
  opts = opts || {};
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-desc').textContent = desc;
  document.getElementById('modal-extra').innerHTML =
    '<textarea id="modal-reason" rows="3" placeholder="' + esc(opts.placeholder || 'Reason (required, min 3 chars)') + '">' + esc(opts.value || '') + '</textarea>'
    + (opts.checkbox ? '<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--muted);cursor:pointer;user-select:none"><input type="checkbox" id="modal-check" style="width:auto;margin:0">' + esc(opts.checkbox) + '</label>' : '');
  const btn = document.getElementById('modal-confirm');
  btn.textContent = label;
  btn.className = 'btn ' + (btnClass || 'btn-primary');
  btn.onclick = () => {
    const r = document.getElementById('modal-reason').value.trim();
    if (r.length < 3) { toast('Please enter a reason (min 3 characters)', 'red'); return; }
    const checked = opts.checkbox ? Boolean((document.getElementById('modal-check') || {}).checked) : false;
    onConfirm(r, checked);
  };
  document.getElementById('modal-overlay').classList.add('open');
  setTimeout(() => { const ta = document.getElementById('modal-reason'); if (ta) { ta.focus(); ta.select(); } }, 50);
}
function closeDrawer() {
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('drawer-overlay').classList.remove('open');
}
function getPage(key) { return state.pages[key] || 1; }
function renderPager(elId, key, page, total, limit, reload) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  state.pages[key] = currentPage;
  const el = document.getElementById(elId);
  el.innerHTML = '<span>Showing ' + fmt(total) + ' total</span><div class="spacer"></div>'
    + '<button class="btn btn-sm" data-page-action="prev" ' + (currentPage <= 1 ? 'disabled' : '') + '>← Prev</button>'
    + '<span>Page ' + currentPage + ' of ' + totalPages + '</span>'
    + '<button class="btn btn-sm" data-page-action="next" ' + (currentPage >= totalPages ? 'disabled' : '') + '>Next →</button>';

  el.querySelector('[data-page-action="prev"]').addEventListener('click', () => {
    if (currentPage <= 1) return;
    state.pages[key] = currentPage - 1;
    reload();
  });
  el.querySelector('[data-page-action="next"]').addEventListener('click', () => {
    if (currentPage >= totalPages) return;
    state.pages[key] = currentPage + 1;
    reload();
  });
}
function showAlert(id, msg, type = 'red') {
  const area = document.getElementById('alert-area');
  let div = document.getElementById('al-' + id);
  if (!div) {
    div = document.createElement('div');
    div.id = 'al-' + id;
    area.appendChild(div);
  }
  div.className = 'alert alert-' + type;
  div.innerHTML = '<span class="alert-icon">' + (type === 'red' ? '🚨' : '⚠️') + '</span>'
    + '<div class="alert-body">' + esc(msg) + '</div>'
    + '<button class="alert-dismiss" onclick="this.parentElement.remove()">✕</button>';
}

// ─── Whoami & Tiers ──────────────────────────────────────────────────────────
function loadWhoami() {
  api('/api/admin/whoami').then(d => {
    document.getElementById('admin-identity').textContent = d.admin || 'admin';
  }).catch(() => {});
}
function loadTiers() {
  api('/api/admin/earner-tiers').then(d => {
    const sel = document.getElementById('e-tier');
    (d.tiers || []).forEach(t => {
      const o = document.createElement('option');
      o.value = t.key; o.textContent = t.displayName + ' (' + t.key + ')';
      sel.appendChild(o);
    });
  }).catch(() => {});
}

// ─── 1. System Health ────────────────────────────────────────────────────────
function loadHealth() {
  api('/api/admin/marketplace-health').then(h => {
    const dot = document.getElementById('hdr-dot');
    const st = document.getElementById('hdr-status');
    const critical = h.alert_count?.critical || 0;
    const warnings = h.alert_count?.warning || 0;
    const status = critical ? 'critical' : warnings ? 'degraded' : 'ok';
    const realtime = h.realtime || {};
    const funnel = h.funnel || {};
    const calls = h.calls || {};
    const revenue = h.revenue || {};
    const retention = h.retention || {};
    const alerts = h.alerts || [];
    dot.className = 'dot ' + (status === 'ok' ? 'ok' : status === 'degraded' ? 'warn' : 'err');
    st.textContent = status === 'ok' ? 'Healthy' : status === 'degraded' ? 'Degraded' : 'Critical';
    document.getElementById('health-updated').textContent = 'Updated ' + new Date(h.computed_at).toLocaleTimeString('en-IN');

    const existingAlert = document.getElementById('al-health');
    if (alerts.length) {
      showAlert('health', alerts.map(alert => alert.message).join(' · '), critical ? 'red' : 'yellow');
    } else if (existingAlert) {
      existingAlert.remove();
    }

    document.getElementById('health-tiles').innerHTML = [
      { l: 'Online Users', v: fmt(realtime.total_online_users), s: 'Currently connected' },
      { l: 'Available Earners', v: fmt(realtime.total_available_earners), s: 'Across all queues', c: 'green' },
      { l: 'Queued Callers', v: fmt(realtime.total_payer_queue_depth), s: 'Waiting for an earner', c: 'blue' },
      { l: 'Calls (' + (h.window || '24h') + ')', v: fmt(calls.total_calls), s: fmt(calls.billable_calls) + ' billable' },
      { l: 'Gross Revenue (' + (h.window || '24h') + ')', v: inr(revenue.gross_revenue_inr), s: fmt(revenue.total_coins_charged) + ' coins charged', c: 'green' },
      { l: 'Marketplace Alerts', v: fmt(alerts.length), s: critical + ' critical · ' + warnings + ' warnings', c: critical ? 'red' : warnings ? 'yellow' : 'green' },
    ].map(t => '<div class="tile ' + (t.c || '') + '"><div class="tile-label">' + t.l + '</div><div class="tile-value">' + t.v + '</div><div class="tile-sub">' + t.s + '</div></div>').join('');

    document.getElementById('health-infra').innerHTML = '<div class="kv">'
      + '<span class="kv-k">Online users</span><span class="kv-v">' + fmt(realtime.total_online_users) + '</span>'
      + '<span class="kv-k">Available earners</span><span class="kv-v">' + fmt(realtime.total_available_earners) + '</span>'
      + '<span class="kv-k">Suppressed earners</span><span class="kv-v">' + fmt(realtime.earners_suppressed) + '</span>'
      + '<span class="kv-k">Auto-paused earners</span><span class="kv-v">' + fmt(realtime.earners_auto_paused) + '</span>'
      + '</div>';

    document.getElementById('health-mm').innerHTML = '<div class="kv">'
      + '<span class="kv-k">Queued callers</span><span class="kv-v">' + fmt(realtime.total_payer_queue_depth) + '</span>'
      + '<span class="kv-k">Rings initiated</span><span class="kv-v">' + fmt(funnel.rings_initiated) + '</span>'
      + '<span class="kv-k">Calls connected</span><span class="kv-v">' + fmt(funnel.calls_connected) + '</span>'
      + '<span class="kv-k">Ring acceptance</span><span class="kv-v">' + (funnel.ring_acceptance_rate == null ? '—' : (funnel.ring_acceptance_rate * 100).toFixed(1) + '%') + '</span>'
      + '<span class="kv-k">Search latency P90</span><span class="kv-v">' + (funnel.search_latency_seconds?.p90 == null ? '—' : funnel.search_latency_seconds.p90 + ' s') + '</span>'
      + '</div>';

    document.getElementById('health-proc').innerHTML = '<div class="kv">'
      + '<span class="kv-k">Gross revenue</span><span class="kv-v">' + inr(revenue.gross_revenue_inr) + '</span>'
      + '<span class="kv-k">Earner payout</span><span class="kv-v">' + inr(revenue.earner_payout_inr) + '</span>'
      + '<span class="kv-k">Bloop net</span><span class="kv-v">' + inr(revenue.bloop_net_inr) + '</span>'
      + '<span class="kv-k">D7 repeat rate</span><span class="kv-v">' + (retention.d7_repeat_rate == null ? '—' : (retention.d7_repeat_rate * 100).toFixed(1) + '%') + '</span>'
      + '</div>';
  }).catch(e => {
    document.getElementById('hdr-dot').className = 'dot err';
    document.getElementById('hdr-status').textContent = 'Unreachable';
    toast(e.message, 'red');
  });
}
setInterval(() => {
  if (document.getElementById('page-health').classList.contains('active') && document.getElementById('health-auto').checked) loadHealth();
}, 15000);

// ─── 2. Live Logs ────────────────────────────────────────────────────────────
function loadLogs() {
  const lvl = document.getElementById('log-level').value;
  const q = document.getElementById('log-search').value;
  api('/api/debug/snapshot').then(d => {
    const entries = [
      ...(d.http || []).map(e => Object.assign({ category: 'http', level: e.status >= 500 ? 'error' : e.status >= 400 ? 'warn' : 'info', message: e.method + ' ' + e.path + ' → ' + e.status + ' · ' + e.ms + ' ms' }, e)),
      ...(d.db || []).map(e => Object.assign({ category: 'db', level: e.err ? 'error' : 'info', message: (e.tag || 'query') + ' · ' + e.ms + ' ms · ' + (e.err || e.sql) }, e)),
      ...(d.redis || []).map(e => Object.assign({ category: 'redis', level: e.err ? 'error' : 'info', message: e.method + ' ' + e.key + ' · ' + e.ms + ' ms' + (e.err ? ' · ' + e.err : '') }, e)),
      ...(d.socket || []).map(e => Object.assign({ category: 'socket', level: 'info', message: e.event + (e.userId ? ' · user ' + e.userId : '') }, e)),
    ].sort((a, b) => b.ts - a.ts).filter(e =>
      (!lvl || e.level === lvl.toLowerCase()) &&
      (!q || (e.message + ' ' + e.category).toLowerCase().includes(q.toLowerCase()))
    ).slice(0, 200);
    const box = document.getElementById('log-box');
    if (!entries.length) { box.innerHTML = '<div class="empty">No log entries match filter.</div>'; return; }
    box.innerHTML = entries.map(e =>
      '<div class="log-line"><span class="log-ts">' + esc(ts(e.ts)) + '</span>'
      + '<span class="log-lvl ' + esc(e.level) + '">' + esc(e.level) + '</span>'
      + '<span class="log-msg">' + esc(e.message) + '</span></div>'
    ).join('');
    box.scrollTop = box.scrollHeight;
  }).catch(e => {
    document.getElementById('log-box').innerHTML = '<div class="empty">Debug observability is unavailable: ' + esc(e.message) + '</div>';
    document.getElementById('log-auto').checked = false;
  });
}
setInterval(() => {
  if (document.getElementById('page-logs').classList.contains('active') && document.getElementById('log-auto').checked) loadLogs();
}, 5000);

// ─── 3. Error Feed ───────────────────────────────────────────────────────────
function loadErrors() {
  api('/api/debug/snapshot').then(d => {
    const errors = [
      ...(d.http || []).filter(e => e.status >= 400).map(e => Object.assign({ category: 'http', message: e.method + ' ' + e.path, status: e.status }, e)),
      ...(d.db || []).filter(e => e.err).map(e => Object.assign({ category: 'db', message: e.err, status: 'ERR' }, e)),
      ...(d.redis || []).filter(e => e.err).map(e => Object.assign({ category: 'redis', message: e.err, status: 'ERR' }, e)),
    ].sort((a, b) => b.ts - a.ts).slice(0, 100);
    document.getElementById('err-summary').textContent = errors.length + ' error(s) in buffer';
    const b = document.getElementById('badge-err');
    if (errors.length > 0) { b.textContent = errors.length; b.classList.add('show'); }
    else b.classList.remove('show');

    const tbody = document.getElementById('err-tbody');
    if (!errors.length) { tbody.innerHTML = '<tr><td colspan="4"><div class="empty">No errors recorded.</div></td></tr>'; return; }
    tbody.innerHTML = errors.map(e =>
      '<tr><td class="mono" style="white-space:nowrap">' + esc(ts(e.ts)) + '</td>'
      + '<td class="mono">' + esc(e.category === 'http' ? (e.method || '') + ' ' + (e.path || '—') : e.category) + '</td>'
      + '<td><span class="badge badge-red">' + esc(e.status || 'ERR') + '</span></td>'
      + '<td style="max-width:440px;word-break:break-word">' + esc(e.message) + '</td></tr>'
    ).join('');
  }).catch(e => toast(e.message, 'red'));
}

// ─── 3b. Slow Queries ────────────────────────────────────────────────────────
function loadSlowQueries() {
  const minMs = document.getElementById('sq-min-ms').value;
  api('/api/admin/slow-queries?min_ms=' + encodeURIComponent(minMs) + '&limit=100').then(d => {
    const rows = d.queries || [];
    const tbody = document.getElementById('sq-tbody');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="4"><div class="empty">No queries slower than ' + esc(minMs) + 'ms recorded.</div></td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(q =>
      '<tr><td class="mono" style="white-space:nowrap">' + esc(ts(q.ts)) + '</td>'
      + '<td><span class="badge ' + (q.ms > 1000 ? 'badge-red' : q.ms > 500 ? 'badge-yellow' : 'badge-gray') + '">' + fmt(q.ms) + ' ms</span></td>'
      + '<td class="mono" style="max-width:520px;word-break:break-word;font-size:11px">' + esc(q.sql) + '</td>'
      + '<td style="color:var(--red);font-size:11.5px">' + esc(q.err || '—') + '</td></tr>'
    ).join('');
  }).catch(e => toast(e.message, 'red'));
}

// ─── 4. Analytics ────────────────────────────────────────────────────────────
function renderBars(elId, series, valKey, lblKey, cls = '') {
  const el = document.getElementById(elId);
  if (!series || !series.length) { el.innerHTML = '<div class="empty" style="padding:20px">No data</div>'; return; }
  const max = Math.max(...series.map(r => Number(r[valKey]) || 0), 1);
  el.innerHTML = series.map(r => {
    const v = Number(r[valKey]) || 0;
    const pct = Math.max(2, Math.round((v / max) * 100));
    const rawLabel = String(r[lblKey] || '');
    const lbl = rawLabel.length > 10 ? rawLabel.slice(5) : rawLabel;
    return '<div class="bar-col" title="' + esc(r[lblKey]) + ': ' + fmt(v) + '">'
      + '<div class="bar-fill ' + cls + '" style="height:' + pct + '%"></div>'
      + '<div class="bar-lbl">' + esc(lbl) + '</div></div>';
  }).join('');
}

function loadAnalytics() {
  const window = document.getElementById('an-days').value;
  api('/api/admin/marketplace-health?window=' + encodeURIComponent(window)).then(d => {
    const calls = d.calls || {};
    const revenue = d.revenue || {};
    const funnel = d.funnel || {};
    const retention = d.retention || {};
    document.getElementById('an-tiles').innerHTML = [
      { l: 'Gross Revenue (' + window + ')', v: inr(revenue.gross_revenue_inr), s: fmt(revenue.total_coins_charged) + ' coins charged', c: 'green' },
      { l: 'Total Calls', v: fmt(calls.total_calls), s: fmt(calls.billable_calls) + ' billable' },
      { l: 'Active Payers', v: fmt(calls.active_payers), s: fmt(calls.paying_payers) + ' paying' },
      { l: 'Earner Payout', v: inr(revenue.earner_payout_inr), s: 'For calls in selected window' },
      { l: 'Bloop Net', v: inr(revenue.bloop_net_inr), s: revenue.blended_take_rate == null ? 'Take rate unavailable' : (revenue.blended_take_rate * 100).toFixed(1) + '% blended take', c: 'blue' },
      { l: 'D7 Repeat Rate', v: retention.d7_repeat_rate == null ? '—' : (retention.d7_repeat_rate * 100).toFixed(1) + '%', s: fmt(retention.d7_cohort_size) + ' payers in cohort' },
    ].map(x => '<div class="tile ' + (x.c || '') + '"><div class="tile-label">' + x.l + '</div><div class="tile-value">' + x.v + '</div><div class="tile-sub">' + x.s + '</div></div>').join('');

    renderBars('chart-rev', [{ range: window, revenue: revenue.gross_revenue_inr }], 'revenue', 'range', 'green');
    renderBars('chart-calls', [{ range: window, calls: calls.total_calls }], 'calls', 'range');

    document.getElementById('an-funnel').innerHTML = '<div class="kv">'
      + '<span class="kv-k">Rings initiated</span><span class="kv-v">' + fmt(funnel.rings_initiated) + '</span>'
      + '<span class="kv-k">Calls connected</span><span class="kv-v">' + fmt(funnel.calls_connected) + '</span>'
      + '<span class="kv-k">Ring acceptance</span><span class="kv-v">' + (funnel.ring_acceptance_rate == null ? '—' : (funnel.ring_acceptance_rate * 100).toFixed(1) + '%') + '</span>'
      + '<span class="kv-k">Payer abandonment</span><span class="kv-v">' + (funnel.payer_abandonment_rate == null ? '—' : (funnel.payer_abandonment_rate * 100).toFixed(1) + '%') + '</span>'
      + '</div>';

    document.getElementById('an-matching').innerHTML = '<div class="kv">'
      + '<span class="kv-k">Earner declines</span><span class="kv-v">' + fmt(funnel.earner_declines) + '</span>'
      + '<span class="kv-k">Short calls</span><span class="kv-v">' + fmt(calls.short_calls) + '</span>'
      + '<span class="kv-k">Average call duration</span><span class="kv-v">' + fmt(calls.avg_duration_seconds) + ' s</span>'
      + '<span class="kv-k">Search latency P90</span><span class="kv-v">' + (funnel.search_latency_seconds?.p90 == null ? '—' : funnel.search_latency_seconds.p90 + ' s') + '</span>'
      + '<span class="kv-k">Call connect rate</span><span class="kv-v">' + (calls.call_connect_rate == null ? '—' : (calls.call_connect_rate * 100).toFixed(1) + '%') + '</span>'
      + '</div>';
  }).catch(e => toast(e.message, 'red'));
}

// ─── 5. Users ────────────────────────────────────────────────────────────────
function loadUsers() {
  const params = new URLSearchParams({ page: getPage('u'), limit: 25 });
  const q = document.getElementById('u-search').value.trim();
  const st = document.getElementById('u-status').value;
  const role = document.getElementById('u-role').value;
  if (q) params.set('q', q);
  if (st) params.set('status', st);
  if (role) params.set('role', role);

  api('/api/admin/users?' + params).then(d => {
    const users = d.users || [];
    const tbody = document.getElementById('u-tbody');
    if (!users.length) { tbody.innerHTML = '<tr><td colspan="7"><div class="empty">No users found.</div></td></tr>'; return; }
    tbody.innerHTML = users.map(u => {
      const stCls = u.status === 'active' ? 'badge-green' : u.status === 'suspended' ? 'badge-yellow' : 'badge-red';
      const roleCls = u.role === 'admin' ? 'badge-purple' : u.role === 'earner' ? 'badge-blue' : 'badge-gray';
      const banBtn = u.status === 'banned'
        ? '<button class="btn btn-sm btn-success" data-user-action="unban" data-user-id="' + esc(u.id) + '">Unban</button>'
        : '<button class="btn btn-sm btn-danger" data-user-action="ban" data-user-id="' + esc(u.id) + '" data-user-name="' + esc(u.name || u.email || '') + '">Ban</button>';
      return '<tr>'
        + '<td><div style="font-weight:600">' + esc(u.name || 'Unnamed') + '</div><div style="font-size:11.5px;color:var(--muted)">' + esc(u.email || u.phone || u.id) + '</div></td>'
        + '<td><span class="badge ' + roleCls + '">' + esc(u.role) + '</span></td>'
        + '<td><span class="badge ' + stCls + '">' + esc(u.status) + '</span></td>'
        + '<td>' + fmt(u.coin_balance) + '</td>'
        + '<td>' + fmt(u.total_calls) + '</td>'
        + '<td style="color:var(--muted);font-size:12px">' + ts(u.created_at) + '</td>'
        + '<td><div class="btn-row">'
        + '<button class="btn btn-sm" data-user-action="view" data-user-id="' + esc(u.id) + '">View</button>'
        + banBtn
        + '</div></td></tr>';
    }).join('');
    bindUserModerationActions(tbody);
    renderPager('u-pager', 'u', getPage('u'), d.total || 0, 25, loadUsers);
  }).catch(e => toast(e.message, 'red'));
}

function bindUserModerationActions(container) {
  container.querySelectorAll('[data-user-action]').forEach(button => {
    button.addEventListener('click', () => {
      if (button.dataset.userAction === 'view') {
        openUserDrawer(button.dataset.userId);
      } else if (button.dataset.userAction === 'unban') {
        unbanUser(button.dataset.userId);
      } else {
        banUser(button.dataset.userId, button.dataset.userName);
      }
    });
  });
}

function openUserDrawer(id) {
  document.getElementById('drawer-title').textContent = 'User Details';
  document.getElementById('drawer-body').innerHTML = '<div class="loading"><div class="spinner"></div> Loading...</div>';
  document.getElementById('drawer').classList.add('open');
  document.getElementById('drawer-overlay').classList.add('open');

  api('/api/admin/users/' + id).then(d => {
    const u = d.user || d;
    document.getElementById('drawer-title').textContent = u.name || u.email || 'User';
    document.getElementById('drawer-body').innerHTML =
      '<div class="kv">'
      + '<span class="kv-k">User ID</span><span class="kv-v mono">' + esc(u.id) + '</span>'
      + '<span class="kv-k">Email</span><span class="kv-v">' + esc(u.email || '—') + '</span>'
      + '<span class="kv-k">Phone</span><span class="kv-v">' + esc(u.phone || '—') + '</span>'
      + '<span class="kv-k">Role</span><span class="kv-v">' + esc(u.role) + '</span>'
      + '<span class="kv-k">Status</span><span class="kv-v">' + esc(u.status) + '</span>'
      + '<span class="kv-k">Coin Balance</span><span class="kv-v">' + fmt(u.coin_balance) + ' coins</span>'
      + '<span class="kv-k">Joined</span><span class="kv-v">' + ts(u.created_at) + '</span>'
      + (u.ban_reason ? '<span class="kv-k">Ban Reason</span><span class="kv-v" style="color:var(--red)">' + esc(u.ban_reason) + '</span>' : '')
      + '</div>'
      + '<div style="margin-bottom:14px"><div style="font-size:12px;font-weight:600;margin-bottom:8px">Change Role</div>'
      + '<div style="display:flex;gap:8px"><select id="dr-role" style="flex:1">'
      + ['user','earner','admin'].map(r => '<option value="' + r + '"' + (u.role === r ? ' selected' : '') + '>' + r + '</option>').join('')
      + '</select><button class="btn btn-primary btn-sm" onclick="setUserRole(\'' + u.id + '\')">Save</button></div></div>'
      + '<div style="margin-bottom:14px"><div style="font-size:12px;font-weight:600;margin-bottom:8px">Adjust Coins</div>'
      + '<div style="display:flex;gap:8px"><input id="dr-coins" type="number" placeholder="+100 or -50" style="flex:1">'
      + '<button class="btn btn-sm" onclick="adjustCoins(\'' + u.id + '\')">Apply</button></div></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap">'
      + (u.status !== 'banned'
        ? '<button class="btn btn-danger btn-sm" data-user-action="ban" data-user-id="' + esc(u.id) + '" data-user-name="' + esc(u.name || u.email || '') + '">Ban User</button>'
        : '<button class="btn btn-success btn-sm" data-user-action="unban" data-user-id="' + esc(u.id) + '">Unban User</button>')
      + '</div>';
    bindUserModerationActions(document.getElementById('drawer-body'));
  }).catch(e => { document.getElementById('drawer-body').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}

function setUserRole(id) {
  const role = document.getElementById('dr-role').value;
  promptReason('Change User Role to "' + role + '"', 'Role changes are logged in the admin audit trail.', 'Update Role', 'btn-primary', reason => {
    api('/api/admin/users/' + id + '/role', { method: 'PATCH', body: { role, reason } })
      .then(() => { closeModal(); toast('Role updated'); loadUsers(); openUserDrawer(id); })
      .catch(e => toast(e.message, 'red'));
  });
}

function adjustCoins(id) {
  const delta = Number(document.getElementById('dr-coins').value);
  if (!delta || isNaN(delta)) { toast('Enter a non-zero coin delta', 'red'); return; }
  promptReason((delta > 0 ? 'Credit ' : 'Debit ') + Math.abs(delta) + ' Coins', 'This adjustment will immediately update the user\'s coin balance.', 'Apply Adjustment', 'btn-primary', reason => {
    api('/api/admin/users/' + id + '/coins', { method: 'POST', body: { delta, reason } })
      .then(() => { closeModal(); toast('Coins adjusted'); loadUsers(); openUserDrawer(id); })
      .catch(e => toast(e.message, 'red'));
  });
}

function banUser(id, name) {
  promptReason('Ban ' + (name || 'User'), 'The user will be immediately logged out and blocked from accessing Bloop.', 'Ban User', 'btn-danger', reason => {
    api('/api/admin/users/' + id + '/ban', { method: 'PATCH', body: { action: 'ban' ,reason } })
      .then(() => { closeModal(); closeDrawer(); toast('User banned'); loadUsers(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function unbanUser(id) {
  promptReason('Unban User', 'Restore account access for this user.', 'Unban', 'btn-success', reason => {
    api('/api/admin/users/' + id + '/ban', { method: 'PATCH', body: { action: 'unban', reason } })
      .then(() => { closeModal(); closeDrawer(); toast('User unbanned'); loadUsers(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function exportUsers() {
  const a = document.createElement('a');
  fetch('/api/admin/users/export.csv', { headers: { 'Authorization': AUTH } })
    .then(r => r.blob()).then(b => { a.href = URL.createObjectURL(b); a.download = 'users.csv'; a.click(); });
}

// ─── 6. Earners ──────────────────────────────────────────────────────────────
function loadEarners() {
  const params = new URLSearchParams({ page: getPage('e'), limit: 25 });
  const q = document.getElementById('e-search').value.trim();
  const kyc = document.getElementById('e-kyc').value;
  const tier = document.getElementById('e-tier').value;
  const online = document.getElementById('e-online').value;
  if (q) params.set('q', q);
  if (kyc) params.set('kyc_status', kyc);
  if (tier) params.set('tier', tier);
  if (online) params.set('online', online);

  api('/api/admin/earners?' + params).then(d => {
    const earners = d.earners || [];
    const tbody = document.getElementById('e-tbody');
    if (!earners.length) { tbody.innerHTML = '<tr><td colspan="7"><div class="empty">No earners found.</div></td></tr>'; return; }
    tbody.innerHTML = earners.map(e => {
      const kycCls = e.kyc_status === 'verified' ? 'badge-green' : e.kyc_status === 'pending' ? 'badge-yellow' : e.kyc_status === 'rejected' ? 'badge-red' : 'badge-gray';
      return '<tr>'
        + '<td><div style="font-weight:600">' + esc(e.name || 'Unnamed') + '</div><div style="font-size:11.5px;color:var(--muted)">' + esc(e.email || e.user_id) + '</div></td>'
        + '<td><span class="badge badge-purple">' + esc(e.tier || '—') + '</span></td>'
        + '<td><span class="badge ' + kycCls + '">' + esc(e.kyc_status || 'none') + '</span></td>'
        + '<td>' + (e.is_online ? '<span class="badge badge-green">● Online</span>' : '<span style="color:var(--muted)">Offline</span>') + '</td>'
        + '<td>' + fmt(e.total_calls) + '</td>'
        + '<td>' + inr((e.total_earned_paise || 0) / 100) + '</td>'
        + '<td><div class="btn-row">'
        + (e.kyc_status === 'pending' ? '<button class="btn btn-sm btn-success" onclick="reviewKyc(\'' + e.user_id + '\',\'verified\')">Approve KYC</button><button class="btn btn-sm btn-danger" onclick="reviewKyc(\'' + e.user_id + '\',\'rejected\')">Reject</button>' : '')
        + '<button class="btn btn-sm" onclick="overrideTier(\'' + e.user_id + '\',\'' + esc(e.name || '') + '\',\'' + esc(e.tier || '') + '\')">Tier</button>'
        + '</div></td></tr>';
    }).join('');
    renderPager('e-pager', 'e', getPage('e'), d.total || 0, 25, loadEarners);
  }).catch(e => toast(e.message, 'red'));
}

function reviewKyc(userId, status) {
  if (status === 'verified') {
    confirm('Approve KYC', 'Mark this earner\'s KYC as verified so they can request payouts?', 'Approve KYC', 'btn-success', () => {
      api('/api/admin/earners/' + userId + '/kyc', { method: 'PATCH', body: { action: 'approve', note: 'KYC approved by admin' } })
        .then(() => { closeModal(); toast('KYC approved'); loadEarners(); loadHealth(); })
        .catch(e => toast(e.message, 'red'));
    });
  } else {
    promptReason('Reject KYC', 'Explain what is missing or invalid so the earner can resubmit.', 'Reject KYC', 'btn-danger', reason => {
      api('/api/admin/earners/' + userId + '/kyc', { method: 'PATCH', body: { action: 'rejected', note: reason } })
        .then(() => { closeModal(); toast('KYC rejected'); loadEarners(); })
        .catch(e => toast(e.message, 'red'));
    });
  }
}

function overrideTier(userId, name, currentTier) {
  const opts = Array.from(document.getElementById('e-tier').options).filter(o => o.value);
  document.getElementById('modal-title').textContent = 'Set Tier for ' + (name || 'Earner');
  document.getElementById('modal-desc').textContent = 'Current tier: ' + (currentTier || 'none');
  document.getElementById('modal-extra').innerHTML =
    '<select id="modal-tier" style="width:100%;margin-bottom:10px">'
    + opts.map(o => '<option value="' + esc(o.value) + '"' + (o.value === currentTier ? ' selected' : '') + '>' + esc(o.textContent) + '</option>').join('')
    + '</select><textarea id="modal-reason" rows="2" placeholder="Reason for tier override (required)"></textarea>';
  const btn = document.getElementById('modal-confirm');
  btn.textContent = 'Update Tier'; btn.className = 'btn btn-primary';
  btn.onclick = () => {
    const tier = document.getElementById('modal-tier').value;
    const reason = document.getElementById('modal-reason').value.trim();
    if (reason.length < 3) { toast('Reason required', 'red'); return; }
    api('/api/admin/earners/' + userId + '/tier', { method: 'PATCH', body: { tier, reason } })
      .then(() => { closeModal(); toast('Tier updated to ' + tier); loadEarners(); })
      .catch(e => toast(e.message, 'red'));
  };
  document.getElementById('modal-overlay').classList.add('open');
}

// ─── 8. Earner Withdrawals ───────────────────────────────────────────────────
function loadEW() {
  const params = new URLSearchParams({ page: getPage('ew'), limit: 25 });
  const st = document.getElementById('ew-status').value;
  if (st) params.set('status', st);

  api('/api/admin/withdrawals?' + params).then(d => {
    const list = d.withdrawals || [];
    const tbody = document.getElementById('ew-tbody');
    const b = document.getElementById('badge-ew');
    if (st === 'pending' && d.total > 0) { b.textContent = d.total; b.classList.add('show'); }
    else if (st === 'pending') b.classList.remove('show');

    if (!list.length) { tbody.innerHTML = '<tr><td colspan="9"><div class="empty">No withdrawals in this state.</div></td></tr>'; return; }
    tbody.innerHTML = list.map(w => {
      const stCls = w.status === 'paid' ? 'badge-green' : w.status === 'pending' ? 'badge-yellow' : w.status === 'processing' ? 'badge-blue' : 'badge-red';
      return '<tr>'
        + '<td class="mono">' + esc(String(w.id).slice(0,8)) + '</td>'
        + '<td><div style="font-weight:600">' + esc(w.earner_name || '—') + '</div><div style="font-size:11px;color:var(--muted)">' + esc(w.upi_id || w.bank_account || '') + '</div></td>'
        + '<td>' + inr((w.gross_paise || 0) / 100) + '</td>'
        + '<td style="color:var(--muted)">' + inr((w.fee_paise || 0) / 100) + '</td>'
        + '<td style="color:var(--muted)">' + inr((w.tds_paise || 0) / 100) + '</td>'
        + '<td style="font-weight:700">' + inr((w.net_paise || 0) / 100) + '</td>'
        + '<td><span class="badge ' + stCls + '">' + esc(w.status) + '</span></td>'
        + '<td style="font-size:12px;color:var(--muted)">' + ts(w.created_at) + '</td>'
        + '<td><div class="btn-row">'
        + (w.status === 'pending' ? '<button class="btn btn-sm btn-success" onclick="approveEW(\'' + w.id + '\',' + (w.net_paise||0) + ')">Approve</button><button class="btn btn-sm btn-danger" onclick="rejectEW(\'' + w.id + '\')">Reject</button>' : '')
        + (w.status === 'processing' ? '        <button class="btn btn-sm btn-warn" onclick="retryEW(\'' + w.id + '\')">Check Status</button>' : '')
        + '</div></td></tr>';
    }).join('');
    renderPager('ew-pager', 'ew', getPage('ew'), d.total || 0, 25, loadEW);
  }).catch(e => toast(e.message, 'red'));
}

function approveEW(id, netPaise) {
  confirm('Approve & Send Payout', 'Initiate RazorpayX payout of ' + inr(netPaise / 100) + ' to this earner?', 'Send Payout', 'btn-success', () => {
    api('/api/admin/withdrawals/' + id + '/approve', { method: 'POST', body: { reason: 'Approved by admin' } })
      .then(() => { closeModal(); toast('Payout initiated'); loadEW(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function rejectEW(id) {
  promptReason('Reject Withdrawal', 'The requested amount will be refunded back to the earner\'s balance.', 'Reject & Refund', 'btn-danger', reason => {
    api('/api/admin/withdrawals/' + id + '/reject', { method: 'POST', body: { reason } })
      .then(() => { closeModal(); toast('Withdrawal rejected & refunded'); loadEW(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function retryEW(id) {
  confirm('Check Payout Status', 'Query RazorpayX and reconcile this payout status?', 'Check Status', 'btn-warn', () => {
    api('/api/admin/withdrawals/' + id + '/sync-status', { method: 'POST' })
      .then(() => { closeModal(); toast('Payout status checked'); loadEW(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function exportEW() {
  const a = document.createElement('a');
  fetch('/api/admin/withdrawals/export.csv', { headers: { 'Authorization': AUTH } })
    .then(r => r.blob()).then(b => { a.href = URL.createObjectURL(b); a.download = 'withdrawals.csv'; a.click(); });
}

// ─── 9. Commission Withdrawals ───────────────────────────────────────────────
function loadCW() {
  const params = new URLSearchParams({ page: getPage('cw'), limit: 25 });
  const st = document.getElementById('cw-status').value;
  if (st) params.set('status', st);

  api('/api/admin/commission-withdrawals?' + params).then(d => {
    const list = d.withdrawals || [];
    const tbody = document.getElementById('cw-tbody');
    const b = document.getElementById('badge-cw');
    if (st === 'pending' && d.total > 0) { b.textContent = d.total; b.classList.add('show'); }
    else if (st === 'pending') b.classList.remove('show');

    if (!list.length) { tbody.innerHTML = '<tr><td colspan="8"><div class="empty">No commission withdrawals in this state.</div></td></tr>'; return; }
    tbody.innerHTML = list.map(w => {
      const stCls = w.status === 'paid' ? 'badge-green' : w.status === 'pending' ? 'badge-yellow' : 'badge-red';
      return '<tr>'
        + '<td class="mono">' + esc(String(w.id).slice(0,8)) + '</td>'
        + '<td><div style="font-weight:600">' + esc(w.referrer_name || '—') + '</div><div style="font-size:11px;color:var(--muted)">' + esc(w.upi_id || '') + '</div></td>'
        + '<td>' + inr((w.gross_paise || 0) / 100) + '</td>'
        + '<td style="color:var(--muted)">' + inr((w.tds_paise || 0) / 100) + '</td>'
        + '<td style="font-weight:700">' + inr((w.net_paise || 0) / 100) + '</td>'
        + '<td><span class="badge ' + stCls + '">' + esc(w.status) + '</span></td>'
        + '<td style="font-size:12px;color:var(--muted)">' + ts(w.created_at) + '</td>'
        + '<td><div class="btn-row">'
        + (w.status === 'pending' ? '<button class="btn btn-sm btn-success" onclick="approveCW(\'' + w.id + '\',' + (w.net_paise||0) + ')">Approve</button><button class="btn btn-sm btn-danger" onclick="rejectCW(\'' + w.id + '\')">Reject</button>' : '')
        + '</div></td></tr>';
    }).join('');
    renderPager('cw-pager', 'cw', getPage('cw'), d.total || 0, 25, loadCW);
  }).catch(e => toast(e.message, 'red'));
}

function approveCW(id, netPaise) {
  confirm('Approve Commission Payout', 'Send ' + inr(netPaise / 100) + ' commission payout?', 'Approve', 'btn-success', () => {
    api('/api/admin/commission-withdrawals/' + id + '/approve', { method: 'POST', body: { reason: 'Approved by admin' } })
      .then(() => { closeModal(); toast('Commission payout initiated'); loadCW(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function rejectCW(id) {
  promptReason('Reject Commission Withdrawal', 'Refund commission balance to referrer?', 'Reject', 'btn-danger', reason => {
    api('/api/admin/commission-withdrawals/' + id + '/reject', { method: 'POST', body: { reason } })
      .then(() => { closeModal(); toast('Rejected'); loadCW(); })
      .catch(e => toast(e.message, 'red'));
  });
}

// ─── 9b. Earner Balances & Stuck Withdrawals ─────────────────────────────────
function loadBalances() {
  loadStuckWithdrawals();
  loadEarnerPayouts();
}

function loadStuckWithdrawals() {
  api('/api/admin/earners/payouts/stuck').then(d => {
    const stuck = d.stuck || [];
    const wrap = document.getElementById('ep-stuck-wrap');
    if (!stuck.length) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = '<div class="card" style="border-color:rgba(234,179,8,.4)">'
      + '<div class="card-head"><span class="card-title" style="color:var(--yellow)">⚠️ Stuck Withdrawals (' + stuck.length + ')</span><span class="card-sub">Pending or processing for more than ' + fmt(d.thresholdHours) + ' hours</span></div>'
      + '<div class="tbl-wrap"><table><thead><tr><th>ID</th><th>Earner</th><th>Net</th><th>Stuck Since</th><th>Actions</th></tr></thead><tbody>'
      + stuck.map(w => '<tr><td class="mono">' + esc(String(w.id).slice(0,8)) + '</td>'
        + '<td>' + esc(w.earner_name || '—') + '</td>'
        + '<td>' + inr((w.amount_paise || 0) / 100) + '</td>'
        + '<td>' + ts(w.created_at) + '</td>'
        + '<td><div class="btn-row">'
        + '<button class="btn btn-sm btn-warn" onclick="retryEW(\'' + w.id + '\');setTimeout(loadStuckWithdrawals,1000)">Check Status</button>'
        + '<button class="btn btn-sm btn-danger" onclick="failStuckEW(\'' + w.id + '\')">Mark Failed &amp; Refund</button>'
        + '</div></td></tr>').join('')
      + '</tbody></table></div></div>';
  }).catch(e => toast(e.message, 'red'));
}

function failStuckEW(id) {
  promptReason('Mark Stuck Withdrawal Failed', 'Marks the payout failed and restores the earner\'s balance.', 'Mark Failed', 'btn-danger', reason => {
    api('/api/admin/withdrawals/' + id + '/mark-failed', { method: 'PATCH', body: { reason } })
      .then(() => { closeModal(); toast('Marked failed & refunded'); loadStuckWithdrawals(); loadEarnerPayouts(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function loadEarnerPayouts() {
  const params = new URLSearchParams({ page: getPage('ep'), limit: 25 });
  const q = document.getElementById('ep-search').value.trim();
  const tier = document.getElementById('ep-tier-filter').value;
  const minV = document.getElementById('ep-min-value').value;
  if (q) params.set('search', q);
  if (tier) params.set('tier', tier);
  if (minV) params.set('minUnpaidPaise', minV);

  api('/api/admin/earners/payouts?' + params).then(d => {
    const rows = d.earners || [];
    const tbody = document.getElementById('ep-tbody');
    if (!rows.length) { tbody.innerHTML = '<tr><td colspan="7"><div class="empty">No earner balances found.</div></td></tr>'; return; }
    tbody.innerHTML = rows.map(r =>
      '<tr><td><div style="font-weight:600">' + esc(r.name || 'Unnamed') + '</div><div style="font-size:11px;color:var(--muted)">' + esc(r.email || r.uuid) + '</div></td>'
      + '<td><span class="badge badge-purple">' + esc(r.earner_tier || '—') + '</span></td>'
      + '<td>' + fmt(r.unpaid_audio_minutes) + ' min</td>'
      + '<td>' + fmt(r.unpaid_video_minutes) + ' min</td>'
      + '<td style="font-weight:700">' + inr((r.estimated_value_paise || 0) / 100) + '</td>'
      + '<td style="font-size:12px;color:var(--muted)">' + (r.last_withdrawal_at ? ts(r.last_withdrawal_at) : 'Never') + '</td>'
      + '<td><button class="btn btn-sm" onclick="openEarnerPayoutHistory(\'' + r.uuid + '\',\'' + esc(r.name || '') + '\')">History</button></td></tr>'
    ).join('');
    renderPager('ep-pager', 'ep', getPage('ep'), d.pagination?.total || 0, 25, loadEarnerPayouts);
  }).catch(e => toast(e.message, 'red'));
}

function openEarnerPayoutHistory(userId, name) {
  document.getElementById('drawer-title').textContent = (name || 'Earner') + ' — Payout History';
  document.getElementById('drawer-body').innerHTML = '<div class="loading"><div class="spinner"></div> Loading...</div>';
  document.getElementById('drawer').classList.add('open');
  document.getElementById('drawer-overlay').classList.add('open');

  api('/api/admin/earners/' + encodeURIComponent(userId) + '/payout').then(d => {
    const list = d.withdrawals || [];
    if (!list.length) { document.getElementById('drawer-body').innerHTML = '<div class="empty">No payouts yet.</div>'; return; }
    document.getElementById('drawer-body').innerHTML = list.map(w =>
      '<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">'
      + '<div><div style="font-weight:600">' + inr(w.amount_inr ?? (w.amount_paise || 0) / 100) + ' <span class="badge badge-gray">' + esc(w.status) + '</span></div>'
      + '<div style="font-size:11.5px;color:var(--muted)">' + ts(w.created_at) + '</div></div>'
      + '<div class="mono" style="color:var(--muted)">' + esc(String(w.id).slice(0,8)) + '</div></div>'
    ).join('');
  }).catch(e => { document.getElementById('drawer-body').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}

// ─── 15. Feature Switches ────────────────────────────────────────────────────
const FLAG_GROUPS = [
  { id: 'matchmaking', title: 'Matchmaking & Call Flow', desc: 'How callers are paired with earners and how calls connect' },
  { id: 'pricing', title: 'Pricing, Surge & Happy Hour', desc: 'Dynamic coin pricing, busy-hour multipliers, and earner boosts' },
  { id: 'payouts', title: 'Payouts, KYC & Compliance', desc: 'Auto-approvals, RazorpayX payouts, TDS, and PMLA checks' },
  { id: 'safety', title: 'Safety & Moderation', desc: 'Reporting queues, gender verification, and automated bans' },
  { id: 'features', title: 'Product Features', desc: 'Chat, live photos, referrals, and notifications' },
];

const FLAG_INFO = {
  MATCHMAKING_V2: { group: 'matchmaking', label: 'Smarter Matchmaking (v2)', desc: 'Uses quality priors, recency fairness, and exploration weights when ranking online earners.' },
  FAST_RING_GROUP: { group: 'matchmaking', label: 'Simultaneous Ring Groups', desc: 'Rings top N matching earners in parallel instead of sequentially.' },
  SURGE_PRICING_ENABLED: { group: 'pricing', label: 'Automatic Busy-Hour Surge', desc: 'Applies surge coin rates when caller demand exceeds available earners.' },
  PEAK_PRICE_BOOST_ENABLED: { group: 'pricing', label: 'Scheduled Evening Price Boost', desc: 'Multiplies caller coin prices during configured IST peak windows.' },
  HAPPY_HOUR_BOOST_ENABLED: { group: 'pricing', label: 'Happy-Hour Earner Pay Boost', desc: 'Increases per-minute earner payouts during configured IST windows.' },
  AUTO_APPROVE_WITHDRAWALS: { group: 'payouts', label: 'Auto-Approve Small Withdrawals', desc: 'Automatically dispatches payouts below the auto-approval paise threshold.' },
  RAZORPAYX_LIVE_PAYOUTS: { group: 'payouts', label: 'Live RazorpayX Payouts', desc: 'Sends real bank/UPI transfers via RazorpayX. Off = dry-run simulation.', restart: true },
  TDS_DEDUCTION_ENABLED: { group: 'payouts', label: 'TDS Tax Deduction', desc: 'Deducts applicable TDS percentage on earner and commission withdrawals.' },
  PMLA_SINGLE_PAYER_CHECK: { group: 'payouts', label: 'Single-Payer Concentration Check', desc: 'Flags withdrawals when a single caller accounts for a high share of earnings.' },
  GENDER_CHECK_ENABLED: { group: 'safety', label: 'Caller Gender Verification Reports', desc: 'Allows callers to flag mismatched earner gender and triggers review queue.' },
  PHOTO_MODERATION_ENABLED: { group: 'safety', label: 'Profile Photo Reporting', desc: 'Enables users to report inappropriate profile photos for admin review.' },
  FREE_CHAT_ENABLED: { group: 'features', label: 'Free Intro Chat Messages', desc: 'Grants new caller–earner pairs a limited free message allowance.' },
  LIVE_PHOTOS_ENABLED: { group: 'features', label: 'In-Chat Live Photos', desc: 'Allows earners to send paid live/view-once photos inside chat.' },
  REFERRAL_COMMISSIONS_ENABLED: { group: 'features', label: 'Referrer Commission Program', desc: 'Credits referrers a percentage share when referred users spend coins.' },
};

let ALL_FLAGS = [];

function loadFlags() {
  api('/api/admin/flags').then(d => {
    ALL_FLAGS = d.flags || [];
    renderFlags(document.getElementById('flags-search').value);
  }).catch(e => toast(e.message, 'red'));
}

function filterFlags(q) {
  renderFlags(q);
}

function renderFlags(query = '') {
  const q = query.trim().toLowerCase();
  const tbody = document.getElementById('flags-tbody');
  const filtered = ALL_FLAGS.filter(f => {
    const info = FLAG_INFO[f.key] || {};
    return !q || f.key.toLowerCase().includes(q)
      || (info.label || '').toLowerCase().includes(q)
      || (info.desc || f.description || '').toLowerCase().includes(q);
  });

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5"><div class="empty">No matching feature switches.</div></td></tr>';
    return;
  }

  const grouped = {};
  FLAG_GROUPS.forEach(g => grouped[g.id] = []);
  grouped.other = [];

  filtered.forEach(f => {
    const gid = (FLAG_INFO[f.key] && FLAG_INFO[f.key].group) || 'other';
    (grouped[gid] || grouped.other).push(f);
  });

  const groupsToShow = [...FLAG_GROUPS, { id: 'other', title: 'Other Switches', desc: 'Additional runtime flags' }];
  let html = '';
  groupsToShow.forEach(g => {
    const list = grouped[g.id];
    if (!list || !list.length) return;
    html += '<tr class="flag-group-row"><td colspan="5">' + esc(g.title) + '<span>' + esc(g.desc) + '</span></td></tr>';
    list.forEach(f => {
      const info = FLAG_INFO[f.key] || {};
      const value = f.liveValue;
      const overridden = f.isOverridden;
      const isBool = typeof value === 'boolean';
      const curBadge = isBool
          ? (value ? '<span class="badge badge-green">ON</span>' : '<span class="badge badge-gray">OFF</span>')
          : '<span class="badge badge-blue">' + esc(value) + '</span>';
      const control = isBool
          ? '<button class="btn btn-sm ' + (value ? 'btn-danger' : 'btn-success') + '" onclick="toggleFlag(\'' + esc(f.key) + '\',' + (!value) + ')">Turn ' + (value ? 'OFF' : 'ON') + '</button>'
          : '<div style="display:flex;gap:5px"><input id="fl-val-' + esc(f.key) + '" value="' + esc(value) + '" style="width:90px"><button class="btn btn-sm btn-primary" onclick="saveFlagVal(\'' + esc(f.key) + '\')">Save</button></div>';
        const resetBtn = overridden
        ? '<button class="btn btn-sm" title="Reset to default" onclick="resetFlag(\'' + esc(f.key) + '\')">Reset</button>'
        : '';
      html += '<tr>'
        + '<td><div class="flag-name">' + esc(info.label || f.key)
        + (info.restart ? '<span class="badge badge-yellow">needs restart</span>' : '')
        + (overridden ? '<span class="badge badge-purple">overridden</span>' : '')
        + '</div><div class="flag-key mono">' + esc(f.key) + '</div></td>'
        + '<td>' + curBadge + '</td>'
        + '<td style="font-size:12px;color:var(--muted);max-width:340px">' + esc(info.desc || f.description || '—') + '</td>'
        + '<td>' + control + '</td>'
        + '<td>' + resetBtn + '</td>'
        + '</tr>';
    });
  });
  tbody.innerHTML = html;
}

function toggleFlag(key, nextVal) {
  promptReason('Turn ' + key + ' ' + (nextVal ? 'ON' : 'OFF'), 'This change takes effect immediately across running workers.', 'Apply Change', 'btn-primary', reason => {
    api('/api/admin/flags/' + encodeURIComponent(key), { method: 'PATCH', body: { value: nextVal, reason } })
      .then(() => { closeModal(); toast(key + ' set to ' + (nextVal ? 'ON' : 'OFF')); loadFlags(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function saveFlagVal(key) {
  const raw = document.getElementById('fl-val-' + key).value;
  const val = !isNaN(raw) && raw.trim() !== '' ? Number(raw) : raw;
  promptReason('Update ' + key, 'Set new value: ' + val, 'Save Flag', 'btn-primary', reason => {
    api('/api/admin/flags/' + encodeURIComponent(key), { method: 'PATCH', body: { value: val, reason } })
      .then(() => { closeModal(); toast(key + ' updated'); loadFlags(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function resetFlag(key) {
  promptReason('Reset ' + key + ' to Default', 'Removes the runtime override and restores the environment/code default.', 'Reset Flag', 'btn-warn', reason => {
    api('/api/admin/flags/' + encodeURIComponent(key), { method: 'DELETE', body: { reason } })
      .then(() => { closeModal(); toast(key + ' reset to default'); loadFlags(); })
      .catch(e => toast(e.message, 'red'));
  });
}

// ─── 10-14. App Settings & Pricing Config ────────────────────────────────────
const AS_GROUPS = {
  'coin-value': [
    { key: 'COIN_VALUE_INR', label: '1 Coin Value (INR)', hint: 'Used for revenue/liability accounting & pack summary', step: '0.01' },
    { key: 'MIN_COIN_PURCHASE_INR', label: 'Minimum Top-Up (INR)', hint: 'Lowest allowed recharge order' },
  ],
  'coin-expiry': [
    { key: 'COIN_EXPIRY_DAYS', label: 'Purchased Coin Expiry (days)', hint: '0 = coins never expire' },
    { key: 'BONUS_COIN_EXPIRY_DAYS', label: 'Promotional / Bonus Coin Expiry (days)', hint: 'Expiry for referral & welcome coins' },
  ],
  'wallet': [
    { key: 'MAX_WALLET_COINS', label: 'Max Wallet Coin Cap', hint: 'Maximum coin balance a single user can hold' },
  ],
  'equal-pay': [
    { key: 'EQUAL_BASE_PAY_ENABLED', label: 'Equal Base Pay Mode (1/0)', hint: '1 = all earners get flat starter rates regardless of tier' },
    { key: 'EQUAL_BASE_AUDIO_PAISE', label: 'Flat Audio Rate (paise/min)', hint: 'Used when Equal Base Pay Mode = 1' },
    { key: 'EQUAL_BASE_VIDEO_PAISE', label: 'Flat Video Rate (paise/min)', hint: 'Used when Equal Base Pay Mode = 1' },
  ],
  'tier-rules': [
    { key: 'TIER_EVAL_WINDOW_DAYS', label: 'Tier Evaluation Window (days)', hint: 'Rolling window for qualifying call minutes' },
    { key: 'TIER_GRACE_DAYS', label: 'Tier Downgrade Grace Period (days)', hint: 'Days before dropping a tier when minutes dip' },
  ],
  'weekly-bonus': [
    { key: 'WEEKLY_MILESTONE_1_CALLS', label: 'Milestone 1 — Calls Target', hint: 'Qualifying calls in a week' },
    { key: 'WEEKLY_MILESTONE_1_PAISE', label: 'Milestone 1 — Bonus (paise)', hint: 'Paid on reaching Milestone 1' },
    { key: 'WEEKLY_MILESTONE_2_CALLS', label: 'Milestone 2 — Calls Target', hint: 'Qualifying calls in a week' },
    { key: 'WEEKLY_MILESTONE_2_PAISE', label: 'Milestone 2 — Bonus (paise)', hint: 'Paid on reaching Milestone 2' },
    { key: 'WEEKLY_MILESTONE_3_CALLS', label: 'Milestone 3 — Calls Target', hint: 'Qualifying calls in a week' },
    { key: 'WEEKLY_MILESTONE_3_PAISE', label: 'Milestone 3 — Bonus (paise)', hint: 'Paid on reaching Milestone 3' },
  ],
  'bloop-cut': [
    { key: 'PLATFORM_COMMISSION_PCT', label: 'Bloop Platform Cut (%)', hint: 'Share retained by Bloop on gross call spend', step: '0.1' },
    { key: 'GST_ON_COIN_PACKS_PCT', label: 'GST Included in Coin Packs (%)', hint: 'Tax rate backed out of gross pack receipts', step: '0.1' },
  ],
  'commission-policy': [
    { key: 'REFERRAL_COMMISSION_DAYS', label: 'Commission Earning Window (days)', hint: 'Days after signup that a referred user generates commission' },
    { key: 'MIN_COMMISSION_WITHDRAWAL_PAISE', label: 'Min Commission Withdrawal (paise)', hint: 'Minimum balance required to cash out commissions' },
  ],
  'call-billing': [
    { key: 'FREE_CALL_GRACE_SECONDS', label: 'Free Grace Period (seconds)', hint: 'Calls shorter than this are not billed' },
    { key: 'MIN_TIER_QUALIFYING_SECONDS', label: 'Min Qualifying Call Length (seconds)', hint: 'Minimum duration to count toward tier & weekly milestones' },
    { key: 'MAX_CALL_DURATION_MINUTES', label: 'Max Single Call Duration (minutes)', hint: 'Hard auto-disconnect limit' },
  ],
  'coin-gates': [
    { key: 'MIN_COINS_AUDIO_CALL', label: 'Min Coins to Start Audio Call', hint: 'Caller balance required to enter audio queue' },
    { key: 'MIN_COINS_VIDEO_CALL', label: 'Min Coins to Start Video Call', hint: 'Caller balance required to enter video queue' },
    { key: 'MESSAGES_BEFORE_CALL_UNLOCK', label: 'Chat Messages Before Call Unlock', hint: '0 = immediate calling allowed' },
    { key: 'MESSAGES_BEFORE_CAMERA_UNLOCK', label: 'Chat Messages Before Video Camera Unlock', hint: '0 = immediate video allowed' },
  ],
  'chat-pricing': [
    { key: 'PAID_CHAT_BUNDLE_COINS', label: 'Paid Chat Bundle Cost (coins)', hint: 'Coins charged to unlock a paid chat message pack' },
    { key: 'PAID_CHAT_BUNDLE_MESSAGES', label: 'Messages per Paid Bundle', hint: 'Number of messages unlocked per bundle' },
    { key: 'VIP_MESSAGE_COINS', label: 'VIP Priority Message Cost (coins)', hint: 'Coins for highlighted priority message' },
  ],
  'free-chat': [
    { key: 'FREE_CHAT_MESSAGES_PER_PAIR', label: 'Free Messages per Pair', hint: 'Initial free messages between a caller and earner' },
    { key: 'FREE_CHAT_WINDOW_HOURS', label: 'Free Chat Window (hours)', hint: 'Hours after first message before free chat expires' },
  ],
  'live-photo': [
    { key: 'LIVE_PHOTO_PRICE_COINS', label: 'Live Photo Unlock Cost (coins)', hint: 'Coins caller pays to view an earner live photo' },
    { key: 'LIVE_PHOTO_EARNER_PAISE', label: 'Earner Share per Live Photo (paise)', hint: 'Credited to earner when unlocked' },
  ],
  'matching': [
    { key: 'RING_GROUP_SIZE', label: 'Ring Group Size', hint: 'Number of earners rung simultaneously' },
    { key: 'RING_TIMEOUT_SECONDS', label: 'Ring Timeout (seconds)', hint: 'Seconds before moving to next ring batch' },
    { key: 'SEARCH_TIMEOUT_SECONDS', label: 'Caller Search Timeout (seconds)', hint: 'Max wait time before returning no-match' },
    { key: 'EARNER_COOLDOWN_SECONDS', label: 'Post-Call Rest Break (seconds)', hint: 'Cooldown before an earner receives the next ring' },
    { key: 'MAX_CONSECUTIVE_MISSES', label: 'Max Missed Rings Before Auto-Offline', hint: 'Sets unresponsive earner offline automatically' },
  ],
  'matching-v2': [
    { key: 'MM_V2_QUALITY_WEIGHT', label: 'Quality Score Weight', hint: '0–1 weight on earner rating & completion rate', step: '0.05' },
    { key: 'MM_V2_FAIRNESS_WEIGHT', label: 'Idle Fairness Weight', hint: '0–1 boost for earners waiting longest since last call', step: '0.05' },
    { key: 'MM_V2_EXPLORATION_PCT', label: 'New-Earner Exploration (%)', hint: 'Share of traffic routed to newer earners for calibration' },
  ],
  'withdrawal': [
    { key: 'MIN_WITHDRAWAL_PAISE', label: 'Minimum Withdrawal (paise)', hint: 'Lowest payout an earner can request' },
    { key: 'MAX_DAILY_WITHDRAWAL_PAISE', label: 'Max Daily Withdrawal (paise)', hint: '24h cumulative cap per earner' },
    { key: 'AUTO_APPROVE_MAX_PAISE', label: 'Auto-Approve Threshold (paise)', hint: 'Requests up to this amount auto-dispatch when enabled' },
    { key: 'WITHDRAWAL_COOLING_HOURS', label: 'New-Account Cooling-Off (hours)', hint: 'Hours after KYC verification before first withdrawal' },
    { key: 'SAME_DAY_PAYOUT_FEE_PAISE', label: 'Same-Day Payout Fee (paise)', hint: 'Platform fee deducted on instant payouts' },
    { key: 'TDS_RATE_PCT', label: 'TDS Deduction Rate (%)', hint: 'Applied when TDS flag is ON', step: '0.1' },
  ],
  'pmla': [
    { key: 'PMLA_SINGLE_PAYER_MAX_PCT', label: 'Max Single-Payer Share (%)', hint: 'Triggers compliance hold if one caller exceeds this % of earnings' },
    { key: 'PMLA_MIN_CALLERS_FOR_PAYOUT', label: 'Min Distinct Callers Before Payout', hint: 'Unique callers required before withdrawal is allowed' },
  ],
};

const APP_CONFIG_CONTAINERS = {
  'as-coin-value-body': ['coin_value'],
  'as-coin-expiry-body': ['coin_expiry'],
  'as-wallet-body': ['wallet_policy'],
  'as-equal-pay-body': ['equal_base_pay', 'tier_rules'],
  'as-weekly-bonus-body': ['weekly_bonus_milestones'],
  'as-bloop-cut-body': ['bloop_cut', 'referee_reward'],
  'as-commission-policy-body': ['commission_policy', 'safety_penalty'],
  'as-commission-tiers-body': ['commission_tiers'],
  'as-call-billing-body': ['call_billing'],
  'as-coin-gates-body': ['connect_min_coins', 'call_thresholds'],
  'as-chat-pricing-body': ['chat_bundle', 'vip_messaging', 'premium_msg', 'coupons_enabled'],
  'as-free-chat-body': ['free_chat'],
  'as-live-photo-body': ['live_photo'],
  'as-matching-body': ['matching'],
  'as-withdrawal-body': ['withdrawal_policy'],
  'as-pmla-body': ['pmla'],
};

let APP_CONFIG_STATE = {};

function renderAppConfigDomain(domain) {
  const value = APP_CONFIG_STATE[domain];
  if (value === undefined) return '';
  const title = domain.replace(/_/g, ' ');
  let fields;
  if (Array.isArray(value)) {
    fields = '<textarea id="ac-' + domain + '-json" rows="5" style="width:100%;font-family:monospace">' + esc(JSON.stringify(value, null, 2)) + '</textarea>';
  } else if (value && typeof value === 'object') {
    fields = '<div class="field-grid">' + Object.entries(value).map(([key, current]) => {
      const id = 'ac-' + domain + '-' + key;
      if (typeof current === 'boolean') {
        return '<div class="field"><label class="field-label" for="' + esc(id) + '">' + esc(key) + '</label>'
          + '<input id="' + esc(id) + '" type="checkbox" ' + (current ? 'checked' : '') + '></div>';
      }
      const type = typeof current === 'number' ? 'number' : 'text';
      return '<div class="field"><label class="field-label" for="' + esc(id) + '">' + esc(key) + '</label>'
        + '<input id="' + esc(id) + '" type="' + type + '" value="' + esc(current) + '"></div>';
    }).join('') + '</div>';
  } else {
    return '';
  }
  return '<section style="margin-bottom:14px"><div style="font-size:12px;font-weight:600;text-transform:capitalize;margin-bottom:8px">' + esc(title) + '</div>'
    + fields + '<div class="field-actions"><button class="btn btn-primary btn-sm" onclick="saveAppConfigDomain(\'' + esc(domain) + '\')">Save ' + esc(title) + '</button></div></section>';
}

function renderAppSettings(config) {
  APP_CONFIG_STATE = config || {};
  Object.entries(APP_CONFIG_CONTAINERS).forEach(([containerId, domains]) => {
    const container = document.getElementById(containerId);
    if (container) container.innerHTML = domains.map(renderAppConfigDomain).filter(Boolean).join('')
      || '<div style="font-size:12px;color:var(--muted)">No runtime settings are registered here.</div>';
  });
}

function loadAppSettings() {
  return api('/api/admin/app-config').then(config => {
    renderAppSettings(config);
    return config;
  });
}

function saveAppConfigDomain(domain) {
  const current = APP_CONFIG_STATE[domain];
  let body;
  if (Array.isArray(current)) {
    let parsed;
    try {
      parsed = JSON.parse(document.getElementById('ac-' + domain + '-json').value);
    } catch (e) {
      toast('Invalid JSON: ' + e.message, 'red');
      return;
    }
    if (!Array.isArray(parsed)) { toast('This setting must be a JSON array', 'red'); return; }
    body = domain === 'weekly_bonus_milestones' ? { milestones: parsed } : { tiers: parsed };
  } else {
    const updates = {};
    Object.entries(current || {}).forEach(([key, previous]) => {
      const input = document.getElementById('ac-' + domain + '-' + key);
      if (!input) return;
      updates[key] = typeof previous === 'boolean' ? input.checked
        : typeof previous === 'number' ? Number(input.value)
          : input.value;
    });
    if (domain === 'bloop_cut') body = { pct: updates.PCT };
    else if (domain === 'referee_reward') body = { promoCoins: updates.PROMO_COINS };
    else if (domain === 'coupons_enabled') body = { value: updates.value };
    else body = updates;
  }
  api('/api/admin/app-config/' + encodeURIComponent(domain), { method: 'PATCH', body })
    .then(() => { toast('Settings saved'); loadAppSettings().catch(e => toast(e.message, 'red')); })
    .catch(e => toast(e.message, 'red'));
}

// ─── Coin Packs & Pricing Config ─────────────────────────────────────────────
let COIN_PACKS = [];
let COIN_VALUE_INR = 0.5;

function loadSettings() {
  Promise.all([
    api('/api/admin/app-config'),
    api('/api/admin/config/coin-packs'),
    api('/api/admin/config/tiers'),
    api('/api/admin/config/price-boost-schedule'),
    api('/api/admin/config/boost-schedule'),
    api('/api/admin/config/bonus-commission'),
  ]).then(([appConfig, packData, tierConfig, priceBoost, earnerBoost, bonus]) => {
    renderAppSettings(appConfig);
    COIN_VALUE_INR = Number(appConfig.coin_value?.PAISE_PER_COIN || 50) / 100;
    COIN_PACKS = (packData.packs || []).map(p => Object.assign({}, p, {
      name: p.label,
      price_inr: Number(p.lar) / 100,
      is_active: p.active !== false,
      sort_order: p.sort,
      sales_count: p.purchases,
    }));
    renderCoinPacks();
    renderPayerRates(tierConfig.payerRates || {});
    renderPriceBoost(priceBoost.slots || []);
    renderEarnerChatRate({ message_paise: tierConfig.earnerChatRatePaise });
    renderHappyHourBoost(earnerBoost.slots || []);
    renderReferralBonus(bonus.bonusINR);
  }).catch(e => toast(e.message, 'red'));
  if (document.getElementById('page-earner-pay').classList.contains('active')) {
    loadTierEngine();
  }
}

function packSummaryText(p) {
  const price = Number(p.price_inr) || 0;
  const coins = Number(p.coins) || 0;
  const bonus = Number(p.bonus_coins) || 0;
  const total = coins + bonus;
  if (!price || !total) return { text: 'Enter price and coins to preview unit economics.', warn: true };
  const effPerCoin = price / total;
  const gstExcl = price / 1.18;
  const marginPct = Math.round(((gstExcl - total * COIN_VALUE_INR) / gstExcl) * 100);
  return {
    text: 'Total: <b>' + fmt(total) + ' coins</b> (' + inr(effPerCoin) + '/coin) · Net ex-GST: <b>' + inr(gstExcl) + '</b> · Est. margin: <b>' + marginPct + '%</b>',
    warn: marginPct < 15,
  };
}

function renderCoinPacks() {
  const grid = document.getElementById('cfg-packs-grid');
  if (!grid) return;
  if (!COIN_PACKS.length) {
    grid.innerHTML = '<div class="empty">No coin packs yet. Click "+ Add pack" to create one.</div>';
    return;
  }
  grid.innerHTML = COIN_PACKS.map((p, idx) => {
    const sum = packSummaryText(p);
    const idAttr = esc(p.id || ('draft_' + idx));
    return '<div class="pack ' + (p.is_active === false ? 'off' : '') + (p._dirty ? ' dirty' : '') + '" id="pack-card-' + idx + '">'
      + '<div class="pack-top">'
      + '<div class="pack-move">'
      + '<button title="Move up" ' + (idx === 0 ? 'disabled' : '') + ' onclick="movePack(' + idx + ',-1)">▲</button>'
      + '<button title="Move down" ' + (idx === COIN_PACKS.length - 1 ? 'disabled' : '') + ' onclick="movePack(' + idx + ',1)">▼</button>'
      + '</div>'
      + '<input type="text" value="' + esc(p.name || '') + '" placeholder="Pack name (e.g. Starter)" oninput="editPack(' + idx + ',\'name\',this.value)">'
      + '<label class="pack-live"><input type="checkbox" ' + (p.is_active !== false ? 'checked' : '') + ' onchange="editPack(' + idx + ',\'is_active\',this.checked)"> Live</label>'
      + '</div>'
      + '<div class="pack-fields">'
      + '<div class="field"><span class="field-label">Price (INR)</span><input type="number" min="1" value="' + esc(p.price_inr ?? '') + '" oninput="editPack(' + idx + ',\'price_inr\',Number(this.value))"></div>'
      + '<div class="field"><span class="field-label">Base Coins</span><input type="number" min="1" value="' + esc(p.coins ?? '') + '" oninput="editPack(' + idx + ',\'coins\',Number(this.value))"></div>'
      + '<div class="field"><span class="field-label">Bonus Coins</span><input type="number" min="0" value="' + esc(p.bonus_coins ?? 0) + '" oninput="editPack(' + idx + ',\'bonus_coins\',Number(this.value))"></div>'
      + '<div class="field"><span class="field-label">Ribbon Tag</span><select onchange="editPack(' + idx + ',\'tag\',this.value)">'
      + [{ value: '', label: 'None' }, { value: 'popular', label: 'Popular' }, { value: 'upsell', label: 'Upsell' }, { value: 'best_value', label: 'Best value' }, { value: 'whale', label: 'Whale' }, { value: 'fresher', label: 'Fresher' }].map(t => '<option value="' + t.value + '"' + ((p.tag || '') === t.value ? ' selected' : '') + '>' + t.label + '</option>').join('')
      + '</select></div>'
      + '</div>'
      + '<div class="pack-summary ' + (sum.warn ? 'warn' : '') + '" id="pack-sum-' + idx + '">' + sum.text + '</div>'
      + '<div class="pack-foot">'
      + '<span class="pack-stat">' + (p.id ? ('Sales: ' + fmt(p.sales_count || 0)) : 'Unsaved draft') + '</span>'
      + (p.id ? '<button class="btn btn-sm btn-danger" onclick="deletePack(' + idx + ')">Delete</button>' : '<button class="btn btn-sm" onclick="COIN_PACKS.splice(' + idx + ',1);renderCoinPacks()">Discard</button>')
      + '<button class="btn btn-sm btn-primary" onclick="savePack(' + idx + ')">Save</button>'
      + '</div></div>';
  }).join('');
}

function editPack(idx, key, val) {
  const p = COIN_PACKS[idx];
  if (!p) return;
  p[key] = val;
  p._dirty = true;
  const card = document.getElementById('pack-card-' + idx);
  if (card) {
    card.classList.add('dirty');
    card.classList.toggle('off', p.is_active === false);
  }
  const sumEl = document.getElementById('pack-sum-' + idx);
  if (sumEl) {
    const sum = packSummaryText(p);
    sumEl.innerHTML = sum.text;
    sumEl.className = 'pack-summary ' + (sum.warn ? 'warn' : '');
  }
}

function addPackDraft() {
  COIN_PACKS.push({
    name: 'New Pack',
    price_inr: 99,
    coins: 180,
    bonus_coins: 20,
    tag: '',
    is_active: true,
    sort_order: COIN_PACKS.length + 1,
    _dirty: true,
  });
  renderCoinPacks();
}

function movePack(idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= COIN_PACKS.length) return;
  const tmp = COIN_PACKS[idx];
  COIN_PACKS[idx] = COIN_PACKS[target];
  COIN_PACKS[target] = tmp;
  const order = COIN_PACKS.filter(p => p.id).map((p, i) => ({ id: p.id, sort_order: i + 1 }));
  renderCoinPacks();
  if (order.length) {
    api('/api/admin/config/coin-packs-order', { method: 'PUT', needReason: 'Reorder coin packs', body: { ids: order.map(item => item.id) } })
      .then(() => toast('Pack order updated'))
      .catch(e => toast(e.message, 'red'));
  }
}

function savePack(idx) {
  const p = COIN_PACKS[idx];
  if (!p || !p.name || !p.price_inr || !p.coins) {
    toast('Name, price, and base coins are required', 'red');
    return;
  }
  const payload = {
    label: p.name.trim(),
    inr: Math.round(Number(p.price_inr) * 100),
    coins: Number(p.coins),
    bonus: Number(p.bonus_coins || 0),
    tag: p.tag || '',
    active: p.is_active !== false,
    sort: idx + 1,
  };
  promptReason((p.id ? 'Update' : 'Create') + ' Coin Pack "' + payload.name + '"',
    inr(payload.price_inr) + ' for ' + fmt(payload.coins + payload.bonus_coins) + ' total coins',
    'Save Pack', 'btn-primary', reason => {
      const url = p.id ? ('/api/admin/config/coin-packs/' + encodeURIComponent(p.id)) : '/api/admin/config/coin-packs';
      const method = p.id ? 'PATCH' : 'POST';
      api(url, { method, body: Object.assign({ reason }, payload) })
        .then(() => { closeModal(); toast('Coin pack saved'); loadSettings(); })
        .catch(e => toast(e.message, 'red'));
    });
}

function deletePack(idx) {
  const p = COIN_PACKS[idx];
  if (!p || !p.id) return;
  promptReason('Delete Coin Pack "' + p.name + '"', 'Existing user coin balances are unaffected, but users will no longer see this pack.', 'Delete Pack', 'btn-danger', reason => {
    api('/api/admin/config/coin-packs/' + encodeURIComponent(p.id), { method: 'DELETE', body: { reason } })
      .then(() => { closeModal(); toast('Coin pack deleted'); loadSettings(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function renderPayerRates(r) {
  const el = document.getElementById('cfg-payer-body');
  if (!el) return;
  el.innerHTML = '<div class="field-grid">'
    + '<div class="field"><label class="field-label">Audio — Standard (coins/min)</label><input id="pr-audio" type="number" value="' + esc(r.audio?.standard ?? 25) + '"></div>'
    + '<div class="field"><label class="field-label">Audio — Surge (coins/min)</label><input id="pr-audio-surge" type="number" value="' + esc(r.audio?.surge ?? 30) + '"></div>'
    + '<div class="field"><label class="field-label">Video — Standard (coins/min)</label><input id="pr-video" type="number" value="' + esc(r.video?.standard ?? 100) + '"></div>'
    + '<div class="field"><label class="field-label">Video — Surge (coins/min)</label><input id="pr-video-surge" type="number" value="' + esc(r.video?.surge ?? 120) + '"></div>'
    + '<div class="field"><label class="field-label">Chat — Standard (coins/message)</label><input id="pr-msg" type="number" value="' + esc(r.chat?.standard ?? 5) + '"></div>'
    + '<div class="field"><label class="field-label">Chat — Surge (coins/message)</label><input id="pr-msg-surge" type="number" value="' + esc(r.chat?.surge ?? 10) + '"></div>'
    + '</div><div class="field-actions"><button class="btn btn-primary btn-sm" onclick="savePayerRates()">Save caller rates</button></div>';
}

function savePayerRates() {
  const body = {
    audio: { standard: Number(document.getElementById('pr-audio').value), surge: Number(document.getElementById('pr-audio-surge').value) },
    video: { standard: Number(document.getElementById('pr-video').value), surge: Number(document.getElementById('pr-video-surge').value) },
    chat: { standard: Number(document.getElementById('pr-msg').value), surge: Number(document.getElementById('pr-msg-surge').value) },
  };
  promptReason('Update Caller Coin Rates', 'Applies immediately to all new calls and paid messages.', 'Save Rates', 'btn-primary', reason => {
    api('/api/admin/config/payer-rates', { method: 'PATCH', body: Object.assign({ reason }, body) })
      .then(() => { closeModal(); toast('Caller rates updated'); loadSettings(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function renderSchedule(elId, slots, kind) {
  const el = document.getElementById(elId);
  if (!el) return;
  const isPayer = kind === 'price';
  const id = isPayer ? 'price-boost-slots' : 'earner-boost-slots';
  el.innerHTML = '<div class="field"><label class="field-label">IST schedule slots (JSON)</label>'
    + '<textarea id="' + id + '" rows="5" style="width:100%;font-family:monospace">' + esc(JSON.stringify(slots, null, 2)) + '</textarea>'
    + '<div class="field-hint">Each slot: {"from":"HH:MM","to":"HH:MM","multiplier":1.2}. Use [] to disable.</div></div>'
    + '<div class="field-actions"><button class="btn btn-primary btn-sm" onclick="saveSchedule(\'' + kind + '\')">Save schedule</button></div>';
}

function saveSchedule(kind) {
  const isPayer = kind === 'price';
  const textarea = document.getElementById(isPayer ? 'price-boost-slots' : 'earner-boost-slots');
  let slots;
  try {
    slots = JSON.parse(textarea.value);
  } catch (e) {
    toast('Invalid JSON: ' + e.message, 'red');
    return;
  }
  if (!Array.isArray(slots)) { toast('Schedule must be a JSON array', 'red'); return; }
  const path = isPayer ? '/api/admin/config/price-boost-schedule' : '/api/admin/config/boost-schedule';
  promptReason('Update ' + (isPayer ? 'Payer Price' : 'Earner Pay') + ' Schedule', 'This schedule takes effect for new calls.', 'Save schedule', 'btn-primary', reason => {
    api(path, { method: 'PUT', body: { slots, reason } })
      .then(() => { closeModal(); toast('Schedule updated'); loadSettings(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function renderPriceBoost(slots) {
  const el = document.getElementById('cfg-price-boost-body');
  if (!el) return;
  renderSchedule('cfg-price-boost-body', slots, 'price');
}

function renderEarnerChatRate(c) {
  const el = document.getElementById('cfg-earner-chat-body');
  if (!el) return;
  el.innerHTML = '<div class="field-grid">'
    + '<div class="field"><label class="field-label">Earner Pay per Paid Message (paise)</label><input id="ec-paise" type="number" min="0" value="' + esc(c.message_paise ?? 5) + '"><div class="field-hint">Credited to earner on every paid message received</div></div>'
    + '</div><div class="field-actions"><button class="btn btn-primary btn-sm" onclick="saveEarnerChatRate()">Save chat pay</button></div>';
}

function saveEarnerChatRate() {
  const message_paise = Number(document.getElementById('ec-paise').value);
  promptReason('Update Earner Chat Pay', 'New rate: ' + message_paise + ' paise per paid message', 'Save', 'btn-primary', reason => {
    api('/api/admin/config/earner-chat-rate', { method: 'PATCH', body: { ratePaise: message_paise, reason } })
      .then(() => { closeModal(); toast('Chat pay updated'); loadSettings(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function renderHappyHourBoost(slots) {
  const el = document.getElementById('cfg-boost-body');
  if (!el) return;
  renderSchedule('cfg-boost-body', slots, 'earner');
}

function renderReferralBonus(bonusINR) {
  const el = document.getElementById('cfg-bonus-body');
  if (!el) return;
  el.innerHTML = '<div class="field-grid">'
    + '<div class="field"><label class="field-label">Flat commission bonus (INR)</label><input id="bonus-inr" type="number" min="0" step="0.01" value="' + esc(bonusINR ?? 0) + '"><div class="field-hint">Added to qualifying payer coin-purchase commission events.</div></div>'
    + '</div><div class="field-actions"><button class="btn btn-primary btn-sm" onclick="saveReferralBonus()">Save commission bonus</button></div>';
}

function saveReferralBonus() {
  const bonusINR = Number(document.getElementById('bonus-inr').value);
  promptReason('Update Commission Bonus', 'Applies to qualifying coin-purchase commission events.', 'Save', 'btn-primary', reason => {
    api('/api/admin/config/bonus-commission', { method: 'PATCH', body: { bonusINR, reason } })
      .then(() => { closeModal(); toast('Referral bonuses updated'); loadSettings(); })
      .catch(e => toast(e.message, 'red'));
  });
}

// ─── 7. Reports & Safety ─────────────────────────────────────────────────────
let UR_STATUS = 'pending';
let UR_CAT = '';
let PR_STATUS = 'open';

function bindSeg(segId, onChange) {
  const seg = document.getElementById(segId);
  if (!seg) return;
  seg.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      onChange(btn.dataset.v);
    });
  });
}

bindSeg('ur-status', v => { UR_STATUS = v; loadUserReports(); });
bindSeg('pr-status', v => { PR_STATUS = v; loadPhotoReports(); });

function repTab(tab) {
  document.querySelectorAll('#rep-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  document.querySelectorAll('.rep-pane').forEach(p => p.classList.toggle('active', p.id === 'rep-pane-' + tab));
  if (tab === 'user') loadUserReports();
  else if (tab === 'photo') loadPhotoReports();
  else if (tab === 'gender') loadGenderQueue();
}

function loadReports() {
  Promise.all([
    api('/api/admin/reports?status=pending'),
    api('/api/admin/photo-reports?status=open'),
    api('/api/admin/gender-investigations'),
  ]).then(([userReports, photoReports, genderChecks]) => {
    const uCount = (userReports.counts || []).reduce((sum, count) => sum + Number(count.n || 0), 0);
    const pCount = Number(photoReports.count) || 0;
    const gCount = (genderChecks.investigations || []).length + (genderChecks.appeals || []).length;
    const total = uCount + pCount + gCount;

    const mainBadge = document.getElementById('badge-rep');
    if (total > 0) { mainBadge.textContent = total; mainBadge.classList.add('show'); }
    else mainBadge.classList.remove('show');

    const tabs = document.getElementById('rep-tabs');
    const photoTab = tabs.querySelector('[data-tab="photo"]');
    const genderTab = tabs.querySelector('[data-tab="gender"]');
    photoTab.style.display = '';
    genderTab.style.display = '';
    tabs.style.display = 'flex';

    setTabCount('tab-count-user', uCount);
    setTabCount('tab-count-photo', pCount);
    setTabCount('tab-count-gender', gCount);
  }).catch(e => toast(e.message, 'red'));

  loadUserReports();
}

function setTabCount(id, n) {
  const el = document.getElementById(id);
  if (!el) return;
  if (n > 0) { el.textContent = n; el.classList.add('show'); }
  else el.classList.remove('show');
}

function loadUserReports() {
  const params = new URLSearchParams({ status: UR_STATUS });
  if (UR_CAT) params.set('category', UR_CAT);
  api('/api/admin/reports?' + params).then(d => {
    const list = d.reports || [];
    const counts = Object.fromEntries((d.counts || []).map(item => [item.category, item.n]));
    const cats = [
      { v: '', l: 'All' },
      { v: 'harassment', l: 'Harassment' },
      { v: 'nudity', l: 'Nudity / Explicit' },
      { v: 'scam', l: 'Scam / Money' },
      { v: 'underage', l: 'Underage' },
      { v: 'other', l: 'Other' },
    ];
    document.getElementById('ur-chips').innerHTML = cats.map(c => {
      const cnt = c.v ? (counts[c.v] || 0) : Object.values(counts).reduce((a, b) => a + Number(b || 0), 0);
      return '<button class="chip ' + (UR_CAT === c.v ? 'active' : '') + '" onclick="UR_CAT=\'' + c.v + '\';loadUserReports()">'
        + esc(c.l) + (cnt ? '<span class="chip-n">' + cnt + '</span>' : '') + '</button>';
    }).join('');

    const tbody = document.getElementById('ur-tbody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="3"><div class="empty">No user reports in this queue.</div></td></tr>';
      return;
    }
    tbody.innerHTML = list.map(r => {
      const actions = UR_STATUS === 'pending'
        ? '<div class="btn-row">'
          + '<button class="btn btn-sm" onclick="openUserDrawer(\'' + esc(r.reported_user_id) + '\')">Inspect</button>'
          + '<button class="btn btn-sm btn-warn" onclick="resolveUserReport(\'' + r.id + '\',\'dismissed\')">Dismiss</button>'
          + '<button class="btn btn-sm btn-danger" onclick="resolveUserReport(\'' + r.id + '\',\'actioned\',true)">Ban &amp; Resolve</button>'
          + '</div>'
        : '<span class="badge ' + (r.status === 'actioned' ? 'badge-red' : 'badge-gray') + '">' + esc(r.status) + '</span>';

      return '<tr>'
        + '<td style="white-space:nowrap"><span class="badge badge-purple">' + esc(r.context || 'call') + '</span>'
        + '<div class="report-meta">' + ts(r.created_at) + '</div></td>'
        + '<td><div class="report-who"><span>Reported: ' + esc(r.reported_name || r.reported_user_id) + '</span>'
        + '<span class="report-by">by ' + esc(r.reporter_name || r.reporter_user_id) + '</span></div>'
        + '<div class="report-reason"><strong>' + esc(r.category || r.reason || 'Report') + '</strong></div>'
        + (r.details ? '<div class="report-detail">' + esc(r.details) + '</div>' : '')
        + (r.admin_note ? '<div class="report-meta">Admin note: ' + esc(r.admin_note) + '</div>' : '')
        + '</td>'
        + '<td class="col-actions">' + actions + '</td>'
        + '</tr>';
    }).join('');
  }).catch(e => toast(e.message, 'red'));
}

function resolveUserReport(id, status, banUserToo = false) {
  promptReason(
    banUserToo ? 'Ban User & Resolve Report' : 'Dismiss Report',
    banUserToo ? 'Bans the reported user immediately and marks this report actioned.' : 'Marks this report dismissed with no penalty.',
    banUserToo ? 'Ban & Resolve' : 'Dismiss',
    banUserToo ? 'btn-danger' : 'btn-warn',
    reason => {
      api('/api/admin/reports/' + id + '/resolve', { method: 'POST', body: { status, ban_user: banUserToo, reason } })
        .then(() => { closeModal(); toast(banUserToo ? 'User banned & report resolved' : 'Report dismissed'); loadReports(); })
        .catch(e => toast(e.message, 'red'));
    }
  );
}

function loadPhotoReports() {
  api('/api/admin/photo-reports?status=' + encodeURIComponent(PR_STATUS)).then(d => {
    const list = d.reports || [];
    const tbody = document.getElementById('pr-tbody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="3"><div class="empty">No profile photo reports in this state.</div></td></tr>';
      return;
    }
    tbody.innerHTML = list.map(r => {
      const actions = PR_STATUS === 'open'
        ? '<div class="btn-row">'
          + '<button class="btn btn-sm" onclick="decidePhotoReport(\'' + r.id + '\',\'dismissed\')">Keep Photo</button>'
          + '<button class="btn btn-sm btn-danger" onclick="decidePhotoReport(\'' + r.id + '\',\'removed\')">Remove Photo</button>'
          + '</div>'
        : '<span class="badge ' + (r.status === 'removed' ? 'badge-red' : 'badge-gray') + '">' + esc(r.status) + '</span>';
      return '<tr>'
        + '<td style="width:84px">' + (r.photo_url ? '<a href="' + esc(r.photo_url) + '" target="_blank" rel="noopener"><img src="' + esc(r.photo_url) + '" style="width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--border2)"></a>' : '—') + '</td>'
        + '<td><div class="report-who">' + esc(r.target_name || r.target_user_id) + '<span class="report-by">reported by ' + esc(r.reporter_name || 'user') + ' · ' + ts(r.created_at) + '</span></div>'
        + '<div class="report-reason">' + esc(r.reason || 'Inappropriate photo') + '</div></td>'
        + '<td class="col-actions">' + actions + '</td>'
        + '</tr>';
    }).join('');
  }).catch(e => toast(e.message, 'red'));
}

function decidePhotoReport(id, decision) {
  promptReason(
    decision === 'removed' ? 'Remove Reported Photo' : 'Dismiss Photo Report',
    decision === 'removed' ? 'Deletes the photo from the user\'s profile.' : 'Leaves the photo intact.',
    decision === 'removed' ? 'Remove Photo' : 'Keep Photo',
    decision === 'removed' ? 'btn-danger' : 'btn-primary',
    reason => {
      api('/api/admin/photo-reports/' + id + '/decide', { method: 'POST', body: { decision, reason } })
        .then(() => { closeModal(); toast(decision === 'removed' ? 'Photo removed' : 'Report dismissed'); loadReports(); loadPhotoReports(); })
        .catch(e => toast(e.message, 'red'));
    }
  );
}

function loadGenderQueue() {
  api('/api/admin/gender-checks').then(d => {
    const flagged = d.flagged || [];
    const appeals = d.appeals || [];
    const giBody = document.getElementById('gi-tbody');
    if (!flagged.length) {
      giBody.innerHTML = '<tr><td colspan="3"><div class="empty">No pending gender checks.</div></td></tr>';
    } else {
      giBody.innerHTML = flagged.map(g => '<tr>'
        + '<td><div style="font-weight:600">' + esc(g.name || g.user_id) + '</div><div style="font-size:11.5px;color:var(--muted)">' + esc(g.email || '') + '</div></td>'
        + '<td><span class="badge badge-red">' + fmt(g.flag_count) + ' caller flags</span></td>'
        + '<td class="col-actions"><div class="btn-row">'
        + '<button class="btn btn-sm btn-success" onclick="decideGender(\'' + g.user_id + '\',\'clear\')">Clear Flags</button>'
        + '<button class="btn btn-sm btn-danger" onclick="decideGender(\'' + g.user_id + '\',\'suspend\')">Suspend Earner</button>'
        + '</div></td></tr>'
      ).join('');
    }

    const gaBlock = document.getElementById('ga-block');
    const gaBody = document.getElementById('ga-tbody');
    if (appeals.length) {
      gaBlock.style.display = '';
      gaBody.innerHTML = appeals.map(a => '<tr>'
        + '<td><div style="font-weight:600">' + esc(a.name || a.user_id) + '</div></td>'
        + '<td style="max-width:460px">' + esc(a.appeal_note || '—') + '</td>'
        + '<td class="col-actions"><div class="btn-row">'
        + '<button class="btn btn-sm btn-success" onclick="decideGender(\'' + a.user_id + '\',\'reinstate\')">Reinstate</button>'
        + '<button class="btn btn-sm btn-danger" onclick="decideGender(\'' + a.user_id + '\',\'uphold\')">Uphold Ban</button>'
        + '</div></td></tr>'
      ).join('');
    } else {
      gaBlock.style.display = 'none';
    }
  }).catch(e => toast(e.message, 'red'));
}

function decideGender(userId, decision) {
  promptReason('Gender Review: ' + decision.toUpperCase(), 'Recorded in the safety & compliance audit log.', 'Confirm', 'btn-primary', reason => {
    api('/api/admin/gender-checks/' + userId + '/decide', { method: 'POST', body: { decision, reason } })
      .then(() => { closeModal(); toast('Decision saved'); loadReports(); loadGenderQueue(); })
      .catch(e => toast(e.message, 'red'));
  });
}

// ─── 11b. Tier Engine CRUD ───────────────────────────────────────────────────
function loadTierEngine() {
  api('/api/admin/earner-tiers?includeInactive=1').then(d => {
    const tiers = d.tiers || [];
    const tbody = document.getElementById('te-tiers-tbody');
    if (!tiers.length) {
      tbody.innerHTML = '<tr><td colspan="13"><div class="empty">No tiers configured.</div></td></tr>';
      return;
    }
    tbody.innerHTML = tiers.map(t => {
      const k = esc(t.key);
      return '<tr>'
        + '<td class="mono"><strong>' + k + '</strong></td>'
        + '<td><input id="te-name-' + k + '" value="' + esc(t.displayName) + '" style="width:105px"></td>'
        + '<td><input id="te-min-' + k + '" type="number" value="' + esc(t.minMinutes) + '" style="width:80px"></td>'
        + '<td><input id="te-col-' + k + '" type="color" value="' + esc(t.color || '#7c3aed') + '" style="width:42px;height:28px;padding:2px"></td>'
        + '<td><input id="te-aud-' + k + '" type="number" value="' + esc(t.audioPaisePerMin) + '" style="width:80px"></td>'
        + '<td><input id="te-vid-' + k + '" type="number" value="' + esc(t.videoPaisePerMin) + '" style="width:80px"></td>'
        + '<td><input id="te-cap-' + k + '" type="number" value="' + esc(t.promoCapMin ?? 0) + '" style="width:75px"></td>'
        + '<td><input id="te-day-' + k + '" type="number" value="' + esc(t.dailyTargetPaise ?? 0) + '" style="width:88px"></td>'
        + '<td><input id="te-srt-' + k + '" type="number" value="' + esc(t.sortOrder ?? 0) + '" style="width:62px"></td>'
        + '<td><input id="te-pri-' + k + '" type="number" step="0.01" min="0" max="1" value="' + esc(t.qualityPrior ?? 0.5) + '" style="width:68px"></td>'
        + '<td>' + fmt(t.earnerCount || 0) + '</td>'
        + '<td>' + (t.isActive !== false ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-gray">Inactive</span>') + '</td>'
        + '<td><div class="btn-row">'
        + '<button class="btn btn-sm btn-primary" onclick="saveTier(\'' + k + '\')">Save</button>'
        + (t.isActive !== false
          ? '<button class="btn btn-sm btn-danger" onclick="toggleTierActive(\'' + k + '\',false)">Disable</button>'
          : '<button class="btn btn-sm btn-success" onclick="toggleTierActive(\'' + k + '\',true)">Enable</button>')
        + '</div></td></tr>';
    }).join('');
  }).catch(e => toast(e.message, 'red'));
}

function saveTier(key) {
  const body = {
    displayName: document.getElementById('te-name-' + key).value.trim(),
    minMinutes: Number(document.getElementById('te-min-' + key).value),
    color: document.getElementById('te-col-' + key).value,
    audioPaisePerMin: Number(document.getElementById('te-aud-' + key).value),
    videoPaisePerMin: Number(document.getElementById('te-vid-' + key).value),
    promoCapMin: Number(document.getElementById('te-cap-' + key).value),
    dailyTargetPaise: Number(document.getElementById('te-day-' + key).value),
    sortOrder: Number(document.getElementById('te-srt-' + key).value),
    qualityPrior: Number(document.getElementById('te-pri-' + key).value),
  };
  promptReason('Update Tier "' + key + '"', 'Applies immediately to per-minute payout calculations for earners in this tier.', 'Save Tier', 'btn-primary', reason => {
    api('/api/admin/earner-tiers/' + encodeURIComponent(key), { method: 'PATCH', body: Object.assign({ reason }, body) })
      .then(() => { closeModal(); toast('Tier "' + key + '" updated'); loadTierEngine(); })
      .catch(e => toast(e.message, 'red'));
  });
}

function toggleTierActive(key, isActive) {
  promptReason((isActive ? 'Enable' : 'Disable') + ' Tier "' + key + '"',
    isActive ? 'Makes this tier active in tier evaluations.' : 'Deactivates this tier (blocked if earners are currently assigned to it).',
    isActive ? 'Enable' : 'Disable',
    isActive ? 'btn-success' : 'btn-danger',
    reason => {
      api('/api/admin/earner-tiers/' + encodeURIComponent(key), { method: 'PATCH', body: { isActive, reason } })
        .then(() => { closeModal(); toast('Tier status updated'); loadTierEngine(); })
        .catch(e => toast(e.message, 'red'));
    }
  );
}

function createTier() {
  const body = {
    key: document.getElementById('te-new-key').value.trim().toLowerCase(),
    displayName: document.getElementById('te-new-name').value.trim(),
    color: document.getElementById('te-new-color').value,
    minMinutes: Number(document.getElementById('te-new-threshold').value),
    audioPaisePerMin: Number(document.getElementById('te-new-audio').value),
    videoPaisePerMin: Number(document.getElementById('te-new-video').value),
    messagePaise: Number(document.getElementById('te-new-msg').value),
    promoCapMin: Number(document.getElementById('te-new-promocap').value),
    dailyTargetPaise: Number(document.getElementById('te-new-daily').value),
    qualityPrior: Number(document.getElementById('te-new-prior').value),
    sortOrder: Number(document.getElementById('te-new-sort').value),
  };
  if (!body.key || !body.displayName) { toast('Key and display name are required', 'red'); return; }
  promptReason('Create Tier "' + body.displayName + '"', 'Key: ' + body.key + ' · Audio: ' + body.audioPaisePerMin + 'p/m · Video: ' + body.videoPaisePerMin + 'p/m', 'Create Tier', 'btn-primary', reason => {
    api('/api/admin/earner-tiers', { method: 'POST', body: Object.assign({ reason }, body) })
      .then(() => { closeModal(); toast('Tier created'); loadTierEngine(); })
      .catch(e => toast(e.message, 'red'));
  });
}

// ─── 9c. Pack Sales ──────────────────────────────────────────────────────────
let PS_DAYS = '0';
bindSeg('ps-window', v => { PS_DAYS = v; loadPackSales(); });

function loadPackSales() {
  api('/api/admin/config/coin-packs/sales?days=' + encodeURIComponent(PS_DAYS)).then(d => {
    const s = d.summary || {};
    const packs = d.packs || [];
    document.getElementById('ps-tiles').innerHTML = [
      { l: 'Total Pack Revenue', v: inr(s.revenue_inr), s: fmt(s.purchases) + ' completed orders', c: 'green' },
      { l: 'Unique Payers', v: fmt(s.payers), s: fmt(s.first_time_payers) + ' first-time buyers', c: 'blue' },
      { l: 'First-time Payers', v: fmt(s.first_time_payers), s: 'First recorded coin-pack purchase' },
      { l: 'Packs Tracked', v: fmt(packs.length), s: fmt(s.purchases) + ' purchases in this window' },
    ].map(t => '<div class="tile ' + (t.c || '') + '"><div class="tile-label">' + t.l + '</div><div class="tile-value">' + t.v + '</div><div class="tile-sub">' + t.s + '</div></div>').join('');

    const tbody = document.getElementById('ps-tbody');
    if (!packs.length) {
      tbody.innerHTML = '<tr><td colspan="8"><div class="empty">No pack sales in this window.</div></td></tr>';
      return;
    }
    const maxRev = Math.max(...packs.map(p => Number(p.revenueInr) || 0), 1);
    tbody.innerHTML = packs.map(p => {
      const pct = Math.round(((Number(p.revenueInr) || 0) / maxRev) * 100);
      return '<tr>'
        + '<td><div style="font-weight:600">' + esc(p.label || p.id || 'Custom / Legacy') + '</div>'
        + '<div style="font-size:11px;color:var(--muted)">' + (p.priceInr == null ? '—' : inr(p.priceInr)) + (p.active ? ' · Active' : ' · Inactive') + '</div></td>'
        + '<td>' + fmt(p.buyers) + '</td>'
        + '<td>' + fmt(p.purchases) + '</td>'
        + '<td>' + fmt(p.firstTime) + '</td>'
        + '<td>' + fmt(p.repeatBuyers) + '</td>'
        + '<td><div style="font-weight:700">' + inr(p.revenueInr) + '</div><div class="bar"><span style="width:' + pct + '%"></span></div></td>'
        + '<td style="font-size:12px;color:var(--muted)">' + ts(p.lastAt) + '</td>'
        + '<td class="col-actions"><button class="btn btn-sm" data-pack-id="' + esc(p.id || '') + '" data-pack-name="' + esc(p.label || p.id || 'Pack') + '" onclick="openPackBuyers(this.dataset.packId,this.dataset.packName)">Buyers</button></td>'
        + '</tr>';
    }).join('');
  }).catch(e => toast(e.message, 'red'));
}

function openPackBuyers(packId, packName) {
  document.getElementById('drawer-title').textContent = packName + ' — Recent Buyers';
  document.getElementById('drawer-body').innerHTML = '<div class="loading"><div class="spinner"></div> Loading...</div>';
  document.getElementById('drawer').classList.add('open');
  document.getElementById('drawer-overlay').classList.add('open');

  api('/api/admin/config/coin-packs/' + encodeURIComponent(packId) + '/buyers?days=' + encodeURIComponent(PS_DAYS)).then(d => {
    const buyers = d.buyers || [];
    if (!buyers.length) {
      document.getElementById('drawer-body').innerHTML = '<div class="empty">No buyers found.</div>';
      return;
    }
    document.getElementById('drawer-body').innerHTML = buyers.map(b =>
      '<div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center">'
      + '<div><div style="font-weight:600">' + esc(b.name || b.email || b.user_uuid) + '</div>'
      + '<div style="font-size:11.5px;color:var(--muted)">' + fmt(b.purchases) + ' purchase(s) · Last: ' + ts(b.last_at) + '</div></div>'
      + '<div style="font-weight:700">' + inr(b.total_inr) + '</div></div>'
    ).join('');
  }).catch(e => { document.getElementById('drawer-body').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}

// ─── 9d. Money Overview ──────────────────────────────────────────────────────
function loadMoney() {
  const feePct = Number(document.getElementById('money-fee').value) || 0;
  api('/api/admin/finance/overview?feePct=' + encodeURIComponent(feePct)).then(m => {
    const appliedFeePct = Number(m.feePct) || 0;
    const received = m.received || {};
    const companions = m.companions || {};
    const referrers = m.referrers || {};
    const customers = m.customers || {};
    const surplus = Number(m.yoursInr) || 0;
    const marginPct = Number(received.inr) > 0 ? (surplus / Number(received.inr) * 100).toFixed(1) : null;
    document.getElementById('money-updated').textContent = 'Updated ' + new Date(m.asof).toLocaleTimeString('en-IN');

    document.getElementById('money-tiles').innerHTML = [
      { l: 'Cash Collected', v: inr(received.inr), s: fmt(received.payments) + ' captured payments', c: 'green' },
      { l: 'Earner Obligations', v: inr(companions.owedInr), s: 'Unpaid earnings, wallet, and pending payouts', c: 'blue' },
      { l: 'Referrer Obligations', v: inr(referrers.owedInr), s: 'Balances and pending commissions' },
      { l: 'Estimated Platform Surplus', v: inr(surplus), s: marginPct == null ? 'No captured receipts' : marginPct + '% of cash collected', c: surplus >= 0 ? 'green' : 'red' },
    ].map(t => '<div class="tile ' + (t.c || '') + '"><div class="tile-label">' + t.l + '</div><div class="tile-value">' + t.v + '</div><div class="tile-sub">' + t.s + '</div></div>').join('');

    const rows = [
      { label: 'Captured Payment Receipts', detail: fmt(received.payments) + ' captured payments', amt: received.inr, cls: 'money-in' },
      { label: 'Less: Earner Withdrawals Paid', detail: fmt(companions.paidWithdrawals) + ' paid withdrawals, net of TDS', amt: -(companions.paidOutNetInr || 0), cls: 'money-out' },
      { label: 'Less: TDS Withheld', detail: 'Tax withheld from paid earner withdrawals', amt: -(companions.tdsHeldInr || 0), cls: 'money-out' },
      { label: 'Less: Referrer Commissions Paid', detail: 'Settled referral commissions', amt: -(referrers.paidOutInr || 0), cls: 'money-out' },
      { label: 'Less: Earner Obligations', detail: 'Unpaid earnings, wallet balance, and pending withdrawals', amt: -(companions.owedInr || 0), cls: 'money-out' },
      { label: 'Less: Referrer Obligations', detail: 'Referral balances and pending commissions', amt: -(referrers.owedInr || 0), cls: 'money-out' },
      { label: 'Less: Unspent Customer Coins', detail: fmt(customers.unusedCoins) + ' coins held by ' + fmt(customers.holders) + ' users', amt: -(customers.unusedCoinsInr || 0), cls: 'money-out' },
      { label: 'Less: Estimated Gateway Fees (' + appliedFeePct + '%)', detail: 'Estimate based on captured receipts', amt: -(m.gatewayFeesInr || 0), cls: 'money-out' },
      { label: 'Estimated Platform Surplus', detail: 'Cash remaining after listed payouts, obligations, liabilities, and estimated fees', amt: m.yoursInr, rowCls: 'money-final' },
    ];

    document.getElementById('money-tbody').innerHTML = rows.map(r =>
      '<tr class="' + (r.rowCls || '') + '">'
      + '<td><div>' + esc(r.label) + '</div><div class="money-detail">' + esc(r.detail) + '</div></td>'
      + '<td class="money-amt ' + (r.cls || '') + '">' + inr(r.amt) + '</td>'
      + '</tr>'
    ).join('');

    document.getElementById('money-notes').innerHTML =
      '<div style="font-size:12px;color:var(--muted);line-height:1.6">'
      + '<strong>Unspent Customer Coins:</strong> ' + fmt(customers.unusedCoins) + ' coins held by ' + fmt(customers.holders) + ' users '
      + '(estimated liability <strong>' + inr(customers.unusedCoinsInr) + '</strong>; estimated value per coin ' + inr(customers.inrPerCoin) + '). '
      + 'TDS withheld from paid earner withdrawals: <strong>' + inr(companions.tdsHeldInr) + '</strong>. '
      + 'Paddle receipts are not included in this INR overview.'
      + '</div>';
  }).catch(e => toast(e.message, 'red'));
}

setInterval(() => {
  if (document.getElementById('page-money').classList.contains('active') && document.getElementById('money-auto').checked) loadMoney();
}, 30000);

// ─── Boot ────────────────────────────────────────────────────────────────────
function boot() {
  loadWhoami();
  loadTiers();
  const initialPage = (location.hash || '').replace('#', '') || 'health';
  go(initialPage);
}

if (AUTH) {
  document.getElementById('login-overlay').style.display = 'none';
  boot();
}
</script>
</body>
</html>`;

module.exports = router;
