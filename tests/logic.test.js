// 計算ロジックのテスト。index.html の LOGIC-START〜LOGIC-END だけを取り出して検証する。
// 実行：リポジトリ直下で node --test   （Node 18 以上。追加のインストールは不要）
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const m=html.match(/\/\* LOGIC-START[\s\S]*?\*\/([\s\S]*?)\/\* LOGIC-END \*\//);
assert.ok(m,'index.html に LOGIC-START / LOGIC-END の目印がありません');
const ctx=vm.createContext({TextEncoder});
vm.runInContext(m[1]+';this.L={MASTER,enclose,calcGroup,summary,totals,buildXlsx,crc32,R1};',ctx);
const {MASTER,enclose,calcGroup,summary,totals,buildXlsx,crc32}=ctx.L;

// 系統1つ・配管組1つの現場を作る
const pipe=(s,i,l,f='s')=>({s,i,l,f});
const grp=(pipes,pitch=2000)=>({id:'g'+Math.random(),n:pipes.length,pitch,pipes});
const site=(factor,systems)=>({id:'x',name:'テスト現場',created:'2026-12-16',factor,systems:systems.map((groups,k)=>({id:'s'+k,name:'系統'+(k+1),groups}))});

test('仕様の例：43mの冷媒管は 直管11本・巻物3巻（係数1.0）',()=>{
  const {P}=summary(site(1,[[grp([pipe(9.52,10,43,'s'),pipe(15.88,10,43,'c')])]]),3);
  assert.equal(P.find(r=>r.f=='s').ord,11);
  assert.equal(P.find(r=>r.f=='c').ord,3);
});
test('仕様の例：43m×係数1.2＝51.6m は 直管13本・巻物3巻。必要延長には係数を掛けない',()=>{
  const {P}=summary(site(1.2,[[grp([pipe(9.52,10,43,'s'),pipe(15.88,10,43,'c')])]]),3);
  const s=P.find(r=>r.f=='s'),c=P.find(r=>r.f=='c');
  assert.equal(s.ord,13);assert.equal(c.ord,3);
  assert.equal(s.len,43);assert.equal(c.len,43);
});
test('ちょうど割り切れる長さは余分に切り上げない（係数1.1の小数誤差も含む）',()=>{
  assert.equal(summary(site(1,[[grp([pipe(9.52,10,40),pipe(15.88,10,0)])]]),3).P[0].ord,10);
  assert.equal(summary(site(1.1,[[grp([pipe(9.52,10,40),pipe(15.88,10,0)])]]),3).P[0].ord,11); // 44m → 11本
  assert.equal(summary(site(1,[[grp([pipe(9.52,10,0.3),pipe(15.88,10,0)],100)]]),3).H[0].req,3);
});
test('仕様の例：吊りバンド 43m÷2000mm＝21.5 → 22個、係数1.2で注文27個',()=>{
  const {H}=summary(site(1.2,[[grp([pipe(9.52,10,43),pipe(15.88,10,43)])]]),3);
  assert.equal(H[0].req,22);assert.equal(H[0].ord,27);
});
test('2本配管：必要内径＝保温込み外径の合計＋クリアランス、内径が必要内径以上で一番小さいバンド',()=>{
  const c=calcGroup(grp([pipe(9.52,10,10),pipe(15.88,10,10)]),3); // 31+37+3=71 → 65A(76.3)
  assert.equal(c.need,71);assert.equal(c.band.name,'65A');
  const e=calcGroup(grp([pipe(6.35,10,1),pipe(6.35,10,1)]),3); // 28+28+3=59 → 50A(60.5)
  assert.equal(e.band.name,'50A');
});
test('3本配管：同じ太さ3本の三角積みは 直径×(1+2/√3)',()=>{
  assert.ok(Math.abs(enclose([30,30,30])-30*(1+2/Math.sqrt(3)))<1e-3);
});
test('3本配管：太さ違いでも全部の円が外接円の中に収まる',()=>{
  const d=[24,41,57],D=enclose(d);
  assert.ok(D>=57&&D<=24+41+57);
});
test('4本配管：同じ太さ4本（2×2）は 直径×(1+√2)',()=>{
  assert.ok(Math.abs(enclose([30,30,30,30])-30*(1+Math.SQRT2))<1e-3);
});
test('4本配管：上段が太くても上段2本が重ならない（上下を入れ替えても同じ径）',()=>{
  const a=enclose([24,24,47,47]),b=enclose([47,47,24,24]);
  assert.ok(Math.abs(a-b)<1e-3,`上下で径が違う: ${a} / ${b}`);
});
test('合うバンドがマスタにないときは選ばない',()=>{
  const c=calcGroup(grp([pipe(38.1,20,1),pipe(38.1,20,1),pipe(38.1,20,1),pipe(38.1,20,1)]),400);
  assert.equal(c.band,null);
});
test('マスタにない保温厚は選べる厚みに切り替わる',()=>{
  const g=grp([pipe(22.2,15,1),pipe(9.52,10,1)]);calcGroup(g,3);
  assert.equal(g.pipes[0].i,10);
});
test('系統別の注文数量の合計と全体集計が一致する',()=>{
  const s=site(1.2,[
    [grp([pipe(9.52,10,17.3),pipe(15.88,10,17.3)]),grp([pipe(6.35,10,5.5,'c'),pipe(12.7,10,5.5,'c'),pipe(9.52,10,5.5)])],
    [grp([pipe(9.52,10,22.1),pipe(15.88,10,22.1)],1800)],
    [grp([pipe(9.52,20,9),pipe(15.88,10,9),pipe(6.35,10,9),pipe(12.7,10,9)])]]);
  const {P,H}=summary(s,3),{pr,hr}=totals(P,H);
  const sum=(a,k)=>a.reduce((x,r)=>x+r[k],0);
  assert.equal(sum(pr,'ord'),sum(P,'ord'));assert.equal(sum(hr,'ord'),sum(H,'ord'));assert.equal(sum(hr,'req'),sum(H,'req'));
  assert.ok(Math.abs(sum(pr,'len')-sum(P,'len'))<1e-9);
  // 保温厚が違えば同じサイズでも合算しない
  assert.equal(pr.filter(r=>r.s==9.52&&r.f=='s').length,2);
});
test('マスタ：保温込み外径の表に載っている組み合わせはすべて吊りバンドを選べる（2本・クリアランス3mm）',()=>{
  for(const i of MASTER.ins)for(const s of Object.keys(MASTER.insOD[i]).map(Number)){
    const c=calcGroup(grp([pipe(s,i,1),pipe(s,i,1)]),3);assert.ok(c.band,`${s}/${i}`);
  }
});
test('Excel：zipの形が正しく、2枚のシートと日本語が入っている',()=>{
  const s=site(1.2,[[grp([pipe(9.52,10,43),pipe(15.88,10,43,'c')])]]);s.name='A&B <現場>';
  const u8=buildXlsx(s,3,'2026-12-16'),dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength);
  assert.equal(dv.getUint32(0,true),0x04034b50);
  const eocd=u8.length-22;assert.equal(dv.getUint32(eocd,true),0x06054b50);
  const count=dv.getUint16(eocd+10,true);assert.equal(count,7);
  // 中央ディレクトリをたどって各ファイルのCRCを確かめる
  let p=dv.getUint32(eocd+16,true);const names=[];const dec=new TextDecoder();
  for(let k=0;k<count;k++){
    assert.equal(dv.getUint32(p,true),0x02014b50);
    const crc=dv.getUint32(p+16,true),size=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),off=dv.getUint32(p+42,true);
    const name=dec.decode(u8.subarray(p+46,p+46+nl));names.push(name);
    const lnl=dv.getUint16(off+26,true),data=u8.subarray(off+30+lnl,off+30+lnl+size);
    assert.equal(crc32(data),crc,name+' のCRC');
    if(name=='xl/worksheets/sheet1.xml'){const x=dec.decode(data);assert.match(x,/A&amp;B &lt;現場&gt;/);assert.match(x,/系統別/);assert.match(x,/<v>13<\/v>/)}
    if(name=='xl/worksheets/sheet2.xml'){const x=dec.decode(data);assert.match(x,/65A/);assert.match(x,/<v>27<\/v>/)}
    p+=46+nl;
  }
  assert.deepEqual(names.sort(),['[Content_Types].xml','_rels/.rels','xl/_rels/workbook.xml.rels','xl/styles.xml','xl/workbook.xml','xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml']);
});
