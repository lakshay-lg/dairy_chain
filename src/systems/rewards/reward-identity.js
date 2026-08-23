const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PATTERN = /^\+[1-9]\d{7,14}$/;

function getCrypto(cryptoApi = globalThis.crypto) {
    if (!cryptoApi?.randomUUID || !cryptoApi?.subtle) {
        throw new Error('The Web Crypto API is required for reward identities.');
    }
    return cryptoApi;
}

export function createGuestId(cryptoApi = globalThis.crypto) {
    return `guest:${getCrypto(cryptoApi).randomUUID()}`;
}

export function normalizeEmail(value) {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (!EMAIL_PATTERN.test(normalized) || normalized.length > 254) {
        throw new TypeError('Enter a valid email address.');
    }
    return normalized;
}

export function normalizePhone(value, { defaultCountryCode = '91' } = {}) {
    const source = String(value ?? '').trim();
    const hadLeadingPlus = source.startsWith('+');
    let digits = source.replace(/\D/g, '');
    if (!hadLeadingPlus && digits.length === 10) digits = `${defaultCountryCode}${digits}`;
    if (!hadLeadingPlus && digits.length === 11 && digits.startsWith('0')) {
        digits = `${defaultCountryCode}${digits.slice(1)}`;
    }
    const normalized = `+${digits}`;
    if (!E164_PATTERN.test(normalized)) throw new TypeError('Enter a valid phone number.');
    return normalized;
}

export function normalizeContact(value, options = {}) {
    const requestedType = options.type;
    const type = requestedType ?? (String(value ?? '').includes('@') ? 'email' : 'phone');
    if (type === 'email') return Object.freeze({ type, value: normalizeEmail(value) });
    if (type === 'phone') {
        return Object.freeze({ type, value: normalizePhone(value, options) });
    }
    throw new TypeError(`Unsupported contact type: ${type}`);
}

export function maskContact(contact) {
    const normalized = typeof contact === 'string' ? normalizeContact(contact) : contact;
    if (normalized.type === 'email') {
        const [local, domain] = normalized.value.split('@');
        const visible = local.slice(0, Math.min(2, local.length));
        return `${visible}${'*'.repeat(Math.max(1, Math.min(6, local.length - visible.length)))}@${domain}`;
    }
    const digits = normalized.value.slice(1);
    const countryLength = Math.max(1, digits.length - 10);
    return `+${digits.slice(0, countryLength)}******${digits.slice(-4)}`;
}

async function sha256(value, cryptoApi) {
    const bytes = new TextEncoder().encode(value);
    const digest = await getCrypto(cryptoApi).subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
}

export async function createDemoProfileIdentity(value, options = {}) {
    const normalized = normalizeContact(value, options);
    const digest = await sha256(`${normalized.type}:${normalized.value}`, options.cryptoApi);
    return Object.freeze({
        id: `profile:${digest}`,
        kind: 'profile',
        contactType: normalized.type,
        maskedContact: maskContact(normalized),
    });
}
