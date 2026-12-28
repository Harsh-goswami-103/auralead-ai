import { isPossiblePhoneNumber } from 'libphonenumber-js/min';
import { z } from 'zod';

export const sourceLabels = {
  maps: 'Google Maps',
  files: 'Excel or CSV',
  sheets: 'Google Sheets',
  meta: 'Meta Ads',
  manual: 'Manual entry',
} as const;
export type SourceChoice = keyof typeof sourceLabels;

const text = (label: string, max = 120) => z.string().trim().min(1, 'Enter ' + label + '.')
  .max(max, 'Please use at most ' + max + ' characters.').regex(/^[^\r\n\u0000]+$/, 'Use one line.');
const email = z.email('Enter a valid email address.').max(254);
const address = z.string().trim().toLowerCase().pipe(email);
const phone = z.string().trim().max(28).refine(value => /^\+?[\d ()-]+$/.test(value) && isPossiblePhoneNumber(value, 'IN'),
  'Enter a valid number. Include the country code outside India.');
const website = z.string().trim().max(300).refine(value => {
  if (!value) return true;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    return !url.username && !url.password && url.hostname.includes('.') && !/\s/.test(value) &&
      !/^(?!https?:)[a-z][a-z0-9+.-]*:/i.test(value);
  } catch { return false; }
}, 'Enter a website such as example.com or leave it blank.');

export const businessDetails = z.object({
  name: text('your business name').min(2, 'Use at least two characters.'),
  industry: text('your industry', 80),
  location: text('your city or area', 150),
  website,
  description: z.string().trim().min(1, 'Briefly describe what you offer.').max(1000),
}).strict();
export const ownerDetails = z.object({ name: text('your name'), email: address, phone }).strict();
const item = z.object({
  type: z.enum(['Product', 'Service']),
  name: text('a product or service name'),
  description: z.string().trim().max(500),
  price: z.string().trim().regex(/^\d{1,9}(?:\.\d{1,2})?$/, 'Enter a price in rupees, for example 250.50.'),
}).strict();
export const catalogue = z.array(item).max(30, 'Add up to 30 items now. You can add more later.');
export const leadSources = z.array(z.enum(['maps', 'files', 'sheets', 'meta', 'manual'])).min(1, 'Select at least one source.').max(5)
  .refine(v => new Set(v).size === v.length, 'Choose each source once.');
const metaId = z.string().trim().regex(/^(?:\d{5,32})?$/, 'Use the numeric ID shown in WhatsApp Manager, or leave it blank.');
export const channels = z.object({
  email: z.object({ sender: address }).strict().nullable(),
  whatsapp: z.object({ number: phone, phoneNumberId: metaId, wabaId: metaId }).strict().nullable(),
}).strict();

export const registrationBody = z.object({
  business: businessDetails, owner: ownerDetails, items: catalogue, sources: leadSources, channels,
}).strict();
export type Registration = z.infer<typeof registrationBody>;
export const reviewBody = z.object({
  id: z.string().min(1).max(64), decision: z.enum(['approve', 'reject']),
}).strict();

export const firstLeadBody = z.object({
  name: text('a customer or business name'),
  email: z.union([address, z.literal('')]),
  phone: z.union([phone, z.literal('')]),
  workspaceSlug: z.string().min(1).max(64),
  requestKey: z.uuid(),
}).strict().refine(v => v.email || v.phone, 'Enter an email address or phone number.');
