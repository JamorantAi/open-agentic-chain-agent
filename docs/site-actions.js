import {App} from "./script.js";
export const registerActions=(actions)=>{
 actions.register({name:"get_chain_state",description:"Read current pasted order-chain state and parsed summary. Call before answering about orders.",effect:"read",inputSchema:{type:"object",properties:{},additionalProperties:false},execute:()=>App.page.getState()});
 actions.register({name:"parse_chain",description:"Parse visitor-provided WeChat order-chain text into structured orders and product summary, updating the visible page.",effect:"write",inputSchema:{type:"object",additionalProperties:false,required:["text"],properties:{text:{type:"string",maxLength:20000}}},execute:a=>App.page.parseChain(a)});
 actions.register({name:"export_csv",description:"Export parsed orders as CSV and summary text. Browser asks visitor to confirm first.",effect:"irreversible",inputSchema:{type:"object",properties:{},additionalProperties:false},execute:()=>App.page.exportCsv()});
 actions.register({name:"draft_unpaid_reminder",description:"Draft unpaid reminder text only; never sends messages or collects payment. Browser asks visitor to confirm first.",effect:"irreversible",inputSchema:{type:"object",properties:{},additionalProperties:false},execute:()=>App.page.draftReminder()});
};
