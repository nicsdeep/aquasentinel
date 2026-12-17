/**
 * Sign-in wording (English + Kiswahili) and phone-number helpers for the one-time-code flow.
 * Supabase Auth creates, expires and checks every code; nothing here stores or validates codes.
 */

export type Lang = "en" | "sw";

export const CODE_LENGTH = 6;
/** Must match the hosted Auth setting (Email and Phone OTP expiry = 300 s; docs/ENVIRONMENTS.md). */
export const CODE_EXPIRY_SECONDS = 300;
export const RESEND_SECONDS = 60;

export interface Country {
  code: string;
  dial: string;
  name: string;
  /** National significant number length (digits after the dial code). */
  digits: number;
  placeholder: string;
}

/** Kenya first (default), then East African neighbours. */
export const COUNTRIES: Country[] = [
  { code: "KE", dial: "254", name: "Kenya", digits: 9, placeholder: "712 345 678" },
  { code: "UG", dial: "256", name: "Uganda", digits: 9, placeholder: "7XX XXX XXX" },
  { code: "TZ", dial: "255", name: "Tanzania", digits: 9, placeholder: "6XX XXX XXX" },
  { code: "RW", dial: "250", name: "Rwanda", digits: 9, placeholder: "7XX XXX XXX" },
];

/**
 * Turns what people type ("0712 345 678", "712345678", "+254712345678") into E.164 ("+254712345678").
 * Returns null when the number is not a plausible mobile number for the chosen country.
 */
export function toE164(input: string, country: Country): string | null {
  let d = input.replace(/\D/g, "");
  if (d.startsWith(country.dial) && d.length === country.dial.length + country.digits) d = d.slice(country.dial.length);
  if (d.startsWith("0") && d.length === country.digits + 1) d = d.slice(1);
  if (d.length !== country.digits || d.startsWith("0")) return null;
  return `+${country.dial}${d}`;
}

/** "+254712345678" → "+254 712 345 678" for display. */
export function formatPhone(e164: string): string {
  const m = /^\+(\d{3})(\d{3})(\d{3})(\d{3})$/.exec(e164);
  return m ? `+${m[1]} ${m[2]} ${m[3]} ${m[4]}` : e164;
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** "04:52" */
export function mmss(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Errors that mean "this address is not registered". They are never shown, so nobody can test who has an account. */
export function isUnknownAccountError(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes("signups not allowed") || m.includes("user not found") || m.includes("not allowed for otp");
}

export type ErrorKind = "rate" | "invalid" | "network" | "other";

export function errorKind(message: string): ErrorKind {
  const m = message.toLowerCase();
  if (m.includes("rate") || m.includes("too many") || m.includes("security purposes") || m.includes("after")) return "rate";
  if (m.includes("expired") || m.includes("invalid") || m.includes("token")) return "invalid";
  if (m.includes("fetch") || m.includes("network") || m.includes("failed to")) return "network";
  return "other";
}

export const COPY = {
  en: {
    platform: "Intelligent Water Management Platform",
    title: "Intelligent Water Management System",
    features: [
      { title: "Detect issues early", detail: "Leaks • Low flow • Pump faults" },
      { title: "Reduce water loss", detail: "Protect your resources" },
      { title: "Keep communities informed", detail: "Real-time alerts • SMS updates" },
    ],
    place: "River Athi",
    region: "Makueni County, Kenya",
    helperPhone: "To sign in, enter your phone number above.",
    helperEmail: "To sign in, enter your email address above.",
    secure: "Secure and trusted access to your water system.",
    tabsLabel: "Sign in with",
    phoneTab: "Phone number",
    emailTab: "Email address",
    phoneLabel: "Phone number",
    countryLabel: "Country code",
    emailLabel: "Email address",
    emailPlaceholder: "you@example.com",
    send: "Continue",
    invalidPhone: "Enter a valid mobile number, for example 712 345 678.",
    invalidEmail: "Enter a valid email address, for example name@example.com.",
    verifyPhone: "Verify your number",
    verifyEmail: "Verify your email",
    sentTo: "Enter the 6-digit code sent to",
    ifRegistered: "If this is registered for AquaSentinel, the code arrives within a minute.",
    codeLabel: "Verification code",
    digit: (i: number) => `Digit ${i} of ${CODE_LENGTH}`,
    expiresIn: "Code expires in",
    expired: "This code has expired. Send a new one.",
    verify: "Verify & Sign in",
    resend: "Resend code",
    resendIn: (s: number) => `Resend code in ${s}s`,
    resent: "A new code is on its way.",
    change: "Change number or email",
    errors: {
      rate: "Too many attempts. Please wait a minute and try again.",
      invalid: "That code is wrong or has expired. Check it, or send a new one.",
      network: "Could not reach AquaSentinel. Check your connection and try again.",
      other: "Something went wrong. Please try again.",
    } satisfies Record<ErrorKind, string>,
    unconfigured: "The app is not connected to its database yet.",
    accountInactive: "Your account is not active, so you were signed out. Contact your water system's administrator.",
    agree: "By continuing, you agree to the",
    terms: "Terms of Use",
    and: "and",
    privacy: "Privacy Notice",
    langLabel: "Language",
  },
  sw: {
    platform: "Jukwaa Mahiri la Usimamizi wa Maji",
    title: "Mfumo Mahiri wa Usimamizi wa Maji",
    features: [
      { title: "Gundua matatizo mapema", detail: "Uvujaji • Mtiririko mdogo • Hitilafu za pampu" },
      { title: "Punguza upotevu wa maji", detail: "Linda rasilimali zako" },
      { title: "Wajulishe wanajamii", detail: "Taarifa za papo hapo • Ujumbe wa SMS" },
    ],
    place: "Mto Athi",
    region: "Kaunti ya Makueni, Kenya",
    helperPhone: "Ili kuingia, weka nambari yako ya simu hapo juu.",
    helperEmail: "Ili kuingia, weka barua pepe yako hapo juu.",
    secure: "Ufikiaji salama na wa kuaminika wa mfumo wako wa maji.",
    tabsLabel: "Ingia kwa",
    phoneTab: "Nambari ya simu",
    emailTab: "Barua pepe",
    phoneLabel: "Nambari ya simu",
    countryLabel: "Msimbo wa nchi",
    emailLabel: "Barua pepe",
    emailPlaceholder: "jina@mfano.com",
    send: "Endelea",
    invalidPhone: "Weka nambari sahihi ya simu, kwa mfano 712 345 678.",
    invalidEmail: "Weka barua pepe sahihi, kwa mfano jina@mfano.com.",
    verifyPhone: "Thibitisha nambari yako",
    verifyEmail: "Thibitisha barua pepe yako",
    sentTo: "Weka nambari ya tarakimu 6 iliyotumwa kwa",
    ifRegistered: "Ikiwa imesajiliwa kwenye AquaSentinel, nambari itafika ndani ya dakika moja.",
    codeLabel: "Nambari ya uthibitisho",
    digit: (i: number) => `Tarakimu ${i} kati ya ${CODE_LENGTH}`,
    expiresIn: "Nambari itaisha muda baada ya",
    expired: "Muda wa nambari hii umeisha. Tuma nambari mpya.",
    verify: "Thibitisha na uingie",
    resend: "Tuma nambari tena",
    resendIn: (s: number) => `Tuma tena baada ya sekunde ${s}`,
    resent: "Nambari mpya inakuja.",
    change: "Badilisha nambari au barua pepe",
    errors: {
      rate: "Majaribio mengi mno. Tafadhali subiri dakika moja ujaribu tena.",
      invalid: "Nambari si sahihi au muda wake umeisha. Iangalie, au tuma mpya.",
      network: "Imeshindikana kufikia AquaSentinel. Angalia mtandao wako ujaribu tena.",
      other: "Hitilafu imetokea. Tafadhali jaribu tena.",
    } satisfies Record<ErrorKind, string>,
    unconfigured: "Programu bado haijaunganishwa na hifadhidata yake.",
    accountInactive: "Akaunti yako haitumiki kwa sasa, kwa hiyo umetolewa. Wasiliana na msimamizi wa mfumo wako wa maji.",
    agree: "Kwa kuendelea, unakubali",
    terms: "Masharti ya Matumizi",
    and: "na",
    privacy: "Taarifa ya Faragha",
    langLabel: "Lugha",
  },
} as const;

export type Copy = (typeof COPY)[Lang];
