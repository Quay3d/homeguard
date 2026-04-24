const express = require('express');
const twilio = require('twilio');
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN  = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_NUMBER      = process.env.TWILIO_NUMBER || '+16479308562';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID   = process.env.TELEGRAM_CHAT_ID; // must be supergroup ID (negative number)

const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);

const CONV_FILE = path.join(__dirname, 'conversations.json');

function load() {
  try { return JSON.parse(fs.readFileSync(CONV_FILE, 'utf8')); } catch { return {}; }
}
function save(data) {
  try { fs.writeFileSync(CONV_FILE, JSON.stringify(data, null, 2)); } catch (e) { console.error('save error:', e.message); }
}

// phone → topic ID
let conversations = load();

async function tg(method, params) {
  const r = await axios.post(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, params);
  return r.data.result;
}

async function getOrCreateTopic(phone) {
  if (conversations[phone]) return conversations[phone];
  const topic = await tg('createForumTopic', { chat_id: TELEGRAM_CHAT_ID, name: phone });
  conversations[phone] = topic.message_thread_id;
  save(conversations);
  return topic.message_thread_id;
}

function sendToTopic(threadId, text) {
  return tg('sendMessage', {
    chat_id: TELEGRAM_CHAT_ID,
    message_thread_id: threadId,
    text,
    parse_mode: 'Markdown'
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

  res.type('text/xml').send('<Response></Response>');
});

// ── Telegram reply → SMS ──
app.post('/telegram', async (req, res) => {
  const msg = req.body.message;

  if (msg && msg.text && !msg.text.startsWith('/') && msg.message_thread_id) {
    const threadId = msg.message_thread_id;
    const toNumber = Object.keys(conversations).find(p => conversations[p] === threadId);

    if (toNumber) {
      try {
        await client.messages.create({ body: msg.text, from: TWILIO_NUMBER, to: toNumber });
        await sendToTopic(threadId, `✅ Sent to ${toNumber}`);
      } catch (err) {
        console.error('Telegram→SMS error:', err.message);
        await sendToTopic(threadId, `❌ Failed: ${err.message}`);
      }
    } else {
      await sendToTopic(threadId, '⚠️ No customer linked to this topic.');
    }
  }

  res.sendStatus(200);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`SwiftBath bridge running on port ${PORT}`));
