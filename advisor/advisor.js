"use strict";
(() => {
  const cfg = window.VERISLI_ADVISOR_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const state = { auth: null, user: null, token: null, farms: [], farm: null, page: "farms", cursor: null, nextCursor: null, query: "", records: [] };
  const pendingKey = "verisli.advisor.pending-invite";
  const errorLabels = {
    invitation_not_found: "That invitation code was not found. Check it or ask the farmer to send a new invitation.",
    invitation_no_longer_valid: "This invitation is no longer active. Ask the farmer to send a new invitation.",
    invitation_expired: "This invitation has expired. Ask the farmer to resend it.",
    invitation_email_mismatch: "This invitation was sent to a different email address. Sign in with the invited, verified email address.",
    too_many_attempts: "There have been too many attempts. Wait a little while before trying again.",
    member_already_exists: "This account already has farm access.",
    unauthorized: "Your session has expired. Sign in again to continue.",
    forbidden: "This farm is no longer shared with this account. Ask the farmer to check Farm Sharing."
  };
  function setNotice(message, error = false) { const n = $("notice"); n.textContent = message; n.classList.toggle("error", error); n.hidden = !message; }
  function node(tag, text, cls) { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = String(text); if (cls) n.className = cls; return n; }
  function normalizedCode(raw) {
    let value = String(raw || "").trim();
    try { const u = new URL(value); value = u.searchParams.get("code") || value; } catch (_) { }
    const cleaned = value.replace(/[\s\-–—"'`“”‘’\u200B-\u200D\uFEFF]/g, "").toUpperCase();
    if (/^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{12}$/.test(cleaned)) return `${cleaned.slice(0,4)}-${cleaned.slice(4,8)}-${cleaned.slice(8,12)}`;
    // Preserve legacy opaque tokens accepted by Core, but never accept an arbitrary pasted URL.
    if (!value.includes("://") && /^[A-Za-z0-9_-]{20,200}$/.test(value)) return value;
    return null;
  }
  function apiUrl(path) { return `${cfg.apiBaseUrl.replace(/\/$/, "")}${path}`; }
  async function api(path, options = {}) {
    if (!cfg.apiBaseUrl || !state.token) throw new Error("The VeriSlí API is not configured or your session has ended.");
    const response = await fetch(apiUrl(path), { ...options, headers: { Accept: "application/json", Authorization: `Bearer ${state.token}`, ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }, cache: "no-store" });
    if (response.status === 401) { await signOut(false); throw new Error(errorLabels.unauthorized); }
    if (response.status === 403) throw new Error(errorLabels.forbidden);
    const body = await response.json().catch(() => ({}));
    if (response.status === 404 && path === "/advisor/farms") throw new Error("Advisor access is not available yet. The Core API must enable the Advisor Portal before this invitation can be accepted.");
    if (!response.ok) { const code = body && body.error; throw new Error(errorLabels[code] || body.message || `The service returned ${response.status}.`); }
    return body;
  }
  function safeDate(value, withTime = false) { if (!value) return ""; const d = new Date(value); return Number.isNaN(d.valueOf()) ? String(value) : new Intl.DateTimeFormat(undefined, withTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(d); }
  function verifiedUser(user) { return user && user.email && user.email_verified === true; }
  function clearPending() { sessionStorage.removeItem(pendingKey); }
  function readPendingFromUrl() {
    const p = new URLSearchParams(location.search);
    // Auth0's authorization response also uses `?code=...&state=...`; leave
    // that response intact for handleRedirectCallback and never treat it as an invite.
    if (p.has("state")) return;
    const code = p.get("code");
    if (code) { const normalized = normalizedCode(code); if (normalized) sessionStorage.setItem(pendingKey, normalized); }
    if (p.has("code")) history.replaceState({}, document.title, location.pathname + location.hash);
  }
  async function startAuth() {
    if (!cfg.auth0Domain || !cfg.auth0ClientId || !cfg.apiAudience || !cfg.apiBaseUrl) {
      setNotice("Portal setup is incomplete. The public Auth0 domain, SPA client ID, Core API audience and Core API origin must be configured before sign-in can work.", true); return;
    }
    if (!window.auth0 || !window.auth0.createAuth0Client) { setNotice("The sign-in library could not be loaded. Check the Auth0 SDK CDN and content security policy.", true); return; }
    state.auth = await window.auth0.createAuth0Client({ domain: cfg.auth0Domain, clientId: cfg.auth0ClientId, authorizationParams: { redirect_uri: location.origin + location.pathname, audience: cfg.apiAudience, scope: "openid profile email" }, cacheLocation: "memory", useRefreshTokens: false });
    if (location.search.includes("code=") && location.search.includes("state=")) {
      await state.auth.handleRedirectCallback(); history.replaceState({}, document.title, location.pathname + location.hash);
    }
    if (!(await state.auth.isAuthenticated())) { setNotice(""); $("signedOut").hidden = false; $("portal").hidden = true; return; }
    state.user = await state.auth.getUser();
    if (!verifiedUser(state.user)) { setNotice("Verify your email address, then return here and sign in again. VeriSlí checks the verified email when you accept the invitation.", true); $("signedOut").hidden = false; $("portal").hidden = true; return; }
    const token = await state.auth.getTokenSilently({ authorizationParams: { audience: cfg.apiAudience, scope: "openid profile email" } });
    state.token = token; $("signedOut").hidden = true; $("portal").hidden = false; $("logout").hidden = false; $("identity").hidden = false; $("identity").textContent = state.user.email;
    setNotice("");
    const pending = sessionStorage.getItem(pendingKey);
    if (pending) await acceptPending(pending);
    await loadFarms();
  }
  async function signOut(redirect = true) { const auth = state.auth; state.token = null; state.user = null; if (redirect && auth) await auth.logout({ logoutParams: { returnTo: location.origin + location.pathname } }); else { $("portal").hidden = true; $("signedOut").hidden = false; $("logout").hidden = true; $("identity").hidden = true; } }
  async function loadFarms() {
    setNotice("Loading farms…");
    try {
      const data = await api("/advisor/farms");
      state.farms = Array.isArray(data.farms) ? data.farms : [];
      state.farm = state.farms.find((f) => f.farmId === state.farm?.farmId) || state.farms[0] || null;
      setNotice(""); renderFarmSelector(); renderPage();
    } catch (e) { setNotice(e.message, true); renderPage(); }
  }
  function renderFarmSelector() {
    const select = $("farmSelect"); select.replaceChildren();
    state.farms.forEach((farm) => { const option = node("option", farm.name || farm.farmId); option.value = farm.farmId; option.selected = farm.farmId === state.farm?.farmId; select.append(option); });
    select.disabled = !state.farms.length;
  }
  function selectFarm(farmId) { state.farm = state.farms.find((f) => f.farmId === farmId) || null; state.cursor = null; state.nextCursor = null; state.page = "history"; $("historyNav").disabled = !state.farm; $("reportsNav").disabled = !state.farm; renderFarmSelector(); renderPage(); }
  function renderPage() {
    const root = $("page"); root.replaceChildren();
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("selected", b.dataset.page === state.page));
    if (state.page === "farms") return renderFarmDirectory(root);
    if (!state.farm) { state.page = "farms"; return renderFarmDirectory(root); }
    if (state.page === "reports") return loadReports(root);
    return loadHistory(root);
  }
  function renderFarmDirectory(root) {
    const top = node("div", null, "title"); const h = node("h1", "My Farms"); const search = node("input"); search.type = "search"; search.placeholder = "Search farms"; search.setAttribute("aria-label", "Search farms"); search.value = state.query; top.append(h, search); root.append(top);
    const grid = node("div", null, "grid"); root.append(grid);
    const list = state.farms.filter((f) => (f.name || "").toLowerCase().includes(search.value.toLowerCase()));
    if (!list.length) { grid.append(node("div", state.farms.length ? "No farms match your search." : "No farms are shared with this account yet. Ask the farmer to invite this verified email address as a Viewer.", "empty")); }
    list.forEach((farm) => { const card = node("button", null, "farm-card"); card.type = "button"; const head = node("div", null, "farm-top"); head.append(node("h2", farm.name || "Farm")); const foot = node("div", null, "farm-bottom"); foot.append(node("span", farm.role === "viewer" ? "Viewer access" : "Shared access"), node("span", "Open →")); card.append(head, foot); card.addEventListener("click", () => selectFarm(farm.farmId)); grid.append(card); });
    search.addEventListener("input", () => { state.query = search.value; renderFarmDirectory(root); const next = root.querySelector('input[type="search"]'); next.focus(); next.setSelectionRange(next.value.length,next.value.length); });
  }
  function field(label, id, type = "text") { const wrap = node("label", label); const input = node("input"); input.id = id; input.type = type; input.addEventListener("change", () => { state.cursor = null; renderPage(); }); wrap.append(input); return wrap; }
  async function loadHistory(root) {
    const top = node("div", null, "title"); top.append(node("div")); top.firstChild.append(node("h1", state.farm.name || "Farm history"), node("p", "Read-only farm history", "sub")); root.append(top);
    const filters = node("div", null, "filters");
    const search = field("Search records", "recordSearch"); search.querySelector("input").placeholder = "Words, notes or title";
    const from = field("From", "dateFrom", "date"); const to = field("To", "dateTo", "date");
    const type = node("label", "Record type"); const sel = node("select"); sel.id = "recordType"; ["All types","Jot","Structured record","Sowing","Harvest","Fertiliser","Pesticide"].forEach((v) => { const o=node("option",v); o.value=v==="All types"?"":v; sel.append(o); }); type.append(sel);
    const animal = field("Animal", "animalFilter"); const location = field("Field or location", "locationFilter");
    filters.append(search,from,to,type,animal,location); root.append(filters);
    ["recordSearch","dateFrom","dateTo","recordType","animalFilter","locationFilter"].forEach((id)=>{const el=$(id); if(el) el.addEventListener("change",()=>{state.cursor=null; fetchHistory(root);});});
    await fetchHistory(root);
  }
  async function fetchHistory(root) {
    const list = node("ul",null,"record-list"); list.setAttribute("aria-label","Farm history"); const old=root.querySelector(".record-list"); if(old)old.remove(); root.append(list); list.append(node("li","Loading farm history…","empty"));
    const p = new URLSearchParams(); const vals={search:$("recordSearch")?.value,from:$("dateFrom")?.value,to:$("dateTo")?.value,type:$("recordType")?.value,animal:$("animalFilter")?.value,location:$("locationFilter")?.value,cursor:state.cursor,limit:"50"}; Object.entries(vals).forEach(([k,v])=>{if(v)p.set(k,v);});
    try {
      const data=await api(`/advisor/farms/${encodeURIComponent(state.farm.farmId)}/history?${p}`); const records=Array.isArray(data.records)?data.records:[]; state.records=records; state.nextCursor=data.nextCursor||null; list.replaceChildren();
      if(!records.length)list.append(node("li","No shared records match these filters.","empty"));
      records.forEach((record)=>{const li=node("li");const b=node("button",null,"record");b.type="button";const date=node("time",safeDate(record.occurredAt || record.createdAt));date.append(node("small",record.category || record.type || "Record"));const summary=node("span");summary.append(node("strong",record.title || record.type || "Farm record"),node("span",record.summary || record.notes || "", "meta"));const tags=node("span",[record.fieldName,record.animalName].filter(Boolean).join(" · "),"chip");b.append(date,summary,tags);b.addEventListener("click",()=>showRecord(record));li.append(b);list.append(li);});
      const pager=node("div",null,"pagination"); if(state.cursor){const prev=node("button","Previous page","button");prev.type="button";prev.addEventListener("click",()=>{state.cursor=null;fetchHistory(root);});pager.append(prev);} if(state.nextCursor){const more=node("button","Next page","button");more.type="button";more.addEventListener("click",()=>{state.cursor=state.nextCursor;fetchHistory(root);});pager.append(more);} if(pager.childNodes.length)root.append(pager);
    }catch(e){list.replaceChildren(node("li",e.message,"empty"));}
  }
  function addDetail(parent,label,value) { if(value===undefined||value===null||value==="")return; const dt=node("dt",label),dd=node("dd",typeof value==="object"?JSON.stringify(value):value); parent.append(dt,dd); }
  async function showRecord(summary) {
    const dialog=$("recordDialog"), body=$("recordBody"); $("recordTitle").textContent=summary.title||"Farm record"; body.replaceChildren(node("p","Loading record details…","muted")); dialog.showModal();
    try {
      const data=await api(`/advisor/farms/${encodeURIComponent(state.farm.farmId)}/records/${encodeURIComponent(summary.recordId)}`); const record=data.record; body.replaceChildren();
      const dl=node("dl",null,"detail-grid"); [["Type",record.type], ["Category",record.category], ["Recorded",safeDate(record.occurredAt,true)], ["Saved",safeDate(record.createdAt,true)], ["Field or location",record.fieldName], ["Animal",record.animalName], ["Coordinates",record.location ? `${record.location.latitude}, ${record.location.longitude}` : ""]].forEach(([a,b])=>addDetail(dl,a,b)); body.append(dl);
      if(record.notes) { body.append(node("h3","Notes"),node("p",record.notes)); }
      if(record.structuredRecord) { body.append(node("h3","Linked structured record")); const fields=node("dl",null,"detail-grid"); Object.entries(record.structuredRecord).forEach(([k,v])=>addDetail(fields,k,v)); body.append(fields); }
      const evidence=Array.isArray(data.evidence)?data.evidence:[]; if(evidence.length){body.append(node("h3","Evidence")); evidence.forEach((item)=>{const box=node("section",null,"evidence");box.append(node("strong",item.fileName||item.kind||"Evidence"));const meta=[item.contentType,item.sizeBytes?`${item.sizeBytes} bytes`:"",item.capturedAt?safeDate(item.capturedAt,true):"",item.location?`${item.location.latitude}, ${item.location.longitude}`:""].filter(Boolean).join(" · ");if(meta)box.append(node("p",meta,"muted"));const open=node("button",/^image\//i.test(item.contentType||"")?"Load photo":"Download securely","button");open.type="button";open.addEventListener("click",()=>openEvidence(item,box));box.append(open);body.append(box);});}
    }catch(e){body.replaceChildren(node("div",e.message,"message error"));}
  }
  async function loadReports(root) {
    root.append(node("h1","Shared reports"),node("p","Reports the farmer has explicitly shared with this farm.","sub"));const list=node("div");root.append(list);list.append(node("div","Loading shared reports…","empty"));
    try{const data=await api(`/advisor/farms/${encodeURIComponent(state.farm.farmId)}/reports`);list.replaceChildren();const reports=Array.isArray(data.reports)?data.reports:[];if(!reports.length)list.append(node("div","No reports have been shared with you for this farm.","empty"));reports.forEach((r)=>{const row=node("article",null,"report");const info=node("div");info.append(node("strong",r.title||"Shared report"),node("div",[r.periodLabel,safeDate(r.sharedAt,true)].filter(Boolean).join(" · "),"muted"));const btn=node("button","Open report","button");btn.type="button";btn.addEventListener("click",()=>downloadResource(r.downloadPath,r.fileName||"shared-report.pdf"));row.append(info,btn);list.append(row);});}catch(e){list.replaceChildren(node("div",e.message,"empty"));}
  }
  async function downloadResource(path, filename) {
    if(!path || !path.startsWith("/")){setNotice("The API did not return a farm-scoped download path.",true);return;}
    try{const res=await fetch(apiUrl(path),{headers:{Authorization:`Bearer ${state.token}`},cache:"no-store"});if(res.status===401){await signOut(false);throw new Error(errorLabels.unauthorized);}if(!res.ok)throw new Error(res.status===403?errorLabels.forbidden:`Download failed (${res.status}).`);const blob=await res.blob();const objectUrl=URL.createObjectURL(blob);const a=node("a");a.href=objectUrl;a.download=filename;a.rel="noopener";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(objectUrl),30000);}catch(e){setNotice(e.message,true);}
  }
  async function openEvidence(item, box) {
    if(!item.downloadPath || !item.downloadPath.startsWith("/")){setNotice("The API did not return a farm-scoped download path.",true);return;}
    try { const res=await fetch(apiUrl(item.downloadPath),{headers:{Authorization:`Bearer ${state.token}`},cache:"no-store"});if(res.status===401){await signOut(false);throw new Error(errorLabels.unauthorized);}if(!res.ok)throw new Error(res.status===403?errorLabels.forbidden:`Evidence could not be opened (${res.status}).`);const blob=await res.blob();const url=URL.createObjectURL(blob);const mime=(item.contentType||blob.type||"").toLowerCase();let media=null;if(mime.startsWith("image/")){media=node("img");media.alt=item.fileName||"Farm evidence";media.src=url;}else if(mime.startsWith("audio/")){media=node("audio");media.controls=true;media.src=url;}else if(mime.startsWith("video/")){media=node("video");media.controls=true;media.src=url;}else{const a=node("a","Download file");a.href=url;a.download=item.fileName||"evidence";a.rel="noopener";box.append(a);setTimeout(()=>URL.revokeObjectURL(url),60000);return;}box.append(media);setTimeout(()=>URL.revokeObjectURL(url),5*60*1000);}catch(e){setNotice(e.message,true);}
  }
  async function lookupInvite(code) {
    if(!cfg.apiBaseUrl) throw new Error("Core API origin is not configured yet.");
    const res=await fetch(apiUrl(`/farms/invitations/lookup?code=${encodeURIComponent(code)}${state.user?.email?`&email=${encodeURIComponent(state.user.email)}`:""}`),{headers:{Accept:"application/json"},cache:"no-store"});const body=await res.json().catch(()=>({}));if(!res.ok)throw new Error(errorLabels[body.error]||body.message||"Could not check that invitation.");return body;
  }
  async function acceptPending(code) {
    const result=$("inviteResult"); result.replaceChildren(node("p","Checking your invitation…","muted")); $("inviteDialog").showModal();
    try{const found=await lookupInvite(code);const inv=found.invitation;if(!inv||inv.role!=="viewer"){clearPending();throw new Error("This is not a Viewer invitation. Admin invitations must be accepted in the VeriSlí app.");}const msg=node("div",null,"message");msg.append(node("strong",`${inv.roleLabel || "Viewer"} invitation`),node("p",`Farm reference: ${inv.farmName||inv.farmId}`),node("p",`Invited email: ${inv.invitedEmail || "Check the invitation email"}`));result.replaceChildren(msg,node("p","Checking Advisor Portal access…","muted"));
      await api("/advisor/farms");
      result.replaceChildren(msg,node("p","Accepting this invitation…","muted"));
      const response=await api("/farms/invitations/accept",{method:"POST",body:JSON.stringify({token:code})});clearPending();result.replaceChildren(node("div","Farm invitation accepted. Loading your shared farms…","message"));if(response.farmId)state.farmId=response.farmId;
    }catch(e){result.replaceChildren(node("div",e.message,"message error"));if(/expired|no longer active|not found/i.test(e.message))clearPending();}
  }
  async function beginInvite(code) {
    const result=$("inviteResult");result.replaceChildren(node("p","Checking invitation…","muted"));
    try{const lookup=await lookupInvite(code);const inv=lookup.invitation;if(!inv||inv.role!=="viewer")throw new Error("This invitation is for Admin access. Admin invitations can only be accepted in the VeriSlí app.");sessionStorage.setItem(pendingKey,code);const msg=node("div",null,"message");msg.append(node("strong",`${inv.roleLabel||"Viewer"} invitation`),node("p",`Farm reference: ${inv.farmName||inv.farmId}`),node("p",`Invited email: ${inv.invitedEmail||"Check the invitation email"}`));if(lookup.emailMatches===false)msg.append(node("p","The signed-in email differs from the invitation. Core will check the invited email when you accept."));const login=node("button","Sign in and accept","button primary");login.type="button";login.addEventListener("click",async()=>{if(state.auth&&state.user){$("inviteDialog").close();await acceptPending(code);}else await state.auth.loginWithRedirect({authorizationParams:{screen_hint:"login",login_hint:state.user?.email||undefined}});});const signup=node("button","Create account and accept","button");signup.type="button";signup.addEventListener("click",async()=>{await state.auth.loginWithRedirect({authorizationParams:{screen_hint:"signup"}});});msg.append(login,signup);result.replaceChildren(msg);}catch(e){result.replaceChildren(node("div",e.message,"message error"));}
  }
  function wire() {
    $("login").addEventListener("click",()=>state.auth?.loginWithRedirect({authorizationParams:{screen_hint:"login"}}));$("signup").addEventListener("click",()=>state.auth?.loginWithRedirect({authorizationParams:{screen_hint:"signup"}}));$("logout").addEventListener("click",()=>signOut());
    const openAddFarm=()=>{$("inviteCode").value="";$("inviteResult").replaceChildren();$("inviteDialog").showModal();$("inviteCode").focus();};
    $("addFarm").addEventListener("click",openAddFarm);$("welcomeAddFarm").addEventListener("click",openAddFarm);
    $("inviteForm").addEventListener("submit",(event)=>{event.preventDefault();const code=normalizedCode($("inviteCode").value);if(!code){$("inviteResult").replaceChildren(node("div","Enter a valid invitation code or paste a VeriSlí invitation URL.","message error"));return;}beginInvite(code);});
    $("farmSelect").addEventListener("change",(e)=>selectFarm(e.target.value));document.querySelectorAll(".nav-item").forEach((b)=>b.addEventListener("click",()=>{if(b.disabled)return;state.page=b.dataset.page;renderPage();}));document.querySelectorAll("[data-close-record]").forEach((b)=>b.addEventListener("click",()=>$("recordDialog").close()));
  }
  readPendingFromUrl(); wire();
  const boot=()=>startAuth().catch((e)=>setNotice(e.message||"Could not start the secure sign-in flow.",true));
  if(window.auth0)boot();else window.addEventListener("load",()=>window.auth0?boot():setNotice("The Auth0 SDK did not load.",true),{once:true});
})();
