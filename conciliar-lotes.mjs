// Concilia los listados de precios (BR) y disponibilidad y títulos (ES).
// Uso: node conciliar-lotes.mjs directorio-lotes destino.json [stock-anterior.json]
import {readdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const [dir,output,previous]=process.argv.slice(2);
const files=await readdir(dir);
const read=async file=>JSON.parse(await readFile(file,'utf8'));
const reports=[],rows=[],priceTimes=[],stockTimes=[],starts=[];
async function category(lang,i){
  const prefix=lang+'-'+i+'-';
  const names=files.filter(f=>f.startsWith(prefix)&&f.endsWith('.json')).sort((a,b)=>parseInt(a.slice(prefix.length))-parseInt(b.slice(prefix.length)));
  const batches=await Promise.all(names.map(f=>read(path.join(dir,f))));
  assert.ok(batches.length&&batches.at(-1).terminal, prefix+' incompleta');
  const {name,total}=batches[0];
  let count=0;
  for(const [j,b] of batches.entries()){
    assert.ok(b.name===name&&b.total===total&&b.terminal===(j===batches.length-1),prefix+' metadatos');
    assert.ok(Date.now()-Date.parse(b.leido)<86400000&&Date.parse(b.leido)<=Date.now()+60000,prefix+' fecha');
    if(lang==='br'){assert.equal(b.start,count+1);starts.push(b.startTime||b.leido);}
    (lang==='br'?priceTimes:stockTimes).push(b.leido);
    count+=b.rows.length;
  }
  const data=batches.flatMap(b=>b.rows);
  assert.equal(count,total);
  assert.equal(new Set(data.map(r=>lang==='br'?r.codigo:r[0])).size,total);
  return {name,total,data};
}
function image(src){
  const u=new URL(src);
  const v=u.hostname==='wsrv.nl'?new URL(u.searchParams.get('url')):u;
  return v.protocol==='https:'?v.href:null;
}
// Los índices 21 a 24 corresponden a búsquedas. Lentes es el departamento 25.
const departamentos=[...Array(21).keys(),25];
for(const i of departamentos){
  const [br,es]=await Promise.all([category('br',i),category('es',i)]);
  assert.equal(br.total,es.total);
  assert.ok(br.total>0&&es.name===br.name&&!reports.some(c=>c.category===es.name),'Revisar departamento '+i);
  if(i===25)assert.equal(es.name,'Lentes');
  const spanish=new Map(es.data.map(r=>[r[0],r]));
  for(const r of br.data){
    const match=spanish.get(r.codigo);
    assert.ok(match&&match[1]&&match[2]===r.available,'Stock o SKU distinto '+r.codigo);
    rows.push({...r,titulo:match[1],categoria:es.name,imgs:r.imgs.map(image).filter(Boolean)});
  }
  reports.push({category:es.name,count:br.total,total:es.total});
}
const home=await read(path.join(dir,'portada.json'));
assert.ok(Date.now()-Date.parse(home.leido)<86400000&&['ofertas','novedades'].every(k=>Array.isArray(home[k])&&home[k].every(v=>/^\d+$/.test(v))));
const history=previous?await read(previous):{};
// El buscador también devuelve productos que no están asignados a los departamentos.
const consultas=['Óculos','JBL','playstation','iphone 18'];
const actuales=new Map(rows.map(r=>[r.codigo,r]));
const busquedas=[];
for(const [n,q] of consultas.entries()){
  const i=21+n;
  const [br,es]=await Promise.all([category('br',i),category('es',i)]);
  for(const lote of [br,es]){
    assert.equal(lote.name.replaceAll('"','').toLowerCase(),q.toLowerCase());
    assert.ok(lote.total>0,'Búsqueda vacía: '+q);
  }
  const spanish=new Map(es.data.map(r=>[r[0],r]));
  const reales=new Set(br.data.map(r=>r.codigo));
  const adicionales=[];
  for(const [sku,,stock] of es.data){
    if(!reales.has(sku))assert.equal(actuales.get(sku)?.available,stock,'Falta cotejar BR '+sku);
  }
  for(const r of br.data){
    const anterior=actuales.get(r.codigo), match=spanish.get(r.codigo);
    if(match)assert.equal(match[2],r.available,'Estado contradictorio '+r.codigo);
    if(anterior){
      assert.equal(anterior.available,r.available,'Revisar stock en ficha '+r.codigo);
      assert.equal(anterior.usd,r.usd,'Revisar precio en ficha '+r.codigo);
      continue;
    }
    assert.ok(match?.[1],'Falta título ES '+r.codigo);
    const titulo=match[1];
    let categoria;
    if(/^Casco\b/i.test(titulo))categoria='Motociclismo';
    else if(/^(?:[ÓO]culos|Lentes|Gafas|Anteojos)\b/i.test(titulo))categoria='Lentes';
    else if(/^(?:Speaker|Caja de Sonido|Parlante|Caixa de Som|Auricular|Fone de Ouvido)\b/i.test(titulo))categoria='Audio';
    else if(/^(?:Consol[ae]?|Control)\b/i.test(titulo)&&/playstation/i.test(titulo))categoria='Gamer';
    else if(/^Celular\b/i.test(titulo))categoria='Celulares y SmartPhones';
    else if(/^Bater[ií]a JBL Battery \d+\b/i.test(titulo))categoria='Accesorios y Periféricos';
    const report=reports.find(c=>c.category===categoria);
    assert.ok(report,'Revisar categoría de '+r.codigo);
    // Algunos anteojos sólo incluyen la marca dentro del título.
    const marcaEnTitulo=titulo.match(/^[ÓO]culos (?:de (?:sol|grau) )?(RAY[ -]BAN|TIMBERLAND|VOGUE|PRADA|EMPORIO ARMANI|OAKLEY|CARRERA|POLO RALPH LAUREN|GUCCI|MIU MIU|FENDI|KORS|ARMANI EXCHANGE|VERSACE|BVLGARI|MONTBLANC|VALENTINO|SAINT LAURENT(?=SL)|GUESS|DOLCE & GABBANA|TOM FORD|SWAROVSKI|G-TIDE)(?=\s|SL|$)/i)?.[1];
    const marca=r.marca||(/^Speaker Kooduu\b/i.test(titulo)?'KOODUU':'')||marcaEnTitulo?.toUpperCase().replace('RAY BAN','RAY-BAN')||'';
    const row={...r,marca,titulo,categoria,imgs:r.imgs.map(image).filter(Boolean),busqueda:q};
    rows.push(row);
    actuales.set(r.codigo,row);
    report.total++;
    report.count++;
    report.adicionales=(report.adicionales||0)+1;
    adicionales.push(r.codigo);
  }
  busquedas.push({q,br:br.total,es:es.total,adicionales});
}
for(const p of history.rows||[]){
  if((p.busqueda||p.categoria==='Lentes')&&p.available)assert.ok(actuales.has(p.codigo),'Revisar antes de retirar el código de buscador '+p.codigo);
}
for(const codigo of [...home.novedades,...home.ofertas]){
  assert.ok(actuales.has(codigo),'Verificar destacado fuera de los listados: '+codigo);
}
const snapshot={busquedas,capturado:priceTimes.sort().at(-1),stockRevisado:stockTimes.sort().at(-1),lecturaIniciada:starts.sort()[0],idioma:'es',categoriesExpected:reports.map(r=>r.category),reports,rows,next:null,portada:{novedades:home.novedades,ofertas:home.ofertas},conocidosAgotados:(history.rows||[]).filter(r=>r.available===false).map(r=>r.codigo)};
await writeFile(output,JSON.stringify(snapshot));
console.log(rows.length+' filas conciliadas en '+reports.length+' categorías.');

