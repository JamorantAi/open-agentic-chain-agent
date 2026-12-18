export class App{static page={
 getState(){const t=document.querySelector("#input")?.value||"";let parsed=null;try{parsed=t.trim()?window.AgenticRuntime.parseJielong(t):null}catch(e){}return{hasInput:!!t.trim(),parsed,capabilities:["parse order chain","summarize by product","export CSV after confirmation","draft unpaid reminder after confirmation"],cannot:["send messages","collect payment","delete orders","upload pasted text in rule mode"]}},
 parseChain(args){const text=String(args.text||"");if(!text.trim())return{ok:false,reason:"text is empty"};const el=document.querySelector("#input");if(el)el.value=text;document.querySelector("#parse")?.click();return{ok:true,parsed:window.AgenticRuntime.parseJielong(text)}},
 checkExport(){const t=document.querySelector("#input")?.value||"";if(!t.trim())return{ok:false,reason:"Paste or parse an order chain first"};return{ok:true,parsed:window.AgenticRuntime.parseJielong(t)}},
 exportCsv(){const c=this.checkExport();if(!c.ok)return c;return{ok:true,csv:window.AgenticRuntime.toCSV(c.parsed),summary:window.AgenticRuntime.toSummaryText(c.parsed)}},
 draftReminder(){const c=this.checkExport();if(!c.ok)return c;return{ok:true,draft:window.AgenticRuntime.draftUnpaidReminder(c.parsed)}}
}}
