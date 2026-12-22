'use strict';
const {pool}=require('../../db');
const {sincronizar}=require('./service');
let timer=null,executando=false;
function start(){
 if(timer)return;
 const executar=async()=>{
  if(executando)return;executando=true;
  try{await sincronizar(pool);}catch(e){console.error('[Conferência de Abastecimento] Conciliação de vendas:',e.message);}
  finally{executando=false;}
 };
 timer=setInterval(executar,5*60*1000);timer.unref?.();
 void executar();
}
module.exports={start};
