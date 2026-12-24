/* Nunya Aide · panneau de discussion, chargé seulement au premier clic (hors du bundle principal, pour garder le site léger).
   Session anonyme Supabase : aucune donnée personnelle demandée. Les conversations restent en mémoire et disparaissent à la fermeture de la page. */
// Projet Supabase de Nunya : la clé publiable est faite pour être visible dans le site.
const AIDE={url:'https://lgriswbmwiqfmwfcitsk.supabase.co',key:'sb_publishable_-BxG-2Zh61QJHuBLleP94w_iyIkmilP',fn:'nunya-aide',sessionKey:'nunya-aide-session',turnstileSiteKey:'0x4AAAAAAGhE7rQQ0EEwpCHl',perDay:15};
export function init(api){
 const {state,persist,esc,$,icon,live}=api;
 /* Contexte envoyé avec la question : la leçon ouverte (Découverte ou Python), sinon le texte d’une page de contenu. Jamais les pages personnelles. */
 const clip=(s,n)=>String(s||'').replace(/\s+/g,' ').trim().slice(0,n);
 function getContext(){
  const {route,disc,mode,lesson,exercise}=live();
  if(route.kind==='apprendre'&&route.id==='decouverte'&&route.stepId&&disc[route.stepId]){
   const l=disc[route.stepId];
   return {key:'dec:'+l.id,label:'Leçon · '+l.title_fr,kind:'decouverte',course:'Découverte du numérique',title:l.title_fr,text:clip([l.idea_fr,l.analogy_fr,...l.body_fr].join('\n\n'),2800)};
  }
  if(route.kind==='apprendre'&&route.id==='python-bases'&&route.stepId&&mode!=='validation'){
   const l=lesson();if(l){const ex=l.exercises?.[exercise];
    return {key:'py:'+l.id,label:'Leçon · '+l.title_fr,kind:'python',course:'Python : les bases',title:l.title_fr,text:clip([l.idea_fr,...(l.body_fr||[])].join('\n\n'),2800),exercise:ex?clip(ex.title_fr+' : '+ex.instruction_fr,780):'',codeAvailable:!!ex};}
  }
  if(['accueil','profil','portfolio','progression','revision','hors-ligne','confidentialite','mentions-legales','aide','recherche','apprendre'].includes(route.kind))return null;
  const main=$('#main'),title=main?.querySelector('h1')?.textContent||document.title;
  return {key:'page:'+location.hash,label:'Page · '+clip(title,70),kind:'page',title:clip(title,150),text:clip(main?.innerText||'',2000)};
 }
 function getCode(ctx){
  if(ctx?.kind!=='python'||!ctx.codeAvailable)return null;
  const {lesson,exercise,work,editor}=live(),ex=lesson()?.exercises?.[exercise];if(!ex)return null;
  const w=work(ex),code=String((editor?editor.get():w.code)||'');return {code:code.trim()?code.slice(0,2400):'',attempts:w.attempts};
 }
 let messages=[],contextKey=null,context=null,useContext=true,busy=false,captchaPending=false,remaining=null,opener=null,draft='',pending=null,turnstileScriptPromise=null;

 /* ---------- Session anonyme Supabase (sans bibliothèque externe) ---------- */
 const readSession=()=>{try{const s=JSON.parse(localStorage.getItem(AIDE.sessionKey)||'null');return s&&s.access_token&&s.refresh_token?s:null}catch{return null}};
 const saveSession=s=>{try{s?localStorage.setItem(AIDE.sessionKey,JSON.stringify({access_token:s.access_token,refresh_token:s.refresh_token,expires_at:s.expires_at||Math.floor(Date.now()/1000)+(s.expires_in||3600)})):localStorage.removeItem(AIDE.sessionKey)}catch{}};
 class AideError extends Error{constructor(code,left){super(code);this.code=code;this.remaining=left}}
 // Seul un refus définitif du jeton de reprise justifie d’ouvrir une nouvelle session ; une panne passagère garde l’ancienne.
 const refreshRejected=status=>status===400||status===401||status===403;
 function loadTurnstile(){
  if(window.turnstile?.render)return Promise.resolve(window.turnstile);
  if(!turnstileScriptPromise)turnstileScriptPromise=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.defer=true;
   script.onload=()=>window.turnstile?.render?resolve(window.turnstile):reject(new AideError('captcha_unavailable'));
   script.onerror=()=>{script.remove();reject(new AideError('captcha_unavailable'))};
   document.head.append(script);
  }).catch(error=>{turnstileScriptPromise=null;throw error});
  return turnstileScriptPromise;
 }
 async function requestCaptcha(signal){
  captchaPending=true;renderBody();
  try{
   let loadAbort;
   const aborted=new Promise((_,reject)=>{
    loadAbort=()=>reject(new AideError('cancelled'));
    signal.addEventListener('abort',loadAbort,{once:true});
    if(signal.aborted)loadAbort();
   });
   let turnstile;
   try{turnstile=await Promise.race([loadTurnstile(),aborted])}
   finally{signal.removeEventListener('abort',loadAbort)}
   if(signal.aborted)throw new AideError('cancelled');
   pending?.pauseTimeout?.();
   try{return await new Promise((resolve,reject)=>{
    let widgetId,settled=false,rendered=false,earlyResult=null;
    const finish=(error,token)=>{
     if(settled)return;
     if(!rendered){earlyResult={error,token};return}
     settled=true;signal.removeEventListener('abort',onAbort);
     let cleanupError;
     if(widgetId!==undefined)try{turnstile.remove(widgetId)}catch{cleanupError=new AideError('captcha_unavailable')}
     captchaPending=false;renderBody();
     const failure=error||cleanupError;
     failure?reject(failure):resolve(token);
    };
    const onAbort=()=>finish(new AideError('cancelled'));
    signal.addEventListener('abort',onAbort,{once:true});
    try{
     widgetId=turnstile.render('#aide-captcha',{
      sitekey:AIDE.turnstileSiteKey,
      callback:token=>finish(typeof token==='string'&&token?null:new AideError('captcha_failed'),token),
      'error-callback':()=>finish(new AideError('captcha_failed')),
      'expired-callback':()=>finish(new AideError('captcha_expired'))
     });
     if(typeof widgetId!=='string'||!widgetId)throw new AideError('captcha_unavailable');
     rendered=true;
     if(earlyResult)finish(earlyResult.error,earlyResult.token);
     if(signal.aborted)onAbort();
    }catch(error){rendered=true;finish(error instanceof AideError?error:new AideError('captcha_unavailable'))}
   })}finally{pending?.resumeTimeout?.()}
  }catch(error){captchaPending=false;renderBody();throw error}
 }
 async function auth(path,body,signal){
  const r=await fetch(AIDE.url+'/auth/v1/'+path,{method:'POST',signal,headers:{apikey:AIDE.key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await r.json().catch(e=>{if(signal?.aborted)throw e;return {}});
  if(!r.ok){const code=data.error_code||data.code||data.msg||data.message||'';if(/anonymous/i.test(code))throw new AideError('not_configured');if(/captcha/i.test(code))throw new AideError('captcha_failed');const failure=new AideError(r.status===429?'auth_rate':'unknown');failure.status=r.status;throw failure}
  return data;
 }
 async function session(signal){
  let s=readSession();
  if(s&&s.expires_at-60>Date.now()/1000)return s;
  if(s){try{s=await auth('token?grant_type=refresh_token',{refresh_token:s.refresh_token},signal);if(!s.access_token||!s.refresh_token)throw new AideError('unknown');saveSession(s);return readSession()}catch(e){if(e.code==='not_configured'||signal?.aborted||!refreshRejected(e.status))throw e}}
  const captchaToken=await requestCaptcha(signal);
  s=await auth('signup',{data:{},gotrue_meta_security:{captcha_token:captchaToken}},signal);if(!s.access_token||!s.refresh_token)throw new AideError('unknown');saveSession(s);return readSession();
 }
 async function call(payload,signal,retry=true){
  const s=await session(signal);
  const r=await fetch(`${AIDE.url}/functions/v1/${AIDE.fn}`,{method:'POST',signal,headers:{Authorization:'Bearer '+s.access_token,apikey:AIDE.key,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const data=await r.json().catch(e=>{if(signal?.aborted)throw e;return {}});
  if(r.status===401&&retry){saveSession({...s,expires_at:1});return call(payload,signal,false)}
  if(!r.ok)throw new AideError(data.error||(r.status===404?'not_configured':'unknown'),data.remaining);
  return data;
 }

 /* ---------- Mise en forme des réponses : markdown simple, jamais de HTML venant du modèle ---------- */
 const inline=s=>esc(s).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
 function markdown(text){
  let html='';
  String(text).split(/```[\w-]*\n?([\s\S]*?)(?:```|$)/g).forEach((part,i)=>{
   if(i%2){html+=`<pre><code>${esc(part.replace(/\n$/,''))}</code></pre>`;return}
   for(const block of part.split(/\n{2,}/)){
    const lines=block.split('\n').filter(x=>x.trim());if(!lines.length)continue;
    if(lines.every(x=>/^\s*[-*•]\s+/.test(x)))html+='<ul>'+lines.map(x=>`<li>${inline(x.replace(/^\s*[-*•]\s+/,''))}</li>`).join('')+'</ul>';
    else if(lines.every(x=>/^\s*\d+[.)]\s+/.test(x)))html+='<ol>'+lines.map(x=>`<li>${inline(x.replace(/^\s*\d+[.)]\s+/,''))}</li>`).join('')+'</ol>';
    else html+=`<p>${lines.map(x=>inline(x.replace(/^#+\s*/,''))).join('<br>')}</p>`;
   }
  });
  return html;
 }

 function cancelPending(){if(pending){pending.cancelled=true;pending.controller.abort()}}
 // Fermer le panneau annule aussi la demande en cours ; l’événement « close » (touche Échap) le fait en secours.
 function closePanel(){cancelPending();$('#aide-dialog')?.close()}

 /* ---------- Panneau ---------- */
 const ERRORS={
  offline:'Pas de connexion : Nunya Aide a besoin d’Internet. Les explications, indices et mots nouveaux de la leçon restent disponibles.',
  not_configured:'Nunya Aide n’est pas encore activé sur ce site. Les explications et indices de la leçon restent disponibles.',
  quota_user:`Tu as posé tes ${AIDE.perDay} questions d’aujourd’hui. Reviens demain ! En attendant, relis le récapitulatif et les mots nouveaux de la leçon.`,
  quota_ip:'La limite quotidienne de Nunya Aide pour cette connexion est atteinte. Réessaie demain.',
  quota_global:'Beaucoup d’élèves ont utilisé Nunya Aide aujourd’hui : la limite du jour est atteinte. Réessaie demain.',
  provider_unavailable:'Nunya Aide ne répond pas pour le moment. Ta question n’a pas été décomptée : réessaie dans quelques minutes.',
  auth_rate:'Trop de connexions depuis ce réseau. Réessaie dans un moment.',
  captcha_unavailable:'La vérification anti-robots n’a pas pu démarrer. Vérifie ta connexion et réessaie.',
  captcha_failed:'La vérification anti-robots a échoué. Réessaie.',
  captcha_expired:'La vérification a expiré. Renvoie ta question pour recommencer.',
  cancelled:'Question annulée. Tu peux la reposer quand tu veux.',
  timeout:'Nunya Aide met trop de temps à répondre. Vérifie ta connexion, puis réessaie.',
  unknown:'Nunya Aide n’a pas pu répondre. Réessaie dans un moment.'};
 const DISTRESS_PATTERNS=[
  /\bje\s+(?:veux|vais|voudrais|pense\s+à)\s+me\s+(?:tuer|suicider|faire\s+du\s+mal)\b/i,
  /\bje\s+(?:veux|vais|pense\s+à)\s+mourir\b/i,
  /\bje\s+ne\s+veux\s+plus\s+vivre\b/i,
  /\bje\s+suis\s+en\s+danger\b/i,
  /\b(?:on|quelqu’un|quelqu'un)\s+me\s+(?:frappe|bat|menace|harcèle|harcele)\b/i,
 ];
 const DISTRESS_RESPONSE='Je suis désolé que tu traverses ça. Si tu risques de te faire du mal ou si quelqu’un te met en danger, rapproche-toi tout de suite d’un adulte de confiance près de toi (parent, professeur, infirmier ou infirmière scolaire). En cas de danger immédiat, contacte les services d’urgence de ta région. Nunya Aide n’est pas un service d’urgence.';
 const needsDistressSupport=question=>DISTRESS_PATTERNS.some(pattern=>pattern.test(question));
 function suggestions(ctx){
  if(ctx?.kind==='python'&&ctx.exercise)return [['Pourquoi mon code ne passe pas ?',true],['Donne-moi un indice, pas la solution.',true],['Explique-moi cette leçon autrement.',true]];
  if(ctx?.kind==='python'||ctx?.kind==='decouverte')return [['Explique-moi cette leçon autrement.',true],['Donne-moi un autre exemple.',true],['Que veut dire le mot « … » ?',false]];
  if(ctx)return [['Résume-moi cette page simplement.',true],['Je ne comprends pas ce passage : « … »',false]];
  return [['Comment bien réviser un cours ?',true],['Par où commencer pour apprendre à coder ?',true],['Explique-moi une notion : …',false]];
 }
 function dialog(){
  let d=$('#aide-dialog');if(d)return d;
  d=document.createElement('dialog');d.id='aide-dialog';d.className='aide-sheet';d.setAttribute('aria-labelledby','aide-title');
  d.innerHTML=`<header class="aide-head"><span class="aide-logo">${icon}</span><div><h2 id="aide-title">Nunya Aide</h2><p>IA open source · elle peut se tromper</p></div><button type="button" class="aide-close" data-aide="close" aria-label="Fermer Nunya Aide">✕</button></header><div class="aide-body"></div>`;
  document.body.append(d);
  d.addEventListener('close',()=>{cancelPending();opener?.focus?.({preventScroll:true});opener=null});
  d.addEventListener('click',e=>{if(e.target===d||e.target.closest('a[href^="#/"]'))closePanel()}); // fond ou lien vers une page : on ferme le panneau
  return d;
 }
 function renderBody(){
  const d=dialog(),body=d.querySelector('.aide-body');
  // Redessiner pendant la vérification détruirait le widget anti-robots et bloquerait la demande.
  if(captchaPending&&body.querySelector('#aide-captcha'))return;
  if(state.aide.consent!==2){body.innerHTML=`<section class="aide-consent"><h3>Avant de commencer</h3><ul><li>Nunya Aide t’explique les leçons avec tes mots à toi. Pour un exercice, il donne des indices, pas la solution.</li><li>Ta question, ainsi que l’extrait de la leçon et ton code (sauf si tu choisis « Ne pas l’envoyer »), sont envoyés à un modèle d’IA open source hébergé par Groq, aux États-Unis, en passant par Supabase (Union européenne). Nunya n’enregistre pas tes questions ; Groq peut les garder jusqu’à 30 jours pour lutter contre les abus.</li><li>Pour limiter les abus, Nunya garde temporairement une empreinte HMAC renouvelée chaque jour de la connexion; le nettoyage quotidien supprime les précédentes, sans conserver l’adresse IP brute dans ce compteur.</li><li>Lors de la première connexion, une vérification anti-robots fournie par Cloudflare peut traiter des données techniques, comme l’adresse IP, pour protéger le service.</li><li>Ne partage jamais ton nom complet, ton adresse, ton numéro ou un mot de passe.</li><li>L’IA peut se tromper : vérifie avec la leçon ou demande à ton professeur.</li><li>${AIDE.perDay} questions par jour et par appareil. <a href="#/confidentialite">Tes données, en clair →</a></li></ul><button type="button" class="primary" data-aide="consent">J’ai compris, commencer</button></section>`;return}
  const ctx=context,code=useContext?getCode(ctx):null;
  body.innerHTML=`${ctx?`<div class="aide-context"><span>${useContext?'Nunya Aide voit':'Sans contexte :'} <strong>${esc(ctx.label)}</strong>${code&&code.code?' et ton code':''}</span><button type="button" class="text-button" data-aide="toggle-context" ${busy?'disabled':''}>${useContext?'Ne pas l’envoyer':'L’envoyer'}</button></div>`:''}<div class="aide-log" role="log" aria-live="polite" aria-busy="${busy}">${messages.length?'':`<p class="aide-empty">${ctx?'Un passage n’est pas clair ? Pose ta question, même simple.':'Pose une question sur un cours, la programmation, le numérique ou ton orientation.'}</p>`}${messages.map(m=>`<div class="aide-msg aide-${m.role}"${m.error?' style="border:2px solid #b4532a"':''}>${m.role==='user'||m.error?`<p>${esc(m.content)}</p>`:markdown(m.content)}</div>`).join('')}${busy?'<div class="aide-msg aide-assistant aide-typing"><p>Nunya Aide réfléchit…</p><button type="button" class="text-button" data-aide="cancel">Annuler</button></div>':''}</div>${!messages.length&&!busy?`<div class="aide-suggestions">${suggestions(useContext?ctx:null).map(([t,send])=>`<button type="button" data-aide="suggest" data-send="${send}">${esc(t)}</button>`).join('')}</div>`:''}${captchaPending?'<div style="padding:10px 18px 0" id="aide-captcha" aria-label="Vérification anti-robots"></div>':''}<form class="aide-form" data-aide-form><label class="curr-sr" for="aide-input">Ta question</label><textarea id="aide-input" rows="2" maxlength="800" placeholder="Écris ta question…" ${busy?'disabled':''}>${esc(draft)}</textarea><button type="submit" class="primary" ${busy?'disabled':''}>Envoyer</button></form><p class="aide-foot">${remaining!==null?`Il te reste ${remaining} question${remaining>1?'s':''} aujourd’hui.`:`${AIDE.perDay} questions par jour.`} Ne partage pas d’informations personnelles.</p>`;
  const log=body.querySelector('.aide-log');log.scrollTop=log.scrollHeight;
 }
 // Questions préparées par les boutons des leçons.
 const presetText=p=>p==='hint'?'Donne-moi un indice pour cet exercice, pas la solution.':p.startsWith('q:')?`Je bloque sur cette question : « ${p.slice(2)} ». Aide-moi à réfléchir, sans me donner la réponse.`:p;
 function open(from,preset){
  preset=presetText(preset||'');
  const ctx=getContext(),key=ctx?.key||'general';
  if(key!==contextKey){messages=[];contextKey=key;useContext=true;draft=''}
  context=ctx;opener=from||document.activeElement;if(preset)draft=preset;
  const d=dialog();renderBody();if(!d.open)d.showModal();
  requestAnimationFrame(()=>{const t=$('#aide-input');if(t){t.focus();t.setSelectionRange(t.value.length,t.value.length)}else d.querySelector('[data-aide="consent"]')?.focus()});
 }
 async function send(question){
  question=String(question||'').trim();if(question.length<2||busy)return;
  if(needsDistressSupport(question)){messages.push({role:'user',content:question},{role:'assistant',content:DISTRESS_RESPONSE});draft='';renderBody();return}
  if(!navigator.onLine){messages.push({role:'user',content:question},{role:'assistant',content:ERRORS.offline,error:true});draft='';renderBody();return}
  const history=messages.filter(m=>!m.error).slice(-6).map(({role,content})=>({role,content:content.slice(0,1500)}));
  messages.push({role:'user',content:question});draft='';busy=true;renderBody();
  const ctx=useContext?context:null,code=useContext?getCode(ctx):null;
  const payload={mode:ctx&&ctx.kind!=='page'?'lesson':'general',question,history,context:ctx?{kind:ctx.kind,course:ctx.course,title:ctx.title,text:ctx.text,exercise:ctx.exercise,code:code?.code||'',attempts:code?code.attempts:undefined}:undefined};
  // Délai maximal sur un réseau lent ; « Annuler » ou la fermeture du panneau arrêtent aussi la demande.
  const controller=new AbortController();let timer;const armTimeout=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),40000)};armTimeout();pending={controller,cancelled:false,pauseTimeout:()=>clearTimeout(timer),resumeTimeout:armTimeout};
  try{const data=await call(payload,controller.signal);messages.push({role:'assistant',content:String(data.answer||'')});if(Number.isInteger(data.remaining))remaining=data.remaining}
  catch(e){const c=controller.signal.aborted?(pending?.cancelled?'cancelled':'timeout'):e instanceof AideError?e.code:(navigator.onLine?'unknown':'offline');messages.push({role:'assistant',content:ERRORS[c]||ERRORS.unknown,error:true});if(Number.isInteger(e?.remaining))remaining=e.remaining;if(c==='quota_user')remaining=0}
  clearTimeout(timer);pending=null;busy=false;renderBody();
  if($('#aide-dialog')?.open)requestAnimationFrame(()=>$('#aide-input')?.focus({preventScroll:true}));
 }

 /* ---------- Événements ---------- */
 document.addEventListener('click',e=>{
  const b=e.target.closest?.('[data-aide]');if(!b)return;
  const action=b.dataset.aide;
  if(action==='close'){closePanel();return}
  if(action==='cancel'){cancelPending();return}
  if(action==='consent'){state.aide.consent=2;persist();renderBody();requestAnimationFrame(()=>$('#aide-input')?.focus());return}
  if(action==='toggle-context'){useContext=!useContext;renderBody();return}
  if(action==='suggest'){const t=b.textContent;if(b.dataset.send==='true')send(t);else{draft=t;renderBody();const i=$('#aide-input');if(i){const at=t.indexOf('…');i.focus();i.setSelectionRange(at,at+1)}}}
 });
 document.addEventListener('submit',e=>{if(!e.target.matches?.('[data-aide-form]'))return;e.preventDefault();send($('#aide-input')?.value)});
 document.addEventListener('input',e=>{if(e.target.id==='aide-input')draft=e.target.value});
 document.addEventListener('keydown',e=>{if(e.target.id==='aide-input'&&e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();send(e.target.value)}});
 return {open};
}
