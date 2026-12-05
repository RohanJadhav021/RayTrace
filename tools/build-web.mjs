import {mkdir,readFile,writeFile} from 'node:fs/promises';
const folder=new URL('../android/app/src/main/assets/companion/',import.meta.url);
const read=name=>readFile(new URL(name,folder),'utf8');
let html=await read('index.html');
const css=await read('style.css');
html=html.replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+css+'</style>');
const data=JSON.stringify({'metro.json':JSON.parse(await read('metro.json')),'digits.json':JSON.parse(await read('digits.json'))}).replaceAll('<','\\u003c');
for(const name of ['engine','vision','app','sensors']){
  let js=await read(name+'.js');
  if(name==='app'){
    const start=js.indexOf('const loadJson='),end=js.indexOf('const ready=',start);
    if(start<0||end<0)throw Error('Missing data loader');
    js=js.slice(0,start)+'const bundled='+data+';const loadJson=name=>Promise.resolve(bundled[name]);\n'+js.slice(end);
  }
  html=html.replace('<script src="'+name+'.js"></script>',()=>'<script>'+js.replaceAll('</script','<\\/script')+'</script>');
}
const outDir=new URL('../web-demo/',import.meta.url);
await mkdir(outDir,{recursive:true});
await writeFile(new URL('index.html',outDir),html);

