import type { DemoPersona } from '@/server/auth/demo-personas';

type Section = {
  key: string;
  title: string;
  hint: string;
  persona: DemoPersona;
  path: string;
  workspace?: string;
};

const operator = (key: string, title: string, hint: string, path = key): Section => ({
  key, title, hint, persona: 'employee', path: '/dashboard/employee/codecraft-web/' + path,
});

// The server chooses the persona and destination together. Never forward an arbitrary URL,
// workspace, role, or account supplied by a visitor.
export const guestGroups: { title: string; items: Section[] }[] = [
  { title: 'Find and organize leads', items: [
    operator('finder', 'Google Maps Lead Finder', 'Start with businesses that have no website.', 'finder?noWebsite=1'),
    operator('leads', 'Leads and bulk messages', 'Export a list or select leads to message together.'),
    operator('import', 'Import Excel or CSV', 'Upload a list and check for duplicates.', 'leads/import'),
    operator('scoring', 'Lead scoring', 'Choose which leads to follow up with first.', 'leads/scoring'),
  ] },
  { title: 'Write and follow up', items: [
    operator('templates', 'Template Studio', 'Try personalized messages with sample AI replies.'),
    operator('inbox', 'WhatsApp and email inbox', 'See delivery status, try auto-replies or take over a chat.'),
    operator('pipeline', 'Automate follow-ups', 'Review the steps from new lead to approved message.'),
    operator('approvals', 'Approvals', 'Check drafts and decide what to send.'),
  ] },
  { title: 'Connect your tools', items: [
    operator('sheets', 'Google Sheets', 'Try syncing a sample spreadsheet.'),
    operator('extension', 'Google Maps extension', 'Explore the browser import setup.'),
    operator('meta', 'Meta Ads', 'See how ad responses become leads.'),
    operator('integrations', 'API integrations', 'Explore provider setup using demo values only.'),
  ] },
  { title: 'Explore dashboards', items: [
    { key: 'employee', title: 'Employee', hint: 'Switch businesses or hand leads to a client.', persona: 'employee', path: '/dashboard/employee' },
    { key: 'client', title: 'Client', hint: 'Review leads handed over to your business.', persona: 'client', workspace: 'codecraft-web', path: '/dashboard/user' },
    { key: 'quotes', title: 'Quotations and PDFs', hint: 'Create a quotation for a lead and download the PDF.', persona: 'client', workspace: 'codecraft-web', path: '/dashboard/user/quotations' },
    { key: 'admin', title: 'Admin and workspaces', hint: 'Manage sample businesses, users and jobs.', persona: 'admin', path: '/dashboard/admin' },
  ] },
];

export function guestSection(key: string | null) {
  return guestGroups.flatMap(group => group.items).find(item => item.key === key);
}
