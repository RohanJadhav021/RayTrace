/* Compact glyph MLP. The final class rejects non-digit glyphs. */
const DisplayReader = (() => {
  function glyph(mask,stride,box,model) {
    const {x,y,w,h}=box, values=new Float32Array(193);
    for(let j=0;j<16;j++) for(let i=0;i<12;i++){
      const left=x+i*w/12, top=y+j*h/16, right=left+w/12, bottom=top+h/16;
      let sum=0;
      for(let yy=Math.floor(top);yy<Math.min(y+h,Math.ceil(bottom));yy++)
        for(let xx=Math.floor(left);xx<Math.min(x+w,Math.ceil(right));xx++)
          sum+=mask[yy*stride+xx]*(Math.min(right,xx+1)-Math.max(left,xx))*(Math.min(bottom,yy+1)-Math.max(top,yy));
      values[j*12+i]=sum*192/(w*h);
    }
    values[192]=Math.min(1.5,w/h);
    const hidden=Float64Array.from(model.b), scores=Float64Array.from(model.c);
    for(let i=0;i<193;i++) for(let j=0;j<48;j++) hidden[j]+=values[i]*model.w[i*48+j];
    for(let j=0;j<48;j++) for(let k=0;k<11;k++) scores[k]+=Math.max(0,hidden[j])*model.v[j*11+k];
    const max=Math.max(...scores),id=scores.indexOf(max);
    return {id,confidence:1/scores.reduce((s,n)=>s+Math.exp(n-max),0)};
  }
  function read(rgba,width,height,model){
    const gray=new Uint8Array(width*height),hist=new Uint32Array(256);
    let total=0;
    gray.forEach((_,i)=>{let k=i*4;gray[i]=Math.round(.299*rgba[k]+.587*rgba[k+1]+.114*rgba[k+2]);hist[gray[i]]++;total+=gray[i]});
    let weight=0,sum=0,best=0,cut=127;
    for(let t=0;t<255;t++){weight+=hist[t];sum+=t*hist[t];let rest=gray.length-weight;if(weight&&rest){let d=sum/weight-(total-sum)/rest;let score=weight*rest*d*d;if(score>best){best=score;cut=t}}}
    const result=[];
    for(const light of [true,false]){
      const mask=gray.map(v=>Number(light?v>cut:v<=cut)), seen=new Uint8Array(gray.length),queue=new Int32Array(gray.length),boxes=[];
      for(let s=0;s<mask.length;s++){
        if(!mask[s]||seen[s])continue;
        let head=0,n=1,x0=width,y0=height,x1=0,y1=0;queue[0]=s;seen[s]=1;
        while(head<n){
          let p=queue[head++],x=p%width,y=Math.floor(p/width);
          x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
          for(const q of [x?p-1:-1,x<width-1?p+1:-1,p-width,p+width]){
            if(q>=0&&q<mask.length&&mask[q]&&!seen[q]){queue[n++]=q;seen[q]=1}
          }
        }
        let w=x1-x0+1,h=y1-y0+1;
        if(n<20||h<11||h>height*.85||w/h<.12||w/h>1.15||x0===0||y0===0||x1===width-1||y1===height-1)continue;
        boxes.push({x:x0,y:y0,w,h});
      }
      const lines=[];
      for(const b of boxes.sort((a,b)=>a.x-b.x)){
        const group=lines.find(g=>{const last=g.at(-1),gap=b.x-last.x-last.w;return gap>=-1&&gap<last.h*.68&&Math.abs(b.y-last.y)<last.h*.24&&Math.abs(b.h-last.h)<last.h*.27});
        if(group)group.push(b);else lines.push([b]);
      }
      for(const line of lines.filter(l=>l.length<=4)){
        const preds=line.map(b=>glyph(mask,width,b,model));
        if(preds.every(p=>p.id<10&&p.confidence>.92))result.push({number:preds.map(p=>p.id).join(''),size:line[0].h});
      }
    }
    return result.sort((a,b)=>b.size-a.size);
  }
  return {read};
})();
