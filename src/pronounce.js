import { phonemize } from 'phonemizer';

// Kokoro encodes common diphthongs as single tokens. Supplying phonemes
// also covers words, numeric quantities and clock times missing from its dictionary.
export async function pronounce(text, british) {
  const normalized = text
    .replace(/[*#_`]/g, ' ')
    .replaceAll('’', "'")
    .replace(
      /\b(\d{1,2}):(\d{2})\b/g,
      (_, hour, minutes) =>
        hour +
        (minutes === '00' ? " o'clock" : minutes.startsWith('0') ? ' oh ' + minutes[1] : ' ' + minutes)
    )
    .replace(
      /(\d+)\.(\d+)/g,
      (_, integer, fraction) => integer + ' point ' + fraction.split('').join(' ')
    )
    .replaceAll('%', ' percent ')
    .replace(/\bGB\b/g, 'gigabytes')
    .replace(/\bPC\b/g, 'P C')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = normalized.match(/[^.!?]+(?:[.!?]+|$)/g) || [normalized];
  const result = [];
  for (const sentence of sentences) {
    let ipa = '';
    for (const part of sentence.split(/([,;:!?\.])/)) {
      if (!part.trim()) continue;
      if (/^[,;:!?.]$/.test(part)) ipa += part + ' ';
      else ipa += (await phonemize(part.trim(), british ? 'en-gb' : 'en-us')).join(' ');
    }
    ipa = ipa
      .replaceAll('æθˈiːnə', 'əθˈinə')
      .replaceAll('tʃ', 'ʧ')
      .replaceAll('dʒ', 'ʤ')
      .replaceAll('eɪ', 'A')
      .replaceAll('aɪ', 'I')
      .replaceAll('oʊ', 'O')
      .replaceAll('əʊ', 'Q')
      .replaceAll('aʊ', 'W')
      .replaceAll('ɔɪ', 'Y')
      .replaceAll('ɜː', 'ɜ')
      .replaceAll('ː', '')
      .trim();
    const chars = Array.from(ipa, (c) => c.codePointAt(0));
    while (chars.length) result.push(chars.splice(0, 450));
  }
  return result;
}
