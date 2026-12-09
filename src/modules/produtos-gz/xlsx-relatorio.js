'use strict';
// Leitor XLSX restrito ao layout do relatório GZ, sem dependências externas.
// ZIP por diretório central + XML de células e sharedStrings. Não processa macros.
const zlib = require('zlib');
function unzipEntry(buf,name){
  let e=buf.length-22;
  while(e>=0 && buf.readUInt32LE(e)!==0x06054b50 && e>buf.length-65558)e--;
  if(e<0 || buf.readUInt32LE(e)!==0x06054b50)throw Error('Arquivo XLSX inválido (ZIP).');
  const total=buf.readUInt16LE(e+10), base=buf.readUInt32LE(e+16);let off=base;
  for(let i=0;i<total;i++){
    if(buf.readUInt32LE(off)!==0x02014b50)throw Error('Estrutura ZIP inválida.');
    const method=buf.readUInt16LE(off+10), compressed=buf.readUInt32LE(off+20), uncompressed=buf.readUInt32LE(off+24), len=buf.readUInt16LE(off+28),extra=buf.readUInt16LE(off+30),comment=buf.readUInt16LE(off+32);
    const file=buf.subarray(off+46,off+46+len).toString('utf8');
    if(file===name){
      if(uncompressed>110*1024*1024)throw Error('Planilha excede o limite de descompactação.');
      const p=buf.readUInt32LE(off+42); if(buf.readUInt32LE(p)!==0x04034b50)throw Error('ZIP inválido.');
      const start=p+30+buf.readUInt16LE(p+26)+buf.readUInt16LE(p+28), bytes=buf.subarray(start,start+compressed);
      if(method===0)return bytes.toString('utf8');
      if(method===8)return zlib.inflateRawSync(bytes,{maxOutputLength:110*1024*1024}).toString('utf8');
      throw Error('Compressão XLSX não suportada.');
    }
    off+=46+len+extra+comment;
  }
  if(name==='xl/sharedStrings.xml')return '';
  throw Error(`Arquivo interno não encontrado: ${name}`);
}
function decode(s){return String(s||'').replace(/&#(x[0-9a-f]+|\d+);|&(?:amp|lt|gt|quot|apos);/gi,(m,n)=> n ? String.fromCodePoint(n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n)) : ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"}[m]||m));}
function parse(buf){
  const shared=unzipEntry(buf,'xl/sharedStrings.xml'), strings=[];
  for(const si of shared.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)){
    strings.push(decode([...si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x=>x[1]).join('')));
  }
  const xml=unzipEntry(buf,'xl/worksheets/sheet1.xml'), rows=[];
  for(const match of xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)){
    const cells={};
    for(const c of match[2].matchAll(/<c\b([^>]*\br="([A-Z]+)\d+"[^>]*)>([\s\S]*?)<\/c>/g)){
      const ty=/\bt="([^"]+)"/.exec(c[1])?.[1]; const v=/<v>([\s\S]*?)<\/v>/.exec(c[3])?.[1];
      const inline=/<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/.exec(c[3])?.[1];
      cells[c[2]]= ty==='s' ? strings[Number(v)] : ty==='inlineStr' ? decode([...String(inline||'').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x=>x[1]).join('')) : decode(v||'');
    }
    rows.push({linha:Number(match[1]),...cells});
  }
  return rows;
}
module.exports={parse};
