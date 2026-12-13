export const publicSellFollowupV1=Object.freeze({
 source:'https://bros.bolehejas.com/',
 brief:Object.freeze({
  product_service:'BROS SELL',
  description:'Sistem jualan dengan panduan susulan yang ada tujuan.',
  audience:'Peniaga kecil',
  problem:'Pelanggan senyap selepas diberi harga.',
  objective:'Tunjuk cara membuat susulan tanpa mendesak pelanggan.',
  duration_days:1,
  platforms:Object.freeze(['instagram']),
 }),
});

export function isPublicSellFollowup(input:unknown):boolean{
 if(!input||typeof input!=='object'||Array.isArray(input))return false;
 const record=input as Record<string,unknown>;
 const preset=publicSellFollowupV1.brief;
 return record.product_service===preset.product_service&&record.description===preset.description&&
  record.audience===preset.audience&&record.problem===preset.problem&&record.objective===preset.objective&&
  record.duration_days===preset.duration_days&&Array.isArray(record.platforms)&&
  record.platforms.length===1&&record.platforms[0]==='instagram';
}
