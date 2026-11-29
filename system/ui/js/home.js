/* ==========================================================================
   moss 概览面板
   - 只在「没有选中插件 / 历史记录」时显示
   - 这里只表达一个概念：插件
   - 所有数字来自插件启动记录；历史里的文件运行属于左侧「历史」，不混进来
   ========================================================================== */
const HOME = Vue.reactive({
  rev: 0,
  year: new Date().getFullYear(),
  month: new Date().getMonth(),
  mode: "ai",
  idea: "",
  manual: {name: "", id: "", desc: "", task: ""},
  busy: false,
  err: "",
  stats: { today: 0, month: 0, total: 0, active_days: 0, days: {}, months: {} },
  created: { today: 0, month: 0, total: 0, active_days: 0, days: {}, months: {} },
  recent: [],            /* 插件最近启动：从 user_data/state/_plugin_runs.jsonl 聚合 */
  recentMode: "plugin",  /* plugin = 插件最近运行（默认）｜hist = 命令/路径历史 */
});

/* 概览里的插件分组直接复用左侧列表的 GROUPS，不再维护一份写死的分类表。
 * 这样新增分组、拖动分组、把插件放进别的组，首页和列表页会始终一致。 */
function homeSectionsOf(plugins){
  const rows = (plugins || []).slice();
  const groups = (typeof GROUPS !== "undefined" && GROUPS && Array.isArray(GROUPS.list))
    ? GROUPS.list : [];
  if (!groups.length){
    return rows.length
      ? [{id: "__all__", title: "全部插件", icon: "package", rows: rows}]
      : [];
  }

  const byGroup = new Map();
  const owner = new Map();
  groups.forEach(g => {
    byGroup.set(g.id, []);
    (g.ids || []).forEach(id => {
      if (!owner.has(id)) owner.set(id, g.id);   // 和列表页一样：同一个插件只归第一个组
    });
  });

  const rest = [];
  rows.forEach(p => {
    const gid = owner.get(p.id);
    if (gid && byGroup.has(gid)) byGroup.get(gid).push(p);
    else rest.push(p);
  });

  const out = [];
  groups.forEach(g => {
    const groupRows = byGroup.get(g.id) || [];
    if (groupRows.length){
      out.push({id: "g:" + g.id, title: g.name || "（没名字的分组）",
                icon: "folder", rows: groupRows});
    }
  });
  if (rest.length){
    out.push({id: "__free__", title: "未分组", icon: "package", rows: rest});
  }
  return out;
}
function hmPad(n){ return String(n).padStart(2, "0"); }

/* 「刚刚 / N 分钟前 / 今天 09:30 / 昨天 21:05 / 11-27」——历史记录的时间戳
   是 `2026-11-29T17:00` 这种字符串，直接 new Date 不一定认，先补成 T 分隔。 */
function hmAgo(ts){
  const s = String(ts || "").trim().replace(" ", "T");
  if (!s) return "";
  const d = new Date(s);
  if (isNaN(d.getTime())) return "";
  const diff = Date.now() - d.getTime();
  if (diff >= 0 && diff < 60000) return "刚刚";
  if (diff >= 0 && diff < 3600000) return Math.max(1, Math.round(diff / 60000)) + " 分钟前";
  const hm = hmPad(d.getHours()) + ":" + hmPad(d.getMinutes());
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const d0 = new Date(d); d0.setHours(0, 0, 0, 0);
  const days = Math.round((t0 - d0) / 86400000);
  if (days === 0) return "今天 " + hm;
  if (days === 1) return "昨天 " + hm;
  return (d.getMonth() + 1) + "-" + hmPad(d.getDate());
}

function hmDayKey(d){
  return d.getFullYear() + "-" + hmPad(d.getMonth() + 1) + "-" + hmPad(d.getDate());
}
function hmHeatLevel(v){
  if (v <= 0) return 0;
  if (v <= 2) return 1;
  if (v <= 5) return 2;
  if (v <= 10) return 3;
  return 4;
}
async function homeRefresh(){
  let runs = null, creates = null, recent = null;
  try{
    if (window.pywebview && pywebview.api && typeof pywebview.api.plugin_run_stats === "function")
      runs = await pywebview.api.plugin_run_stats();
  }catch(e){ runs = null; }
  try{
    if (window.pywebview && pywebview.api && typeof pywebview.api.plugin_recent_runs === "function")
      recent = await pywebview.api.plugin_recent_runs(8);
  }catch(e){ recent = null; }
  if (recent && recent.ok && Array.isArray(recent.items)) HOME.recent = recent.items;
  try{
    if (window.pywebview && pywebview.api && typeof pywebview.api.plugin_create_stats === "function")
      creates = await pywebview.api.plugin_create_stats();
  }catch(e){ creates = null; }
  if (runs && runs.ok){
    HOME.stats = {
      today: +runs.today || 0,
      month: +runs.month || 0,
      total: +runs.total || 0,
      active_days: +runs.active_days || 0,
      days: runs.days || {},
      months: runs.months || {},
    };
  }
  if (creates && creates.ok){
    HOME.created = {
      today: +creates.today || 0,
      month: +creates.month || 0,
      total: +creates.total || 0,
      active_days: +creates.active_days || 0,
      days: creates.days || {},
      months: creates.months || {},
    };
  }
  HOME.rev++;
}

let _homeRefreshT = null;
function homeScheduleRefresh(){
  if (_homeRefreshT) clearTimeout(_homeRefreshT);
  _homeRefreshT = setTimeout(() => { _homeRefreshT = null; homeRefresh(); }, 180);
}
window.homeRefresh = homeRefresh;
window.homeScheduleRefresh = homeScheduleRefresh;
window.homeBump = function(){ HOME.rev++; };

const MossHome = {
  name: "moss-home",
  data(){ return { H: HOME }; },
  computed: {
    pluginList(){
      this.H.rev;
      return ((typeof DATA !== "undefined" && DATA && DATA.packages) || []).slice();
    },
    pluginTotal(){ return this.pluginList.length; },
    createdMonth(){
      this.H.rev;
      return +this.H.created.month || 0;
    },

    sections(){
      this.H.rev;
      /* 列表页的分组、搜索排序都在这两个响应式对象里；home 要跟着一起变。 */
      if (typeof GROUPS !== "undefined" && GROUPS) GROUPS.rev;
      if (typeof LISTR !== "undefined" && LISTR) LISTR.rev;
      /* DATA 要等 init() 里的 pywebview.api.state() 回来才有；挂载首帧时不能直接碰它。 */
      const rows = (typeof _sortedPkgs === "function" && typeof DATA !== "undefined" && DATA)
        ? _sortedPkgs() : this.pluginList;
      return homeSectionsOf(rows);
    },

    runningTasks(){
      this.H.rev;
      const out = [];
      const seen = {};
      const pkgs = this.pluginList;
      const runs = (typeof RUNS !== "undefined" && RUNS) ? RUNS : {};

      Object.keys(runs).forEach(key => {
        const run = runs[key] || {};
        const isHist = key.indexOf("hist:") === 0;
        const p = !isHist ? pkgs.find(x => x.id === key) : null;
        const it = isHist ? ((typeof HIST !== "undefined" ? HIST : []).find(x =>
          (typeof histKey === "function") && histKey(x) === key) || null) : null;
        let icon = '<span class="hm-item-icon">' + ico("terminal", "i") + '</span>';
        if (p && typeof iconHTML === "function") icon = iconHTML(p, "hm-item-icon");
        else if (it && typeof histIconHTML === "function") icon = histIconHTML(it, "hm-item-icon");
        let startedAt = +run.startedAt || +run.t0 || 0;
        out.push({
          key: key, name: p ? p.name : (it ? it.name : (key.replace(/^hist:/, "").split(" ")[0] || key)),
          icon: icon, startedAt: startedAt, isHist: !!isHist, packageId: p ? p.id : "",
          canOpen: !!(p || it),
        });
        seen[key] = true;
      });

      const pst = (typeof PST !== "undefined" && PST) ? PST : {};
      Object.keys(pst).forEach(id => {
        if (seen[id]) return;
        const st = pst[id] || {};
        if (!st.running) return;
        const p = pkgs.find(x => x.id === id);
        if (!p) return;
        let startedAt = 0;
        try{
          const s = st.procs && st.procs[0] ? String(st.procs[0].started || "") : "";
          if (s) startedAt = new Date(s.replace(" ", "T")).getTime() || 0;
        }catch(e){}
        out.push({
          key: id, name: p.name,
          icon: (typeof iconHTML === "function") ? iconHTML(p, "hm-item-icon")
                : ('<span class="hm-item-icon">' + ico("package", "i") + '</span>'),
          startedAt: startedAt, isHist: false, packageId: id, canOpen: true, external: true,
        });
      });
      return out;
    },
    runningCount(){ return this.runningTasks.length; },

    /* 「最近运行」默认看**插件**：后端 `_plugin_runs.jsonl` 里每次成功启动插件的
       记录（{ts,pid}），这里按插件去重、只留最后一次，新的在前。
       toggle 到「历史」才是左侧那份命令/路径历史（HIST）。
       两条路径都只负责展示：点插件 = 选中它看详情；点历史 = 选中那条历史，不重跑。 */
    recentPlugins(){
      this.H.rev;
      const list = Array.isArray(this.H.recent) ? this.H.recent : [];
      const pkgs = this.pluginList;
      return list.map(r => {
        const id = String(r.pid || "");
        const p = pkgs.find(x => x.id === id) || null;
        let icon = '<span class="hm-item-icon">' + ico("package", "i") + '</span>';
        try{ if (p && typeof iconHTML === "function") icon = iconHTML(p, "hm-item-icon"); }catch(e){}
        return {
          key: "p:" + id, pid: id, pkg: p,
          name: p ? p.name : (id || "?"),
          icon: icon, when: hmAgo(r.ts), raw: r,
        };
      });
    },
    recentHist(){
      this.H.rev;
      const hist = (typeof HIST !== "undefined" && Array.isArray(HIST)) ? HIST.slice() : [];
      hist.sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));
      return hist.slice(0, 8).map(it => {
        let icon = '<span class="hm-item-icon">' + ico("terminal", "i") + '</span>';
        try{ if (typeof histIconHTML === "function") icon = histIconHTML(it, "hm-item-icon"); }catch(e){}
        return {
          key: (typeof histKey === "function") ? histKey(it) : String(it.target || ""),
          name: it.name || it.target || "?",
          icon: icon, when: hmAgo(it.ts), raw: it,
        };
      });
    },
    recentRows(){ return this.H.recentMode === "hist" ? this.recentHist : this.recentPlugins; },

    /* 唯一口径：后端记录的「插件启动」事件。 */
    dayCounts(){
      this.H.rev;
      return this.H.stats.days || {};
    },
    todayExtra(){
      this.H.rev;
      return Math.max(0, this.runningCount - (+this.H.stats.today || 0));
    },
    todayCount(){
      this.H.rev;
      return (+this.H.stats.today || 0) + this.todayExtra;
    },
    monthCount(){
      this.H.rev;
      return (+this.H.stats.month || 0) + this.todayExtra;
    },
    monthActiveDays(){
      this.H.rev;
      return (+this.H.stats.active_days || 0) +
        (this.todayExtra > 0 && !(+this.H.stats.today || 0) ? 1 : 0);
    },
    todayMeta(){
      this.H.rev;
      if (this.runningCount) return "其中 " + this.runningCount + " 个插件正在运行";
      if (this.todayCount) return "次插件启动";
      return "今天还没有启动插件";
    },
    calendar(){
      this.H.rev;
      const year = this.H.year, month = this.H.month;
      const first = new Date(year, month, 1);
      const startOffset = (first.getDay() + 6) % 7;
      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const rows = Math.ceil((startOffset + daysInMonth) / 7);
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const cells = [];
      let active = 0, monthTotal = 0;
      const statsDays = this.H.stats.days || {};
      const createdDays = this.H.created.days || {};

      for (let i = 0; i < rows * 7; i++){
        let dayNum, mo;
        if (i < startOffset){
          const prevDays = new Date(year, month, 0).getDate();
          dayNum = prevDays - startOffset + 1 + i; mo = -1;
        }else if (i >= startOffset + daysInMonth){
          dayNum = i - startOffset - daysInMonth + 1; mo = 1;
        }else{
          dayNum = i - startOffset + 1; mo = 0;
        }
        const d = new Date(year, month + mo, dayNum);
        const key = hmDayKey(d);
        const future = d.getTime() > today.getTime();
        const isToday = d.getTime() === today.getTime();
        const count = (+statsDays[key] || 0) + (isToday ? this.todayExtra : 0);
        const created = +createdDays[key] || 0;
        if (!mo && count > 0){ active++; monthTotal += count; }
        cells.push({
          day: dayNum, key: key, other: mo !== 0, today: isToday, future: future,
          count: count, heat: future ? 0 : hmHeatLevel(count),
          hasRuns: !future && (count > 0 || created > 0),
          tip: (d.getMonth() + 1) + "月" + d.getDate() + "日\n" +
               (future ? "暂无数据" : ("启动 " + count + " 次" +
                 (created ? ("\n新建 " + created + " 个插件") : "") +
                 (isToday && this.runningCount ? ("\n其中 " + this.runningCount + " 个插件正在运行") : ""))),
        });
      }
      return {
        label: year + "年" + (month + 1) + "月",
        cells: cells,
        activeDays: active,
        monthTotal: monthTotal,
      };
    },
  },
  mounted(){
    homeRefresh();
    if (!window.__homeTick){
      window.__homeTick = setInterval(() => {
        const pane = document.getElementById("pane-home");
        if (pane && pane.classList.contains("on")) HOME.rev++;
      }, 1000);
      window.__homeStatTick = setInterval(() => {
        const pane = document.getElementById("pane-home");
        if (pane && pane.classList.contains("on")) homeRefresh();
      }, 60000);
    }
  },
  methods: {
    ico: ico,
    iconHTML: iconHTML,
    mode(m){
      this.H.mode = m === "manual" ? "manual" : "ai";
      this.H.err = "";
    },
    async createPlugin(modeOverride){
      const mode = (modeOverride === "manual" || modeOverride === "ai")
        ? modeOverride : this.H.mode;
      if (this.H.busy) return;
      this.H.err = "";

      /* AI 创建：首页一次点击就走完整条链路（定 id/名字 → 建包 → 打开 AI 开工），
         不再先弹「新建包」让用户点第二次。 */
      if (mode === "ai"){
        const idea = String(this.H.idea || "").trim();
        if (!idea){
          this.H.err = "先说一句你想让它干什么 —— 一句话就行";
          return;
        }
        const air = window.__AIR;
        if (air && air.busy){
          this.H.err = "AI 正在忙，等当前任务结束再生成";
          return;
        }
        const api = window.pywebview && window.pywebview.api;
        if (!api){
          this.H.err = "还没连上宿主，稍等一下再试";
          return;
        }

        this.H.busy = true;
        try{
          let sug = null;
          try{ sug = await api.ai_suggest_pkg(idea); }
          catch(e){ sug = {ok: false, msg: "AI 调用失败：" + ((e && e.message) || e)}; }
          if (!sug || !sug.ok){
            this.H.err = (sug && sug.msg) || "AI 没给出结果";
            return;
          }

          const id = String(sug.id || "").trim().toLowerCase();
          if (!/^[a-z][a-z0-9_-]{0,31}$/.test(id)){
            this.H.err = "AI 给出的包 ID 不合法，换个说法再试一次";
            return;
          }

          let r = null;
          try{ r = await api.new_pkg(id, sug.name || "", sug.desc || ""); }
          catch(e){ r = {ok: false, msg: "创建失败：" + ((e && e.message) || e)}; }
          if (!r || !r.ok){
            this.H.err = (r && r.msg) || "创建失败（没有返回原因）";
            return;
          }

          this.H.idea = "";
          toast("已创建 " + PSYM + id + (sug.name ? " · " + sug.name : ""));
          await init();
          select(id, true);

          let np = (DATA.packages || []).find(p => p.id === id) || null;
          if ((!np || !np.dir) && typeof refreshPkgs === "function"){
            await refreshPkgs(id);
            np = (DATA.packages || []).find(p => p.id === id) || null;
          }
          if (!np || !np.dir){
            this.H.err = "新包建好了，但包列表里还没刷出来 —— 点一下左上角 ⟳ 再开工。";
            toast(this.H.err, true);
            return;
          }
          if (!cur || cur.id !== id) select(id, true);

          const task = String(sug.task || "").trim() ||
                       String(sug.desc || "").trim() ||
                       ("做一个「" + id + "」的包");
          setTab("ai");
          await new Promise(res => setTimeout(res, 250));
          window.__AIR.task = task;
          try{ if (typeof aiScopeReset === "function") aiScopeReset(); }catch(e){}
          try{
            if (typeof aiStart === "function") await aiStart({dir: np.dir});
          }catch(e){
            toast("AI 没起得来：" + ((e && e.message) || e), true);
          }
        }catch(e){
          this.H.err = "生成失败：" + ((e && e.message) || e);
        }finally{
          this.H.busy = false;
        }
        return;
      }

      /* 手动编写直接在首页表单里创建，不再弹窗。 */
      const id = String(this.H.manual.id || "").trim().toLowerCase();
      const name = String(this.H.manual.name || "").trim();
      const desc = String(this.H.manual.desc || "").trim();
      if (!/^[a-z][a-z0-9_-]{0,31}$/.test(id)){
        this.H.err = "包 ID 要小写字母开头，只含 a-z、0-9、-、_（最长 32 位）";
        return;
      }
      this.H.busy = true;
      let r = null;
      try{ r = await pywebview.api.new_pkg(id, name, desc); }
      catch(e){ r = {ok: false, msg: "创建失败：" + ((e && e.message) || e)}; }
      finally{ this.H.busy = false; }
      if (!r || !r.ok){
        this.H.err = (r && r.msg) || "创建失败（没有返回原因）";
        return;
      }
      this.H.manual = {name: "", id: "", desc: "", task: ""};
      toast("已创建 " + PSYM + id + (name ? " · " + name : ""));
      await init();
      select(id, true);
    },
    shiftMonth(delta){
      let m = this.H.month + delta;
      this.H.year += Math.floor(m / 12);
      this.H.month = ((m % 12) + 12) % 12;
      this.H.rev++;
    },
    openTask(t){
      if (!t || !t.canOpen) return;
      try{
        if (t.isHist){
          const it = (HIST || []).find(x => histKey(x) === t.key);
          if (it) selectHist(it);
        }else if (t.packageId){
          if (typeof setSide === "function") setSide("pkg");
          select(t.packageId);
        }
      }catch(e){}
    },
    async stopTask(t){
      if (!t || !t.key) return;
      try{
        if (t.external && typeof stopFromList === "function") await stopFromList(t.key);
        else if (typeof stopRun === "function") await stopRun(t.key);
      }catch(e){}
      setTimeout(() => { homeRefresh(); }, 350);
      HOME.rev++;
    },
    elapsed(t){
      this.H.rev;
      if (!t || !t.startedAt) return "运行中";
      const diff = Math.max(0, Math.floor((Date.now() - t.startedAt) / 1000));
      return hmPad(Math.floor(diff / 3600)) + ":" +
             hmPad(Math.floor((diff % 3600) / 60)) + ":" + hmPad(diff % 60);
    },
    openPkg(p){
      if (!p) return;
      try{
        if (typeof setSide === "function") setSide("pkg");
        select(p.id);
      }catch(e){}
    },
    /* 点「最近运行」里的一条：
       插件 → 选中这个包看详情；历史 → 选中那条历史看详情。都不重跑。 */
    openRecent(it){
      try{
        if (!it) return;
        if (it.pkg && typeof select === "function"){ select(it.pkg.id); return; }
        if (it.raw && typeof selectHist === "function") selectHist(it.raw, false);
      }catch(e){}
    },
    setRecentMode(m){ this.H.recentMode = (m === "hist") ? "hist" : "plugin"; },
    pkgTitle(p){
      return (p.name || p.id) + " · " + PSYM + p.id;
    },
    pkgCmd(p){
      return PSYM + String((p && p.id) || "");
    },
    /* 瀑布流：`grid-auto-rows` 是 10px 细条 + 18px 列间距，每张分组卡按自身高度
       跨 N 条，列与列之间才会高低错落（照抄 zeen.xin/tools 那套 masonry 写法）。
       高度只跟内容有关、跟 span 无关，所以直接量就行，不用先归零重排。 */
    masonrySync(){
      const box = this.$refs.masonry;
      if (!box) return;
      const ROW = 10, GAP = 18;
      try{
        box.querySelectorAll(".hm-cat").forEach(card => {
          /* 量的是**内容**高度：卡片本身已经被 grid-auto-rows 压成一条（10px），
             getBoundingClientRect 拿到的是被压扁后的高度，只有 scrollHeight 才是
             它真正需要的高度（overflow:hidden 也会如实报告内容高度）。 */
          const h = card.scrollHeight || card.getBoundingClientRect().height;
          if (!h) return;
          const span = Math.max(1, Math.ceil((h + GAP) / (ROW + GAP)));
          const want = "span " + span;
          if (card.style.gridRowEnd !== want) card.style.gridRowEnd = want;
        });
      }catch(e){}
    },
  },
  mounted(){ this.masonrySync(); },
  updated(){ this.masonrySync(); },
  template: `
    <div class="hm-scroll">
      <div class="hm-dashboard">
        <section class="hm-hero">
          <h1 class="hm-hero-title">你想创造什么？</h1>
          <p class="hm-hero-sub">{{ H.mode === 'manual' ? '直接填写插件信息，创建后再到详情页继续设置' : '用一句话描述，AI 帮你瞬间生成专属插件' }}</p>
          <div class="hm-create">
            <textarea v-if="H.mode === 'ai'" class="hm-create-area" v-model="H.idea" spellcheck="false"
              placeholder="例如：帮我写一个能自动将截图上传到图床并返回 Markdown 链接的插件..."
              @keydown.ctrl.enter.prevent="createPlugin()"></textarea>

            <div v-else class="hm-manual">
              <div class="hm-manual-grid">
                <input class="hm-manual-field" v-model="H.manual.name" autocomplete="off"
                       spellcheck="false" placeholder="名字">
                <input class="hm-manual-field hm-manual-mono" v-model="H.manual.id" autocomplete="off"
                       spellcheck="false" placeholder="包 ID（a-z、0-9、-、_）">
              </div>
              <input class="hm-manual-field" v-model="H.manual.desc" autocomplete="off"
                     spellcheck="false" placeholder="一句话介绍">
              <textarea class="hm-manual-field hm-manual-area" v-model="H.manual.task"
                        spellcheck="false" placeholder="首句任务（可选，创建后可继续编辑）"></textarea>
            </div>

            <div v-if="H.err" class="hm-create-status">{{ H.err }}</div>

            <div class="hm-create-bar">
              <div class="hm-modes">
                <button type="button" class="hm-mode" :class="{on: H.mode === 'ai'}"
                        @click="mode('ai')">
                  <span style="display:contents" v-html='ico("sparkles","i")'></span>
                  <span>AI 创建</span>
                </button>
                <button type="button" class="hm-mode" :class="{on: H.mode === 'manual'}"
                        @click="mode('manual')">
                  <span style="display:contents" v-html='ico("settings","i")'></span>
                  <span>手动编写</span>
                </button>
              </div>
              <button type="button" class="hm-create-btn" :disabled="H.busy" @click="createPlugin()">
                <span style="display:contents" v-html='ico("sparkles","i")'></span>
                <span>{{ H.busy ? (H.mode === 'manual' ? '创建中…' : '生成中…') : (H.mode === 'manual' ? '创建插件' : '生成插件') }}</span>
              </button>
            </div>
          </div>
        </section>

        <div class="hm-tri">
          <!-- ① 正在运行 -->
          <section class="hm-panel">
            <div class="hm-panel-head">
              <div class="hm-panel-title"><span class="hm-dot"></span>正在运行</div>
              <span class="hm-badge">{{ runningTasks.length }} 个在跑</span>
            </div>
            <div class="hm-plugin-list">
              <div v-for="t in runningTasks" :key="t.key" class="hm-plugin-item"
                   :title="t.canOpen ? '打开 ' + t.name : t.name" @click="openTask(t)">
                <span style="display:contents" v-html="t.icon"></span>
                <span class="hm-plugin-name">{{ t.name }}</span>
                <span class="hm-plugin-time">{{ elapsed(t) }}</span>
                <button type="button" class="hm-plugin-stop" title="停止这个插件"
                        @click.stop="stopTask(t)" v-html='ico("x","i")'></button>
              </div>
              <div v-if="!runningTasks.length" class="hm-tri-empty">没有在跑的插件</div>
            </div>
          </section>

          <!-- ② 最近运行（默认看插件；可切到历史） -->
          <section class="hm-panel">
            <div class="hm-panel-head">
              <div class="hm-panel-title"><span class="hm-dot"></span>最近运行</div>
              <div class="hm-seg">
                <button type="button" :class="{on: H.recentMode !== 'hist'}"
                        @click="setRecentMode('plugin')">插件</button>
                <button type="button" :class="{on: H.recentMode === 'hist'}"
                        @click="setRecentMode('hist')">历史</button>
              </div>
              <span class="hm-badge">共 {{ pluginTotal }} 个插件</span>
            </div>
            <div class="hm-recent-list">
              <div v-for="it in recentRows" :key="it.key" class="hm-recent-item"
                   :title="it.name" @click="openRecent(it)">
                <span style="display:contents" v-html="it.icon"></span>
                <span class="hm-recent-name">{{ it.name }}</span>
                <span class="hm-recent-time">{{ it.when }}</span>
              </div>
              <div v-if="!recentRows.length" class="hm-tri-empty">
                {{ H.recentMode === 'hist' ? '还没有命令行历史' : '还没有启动过插件' }}
              </div>
            </div>
          </section>

          <!-- ③ 日历（本月数据在页脚，所以上面那四张统计卡删掉了） -->
          <section class="hm-panel" @wheel.prevent="shiftMonth($event.deltaY > 0 ? 1 : -1)">
            <div class="hm-panel-head">
              <div class="hm-panel-title">{{ calendar.label }}</div>
              <div class="hm-cal-nav">
                <button type="button" class="hm-cal-arrow" title="上个月"
                        @click="shiftMonth(-1)" v-html='ico("chevron-right","i")'
                        style="transform:rotate(180deg)"></button>
                <button type="button" class="hm-cal-arrow" title="下个月"
                        @click="shiftMonth(1)" v-html='ico("chevron-right","i")'></button>
              </div>
            </div>
            <div class="hm-cal-weekdays">
              <span>一</span><span>二</span><span>三</span><span>四</span>
              <span>五</span><span>六</span><span>日</span>
            </div>
            <div class="hm-cal-grid">
              <div v-for="(c, i) in calendar.cells" :key="i" class="hm-cal-cell"
                   :class="{other: c.other, future: c.future, today: c.today}"
                   :data-heat="c.heat || null" :data-tip="c.tip">
                {{ c.day }}
                <span v-if="c.hasRuns" class="hm-cal-dot"></span>
              </div>
            </div>
            <div class="hm-cal-foot">本月活跃 <b>{{ calendar.activeDays }}</b> 天 · 启动 <b>{{ calendar.monthTotal }}</b> 次 · 新建 <b>{{ createdMonth }}</b> 个</div>
          </section>
        </div>

        <div v-if="!sections.length" class="hm-empty">还没有插件。用上面的输入框创建第一个。</div>
        <div v-else class="hm-masonry" ref="masonry">
          <section v-for="sec in sections" :key="sec.id" class="hm-cat">
            <div class="hm-cat-head">
              <span class="hm-sec-ico" v-html='ico(sec.icon,"i")'></span>
              <span class="hm-cat-title">{{ sec.title }}</span>
              <span class="hm-cat-count">{{ sec.rows.length }}</span>
            </div>
            <div class="hm-cat-body">
              <div v-for="p in sec.rows" :key="p.id" class="hm-app-row"
                   :title="pkgTitle(p)" @click="openPkg(p)">
                <span class="hm-row-ico" v-html="iconHTML(p, 'hm-row-icon')"></span>
                <div class="hm-row-text">
                  <div class="hm-row-name">{{ p.name }}</div>
                  <div class="hm-row-cmd">{{ pkgCmd(p) }}</div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>`,
};

mountVue(MossHome, "#pane-home");

/* 点左上角 moss 标志回到概览；这也是选中插件时回到总览的入口。
   反向也成立：**已经在概览**时再点一次同一块空白 ⇒ 原路切回刚才那一屏
   （哪个包 / 哪条历史 + 当时停在哪个选项卡），来回切就像 Alt+Tab。 */
let _homeFrom = null;          /* 进概览前那一屏：{pkg|hist, tab} */

window.mossShowHome = function(){
  try{
    /* —— 逆向：现在就在概览，而且记得来处 ⇒ 切回去 —— */
    if (!cur && !curH && _homeFrom){
      const back = _homeFrom;
      _homeFrom = null;
      if (back.hist && typeof selectHist === "function"){
        selectHist(back.hist, true);
      }else if (back.pkg && (DATA.packages || []).some(p => p.id === back.pkg)){
        select(back.pkg, true);
      }else{
        return;                       /* 来处没了（包被删 / 改名）—— 就留在概览 */
      }
      if (typeof setTab === "function") setTab(back.tab || "detail");
      return;
    }

    /* —— 正向：先记下来处，再回概览 —— */
    const tabNow = (typeof tab === "string" && tab !== "home") ? tab : "detail";
    if (cur) _homeFrom = {pkg: cur.id, tab: tabNow};
    else if (curH) _homeFrom = {hist: curH, tab: tabNow};
    else _homeFrom = null;            /* 什么都没选中：没有"来处"可回 */

    cur = null; curH = null;
    if (typeof setSide === "function") setSide("pkg");
    renderList(); renderHist(); renderDetail(); paintConsole();
    if (typeof paintActions === "function") paintActions(null);
    if (typeof setTab === "function") setTab("home");
    homeRefresh();
  }catch(e){}
};
document.addEventListener("DOMContentLoaded", function(){
  /* 页面标题栏空白处也能取消选择、回到概览。输入框 / 按钮除外。 */
  const header = document.querySelector("header");
  if (header){
    header.addEventListener("click", function(e){
      if (e.target.closest("button,input")) return;
      if (typeof window.mossShowHome === "function") window.mossShowHome();
    });
  }
});