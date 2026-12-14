import type {PausedCampaignDraft} from './meta-paused-campaign-plan.ts';
import {exactJpgReuse} from '../portfolio/content-jpg-reuse-review-contract.ts';

// Only for the original owner-reviewed Preview. Not authority to create or spend.
export const registeredJpgReviewDraft: PausedCampaignDraft = Object.freeze({
  name:'BROS SELL | QA PAUSED | Saya fikir dulu v01 | 20261212',
  budgetMinor:14000,durationDays:7,startTime:'2026-12-12T02:00:00.000Z',
  landingUrl:'https://bros.bolehejas.com/',
  primaryText:'Lepas bagi harga, pelanggan balas: “Saya fikir dulu.” Nak tanya lagi, takut nampak mendesak.\n\nDaripada terus bagi diskaun, cuba tanya: “Bahagian mana yang masih belum jelas? Saya boleh terangkan yang itu dulu.”\n\nBROS SELL bantu susun cara tanya, jawab bantahan dan susul pelanggan tanpa terus menekan untuk beli.',
  headline:'Bila pelanggan kata “Saya fikir dulu”',
  description:'Susul pelanggan tanpa mendesak.',
  imageHash:exactJpgReuse.imageHash,
});
export function registeredJpgDraftAvailable(now:number){
  return Number.isFinite(now)&&now<Date.parse(exactJpgReuse.expiresAt);
}