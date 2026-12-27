import {MobileImagery} from './mobile-imagery.js';
import {validatePackage} from './package.js';
import {distance} from './geo.js';
import {loadUnit,saveUnit,metresToYards,yardsToMetres} from './units.js';
const NS='http://www.w3.org/2000/svg';
function svg(tag,attributes){const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attributes))n.setAttribute(k,v);return n;}
export function mountCourseViewer(root,record){
  let disposed=false,bundle=null,number=1,preference='latest',overlays=true,measurement=null,unit=loadUnit(),drag=null;
  const icon=path=>`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const button=(id,label,path,pressed='')=>`<button id="cv-${id}" aria-label="${label}" title="${label}" ${pressed}>${icon(path)}</button>`;
  root.innerHTML=`<div class="viewer-navigation">
    ${button('previous','Previous hole','M15 18l-6-6 6-6')}
    <select id="cv-hole" aria-label="Select hole" title="Select hole"></select>
    ${button('next','Next hole','M9 6l6 6-6 6')}
    </div>
    <div id="cv-map"><canvas id="cv-canvas" aria-label="Read-only course imagery"></canvas><svg id="cv-overlay" aria-label="Course geography and temporary measurement"></svg>
      <div class="viewer-toolbar" aria-label="Imagery controls">
        <button id="cv-unit" aria-label="Distance unit" title="Distance unit"></button>
        ${button('layers','Switch imagery','M12 3 2 8l10 5 10-5-10-5M2 12l10 5 10-5M2 16l10 5 10-5','aria-pressed="false"')}
        ${button('overlays','Show or hide geography','M12 3v18M3 12h18M18 12a6 6 0 1 1-12 0 6 6 0 0 1 12 0','aria-pressed="true"')}
        ${button('measure','Measure distance','M3 17 17 3l4 4L7 21l-4-4M7 13l2 2M10 10l2 2M13 7l2 2','aria-pressed="false"')}
        ${button('info','Hole information','M12 11v6M12 7h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0')}
        ${button('fit','Fit hole','M9 3H3v6M15 3h6v6M21 15v6h-6M9 21H3v-6')}
      </div>
    </div>
    <p id="cv-error" role="status">Opening local imagery…</p><details class="viewer-attribution"><summary>Imagery attribution</summary><p id="cv-attribution"></p></details>
    <dialog id="cv-dialog"><h2>Hole information</h2><div id="cv-details"></div><button id="cv-close">Close</button></dialog>`;
  const $=id=>root.querySelector('#cv-'+id),course=record.metadata;
  function renderUnit(){const current=unit==='yd'?'yards':'metres',next=unit==='yd'?'metres':'yards';$('unit').textContent=unit;$('unit').setAttribute('aria-label',`Distance unit: ${current}. Switch to ${next}`);$('unit').title=`Switch to ${next}`;}
  renderUnit();
  const error=text=>{$('error').textContent=text;$('error').hidden=!text;};
  function hole(){return course.holes.find(h=>h.number===number);}
  function sources(){return hole().imagery.map(i=>({...course.imagery_sources.find(s=>s.id===i.source_id),tiles:i.tiles,available:true}));}
  const viewer=new MobileImagery($('canvas'),async(source,row,column)=>{
    const tile=source.tiles.find(t=>t.row===row&&t.column===column),name=tile&&`objects/${tile.object}.img`,entry=name&&bundle.entries.get(name);
    if(!entry)throw Error('Local imagery is unavailable. Reimport the course package in My Courses.');
    try{return await createImageBitmap(new Blob([entry.bytes],{type:bundle.manifest.files[name].media_type}));}
    catch(_){throw Error('Local imagery could not be decoded. Reimport the course package in My Courses.');}
  },draw,error);
  function draw(){
    if(disposed||!bundle||!viewer.d)return;
    const overlay=$('overlay'),[width,height]=viewer.size($('canvas'));overlay.setAttribute('viewBox',`0 0 ${width} ${height}`);overlay.replaceChildren();
    if(overlays){
      const points=hole().green_outline.map(p=>viewer.toScreen(p).join(',')).join(' ');overlay.append(svg('polygon',{points,class:'cv-green'}));
      const tees=course.scorecard.tees;
      for(const tee of hole().tees){const [x,y]=viewer.toScreen(tee),name=tees.find(t=>t.id===tee.tee_id)?.name??'Tee';overlay.append(svg('circle',{cx:x,cy:y,r:5,class:'cv-tee'}));const label=svg('text',{x:x+9,y:y-7,class:'cv-label'});label.textContent=name;overlay.append(label);}
      const [x,y]=viewer.toScreen(hole().green_centre);overlay.append(svg('circle',{cx:x,cy:y,r:5,class:'cv-centre'}));
    }
    if(measurement){
      const a=viewer.toScreen(measurement[0]),b=viewer.toScreen(measurement[1]);
      overlay.append(svg('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],class:'cv-measure-line'}));
      measurement.forEach((point,i)=>{
        const [cx,cy]=viewer.toScreen(point);
        overlay.append(svg('circle',{cx,cy,r:22,class:'cv-measure-point',tabindex:'0','data-point':i,'aria-label':'Measurement point '+(i+1)}));
        overlay.append(svg('circle',{cx,cy,r:5,class:'cv-measure-dot'}));
      });
      const metres=distance(...measurement),x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
      const label=svg('text',{id:'cv-distance',x:x+12,y:y-12,class:'cv-measure-label'});
      label.textContent=`${Math.round(unit==='yd'?metresToYards(metres):metres)} ${unit}`;overlay.append(label);

    }
  }
  function selectImagery(){
    const available=sources();let source=available.find(s=>s.chronology===preference)||available.find(s=>s.id===hole().default_imagery_source_id)||available[0];
    if(!source){error('Local imagery is unavailable. Reimport the course package in My Courses.');return;}
    const historical=source.chronology==='historical';$('layers').setAttribute('aria-pressed',String(historical));$('layers').dataset.source=source.chronology;$('layers').setAttribute('aria-label',`Imagery: ${historical?'Historical':'Latest'}. Switch to ${historical?'Latest':'Historical'}`);$('layers').title=`${historical?'Historical':'Latest'} imagery — switch to ${historical?'Latest':'Historical'}`;viewer.configureHole(hole(),course.content_version,source);$('attribution').textContent=source.attribution||'Source imagery contributors';
    error('');draw();
  }
  function open(n){
    if(!bundle)return;number=n;drag=null;measurement=null;$('measure').setAttribute('aria-pressed','false');
    const h=hole();$('hole').value=String(number);
    $('previous').disabled=number===1;$('next').disabled=number===course.scorecard.hole_count;
    $('layers').hidden=sources().length<2;
    selectImagery();viewer.fit();draw();
  }
  $('previous').onclick=()=>open(Math.max(1,number-1));$('next').onclick=()=>open(Math.min(course.scorecard.hole_count,number+1));$('hole').onchange=e=>open(Number(e.target.value));
  $('layers').onclick=()=>{if(sources().length<2)return;preference=viewer.source.chronology==='latest'?'historical':'latest';selectImagery();};
  $('fit').onclick=()=>viewer.fit();
  $('overlays').onclick=()=>{overlays=!overlays;$('overlays').setAttribute('aria-pressed',String(overlays));draw();};
  function clearMeasurement(){measurement=null;drag=null;$('measure').setAttribute('aria-pressed','false');draw();}
  $('measure').onclick=()=>{
    if(measurement){clearMeasurement();return;}
    const centre=hole().green_centre,tees=hole().tees;
    if(!centre||!tees.length){error('Existing tee and green coordinates are required for measurement.');return;}
    const closest=tees.reduce((best,p)=>distance(p,centre)<distance(best,centre)?p:best);
    measurement=[{lat:closest.lat,lon:closest.lon},{...centre}];drag=null;
    $('measure').setAttribute('aria-pressed','true');draw();
  };
  $('unit').onclick=()=>{unit=unit==='yd'?'m':'yd';saveUnit(unit);renderUnit();draw();};
  const at=e=>{const r=$('canvas').getBoundingClientRect();return viewer.toGeographic(e.clientX-r.left,e.clientY-r.top);};
  $('overlay').onpointerdown=e=>{
    if(!measurement)return;
    const marker=e.target.closest('[data-point]');if(!marker)return;
    e.preventDefault();e.stopPropagation();drag=Number(marker.dataset.point);$('overlay').setPointerCapture(e.pointerId);
  };
  $('overlay').onpointermove=e=>{if(drag===null||!measurement)return;measurement[drag]=at(e);draw();};
  const stop=()=>{drag=null;};$('overlay').onpointerup=stop;$('overlay').onpointercancel=stop;
  $('overlay').onlostpointercapture=e=>{if(e.target===$('overlay'))stop();};
  $('overlay').onkeydown=e=>{const marker=e.target.closest('[data-point]');if(!marker||!measurement)return;const offsets={ArrowLeft:[-2,0],ArrowRight:[2,0],ArrowUp:[0,-2],ArrowDown:[0,2]},step=offsets[e.key];if(!step)return;e.preventDefault();const i=Number(marker.dataset.point),p=viewer.toScreen(measurement[i]);measurement[i]=viewer.toGeographic(p[0]+step[0],p[1]+step[1]);draw();root.querySelector(`[data-point="${i}"]`)?.focus();};
  $('info').onclick=()=>{
    const card=course.scorecard.holes.find(h=>h.number===number);$('details').replaceChildren();
    for(const text of [course.course.name,`Hole ${number} · Par ${card.par} · Stroke Index ${card.stroke_index}`,...course.scorecard.tees.map(t=>{const d=t.distances.find(d=>d.hole===number),value=d[unit]??(unit==='yd'?metresToYards(d.m):yardsToMetres(d.yd));return `${t.name}: ${Math.round(value)} ${unit}`;})]){const p=document.createElement('p');p.textContent=text;$('details').append(p);}
    $('dialog').showModal();
  };$('close').onclick=()=>$('dialog').close();
  // Read only: keep the current pointer's immutable snapshot for this viewer session.
  const ready=(async()=>{
    try{
      bundle=await validatePackage(record.blob);if(disposed)return;
      if(bundle.course.content_version!==record.content_version||bundle.archiveSha256!==record.sha256)throw Error('Stored course integrity check failed. Reimport the package in My Courses.');
      const incompatible=course.imagery_sources.length>2||course.holes.some(h=>{const source=course.imagery_sources.find(s=>s.id===h.default_imagery_source_id);return h.imagery.some(i=>{const s=course.imagery_sources.find(s=>s.id===i.source_id);return s.chronology==='historical'&&s.season===source.season;});});
      if(incompatible)throw Error('This course needs a newly prepared Latest/complementary Historical package. Existing courses and plans are unchanged.');
      $('hole').replaceChildren(...course.holes.map(h=>{const card=course.scorecard.holes.find(c=>c.number===h.number);return new Option(`Hole ${h.number} (Par ${card.par} · SI ${card.stroke_index})`,h.number);}));open(1);
    }catch(caught){if(!disposed)error(caught.message);}
  })();
  return {ready,destroy(){disposed=true;viewer.destroy();if($('dialog').open)$('dialog').close();bundle=null;},
    // State is exposed through the returned component for existing browser validation, never persisted.
    viewer,get state(){return {number,preference,measurement,overlays,unit};}};
}
