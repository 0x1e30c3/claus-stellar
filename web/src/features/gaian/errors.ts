// Gaian's error codes, said as sentences a person can act on. Anything not
// listed falls back to Gaian's own message: it knows its refusal better than
// a guess here would.

const SENTENCES: Record<string, string> = {
  USER_NOT_ELIGIBLE:
    "Your Gaian verification does not cover this country yet. Finish it, then try again.",
  NATIONALITY_REQUIRED:
    "Gaian needs your verification first: it has no nationality on file for you.",
  ERR_NATIONALITY_REQUIRED:
    "Gaian needs your verification first: it has no nationality on file for you.",
  ERR_KYC_REQUIRED:
    "Gaian needs you to finish verification for this country first.",
  ERR_COUNTRY_BLOCKED: "Gaian does not serve your country or nationality.",
  DESTINATION_NOT_AVAILABLE: "Gaian cannot pay this recipient.",
  ERR_UNSUPPORTED_COUNTRY: "Gaian does not pay out to this country.",
  CONFLICT: "That quote has expired or was already used. Ask for a new one.",
  ERR_AMOUNT_BELOW_MIN: "That is below the smallest amount Gaian sends here.",
  ERR_AMOUNT_ABOVE_MAX: "That is above the largest amount Gaian sends here.",
  ERR_DAILY_LIMIT_EXCEEDED:
    "That would pass your daily limit with Gaian. Try less, or tomorrow.",
  ERR_SPEND_LIMIT_EXCEEDED:
    "That would pass your weekly limit with Gaian. Try less, or next week.",
  ERR_TENANT_NON_KYB_LIMIT_EXCEEDED:
    "This deployment has reached Gaian's spending cap for unverified businesses.",
  ERR_USER_RATE_LIMIT_EXCEEDED:
    "Too many orders in a short time. Wait a minute and try again.",
  RATE_LIMITED: "Too many requests to Gaian. Wait a moment and try again.",
  QR_INVALID: "That QR code could not be read. Scan it again.",
  QR_UNSUPPORTED_TEMPLATE: "Gaian does not support this kind of QR code.",
  QR_COUNTRY_MISMATCH: "That QR code belongs to a different country.",
  PROVIDER_UNAVAILABLE:
    "Gaian cannot pay out to this country right now. Try again shortly.",
  RATE_UNAVAILABLE: "Gaian has no exchange rate right now. Try again shortly.",
  ERR_PAYMENT_UNAVAILABLE: "Gaian cannot settle this right now. Try later.",
  AUTH_FAILED:
    "Gaian refused this deployment's key. The operator needs to check it.",
  UNAUTHORIZED:
    "Gaian refused this deployment's key. The operator needs to check it.",
};

export function gaianSentence(code: string, message: string): string {
  return SENTENCES[code] ?? (message || "Gaian refused that.");
}
