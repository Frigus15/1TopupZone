/**
 * Rejects invalid formats and suspicious dummy numbers (e.g. 111111, 222222, 333333, 123456789).
 */
function hasSequentialRun(digits, minLen = 6) {
  if (!digits || digits.length < minLen) return false;
  let asc = 1;
  let desc = 1;
  for (let i = 1; i < digits.length; i++) {
    const prev = digits.charCodeAt(i - 1) - 48;
    const curr = digits.charCodeAt(i) - 48;
    asc = curr === (prev + 1) % 10 ? asc + 1 : 1;
    desc = curr === (prev + 9) % 10 ? desc + 1 : 1;
    if (asc >= minLen || desc >= minLen) return true;
  }
  return false;
}

function isFakeDigitSequence(digits) {
  if (!digits || digits.length < 6) return true;
  if (/^0+$/.test(digits)) return true;
  if (/^(\d)\1+$/.test(digits)) return true;
  if (/(\d)\1{4,}/.test(digits)) return true;
  if (new Set(digits.split('')).size <= 2) return true;
  if (/^(\d{2,4})\1{2,}\d{0,2}$/.test(digits)) return true;
  if (hasSequentialRun(digits, 6)) return true;
  const blocked = new Set([
    '1234567890', '0123456789', '9876543210', '0987654321',
    '1234512345', '9876598765', '1231231234', '5555555555',
  ]);
  return blocked.has(digits);
}

export function validatePhoneNumber(rawPhone) {
  const raw = String(rawPhone || '').trim();
  if (!raw) {
    return { valid: false, error: 'Phone number is required' };
  }
  const stripped = raw.replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(stripped)) {
    return { valid: false, error: 'Phone number may only contain digits' };
  }
  const hasPlus = stripped.startsWith('+');
  const digits = hasPlus ? stripped.slice(1) : stripped;
  if (digits.length < 7 || digits.length > 15) {
    return { valid: false, error: 'Invalid phone number length (7 to 15 digits)' };
  }

  const candidates = [digits];
  if (hasPlus && digits.length >= 10) {
    [1, 2, 3].forEach((ccLen) => {
      const sub = digits.slice(ccLen);
      if (sub.length >= 6) candidates.push(sub);
    });
  }
  if (candidates.some((c) => isFakeDigitSequence(c))) {
    return {
      valid: false,
      error: 'Suspicious phone number detected (e.g. 111111, 222222, 123456789)',
    };
  }

  return { valid: true, normalized: hasPlus ? `+${digits}` : digits, error: '' };
}
