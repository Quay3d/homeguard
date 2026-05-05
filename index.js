const express = require('express');
const twilio = require('twilio');
const axios = require('axios');
const { Redis } = require('@upstash/redis');

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN  = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_NUMBER      = process.env.TWILIO_NUMBER || '+16479308562';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID   = process.env.TELEGRAM_CHAT_ID;
const PERSONAL_NUMBER    = process.env.PERSONAL_NUMBER || '+16472249004';
const REDIS_NAMESPACE    = process.env.REDIS_NAMESPACE || 'default';

const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);

const redis = new Redis({
  url:   process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

const REDIS_KEY = `conversations:${REDIS_NAMESPACE}`;

async function getTopicId(phone) {
  const id = await redis.hget(REDIS_KEY, phone);
  return id ? Number(id) : null;
}

async function setTopicId(phone, topicId) {
  await redis.hset(REDIS_KEY, { [phone]: topicId });
}

async function getPhoneByTopic(topicId) {
  const all = await redis.hgetall(REDIS_KEY);
  if (!all) return null;
  return Object.keys(all).find(phone => Number(all[phone]) === topicId) || null;
}

async function tg(method, params) {
  try {
    const r = await axios.post(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, params);
    return r.data.result;
  } catch (err) {
    console.error(`Telegram ${method} error:`, err.response?.data || err.message);
    throw err;
  }
}

async function getOrCreateTopic(phone) {
  const existing = await getTopicId(phone);
  if (existing) return existing;
  const topic = await tg('createForumTopic', { chat_id: TELEGRAM_CHAT_ID, name: phone });
  const topicId = topic.message_thread_id;
  await setTopicId(phone, topicId);
  try {
    await client.messages.create({
      body: 'Hi! This is HomeGuard Basement Waterproofing Barrie. We received your message and will get back to you shortly. Feel free to save this number for future use!',
      from: TWILIO_NUMBER,
      to: phone,
    });
    await sendToTopic(topicId, '✅ Intro message sent to customer');
  } catch (err) {
    await sendToTopic(topicId, `⚠️ Intro SMS failed (${err.message}) — reply manually`);
  }
  return topicId;
}

function sendToTopic(threadId, text) {
  return tg('sendMessage', {
    chat_id: TELEGRAM_CHAT_ID,
    message_thread_id: threadId,
    text,
    parse_mode: 'Markdown',
  });
}

// ── Incoming SMS → Telegram topic ──
app.post('/sms', async (req, res) => {
  const from = req.body.From;
  const body = req.body.Body;

  try {
    const threadId = await getOrCreateTopic(from);
    await sendToTopic(threadId, body);
  } catch (err) {
    console.error('SMS→Telegram error:', err.message);
  }

  res.type('text/xml').send(`<Response><Message to="${PERSONAL_NUMBER}">${body}</Message></Response>`);
});

// ── Telegram reply → SMS / /call command ──
app.post('/telegram', async (req, res) => {
  const msg = req.body.message;

  if (msg && msg.text && msg.message_thread_id) {
    const threadId = msg.message_thread_id;
    const text = msg.text;

    // /call command — ring personal phone then connect to customer
    if (text.startsWith('/call')) {
      const toNumber = await getPhoneByTopic(threadId);
      if (toNumber) {
        try {
          await client.calls.create({
            twiml: `<Response><Say>Connecting you to ${toNumber}</Say><Dial callerId="${TWILIO_NUMBER}">${toNumber}</Dial></Response>`,
            to: PERSONAL_NUMBER,
            from: TWILIO_NUMBER,
          });
          await sendToTopic(threadId, `📞 Calling you to connect to ${toNumber}…`);
        } catch (err) {
          console.error('Call error:', err.message);
          await sendToTopic(threadId, `❌ Call failed: ${err.message}`);
        }
      } else {
        await sendToTopic(threadId, '⚠️ No customer linked to this topic.');
      }
      return res.sendStatus(200);
    }

    // /note command — save a note, never sent to customer
    if (text.startsWith('/note')) {
      const note = text.slice(5).trim();
      if (note) {
        await sendToTopic(threadId, `🗒 Note: ${note}`);
      } else {
        await sendToTopic(threadId, '⚠️ Usage: /note your text here');
      }
      return res.sendStatus(200);
    }

    // Regular text → SMS
    if (!text.startsWith('/')) {
      const toNumber = await getPhoneByTopic(threadId);
      if (toNumber) {
        try {
          await client.messages.create({ body: text, from: TWILIO_NUMBER, to: toNumber });
          await sendToTopic(threadId, `✅ Sent to ${toNumber}`);
        } catch (err) {
          console.error('Telegram→SMS error:', err.message);
          await sendToTopic(threadId, `❌ Failed: ${err.message}`);
        }
      } else {
        await sendToTopic(threadId, '⚠️ No customer linked to this topic.');
      }
    }
  }

  res.sendStatus(200);
});

// ── Outbound call TwiML — connects personal phone to customer ──
function handleOutbound(req, res) {
  const to = req.query.to || req.body.to;
  res.type('text/xml').send(
    `<Response><Say>Connecting you to ${to}</Say><Dial callerId="${TWILIO_NUMBER}">${to}</Dial></Response>`
  );
}
app.get('/outbound', handleOutbound);
app.post('/outbound', handleOutbound);

// ── Missed call → Telegram topic ──
app.post('/missed-call', async (req, res) => {
  const status   = req.body.DialCallStatus;
  const from     = req.body.From;
  const duration = req.body.DialCallDuration;

  const emoji = status === 'completed' ? '📞' : '📵';
  const label = status === 'completed' ? `Call — ${duration}s` : `Call attempt — ${status}`;

  try {
    const threadId = await getOrCreateTopic(from);
    await sendToTopic(threadId, `${emoji} ${label}`);
  } catch (err) {
    console.error('Call log error:', err.message);
  }

  if (status !== 'completed') {
    res.type('text/xml').send(`<Response>
  <Say>You've reached HomeGuard Basement Waterproofing Barrie. Please leave a message after the beep and we'll get back to you shortly.</Say>
  <Pause length="1"/>
  <Record maxLength="120" playBeep="true" action="https://homeguard-sn3z.onrender.com/voicemail"/>
</Response>`);
  } else {
    res.type('text/xml').send('<Response></Response>');
  }
});

app.post('/voicemail', async (req, res) => {
  const from         = req.body.From;
  const recordingUrl = req.body.RecordingUrl;
  const duration     = req.body.RecordingDuration;

  try {
    const threadId = await getOrCreateTopic(from);
    await sendToTopic(threadId, `🎙 Voicemail (${duration}s): ${recordingUrl}`);
  } catch (err) {
    console.error('Voicemail error:', err.message);
  }

  res.type('text/xml').send('<Response></Response>');
});

app.get('/', (req, res) => res.sendStatus(200));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`HomeGuard bridge running on port ${PORT}`));
