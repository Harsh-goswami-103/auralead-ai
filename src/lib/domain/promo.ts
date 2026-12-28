/** Default copy for a private provider check. Campaigns use the workspace's own templates. */
export const PROMO_SENDER = { name: 'AuraLead AI', slug: 'platform-promo' } as const;

export function renderPromo(recipientName?: string | null) {
  const name = recipientName?.trim().replace(/[\r\n\t]+/g, ' ').slice(0, 80) || 'there';
  const headline = 'Would you like a personalized quotation?';
  const message = 'Tell us what you need and when you need it. We’ll follow up with options, pricing, and a timeline.';
  const footer = 'Reply STOP to opt out.';
  return {
    headline,
    subject: headline,
    emailText: ['Hi ' + name + ',', headline, message, PROMO_SENDER.name, footer].join('\n\n'),
    whatsappText: [headline, message, footer].join(' '),
  };
}

export type RenderedPromo = ReturnType<typeof renderPromo>;
