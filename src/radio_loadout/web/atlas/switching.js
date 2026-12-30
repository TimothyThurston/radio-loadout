// ATL-018. Source indices refer to route links, not loadout order or radio slots.
const switchDefaults={extra:0,lead:3,dwell:30};
function switchPolicy(input){
 const {extra,lead,dwell}=input??{};
 tripAssert(Number.isInteger(extra)&&bounded(extra,0,30)&&Number.isInteger(lead)&&bounded(lead,0,20)&&
  Number.isInteger(dwell)&&bounded(dwell,0,600),'Check channel switching settings.');
 return {extra,lead,dwell};
}
function switchSample(plan,mile){
 // Sample intervals are half-open except for the end of the route.
 let lo=0,hi=plan.points.length-1;
 while(lo<hi){
  const mid=(lo+hi)>>1;
  if(mile<plan.points[mid].end)hi=mid;else lo=mid+1;
 }
 return lo;
}
function switchDecision(plan,row,policy,previous,seconds,hold=-1,release=false){
 const prior=previous?.index??-1,minimum=plan.minimum+policy.extra;
 const result=(index,reason,score=null,wait=0)=>({
  index,reason,score,wait,since:index===prior&&index>=0?previous.since:seconds,
  changes:(previous?.changes??0)+Number(prior>=0&&index>=0&&prior!==index)
 });
 if(row.group==='unknown')return result(-1,'unknown');
 if(row.group==='gap')return result(-1,'gap');
 let best=-1,top=-Infinity,current=-Infinity;
 for(const {index} of plan.used){
  if(row.excluded?.[index])continue;
  const score=row.links[index]?.score;
  if(!Number.isFinite(score)||score<minimum)continue;
  if(hold===index)return result(index,'manual',score);
  if(index===prior)current=score;
  if(score>top){top=score;best=index}
 }
 if(hold!==-1)return result(-1,'unavailable');
 if(best<0)return result(-1,'below');
 if(prior<0||release)return {...result(best,'acquire',top),since:seconds};
 // Loss of eligibility takes precedence over dwell and hysteresis.
 if(current===-Infinity)return result(best,'loss',top);
 if(best===prior||top===current)return result(prior,'strongest',current);
 if(top-current<policy.lead)return result(prior,'lead',current);
 const wait=previous.since+policy.dwell-seconds;
 if(wait>0)return result(prior,'dwell',current,wait);
 return result(best,'better',top);
}

// Replay at a modeled 60 mph. Visit every sample boundary and dwell deadline
// even if a fast playback tick crosses several of them.
function switchReplay(plan,policy,hold,until,prior=null){
 const target=Math.max(0,Math.min(plan.length*60,until));
 let i=prior?.sample??0,state=prior?.state;
 if(!prior||target<prior.seconds){i=0;state=null}
 const decide=seconds=>switchDecision(plan,plan.points[i],policy,state,seconds,hold);
 if(!state)state=decide(0);
 while(true){
  const boundary=i+1<plan.points.length?plan.points[i].end*60:Infinity;
  const unlock=state.reason==='dwell'?state.since+policy.dwell:Infinity;
  const next=Math.min(boundary,unlock);
  if(next>target)break;
  if(next===boundary)i++;
  state=decide(next);
 }
 state=decide(target);
 return {sample:i,seconds:target,state};
}
