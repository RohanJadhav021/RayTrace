const Transit = (() => {
  const normalize = s => s.toLowerCase().normalize('NFKC').replace(/[-(),]/g,' ').replace(/\s+/g,' ').trim();
  function network(data){
    const graph=new Map(),aliases=new Map();
    for(const line of data.lines){
      const stations=line.stops.filter(s=>s.status.startsWith('Operational')).map(s=>{
        const id=/^(civil|district) court/i.test(s.station_name)?'District Court':s.station_name;
        for(const name of [id,s.station_name,s.alternate_name].filter(Boolean))aliases.set(normalize(name),id);
        if(!graph.has(id))graph.set(id,[]);return id;
      });
      stations.slice(1).forEach((s,i)=>{
        graph.get(stations[i]).push({to:s,line:line.line_name,toward:stations.at(-1)});
        graph.get(s).push({to:stations[i],line:line.line_name,toward:stations[0]});
      });
    }
    Object.entries({'civil court':'District Court','सिव्हिल कोर्ट':'District Court','जिल्हा न्यायालय':'District Court','डिस्ट्रिक्ट कोर्ट':'District Court','वनाज':'Vanaz','वनाझ':'Vanaz','स्वारगेट':'Swargate','रामवाडी':'Ramwadi','रामवाड़ी':'Ramwadi','पीसीएमसी':'PCMC','नळ स्टॉप':'Nal Stop','शिवाजीनगर':'Shivaji Nagar'}).forEach(([a,b])=>aliases.set(a,b));
    function route(a,b){
      if(a===b||!graph.has(a)||!graph.has(b))return null;
      const queue=[a],parent=new Map([[a,null]]);
      for(let i=0;i<queue.length&&!parent.has(b);i++)for(const edge of graph.get(queue[i])){
        if(!parent.has(edge.to)){parent.set(edge.to,{from:queue[i],...edge});queue.push(edge.to)}
      }
      if(!parent.has(b))return null;
      const edges=[];for(let n=b;n!==a;){const edge=parent.get(n);edges.unshift(edge);n=edge.from}
      return {stops:[a,...edges.map(e=>e.to)],edges,index:0,phase:'preview'};
    }
    function endpoints(text){
      const q=normalize(text),hits=[];
      for(const [alias,id] of aliases){
        const at=q.indexOf(alias);
        if(at>=0&&!/[a-z0-9]/.test(q[at-1]||' ')&&!/[a-z0-9]/.test(q[at+alias.length]||' '))hits.push({at,end:at+alias.length,id});
      }
      hits.sort((a,b)=>a.at-b.at||b.end-a.end);const chosen=[];
      hits.forEach(h=>{if(!chosen.length||chosen.at(-1).end<=h.at)chosen.push(h)});
      if(/\bto\b.+\bfrom\b/.test(q))chosen.reverse();
      return chosen.map(h=>h.id);
    }
    return {names:[...graph.keys()].sort(),route,endpoints};
  }
  return {network};
})();
