/**
 * Restricted promotional message tests for local practice and live administrators.
 * Reuses the existing SMTP, Resend, and WhatsApp Cloud API adapters directly (without altering
 * outbound.ts's DEMO block for normal jobs/dispatches).
 *
 * Safety rules:
 *  - Routes enforce administrator access in LIVE or direct, same-origin localhost in DEMO.
 *  - Recipients come ONLY from server-side LOCAL_TEST_RECIPIENT_* env vars (never from the browser).
 *  - Never fakes success: missing credentials or invalid phone numbers return explicit errors with
 *    exact one-time setup steps, and provider results are returned verbatim.
 *  - Requires no AI API key.
 */
import { randomUUID } from 'node:crypto';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import type { Clock } from '@/lib/clock';
import type { AppConfig } from '@/lib/config';
import { PROMO_SENDER, renderPromo, type RenderedPromo } from '@/lib/domain/promo';
import { createResendTransport } from '@/server/adapters/email/resend';
import { createSmtpTransport, SMTP_PORTS } from '@/server/adapters/email/smtp';
import { createCloudApiTransport, GRAPH_ID_RE, GRAPH_VERSION_RE } from '@/server/adapters/whatsapp/cloud-api';

const EMAIL_RE = /^[^\s@<>",;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\.[A-Za-z]{2,63}$/;

export type LocalPromoChannel = 'email' | 'whatsapp';

export type LocalPromoStatus = {
  workspaceName: string;
  workspaceSlug: string;
  promo: RenderedPromo;
  recipient: {
    name: string | null;
    email: string | null;
    emailValid: boolean;
    whatsapp: string | null;
    whatsappValid: boolean;
    whatsappIssue: string | null;
  };
  email: {
    ready: boolean;
    provider: 'smtp' | 'resend' | null;
    missing: string[];
    setupNote: string;
  };
  whatsapp: {
    ready: boolean;
    mode: 'template' | 'freeform';
    templateName: string | null;
    missing: string[];
    setupNote: string;
  };
};

export type LocalPromoSendResult =
  | { ok: true; sent: true; simulated: false; channel: LocalPromoChannel; provider: 'smtp' | 'resend' | 'cloud-api'; providerMessageId: string; recipient: string; deliveryMode: string }
  | { ok: false; sent: false; simulated: false; channel: LocalPromoChannel; status: 'unconfigured' | 'invalid_recipient' | 'failed' | 'ambiguous'; reasonCode: string; error: string; missing?: string[] };

function checkPhone(raw: string | null): { valid: boolean; e164: string | null; issue: string | null } {
  if (!raw) return { valid: false, e164: null, issue: 'Set LOCAL_TEST_RECIPIENT_WHATSAPP in .env (for example +9198XXXXXXXX).' };
  const parsed = parsePhoneNumberFromString(raw);
  if (!parsed) return { valid: false, e164: null, issue: `Could not parse "${raw}". Use international format such as +9198XXXXXXXX.` };
  if (!parsed.isValid()) {
    if (parsed.country === 'IN') {
      const len = String(parsed.nationalNumber).length;
      return { valid: false, e164: null, issue: `Invalid Indian mobile number: found ${len} digits after +91 (10 digits are required). Update LOCAL_TEST_RECIPIENT_WHATSAPP in .env.` };
    }
    return { valid: false, e164: null, issue: `"${raw}" is not a valid phone number. Update LOCAL_TEST_RECIPIENT_WHATSAPP in .env.` };
  }
  return { valid: true, e164: parsed.number, issue: null };
}

function emailSetupState(config: AppConfig): LocalPromoStatus['email'] {
  const { smtp, resend, recipient } = config.localTest;
  const emailValid = recipient.email !== null && EMAIL_RE.test(recipient.email);

  const smtpPortValid = SMTP_PORTS.includes(smtp.port);
  const smtpReady = Boolean(smtp.host && smtpPortValid && smtp.username && smtp.password && smtp.fromAddress && EMAIL_RE.test(smtp.fromAddress));
  if (smtpReady) {
    return {
      ready: emailValid,
      provider: 'smtp',
      missing: emailValid ? [] : ['LOCAL_TEST_RECIPIENT_EMAIL'],
      setupNote: `Configured via SMTP (${smtp.host}:${smtp.port}). Real delivery reports SENT when accepted by the mail server (SMTP does not track opens or bounces).`,
    };
  }

  const resendReady = Boolean(resend.apiKey && resend.fromAddress && EMAIL_RE.test(resend.fromAddress));
  if (resendReady) {
    return {
      ready: emailValid,
      provider: 'resend',
      missing: emailValid ? [] : ['LOCAL_TEST_RECIPIENT_EMAIL'],
      setupNote: 'Configured via Resend API.',
    };
  }

  const missing: string[] = [];
  if (!emailValid) missing.push('LOCAL_TEST_RECIPIENT_EMAIL');
  if (!smtp.username) missing.push('LOCAL_TEST_SMTP_USER');
  if (!smtp.password) missing.push('LOCAL_TEST_SMTP_PASSWORD');
  if (!smtpPortValid) missing.push('LOCAL_TEST_SMTP_PORT (25, 465, 587 or 2525)');

  return {
    ready: false,
    provider: null,
    missing,
    setupNote:
      'Add LOCAL_TEST_SMTP_USER (your Gmail) and LOCAL_TEST_SMTP_PASSWORD (a 16-character Google App Password with 2-Step Verification enabled) to .env and restart. Or set LOCAL_TEST_RESEND_API_KEY and LOCAL_TEST_RESEND_FROM.',
  };
}

function whatsappSetupState(config: AppConfig): LocalPromoStatus['whatsapp'] {
  const { whatsapp, recipient } = config.localTest;
  const phone = checkPhone(recipient.whatsapp);
  const missing: string[] = [];

  if (!phone.valid) missing.push('LOCAL_TEST_RECIPIENT_WHATSAPP (valid 10-digit +91 number)');
  if (!whatsapp.phoneNumberId || !GRAPH_ID_RE.test(whatsapp.phoneNumberId)) missing.push('LOCAL_TEST_WA_PHONE_NUMBER_ID');
  if (!whatsapp.accessToken) missing.push('LOCAL_TEST_WA_ACCESS_TOKEN');
  if (!whatsapp.graphVersion || !GRAPH_VERSION_RE.test(whatsapp.graphVersion)) missing.push('LOCAL_TEST_WA_GRAPH_VERSION (e.g. v24.0)');

  const mode = whatsapp.templateName ? 'template' : 'freeform';
  const ready = missing.length === 0;
  const setupNote = ready
    ? mode === 'template'
      ? `Configured via WhatsApp Cloud API (${whatsapp.graphVersion}) using template "${whatsapp.templateName}" (${whatsapp.templateLanguage}).`
      : `Configured via WhatsApp Cloud API (${whatsapp.graphVersion}) as free-form text (requires an open 24-hour customer reply window, or set LOCAL_TEST_WA_TEMPLATE_NAME to an approved template such as hello_world).`
    : 'Add Meta WhatsApp Cloud API values (LOCAL_TEST_WA_PHONE_NUMBER_ID, LOCAL_TEST_WA_ACCESS_TOKEN, LOCAL_TEST_WA_GRAPH_VERSION) and a valid 10-digit LOCAL_TEST_RECIPIENT_WHATSAPP to .env and restart.';

  return { ready, mode, templateName: whatsapp.templateName, missing, setupNote };
}

export function getLocalPromoStatus(config: AppConfig): LocalPromoStatus {
  const { recipient } = config.localTest;
  const emailValid = recipient.email !== null && EMAIL_RE.test(recipient.email);
  const phone = checkPhone(recipient.whatsapp);
  return {
    workspaceName: PROMO_SENDER.name,
    workspaceSlug: PROMO_SENDER.slug,
    promo: renderPromo(recipient.name),
    recipient: {
      name: recipient.name,
      email: recipient.email,
      emailValid,
      whatsapp: recipient.whatsapp,
      whatsappValid: phone.valid,
      whatsappIssue: phone.issue,
    },
    email: emailSetupState(config),
    whatsapp: whatsappSetupState(config),
  };
}

export async function sendLocalPromo(config: AppConfig, clock: Clock, channel: LocalPromoChannel): Promise<LocalPromoSendResult> {
  if (config.mode !== 'demo') {
    return {
      ok: false,
      sent: false,
      simulated: false,
      channel,
      status: 'unconfigured',
      reasonCode: 'LIVE_MODE_DISABLED',
      error: 'Local test sending is only available in local practice mode (DEMO).',
    };
  }

  return dispatchPromo(config, clock, channel);
}

export async function dispatchPromo(config: AppConfig, clock: Clock, channel: LocalPromoChannel, emailBody?: string): Promise<LocalPromoSendResult> {
  const status = getLocalPromoStatus(config);
  const attemptId = `local-promo-${randomUUID()}`;

  if (channel === 'email') {
    if (!status.recipient.email || !status.recipient.emailValid) {
      return {
        ok: false,
        sent: false,
        simulated: false,
        channel,
        status: 'invalid_recipient',
        reasonCode: 'EMAIL_INVALID',
        error: 'Set a valid LOCAL_TEST_RECIPIENT_EMAIL in .env before sending.',
        missing: ['LOCAL_TEST_RECIPIENT_EMAIL'],
      };
    }
    if (!status.email.ready || !status.email.provider) {
      return {
        ok: false,
        sent: false,
        simulated: false,
        channel,
        status: 'unconfigured',
        reasonCode: 'NOT_CONFIGURED',
        error: status.email.setupNote,
        missing: status.email.missing,
      };
    }

    const { smtp, resend } = config.localTest;
    // The recipient comes from private server settings, never from the draft.
    const transport =
      status.email.provider === 'smtp'
        ? createSmtpTransport({
            mode: 'live',
            host: smtp.host,
            port: smtp.port,
            username: smtp.username!,
            password: smtp.password!,
            fromAddress: smtp.fromAddress!,
            clock,
          })
        : createResendTransport({
            mode: 'live',
            apiKey: resend.apiKey!,
            fromAddress: resend.fromAddress!,
            clock,
          });

    const fromAddress = status.email.provider === 'smtp' ? smtp.fromAddress! : resend.fromAddress!;
    const outcome = await transport.send({
      attemptId,
      idempotencyKey: attemptId,
      workspaceId: status.workspaceSlug,
      from: { name: status.workspaceName, address: fromAddress },
      to: status.recipient.email,
      subject: status.promo.subject,
      text: emailBody ?? status.promo.emailText,
      headers: {},
      attachments: [],
    });

    if (outcome.status === 'sent') {
      return {
        ok: true,
        sent: true,
        simulated: false,
        channel,
        provider: transport.label === 'resend' ? 'resend' : 'smtp',
        providerMessageId: outcome.providerMessageId,
        recipient: status.recipient.email,
        deliveryMode: transport.label,
      };
    }
    return {
      ok: false,
      sent: false,
      simulated: false,
      channel,
      status: outcome.status === 'ambiguous' ? 'ambiguous' : 'failed',
      reasonCode: outcome.reasonCode,
      error: outcome.error,
    };
  }

  // WhatsApp channel
  const phone = checkPhone(config.localTest.recipient.whatsapp);
  if (!phone.valid || !phone.e164) {
    return {
      ok: false,
      sent: false,
      simulated: false,
      channel,
      status: 'invalid_recipient',
      reasonCode: 'PHONE_INVALID',
      error: phone.issue ?? 'Invalid WhatsApp recipient number.',
      missing: ['LOCAL_TEST_RECIPIENT_WHATSAPP (valid 10-digit +91 number)'],
    };
  }
  if (!status.whatsapp.ready) {
    return {
      ok: false,
      sent: false,
      simulated: false,
      channel,
      status: 'unconfigured',
      reasonCode: 'NOT_CONFIGURED',
      error: status.whatsapp.setupNote,
      missing: status.whatsapp.missing,
    };
  }

  const { whatsapp } = config.localTest;
  const transport = createCloudApiTransport({
    mode: 'live',
    graphVersion: whatsapp.graphVersion!,
    phoneNumberId: whatsapp.phoneNumberId!,
    wabaId: null,
    accessToken: whatsapp.accessToken!,
    clock,
  });

  const isTemplate = Boolean(whatsapp.templateName);
  const outcome = await transport.send({
    attemptId,
    idempotencyKey: attemptId,
    workspaceId: status.workspaceSlug,
    to: phone.e164,
    kind: isTemplate ? 'template' : 'freeform',
    template: isTemplate ? { name: whatsapp.templateName!, language: whatsapp.templateLanguage, variables: {} } : null,
    body: isTemplate ? null : status.promo.whatsappText,
    document: null,
  });

  if (outcome.status === 'sent') {
    return {
      ok: true,
      sent: true,
      simulated: false,
      channel,
      provider: 'cloud-api',
      providerMessageId: outcome.providerMessageId,
      recipient: phone.e164,
      deliveryMode: isTemplate ? `template:${whatsapp.templateName}` : 'freeform',
    };
  }
  return {
    ok: false,
    sent: false,
    simulated: false,
    channel,
    status: outcome.status === 'ambiguous' ? 'ambiguous' : 'failed',
    reasonCode: outcome.reasonCode,
    error: outcome.error,
  };
}
