import { transcribe, synthesize, closeVoice } from '../src/voice.js';
import { converse, disposeChat } from '../src/chat.js';
import { strict as assert } from 'node:assert';
import { writeFileSync, mkdirSync } from 'node:fs';
import { data } from '../src/paths.js';
import { join } from 'node:path';

mkdirSync(data, { recursive: true, mode: 0o700 });
try {
  console.time('TTS');
  const audio = await synthesize(
    "I'm Athena. Let's take this one step at a time. What can I help you with today?"
  );
  console.timeEnd('TTS');
  writeFileSync(join(data, 'voice.wav'), audio);
  console.time('STT');
  const text = await transcribe(
    new Int16Array(audio.buffer, audio.byteOffset + 44, (audio.length - 44) / 2),
    audio.readUInt32LE(24)
  );
  console.timeEnd('STT');
  console.log(text);
  assert.match(text, /one step|help you/i);
  console.time('Chat');
  const answer = await converse('Introduce yourself by name in a short sentence.');
  console.timeEnd('Chat');
  console.log(answer);
  assert.match(answer, /athena/i);
  const fact = await converse('What is my favorite color?', [], {
    memories: [{ text: 'My favorite color is turquoise.' }]
  });
  console.log(fact);
  assert.match(fact, /turquoise/i);
} finally {
  closeVoice();
  await disposeChat();
}
