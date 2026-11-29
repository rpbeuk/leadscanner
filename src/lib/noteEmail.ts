export function getNoteEmailUrl(recipient: string, text: string): string {
  const email = recipient.trim();
  if (!email || /[\r\n]/.test(email)) throw new Error('Your login email address is unavailable. Sign in again before emailing notes.');
  if (!text.trim()) throw new Error('There is no transcribed text to email.');
  const subject = `Note Scanner - Scanned notes - ${new Date().toISOString().split('T')[0]}`;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}
