/* VTR Leads agent portal (demo). All data is demo data in localStorage. */
(function(){
  "use strict";
  var $ = function(s, c){ return (c || document).querySelector(s); };
  var $$ = function(s, c){ return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  var LS = {
    auth: "vtr_portal_auth",
    email: "vtr_portal_email",
    calls: "vtr_portal_calls_v1",
    settings: "vtr_portal_settings_v1",
    status: "vtr_portal_status_v1"
  };
  function lsGet(k){ try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch(e){ return null; } }
  function lsSet(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
  function lsRaw(k){ try { return localStorage.getItem(k); } catch(e){ return null; } }

  /* ---------- Auth guard (demo=1 bypass exists only for screenshots) ---------- */
  var demoBypass = new URLSearchParams(location.search).get("demo") === "1";
  if(!demoBypass && lsRaw(LS.auth) !== "1"){
    location.replace("index.html");
    return;
  }
  var email = lsRaw(LS.email) || "roman@vtr.example";

  /* ---------- Toast ---------- */
  var toastTimer = null;
  function toast(msg){
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ t.classList.remove("show"); }, 2600);
  }

  /* ---------- Demo call data ---------- */
  var OUTCOMES = ["Not sold","Sold","Already had a policy","No answer","Not qualified","Voicemail","Wrong number","Hung up","Will call back","No AP entered"];
  function seedCalls(){
    var rows = [];
    function add(id, week, iso, dayLabel, time, product, age, state, outcome, ap, dur){
      rows.push({ id:id, week:week, iso:iso, day:dayLabel, time:time, product:product, age:age, state:state,
                  answered:true, billable:true, outcome:outcome, ap:ap, dur:dur });
    }
    /* Week of Mon 12/14: 14 calls, all answered and billable, 1 sold, $327.84 AP */
    add("c01","2026-12-14","2026-12-14","Mon 12/14","10:04 AM","Final Expense",67,"FL","Not sold",null,512);
    add("c02","2026-12-14","2026-12-14","Mon 12/14","12:31 PM","Final Expense",72,"GA","Not sold",null,388);
    add("c03","2026-12-14","2026-12-14","Mon 12/14","3:47 PM","Whole Life",61,"TX","Will call back",null,264);
    add("c04","2026-12-14","2026-12-15","Tue 12/15","9:58 AM","Final Expense",70,"FL","Sold",327.84,1504);
    add("c05","2026-12-14","2026-12-15","Tue 12/15","1:15 PM","Final Expense",66,"NC","Not sold",null,441);
    add("c06","2026-12-14","2026-12-15","Tue 12/15","4:02 PM","Final Expense",75,"OH","Already had a policy",null,197);
    add("c07","2026-12-14","2026-12-16","Wed 12/16","10:22 AM","Final Expense",69,"FL","Not sold",null,623);
    add("c08","2026-12-14","2026-12-16","Wed 12/16","12:05 PM","Final Expense",63,"SC","Hung up",null,58);
    add("c09","2026-12-14","2026-12-16","Wed 12/16","5:19 PM","Final Expense",71,"GA","Not sold",null,355);
    add("c10","2026-12-14","2026-12-17","Thu 12/17","9:41 AM","Final Expense",68,"AL","Not qualified",null,289);
    add("c11","2026-12-14","2026-12-17","Thu 12/17","11:57 AM","Final Expense",74,"FL","Not sold",null,702);
    add("c12","2026-12-14","2026-12-17","Thu 12/17","2:44 PM","Whole Life",65,"TN","Will call back",null,318);
    add("c13","2026-12-14","2026-12-18","Fri 12/18","10:37 AM","Final Expense",70,"FL","Not sold",null,476);
    add("c14","2026-12-14","2026-12-18","Fri 12/18","1:29 PM","Final Expense",62,"GA","Not sold",null,540);
    /* Week of Mon 12/07: 9 calls, 1 sold, $412.50 AP */
    add("p01","2026-12-07","2026-12-07","Mon 12/07","10:12 AM","Final Expense",64,"FL","Not sold",null,402);
    add("p02","2026-12-07","2026-12-07","Mon 12/07","2:03 PM","Final Expense",71,"GA","Sold",412.50,1311);
    add("p03","2026-12-07","2026-12-08","Tue 12/08","11:26 AM","Final Expense",67,"NC","Not sold",null,371);
    add("p04","2026-12-07","2026-12-08","Tue 12/08","3:58 PM","Whole Life",59,"TX","Will call back",null,243);
    add("p05","2026-12-07","2026-12-09","Wed 12/09","9:47 AM","Final Expense",73,"FL","Already had a policy",null,186);
    add("p06","2026-12-07","2026-12-09","Wed 12/09","1:34 PM","Final Expense",66,"OH","Not sold",null,455);
    add("p07","2026-12-07","2026-12-10","Thu 12/10","10:51 AM","Final Expense",69,"SC","Not qualified",null,274);
    add("p08","2026-12-07","2026-12-10","Thu 12/10","4:21 PM","Final Expense",62,"FL","Not sold",null,519);
    add("p09","2026-12-07","2026-12-11","Fri 12/11","11:09 AM","Final Expense",70,"GA","Hung up",null,64);
    return rows;
  }
  var calls = lsGet(LS.calls);
  if(!calls || !calls.length){ calls = seedCalls(); lsSet(LS.calls, calls); }
  function saveCalls(){ lsSet(LS.calls, calls); }

  /* ---------- Settings ---------- */
  var DAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
  var DAY_FULL = { Mon:"Monday", Tue:"Tuesday", Wed:"Wednesday", Thu:"Thursday", Fri:"Friday", Sat:"Saturday", Sun:"Sunday" };
  function defaultSettings(){
    return {
      name: "Roman Manuel",
      email: email,
      phone: "(407) 555-0142",
      days: { Mon:true, Tue:true, Wed:true, Thu:true, Fri:true, Sat:false, Sun:false },
      callsPerDay: "10"
    };
  }
  var settings = lsGet(LS.settings) || defaultSettings();
  function saveSettings(){ lsSet(LS.settings, settings); }

  /* ---------- Status toggle + DND meter ---------- */
  var status = lsGet(LS.status) || { mode: "dnd", dndMinutes: 80 };
  var statusBtn = $("#statusBtn"), statusLabel = $("#statusLabel");
  function renderStatus(){
    var dnd = status.mode === "dnd";
    statusBtn.classList.toggle("dnd", dnd);
    statusLabel.textContent = dnd ? "Do not disturb" : "Available";
    var hrs = Math.floor(status.dndMinutes / 60), mins = status.dndMinutes % 60;
    var label = (hrs ? hrs + "h " : "") + mins + "m";
    var pct = Math.min(100, Math.round(status.dndMinutes / 600 * 100));
    $("#dndFill").style.width = pct + "%";
    $("#dndText").innerHTML = "Do not disturb time this week: <b>" + label + "</b>. Less DND time means higher call priority.";
  }
  statusBtn.addEventListener("click", function(){
    if(status.mode === "dnd"){
      status.mode = "available";
      toast("You are Available. Calls can ring you now. (Demo)");
    } else {
      status.mode = "dnd";
      status.dndMinutes += 5;
      toast("Do not disturb is on. (Demo)");
    }
    lsSet(LS.status, status);
    renderStatus();
  });
  renderStatus();

  /* ---------- View routing ---------- */
  var VIEWS = ["stats","calls","credit","billing","settings","more"];
  var currentView = "stats";
  function goto(view){
    if(VIEWS.indexOf(view) === -1) view = "stats";
    currentView = view;
    VIEWS.forEach(function(v){ $("#view-" + v).classList.toggle("active", v === view); });
    $$(".bottomnav button").forEach(function(b){
      var nav = b.getAttribute("data-nav");
      var on = nav === view || (view === "billing" && nav === "more") || (view === "settings" && nav === "more");
      b.classList.toggle("active", on);
    });
    try { history.replaceState(null, "", "#" + view); } catch(e){}
    window.scrollTo(0, 0);
    if(view === "stats") renderStats();
    if(view === "calls") renderCalls();
  }
  $$(".bottomnav button").forEach(function(b){
    b.addEventListener("click", function(){ goto(b.getAttribute("data-nav")); });
  });
  $$("[data-goto]").forEach(function(el){
    el.addEventListener("click", function(e){
      e.preventDefault();
      goto(el.getAttribute("data-goto"));
    });
  });

  /* ---------- Stats ---------- */
  var WEEKS = [
    { key: "2026-12-07", label: "Week of Mon 12/07" },
    { key: "2026-12-14", label: "Week of Mon 12/14" }
  ];
  var weekIdx = 1;
  var CHART_DAYS = [
    { d: "Mon", off: 0 }, { d: "Tue", off: 1 }, { d: "Wed", off: 2 },
    { d: "Thu", off: 3 }, { d: "Fri", off: 4 }, { d: "Sat", off: 5 }
  ];
  function weekCalls(key){ return calls.filter(function(c){ return c.week === key; }); }
  function summarize(list){
    var answered = list.filter(function(c){ return c.answered; }).length;
    var billable = list.filter(function(c){ return c.billable; }).length;
    var soldList = list.filter(function(c){ return c.outcome === "Sold"; });
    var ap = soldList.reduce(function(sum, c){ return sum + (parseFloat(c.ap) || 0); }, 0);
    return {
      calls: list.length, answered: answered, billable: billable,
      sold: soldList.length, ap: ap,
      pct: answered ? Math.round(soldList.length / answered * 100) : 0
    };
  }
  function money(n){ return "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function isoPlus(iso, days){
    var d = new Date(iso + "T12:00:00");
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }
  function renderStats(){
    var wk = WEEKS[weekIdx];
    $("#wkLabel").textContent = wk.label;
    $("#wkPrev").disabled = weekIdx === 0;
    $("#wkNext").disabled = weekIdx === WEEKS.length - 1;
    var list = weekCalls(wk.key);
    var s = summarize(list);
    $$("#statsCards [data-stat]").forEach(function(el){
      var k = el.getAttribute("data-stat");
      el.textContent = k === "pct" ? s.pct + "%" : s[k];
    });
    $("#apWeek").textContent = money(s.ap);
    $("#dealsWeek").textContent = s.sold;
    $("#usedWeek").textContent = s.calls + " calls, " + money(s.calls * 30);
    /* chart + table */
    var chart = $("#dayChart"), tbody = $("#dayTableBody");
    chart.innerHTML = ""; tbody.innerHTML = "";
    var max = 1;
    var perDay = CHART_DAYS.map(function(cd){
      var iso = isoPlus(wk.key, cd.off);
      var dayList = list.filter(function(c){ return c.iso === iso; });
      var ds = summarize(dayList);
      if(ds.calls > max) max = ds.calls;
      return { label: cd.d, s: ds };
    });
    perDay.forEach(function(pd){
      var col = document.createElement("div");
      col.className = "col" + (pd.s.calls ? "" : " zero");
      var dv = document.createElement("div"); dv.className = "dv"; dv.textContent = pd.s.calls;
      var bar = document.createElement("div"); bar.className = "bar";
      bar.style.height = Math.max(4, Math.round(pd.s.calls / max * 118)) + "px";
      var dl = document.createElement("div"); dl.className = "dl"; dl.textContent = pd.label;
      col.appendChild(dv); col.appendChild(bar); col.appendChild(dl);
      chart.appendChild(col);
      var tr = document.createElement("tr");
      [pd.label, pd.s.calls, pd.s.answered, pd.s.billable].forEach(function(v){
        var td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    /* your days */
    var yd = $("#yourDays");
    yd.innerHTML = "";
    DAYS.forEach(function(d){
      var row = document.createElement("div");
      row.className = "rowline";
      var name = document.createElement("span"); name.textContent = DAY_FULL[d];
      var val = document.createElement("b");
      val.textContent = settings.days[d] ? "On, up to " + settings.callsPerDay + " calls" : "Off";
      if(!settings.days[d]) val.style.color = "var(--muted)";
      row.appendChild(name); row.appendChild(val);
      yd.appendChild(row);
    });
  }
  $("#wkPrev").addEventListener("click", function(){ if(weekIdx > 0){ weekIdx--; renderStats(); } });
  $("#wkNext").addEventListener("click", function(){ if(weekIdx < WEEKS.length - 1){ weekIdx++; renderStats(); } });
  $("#segChart").addEventListener("click", function(){
    $("#segChart").classList.add("active"); $("#segTable").classList.remove("active");
    $("#chartWrap").style.display = ""; $("#chartTableWrap").style.display = "none";
  });
  $("#segTable").addEventListener("click", function(){
    $("#segTable").classList.add("active"); $("#segChart").classList.remove("active");
    $("#chartWrap").style.display = "none"; $("#chartTableWrap").style.display = "";
  });

  /* ---------- Calls ---------- */
  var range = "week", summaryFilter = "all", outcomeFilter = "all";
  var outcomeSel = $("#outcomeFilter");
  OUTCOMES.forEach(function(o){
    var opt = document.createElement("option");
    opt.value = o; opt.textContent = o;
    outcomeSel.appendChild(opt);
  });
  outcomeSel.addEventListener("change", function(){ outcomeFilter = outcomeSel.value; renderCalls(); });

  $$("#rangeBar button").forEach(function(b){
    b.addEventListener("click", function(){
      range = b.getAttribute("data-range");
      $$("#rangeBar button").forEach(function(x){ x.classList.toggle("active", x === b); });
      $("#customRange").classList.toggle("open", range === "custom");
      renderCalls();
    });
  });
  $("#custApply").addEventListener("click", renderCalls);
  $$("#callSummary [data-filter]").forEach(function(card){
    card.addEventListener("click", function(){
      summaryFilter = card.getAttribute("data-filter");
      $$("#callSummary [data-filter]").forEach(function(x){ x.classList.toggle("sel", x === card); });
      renderCalls();
    });
  });

  function rangedCalls(){
    if(range === "week") return weekCalls("2026-12-14");
    if(range === "last") return weekCalls("2026-12-07");
    if(range === "today") return calls.filter(function(c){ return c.iso === "2026-12-18"; });
    if(range === "custom"){
      var from = $("#custFrom").value || "0000-01-01";
      var to = $("#custTo").value || "9999-12-31";
      return calls.filter(function(c){ return c.iso >= from && c.iso <= to; });
    }
    return calls.slice();
  }
  function fmtDur(sec){
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  var playerTimer = null, playerState = { call: null, pos: 0, playing: false };
  function openPlayer(call){
    playerState = { call: call, pos: 0, playing: true };
    $("#playerTitle").textContent = call.product + ", " + call.age + ", " + call.state + " · " + call.day + " " + call.time;
    $("#playerDur").textContent = fmtDur(call.dur);
    $("#player").classList.add("open");
    runPlayer();
  }
  function runPlayer(){
    clearInterval(playerTimer);
    $("#playToggle").innerHTML = playerState.playing ? "&#10073;&#10073;" : "&#9654;";
    if(!playerState.playing) return;
    playerTimer = setInterval(function(){
      playerState.pos += 1;
      if(playerState.pos >= playerState.call.dur){
        playerState.pos = playerState.call.dur;
        playerState.playing = false;
        runPlayer();
      }
      $("#playerFill").style.width = (playerState.call.dur ? (playerState.pos / playerState.call.dur * 100) : 0) + "%";
      $("#playerCur").textContent = fmtDur(playerState.pos);
    }, 250);
  }
  $("#playToggle").addEventListener("click", function(){
    if(!playerState.call) return;
    if(playerState.pos >= playerState.call.dur) playerState.pos = 0;
    playerState.playing = !playerState.playing;
    runPlayer();
  });
  $("#playerClose").addEventListener("click", function(){
    playerState.playing = false;
    clearInterval(playerTimer);
    $("#player").classList.remove("open");
  });

  function closeAllMenus(except){
    $$(".rowmenu .menu.open").forEach(function(m){ if(m !== except) m.classList.remove("open"); });
  }
  document.addEventListener("click", function(){ closeAllMenus(null); });

  function renderCalls(){
    var base = rangedCalls();
    var s = summarize(base);
    $$("#callSummary [data-cstat]").forEach(function(el){
      var k = el.getAttribute("data-cstat");
      el.textContent = k === "pct" ? s.pct + "%" : s[k];
    });
    var list = base.filter(function(c){
      if(summaryFilter === "answered" && !c.answered) return false;
      if(summaryFilter === "billable" && !c.billable) return false;
      if(summaryFilter === "sold" && c.outcome !== "Sold") return false;
      if(outcomeFilter !== "all" && c.outcome !== outcomeFilter) return false;
      return true;
    });
    $("#callsCount").textContent = "Showing " + list.length + " of " + base.length + " calls";
    $("#callsEmpty").style.display = list.length ? "none" : "block";
    var tbody = $("#callsBody");
    tbody.innerHTML = "";
    list.forEach(function(c){
      var tr = document.createElement("tr");

      var tdCall = document.createElement("td");
      var tag = document.createElement("span"); tag.className = "tag"; tag.textContent = "Inbound";
      var main = document.createElement("div");
      main.innerHTML = "<b></b>";
      main.querySelector("b").textContent = c.product + ", " + c.age + ", " + c.state;
      var meta = document.createElement("div"); meta.className = "meta"; meta.textContent = c.day + " · " + c.time + " ET · Rec " + fmtDur(c.dur);
      tdCall.appendChild(tag); tdCall.appendChild(main); tdCall.appendChild(meta);
      tr.appendChild(tdCall);

      var tdOut = document.createElement("td");
      var sel = document.createElement("select");
      sel.className = "outcome";
      OUTCOMES.forEach(function(o){
        var opt = document.createElement("option");
        opt.value = o; opt.textContent = o;
        if(o === c.outcome) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.addEventListener("change", function(){
        c.outcome = sel.value;
        if(c.outcome !== "Sold") { /* AP stays editable either way */ }
        saveCalls();
        renderCalls();
      });
      tdOut.appendChild(sel);
      tr.appendChild(tdOut);

      var tdAp = document.createElement("td");
      renderApCell(tdAp, c);
      tr.appendChild(tdAp);

      var tdRec = document.createElement("td");
      var play = document.createElement("button");
      play.className = "iconbtn"; play.type = "button"; play.innerHTML = "&#9654;";
      play.title = "Play recording (demo)";
      play.addEventListener("click", function(){ openPlayer(c); });
      tdRec.appendChild(play);
      tr.appendChild(tdRec);

      var tdMore = document.createElement("td");
      var wrap = document.createElement("div");
      wrap.className = "rowmenu";
      var mb = document.createElement("button");
      mb.className = "iconbtn"; mb.type = "button"; mb.innerHTML = "&#8943;"; mb.title = "More actions";
      var menu = document.createElement("div");
      menu.className = "menu";
      [["Download recording", "Demo only. No file downloads in the demo."],
       ["Send to review", "Sent to review. (Demo, nothing left this browser.)"],
       ["Cancel call credit", "Demo only. Credit changes are disabled."]].forEach(function(pair){
        var b = document.createElement("button");
        b.type = "button"; b.textContent = pair[0];
        b.addEventListener("click", function(ev){
          ev.stopPropagation();
          menu.classList.remove("open");
          toast(pair[1]);
        });
        menu.appendChild(b);
      });
      mb.addEventListener("click", function(ev){
        ev.stopPropagation();
        var wasOpen = menu.classList.contains("open");
        closeAllMenus(null);
        if(!wasOpen) menu.classList.add("open");
      });
      wrap.appendChild(mb); wrap.appendChild(menu);
      tdMore.appendChild(wrap);
      tr.appendChild(tdMore);

      tbody.appendChild(tr);
    });
  }
  function renderApCell(td, c){
    td.innerHTML = "";
    if(td.dataset.editing === "1"){
      var wrap = document.createElement("div");
      wrap.className = "apedit";
      var inp = document.createElement("input");
      inp.type = "text"; inp.inputMode = "decimal";
      inp.value = c.ap != null ? c.ap : "";
      inp.placeholder = "0.00";
      var save = document.createElement("button");
      save.className = "apbtn"; save.type = "button"; save.textContent = "Save";
      save.addEventListener("click", function(){
        var v = parseFloat(inp.value.replace(/[^0-9.]/g, ""));
        c.ap = isNaN(v) ? null : Math.round(v * 100) / 100;
        if(c.ap != null && c.outcome !== "Sold") c.outcome = "Sold";
        delete td.dataset.editing;
        saveCalls();
        renderCalls();
      });
      wrap.appendChild(inp); wrap.appendChild(save);
      td.appendChild(wrap);
      inp.focus();
      return;
    }
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "apbtn" + (c.ap == null ? " empty" : "");
    btn.textContent = c.ap == null ? "Add AP" : money(c.ap);
    btn.title = "Edit AP";
    btn.addEventListener("click", function(){
      td.dataset.editing = "1";
      renderApCell(td, c);
    });
    td.appendChild(btn);
  }

  /* ---------- Billing packages ---------- */
  var PACKAGES = [
    { sub: true, name: "Lite Week", price: 1050, per: "per week", desc: "Up to 35 calls in the week. You choose up to 7 first-in-line calls a day at $30 a call.", modal: "Lite Week, $1,050" },
    { sub: true, name: "Core Week", price: 1500, per: "per week", desc: "Up to 50 calls in the week. You set 5, 7, 10, 12 or 15 calls a day, 10 to start.", modal: "Core Week, $1,500", featured: true },
    { sub: true, name: "Overtime Week", price: 1800, per: "per week", desc: "Up to 60 calls. First 2 calls a day ride the priority line, then your daily pick of 5 to 15.", modal: "Overtime Week, $1,800" },
    { name: "Day Pass", price: 300, per: "one day", desc: "10 calls today when you pay by 10 AM ET, then free backup calls. A 7 call pass runs $210.", modal: "Day Pass, 10 calls, $300" },
    { name: "Saturday Day", price: 300, per: "one Saturday", desc: "10 calls on a Saturday we switch on. Buy by 10 AM ET that Saturday.", modal: "Saturday Day, $300" },
    { name: "Backup agent", price: 75, per: "per day", desc: "Steps in when every first-in-line agent is busy. No promised count. $75 a day or $375 a week of 5 business days.", modal: "Backup agent, one day, $75" }
  ];
  var pkgList = $("#pkgList");
  PACKAGES.forEach(function(p){
    var card = document.createElement("article");
    card.className = "pkgcard" + (p.featured ? " featured" : "");
    var pkg = document.createElement("p"); pkg.className = "pkg"; pkg.textContent = p.name;
    var price = document.createElement("p"); price.className = "price";
    price.innerHTML = "$" + p.price.toLocaleString("en-US") + " <small></small>";
    price.querySelector("small").textContent = p.per;
    var desc = document.createElement("p"); desc.className = "desc"; desc.textContent = p.desc;
    var row = document.createElement("div"); row.className = "btnrow";
    if(p.sub){
      var sub = document.createElement("button");
      sub.className = "btn sm"; sub.type = "button"; sub.textContent = "Subscribe";
      sub.addEventListener("click", function(){ openBuy(p.modal, "Subscribe, renews weekly"); });
      row.appendChild(sub);
    }
    var buy = document.createElement("button");
    buy.className = (p.sub ? "btn ghost sm" : "btn sm"); buy.type = "button"; buy.textContent = p.sub ? "Buy one week" : "Buy";
    buy.addEventListener("click", function(){ openBuy(p.modal, "Buy one week only"); });
    row.appendChild(buy);
    card.appendChild(pkg); card.appendChild(price); card.appendChild(desc); card.appendChild(row);
    pkgList.appendChild(card);
  });
  var unusedNote = document.createElement("p");
  unusedNote.className = "sub";
  unusedNote.style.marginTop = "2px";
  unusedNote.textContent = "Unused calls stay on your account for 2 weeks. Backup calls after your daily allotment run on leftover calls from earlier days.";
  pkgList.appendChild(unusedNote);

  /* ---------- Checkout modal ---------- */
  var buyModal = $("#buyModal");
  function openModal(m){ m.classList.add("open"); document.body.style.overflow = "hidden"; }
  function closeModal(m){ m.classList.remove("open"); document.body.style.overflow = ""; }
  function openBuy(pkgLabel, mode){
    var sel = $("#fPkg");
    for(var i = 0; i < sel.options.length; i++){
      if(sel.options[i].text === pkgLabel) sel.selectedIndex = i;
    }
    if(mode) $("#fMode").value = mode;
    $("#fEmail").value = settings.email || email;
    $("#fName").value = settings.name || "";
    $("#fPhone").value = settings.phone || "";
    $("#buyOk").style.display = "none";
    openModal(buyModal);
  }
  $("#buyCancel").addEventListener("click", function(){ closeModal(buyModal); });
  buyModal.addEventListener("click", function(e){ if(e.target === buyModal) closeModal(buyModal); });
  $("#buyForm").addEventListener("submit", function(e){
    e.preventDefault();
    $("#buyOk").style.display = "block";
  });
  $("#cancelSeatBtn").addEventListener("click", function(){
    $("#seatNote").style.display = "block";
  });
  $("#promoBtn").addEventListener("click", function(){
    $("#promoNote").style.display = "block";
  });
  $$(".receipt-link").forEach(function(a){
    a.addEventListener("click", function(e){
      e.preventDefault();
      toast("Demo only. Receipts open in the billing portal in the live version.");
    });
  });
  /* Billing day checkboxes mirror settings days */
  $$("#billingDays input").forEach(function(cb){
    cb.checked = !!settings.days[cb.value];
    cb.addEventListener("change", function(){
      settings.days[cb.value] = cb.checked;
      saveSettings();
      renderDayToggles();
    });
  });

  /* ---------- Settings ---------- */
  function renderSettings(){
    $$("[data-setview]").forEach(function(el){
      var k = el.getAttribute("data-setview");
      el.textContent = settings[k];
    });
    $("#callsPerDay").value = settings.callsPerDay;
    renderDayToggles();
  }
  function renderDayToggles(){
    var wrap = $("#dayToggles");
    wrap.innerHTML = "";
    DAYS.forEach(function(d){
      var row = document.createElement("div");
      row.className = "tglrow";
      var label = document.createElement("span");
      label.innerHTML = "<b></b>";
      label.querySelector("b").textContent = DAY_FULL[d];
      var tgl = document.createElement("label");
      tgl.className = "tgl";
      var input = document.createElement("input");
      input.type = "checkbox";
      input.checked = !!settings.days[d];
      input.addEventListener("change", function(){
        settings.days[d] = input.checked;
        var bd = $("#billingDays input[value='" + d + "']");
        if(bd) bd.checked = input.checked;
      });
      var tr = document.createElement("span"); tr.className = "tr";
      tgl.appendChild(input); tgl.appendChild(tr);
      row.appendChild(label); row.appendChild(tgl);
      wrap.appendChild(row);
    });
  }
  $$("[data-change]").forEach(function(btn){
    btn.addEventListener("click", function(){
      var k = btn.getAttribute("data-change");
      var view = $("[data-setview='" + k + "']");
      if(view.querySelector("input")) return;
      var inp = document.createElement("input");
      inp.type = k === "email" ? "email" : (k === "phone" ? "tel" : "text");
      inp.value = settings[k];
      view.innerHTML = "";
      view.appendChild(inp);
      inp.focus();
      inp.addEventListener("blur", function(){
        settings[k] = inp.value.trim() || settings[k];
        view.textContent = settings[k];
      });
      inp.addEventListener("keydown", function(e){ if(e.key === "Enter"){ e.preventDefault(); inp.blur(); } });
    });
  });
  $("#callsPerDay").addEventListener("change", function(){
    settings.callsPerDay = this.value;
  });
  $("#saveSettings").addEventListener("click", function(){
    settings.callsPerDay = $("#callsPerDay").value;
    saveSettings();
    var note = $("#savedNote");
    note.style.display = "inline";
    setTimeout(function(){ note.style.display = "none"; }, 2600);
    toast("Settings saved in this browser. (Demo)");
  });

  /* ---------- More ---------- */
  $("#moreEmail").textContent = email;
  var msgModal = $("#msgModal");
  $("#msgOpen").addEventListener("click", function(){
    $("#msgOk").style.display = "none";
    openModal(msgModal);
  });
  $("#msgCancel").addEventListener("click", function(){ closeModal(msgModal); });
  msgModal.addEventListener("click", function(e){ if(e.target === msgModal) closeModal(msgModal); });
  $("#msgForm").addEventListener("submit", function(e){
    e.preventDefault();
    $("#msgOk").style.display = "block";
  });
  $("#themeNoteBtn").addEventListener("click", function(){
    toast("Dark theme is on. This demo ships dark only.");
  });
  $("#resetDemo").addEventListener("click", function(){
    calls = seedCalls();
    saveCalls();
    settings = defaultSettings();
    saveSettings();
    renderSettings();
    renderStats();
    renderCalls();
    $$("#billingDays input").forEach(function(cb){ cb.checked = !!settings.days[cb.value]; });
    toast("Demo data reset to the seeded sample week.");
  });
  $("#signOut").addEventListener("click", function(){
    try { localStorage.removeItem(LS.auth); } catch(e){}
    location.href = "index.html";
  });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape"){ closeModal(buyModal); closeModal(msgModal); }
  });

  /* ---------- Init ---------- */
  renderSettings();
  renderStats();
  renderCalls();
  var startView = (location.hash || "#stats").slice(1);
  goto(VIEWS.indexOf(startView) > -1 ? startView : "stats");
})();
